import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { airlockSync, err } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage, isArray, isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { slotOf } from '@better-effect/tools-otel-report';
import { WorkerReportError } from '../errors.ts';
import type { SessionLink, SlotRun, SlotRuns } from '../model.ts';

export const RUNS_OF_SLOT = 3;
export const SQLITE_OUTPUT_LIMIT = 67_108_864;
export const LINK_WINDOW = 172_800_000;
export const RUNS_QUERY = `select t.prompt as prompt, t.thread_id as thread_id, json_extract(h.payload_json, '$.snoozedUntil') as snoozed_until, json_extract(h.payload_json, '$.limitRecovery.resetAt') as limit_reset_at, json_extract(h.payload_json, '$.limitRecovery.runId') as limit_run_id, (select count(*) from orchestration_v2_projection_runtime_requests q where q.thread_id = t.thread_id and q.status = 'pending') as pending_requests, r.run_id as run_id, r.status as status, r.requested_at as requested_at, r.completed_at as completed_at, json_extract(r.payload_json, '$.startedAt') as started_at from scheduled_tasks t join orchestration_v2_projection_runs r on r.thread_id = t.thread_id left join orchestration_v2_projection_threads h on h.thread_id = t.thread_id where t.enabled = 1 and r.ordinal > (select max(ordinal) from orchestration_v2_projection_runs where thread_id = t.thread_id) - ${String(RUNS_OF_SLOT)} order by t.thread_id, r.ordinal desc`;
export const LINKS_QUERY = `select json_extract(p.payload_json, '$.nativeThreadRef.nativeId') as session, p.thread_id as thread_id, exists(select 1 from orchestration_v2_projection_runs r where r.thread_id = p.thread_id and r.status in ('queued', 'preparing', 'starting', 'running', 'waiting')) as live, (select r.status from orchestration_v2_projection_runs r where r.thread_id = p.thread_id order by r.ordinal desc limit 1) as last_status from orchestration_v2_projection_provider_threads p where p.thread_id is not null and p.updated_at > `;

export const MIGRATION_QUERY =
  'select name, migration_id from effect_sql_migrations order by migration_id desc limit 1';

export const UNKNOWN_STORE_VERSION = 'T3 store version unknown';

export function storeVersionOf(rows: unknown): string {
  const row = isArray(rows) ? rows[0] : undefined;
  if (!isRecord(row)) return UNKNOWN_STORE_VERSION;
  const id = Number(row['migration_id']);
  const name = row['name'];
  if (!Number.isInteger(id) || typeof name !== 'string') return UNKNOWN_STORE_VERSION;
  return `T3 store migration ${String(id)} (${name})`;
}

export function withStoreVersion(reason: string, version: string): string {
  return `${version}: ${reason}`;
}

export interface RunFacts {
  readonly runs: readonly SlotRuns[];
  readonly links: readonly SessionLink[] | undefined;
}

function failureOf(thrown: unknown): WorkerReportError {
  return new WorkerReportError({ message: errorMessage(thrown), cause: thrown });
}

export function timeOf(value: unknown): number {
  if (typeof value === 'number') return value;
  const parsed = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function positive(value: number): number | undefined {
  return value > 0 ? value : undefined;
}

function pick(row: UnknownRecord, camel: string, snake: string): unknown {
  return row[camel] ?? row[snake];
}

function runOf(value: unknown): SlotRun {
  const row = isRecord(value) ? value : {};
  return {
    status: typeof row['status'] === 'string' ? row['status'] : '',
    requestedAt: timeOf(pick(row, 'requestedAt', 'requested_at')),
    completedAt: timeOf(pick(row, 'completedAt', 'completed_at')),
    startedAt: positive(timeOf(pick(row, 'startedAt', 'started_at'))),
    runID: textOf(pick(row, 'runID', 'run_id')),
  };
}

function slotFields(row: UnknownRecord): Omit<SlotRuns, 'slot' | 'runs'> {
  return {
    threadID: textOf(pick(row, 'threadID', 'thread_id')),
    pendingRequests: positive(Number(pick(row, 'pendingRequests', 'pending_requests') ?? 0)),
    snoozedUntil: positive(timeOf(pick(row, 'snoozedUntil', 'snoozed_until'))),
    limitResetAt: positive(timeOf(pick(row, 'limitResetAt', 'limit_reset_at'))),
    limitRunID: textOf(pick(row, 'limitRunID', 'limit_run_id')),
  };
}

export function slotRunsOf(value: unknown): readonly SlotRuns[] {
  if (!isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry['slot'] !== 'string') return [];
    const runs = isArray(entry['runs']) ? entry['runs'].map((run) => runOf(run)) : [];
    return [{ slot: entry['slot'], runs, ...slotFields(entry) }];
  });
}

