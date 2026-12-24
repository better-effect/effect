import { homedir } from 'node:os';
import { join } from 'node:path';
import { settleSync } from '@better-effect/kernel';
import {
  isArray,
  isBoolean,
  isNonNegativeSafeInteger,
  isRecord,
  isString,
} from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import type { DirectorFiles } from './airlocks/director-state.ts';
import type { DirectorFacts, RecordedRun } from './model.ts';

export const DIRECTOR_HOME_VARIABLE = 'AGENT_DIRECTOR_HOME';
export const DIRECTOR_HOME_FOLDER: readonly string[] = Object.freeze([
  '.better-effect',
  'agent-director',
]);
export const STATE_VERSIONS: readonly number[] = Object.freeze([2, 3]);
export const LIVE_SESSION_STATES: readonly string[] = Object.freeze(['ready', 'cleared', 'used']);

export function directorHome(env: Readonly<Record<string, string | undefined>>): string {
  const named = env[DIRECTOR_HOME_VARIABLE];
  return named !== undefined && named !== '' ? named : join(homedir(), ...DIRECTOR_HOME_FOLDER);
}

function profileHomeIn(directorFolder: string, harness: string): string {
  return join(directorFolder, 'profiles', harness);
}

export function harnessHomesIn(
  entries: readonly Pick<HarnessTelemetry, 'harness' | 'homeVariable'>[],
  env: Readonly<Record<string, string | undefined>>,
  harness: string,
): readonly string[] {
  const variable = entries.find((entry) => entry.harness === harness)?.homeVariable;
  const named = variable === undefined ? '' : (env[variable] ?? '').trim();
  const profile = profileHomeIn(directorHome(env), harness);
  return named === '' ? [profile] : [profile, named];
}

function textOf(record: UnknownRecord, key: string): string | undefined {
  const value = record[key];
  return isString(value) ? value : undefined;
}

function recordOf(record: UnknownRecord, key: string): UnknownRecord | undefined {
  const value = record[key];
  return isRecord(value) ? value : undefined;
}

interface RunFields {
  readonly issue: number;
  readonly state: string;
  readonly runId: string;
  readonly pull: number | undefined;
}

function pullOf(value: unknown): number | undefined | null {
  if (value === null || value === undefined) return undefined;
  return isNonNegativeSafeInteger(value) ? value : null;
}

function fieldsOf(run: UnknownRecord): RunFields | undefined {
  const { issue } = run;
  const state = textOf(run, 'state');
  const runID = textOf(run, 'runId');
  const pull = pullOf(run['pull']);
  if (!isNonNegativeSafeInteger(issue) || state === undefined || runID === undefined) {
    return undefined;
  }
  return pull === null ? undefined : { issue, state, runId: runID, pull };
}

function liveOf(slot: UnknownRecord, alive: boolean): boolean {
  const session = textOf(recordOf(slot, 'session') ?? {}, 'state') ?? '';
  return alive && slot['terminal'] !== null && LIVE_SESSION_STATES.includes(session);
}

function recordedOf(slot: UnknownRecord, alive: boolean): RecordedRun | undefined {
  const run = recordOf(slot, 'run');
  const fields = run === undefined ? undefined : fieldsOf(run);
  const agentID = textOf(slot, 'agentId');
  const phase = textOf(slot, 'phase');
  const worktree = run === undefined ? undefined : recordOf(run, 'worktree');
  const detached = worktree === undefined ? false : worktree['detached'];
  if (fields === undefined || agentID === undefined || phase === undefined) return undefined;
  if (!isBoolean(detached)) return undefined;
  return {
    ...fields,
    agentId: agentID,
    branch: worktree === undefined ? undefined : textOf(worktree, 'branch'),
    detached,
    worktree: worktree === undefined ? undefined : textOf(worktree, 'path'),
    phase,
    live: liveOf(slot, alive),
  };
}

export function directorFactsOf(files: DirectorFiles): DirectorFacts | undefined {
  if (files.state === undefined) return undefined;
  const text = files.state;
  const parsed = settleSync((): unknown => JSON.parse(text));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { version, slots } = parsed.value;
  if (typeof version !== 'number' || !STATE_VERSIONS.includes(version) || !isArray(slots))
    return undefined;
  const listed = slots.filter((slot): slot is UnknownRecord => isRecord(slot));
  return {
    alive: files.lockAlive,
    slots: listed.length,
    runs: listed.flatMap((slot) => {
      const recorded = recordedOf(slot, files.lockAlive);
      return recorded === undefined ? [] : [recorded];
    }),
  };
}

export function recordedRunOf(
  director: DirectorFacts | undefined,
  worker: string | undefined,
): RecordedRun | undefined {
  if (worker === undefined) return undefined;
  return director?.runs.find((run) => run.agentId === worker);
}

export function unattendedRuns(
  director: DirectorFacts | undefined,
  workers: ReadonlySet<string>,
): readonly RecordedRun[] {
  return (director?.runs ?? []).filter((run) => !workers.has(run.agentId));
}

export function recordedIssues(director: DirectorFacts | undefined): readonly number[] {
  return (director?.runs ?? []).map((run) => run.issue);
}
