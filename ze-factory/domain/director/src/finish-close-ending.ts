import { isArray, isBoolean, isRecord, isString } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { OffPath, ReleaseReason, RunRecord } from '@better-effect/zf-model';
import { endingOf } from './finish-common.ts';
import type { Ending } from './finish-types.ts';

export const ENDING_FILE = 'ending.json';
const ENDING_VERSION = 1;
const TEXT_MAX = 500;
const LIST_MAX = 200;
const RELEASE_REASONS: readonly string[] = Object.freeze([
  'done',
  'handoff',
  'waiting',
  'blocked',
  'stopped',
]);
const OFF_PATH_KINDS: readonly string[] = Object.freeze(['guess', 'search', 'stop']);

function cut(text: string | undefined): string | undefined {
  return text?.slice(0, TEXT_MAX);
}

export function endingText(runID: string, ending: Ending, at?: string): string {
  return JSON.stringify({
    version: ENDING_VERSION,
    runId: runID,
    at,
    ending: {
      ...ending,
      reason: cut(ending.reason),
      cause: cut(ending.cause),
      summary: cut(ending.summary),
      stop: cut(ending.stop),
    },
  });
}

export function endingTimeOf(text: string | undefined, runID: string): number | undefined {
  const parsed = parseJson(text ?? '');
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { at, runId: owner } = parsed.value;
  const time = isString(at) && owner === runID ? Date.parse(at) : Number.NaN;
  return Number.isNaN(time) ? undefined : time;
}

function textOf(row: UnknownRecord, key: string): string | undefined {
  const value = row[key];
  return isString(value) ? value : undefined;
}

function flagOf(row: UnknownRecord, key: string): boolean {
  const value = row[key];
  return isBoolean(value) && value;
}

function listOf(row: UnknownRecord, key: string): readonly string[] {
  const value = row[key];
  return isArray(value) ? value.filter(isString).slice(0, LIST_MAX) : [];
}

function offKindOf(kind: string): OffPath['kind'] {
  return kind === 'search' || kind === 'stop' ? kind : 'guess';
}

function offPathOf(row: UnknownRecord): readonly OffPath[] {
  const value = row['offPath'];
  if (!isArray(value)) return [];
  return value.slice(0, LIST_MAX).flatMap((entry): readonly OffPath[] => {
    if (!isRecord(entry)) return [];
    const { kind, file, missing } = entry;
    return isString(kind) && OFF_PATH_KINDS.includes(kind) && isString(file) && isString(missing)
      ? [{ kind: offKindOf(kind), file, missing }]
      : [];
  });
}

function reasonOf(row: UnknownRecord): ReleaseReason | undefined {
  const value = textOf(row, 'releaseReason');
  if (value === undefined || !RELEASE_REASONS.includes(value)) return undefined;
  return value === 'done' || value === 'handoff' || value === 'waiting' || value === 'blocked'
    ? value
    : 'stopped';
}

export function storedEndingOf(
  text: string | undefined,
  run: Pick<RunRecord, 'runId' | 'outcome'>,
): Ending | undefined {
  if (text === undefined) return undefined;
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const file = parsed.value;
  const row = file['ending'];
  if (file['version'] !== ENDING_VERSION || file['runId'] !== run.runId || !isRecord(row)) {
    return undefined;
  }
  if (run.outcome === null || row['outcome'] !== run.outcome) return undefined;
  return endingOf({
    outcome: run.outcome,
    releaseReason: reasonOf(row),
    cause: textOf(row, 'cause'),
    routeLine: textOf(row, 'routeLine'),
    made: flagOf(row, 'made'),
    noWrite: flagOf(row, 'noWrite'),
    kept: flagOf(row, 'kept'),
    moved: flagOf(row, 'moved'),
    toPlan: flagOf(row, 'toPlan'),
    modelCause: flagOf(row, 'modelCause'),
    retry: textOf(row, 'retry'),
    stop: textOf(row, 'stop'),
    reason: textOf(row, 'reason'),
    extra: listOf(row, 'extra'),
    keepWorktree: flagOf(row, 'keepWorktree'),
    read: listOf(row, 'read'),
    offPath: offPathOf(row),
    summary: textOf(row, 'summary'),
  });
}
