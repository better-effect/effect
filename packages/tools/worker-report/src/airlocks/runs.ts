import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { airlockSync, err } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage, isArray, isRecord } from '@better-effect/kernel/guards';
import { slotOf } from '@better-effect/tools-otel-report';
import { WorkerReportError } from '../errors.ts';
import type { SlotRun, SlotRuns } from '../model.ts';

export const RUNS_OF_SLOT = 3;
export const SQLITE_OUTPUT_LIMIT = 67_108_864;
export const RUNS_QUERY = `select t.prompt as prompt, r.status as status, r.requested_at as requested_at, r.completed_at as completed_at from scheduled_tasks t join orchestration_v2_projection_runs r on r.thread_id = t.thread_id where t.enabled = 1 and r.ordinal > (select max(ordinal) from orchestration_v2_projection_runs where thread_id = t.thread_id) - ${String(RUNS_OF_SLOT)} order by t.thread_id, r.ordinal desc`;

function failureOf(thrown: unknown): WorkerReportError {
  return new WorkerReportError({ message: errorMessage(thrown), cause: thrown });
}

export function timeOf(value: unknown): number {
  if (typeof value === 'number') return value;
  const parsed = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
}

function runOf(value: unknown): SlotRun {
  const row = isRecord(value) ? value : {};
  return {
    status: typeof row['status'] === 'string' ? row['status'] : '',
    requestedAt: timeOf(row['requestedAt'] ?? row['requested_at']),
    completedAt: timeOf(row['completedAt'] ?? row['completed_at']),
  };
}

export function slotRunsOf(value: unknown): readonly SlotRuns[] {
  if (!isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry['slot'] !== 'string') return [];
    const runs = isArray(entry['runs']) ? entry['runs'].map((run) => runOf(run)) : [];
    return [{ slot: entry['slot'], runs }];
  });
}

export function runsOfFile(file: string): SyncResult<readonly SlotRuns[], WorkerReportError> {
  return airlockSync(() => slotRunsOf(JSON.parse(readFileSync(file, 'utf8'))), failureOf);
}

export function slotRunsOfRows(rows: unknown): readonly SlotRuns[] {
  const bySlot = new Map<string, SlotRun[]>();
  for (const row of isArray(rows) ? rows : []) {
    if (!isRecord(row)) continue;
    const slot = slotOf(typeof row['prompt'] === 'string' ? row['prompt'] : '');
    if (slot === undefined) continue;
    bySlot.set(slot, [...(bySlot.get(slot) ?? []), runOf(row)]);
  }
  return [...bySlot].map(([slot, runs]) => ({ slot, runs }));
}

function queryRows(file: string): unknown {
  const output = execFileSync('sqlite3', ['-readonly', '-json', file, RUNS_QUERY], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: SQLITE_OUTPUT_LIMIT,
  });
  return output.trim() === '' ? [] : JSON.parse(output);
}

export function runsOfDatabase(file: string): SyncResult<readonly SlotRuns[], WorkerReportError> {
  if (!existsSync(file)) return err(new WorkerReportError({ message: `no T3 data at ${file}` }));
  return airlockSync(() => slotRunsOfRows(queryRows(file)), failureOf);
}