export function linksOf(value: unknown): readonly SessionLink[] | undefined {
  if (!isArray(value)) return undefined;
  return value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const session = textOf(entry['session']);
    const threadID = textOf(pick(entry, 'threadID', 'thread_id'));
    if (session === undefined || threadID === undefined) return [];
    const live = entry['live'];
    return [
      {
        session,
        threadID,
        live: live === true || live === 1,
        lastStatus: textOf(pick(entry, 'lastStatus', 'last_status')) ?? '',
      },
    ];
  });
}

export function runFactsOf(value: unknown): RunFacts {
  if (isRecord(value)) return { runs: slotRunsOf(value['slots']), links: linksOf(value['links']) };
  return { runs: slotRunsOf(value), links: undefined };
}

export function runsOfFile(file: string): SyncResult<RunFacts, WorkerReportError> {
  return airlockSync(() => runFactsOf(JSON.parse(readFileSync(file, 'utf8'))), failureOf);
}

export function slotRunsOfRows(rows: unknown): readonly SlotRuns[] {
  const bySlot = new Map<string, SlotRuns>();
  for (const row of isArray(rows) ? rows : []) {
    if (!isRecord(row)) continue;
    const slot = slotOf(typeof row['prompt'] === 'string' ? row['prompt'] : '');
    if (slot === undefined) continue;
    const known = bySlot.get(slot) ?? { slot, runs: [], ...slotFields(row) };
    if (known.threadID !== textOf(row['thread_id'])) continue;
    bySlot.set(slot, { ...known, runs: [...known.runs, runOf(row)] });
  }
  return [...bySlot.values()];
}

function query(file: string, text: string): unknown {
  const output = execFileSync('sqlite3', ['-readonly', '-json', file, text], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: SQLITE_OUTPUT_LIMIT,
  });
  return output.trim() === '' ? [] : JSON.parse(output);
}

export function linksQueryFor(now: number, window: number): string {
  return `${LINKS_QUERY}'${new Date(now - Math.max(LINK_WINDOW, window)).toISOString()}'`;
}

export function linksQuery(now: number): string {
  return linksQueryFor(now, LINK_WINDOW);
}

function versioned(file: string, error: WorkerReportError): WorkerReportError {
  const version = airlockSync(() => storeVersionOf(query(file, MIGRATION_QUERY)), failureOf);
  const named = version.kind === 'ok' ? version.value : UNKNOWN_STORE_VERSION;
  return new WorkerReportError({ message: withStoreVersion(error.message, named), cause: error });
}

export function runsOfDatabase(
  file: string,
  now: number,
  window: number = LINK_WINDOW,
): SyncResult<RunFacts, WorkerReportError> {
  if (!existsSync(file)) return err(new WorkerReportError({ message: `no T3 data at ${file}` }));
  const runs = airlockSync(() => slotRunsOfRows(query(file, RUNS_QUERY)), failureOf);
  if (runs.kind === 'failure') return err(versioned(file, runs.error));
  if (runs.kind !== 'ok') return runs;
  const links = airlockSync(() => linksOf(query(file, linksQueryFor(now, window))), failureOf);
  return {
    kind: 'ok',
    value: { runs: runs.value, links: links.kind === 'ok' ? links.value : undefined },
  };
}
