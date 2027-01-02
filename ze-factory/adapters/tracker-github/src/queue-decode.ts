import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { GroupRun, QueueEvent, QueueState } from '@better-effect/zf-model';
import type { MergeGroupRun } from '@better-effect/zf-ports';
import { numberField, recordField, textField } from './row-fields.ts';
import type { Row } from './row-fields.ts';
import { decodeAll } from './tracker-decode.ts';

function toQueueEvent(row: unknown): QueueEvent | undefined {
  if (!isRecord(row)) return undefined;
  const at = textField(row, 'createdAt');
  if (at === undefined) return undefined;
  const before = recordField(row, 'beforeCommit');
  return {
    kind: row['__typename'] === 'RemovedFromMergeQueueEvent' ? 'removed' : 'added',
    at,
    reason: textField(row, 'reason') ?? null,
    beforeSha: before === undefined ? null : (textField(before, 'oid') ?? null),
  };
}

export function toGroupRun(row: unknown): GroupRun | undefined {
  if (!isRecord(row)) return undefined;
  const name = textField(row, 'name');
  const conclusion = textField(row, 'conclusion');
  if (name === undefined || conclusion === undefined) return undefined;
  return { name, conclusion, runId: numberField(row, 'runId') ?? null };
}

const BRANCH: Readonly<RegExp> = Object.freeze(/^gh-readonly-queue\/.+\/pr-(\d+)-([0-9a-f]{40})$/u);
const FAILED_ENDS: readonly string[] = Object.freeze(['failure', 'timed_out', 'startup_failure']);
const PASSED_ENDS: readonly string[] = Object.freeze(['success', 'neutral']);

function groupState(status: string, conclusion: string): MergeGroupRun['state'] {
  if (status !== 'completed') return 'running';
  if (PASSED_ENDS.includes(conclusion)) return 'passed';
  return FAILED_ENDS.includes(conclusion) ? 'failed' : 'cancelled';
}

export function isGroupBranch(row: unknown): boolean {
  if (!isRecord(row)) return true;
  const branch = textField(row, 'head_branch');
  return branch !== undefined && BRANCH.test(branch);
}

interface GroupRow {
  readonly id: number;
  readonly headSha: string;
  readonly status: string;
  readonly startedAt: string;
}

function groupRowOf(row: Row): GroupRow | undefined {
  const status = textField(row, 'status');
  const startedAt = textField(row, 'created_at');
  const id = numberField(row, 'id');
  const headSha = textField(row, 'head_sha');
  if (id === undefined || headSha === undefined) return undefined;
  if (status === undefined || startedAt === undefined) return undefined;
  return { id, headSha, status, startedAt };
}

export function toMergeGroupRun(row: unknown): MergeGroupRun | undefined {
  if (!isRecord(row)) return undefined;
  const found = BRANCH.exec(textField(row, 'head_branch') ?? '');
  const read = groupRowOf(row);
  if (found === null || read === undefined) return undefined;
  const state = groupState(read.status, textField(row, 'conclusion') ?? '');
  const endedAt = state === 'running' ? undefined : textField(row, 'updated_at');
  const [, pull = '', baseSha = ''] = found;
  return {
    id: read.id,
    pull: Number(pull),
    baseSha,
    headSha: read.headSha,
    state,
    startedAt: read.startedAt,
    ...(endedAt === undefined ? {} : { endedAt }),
  };
}

export function toQueueState(value: unknown): QueueState | undefined {
  if (!isRecord(value)) return undefined;
  const state = textField(value, 'state');
  const headSha = textField(value, 'headRefOid');
  if (state === undefined || headSha === undefined) return undefined;
  const entry = recordField(value, 'mergeQueueEntry');
  const timeline = recordField(value, 'timelineItems');
  const nodes = timeline === undefined ? [] : timeline['nodes'];
  const events = decodeAll(isArray(nodes) ? nodes : [], toQueueEvent);
  if (events === undefined) return undefined;
  return {
    state,
    headSha,
    entry: entry === undefined ? null : (textField(entry, 'state') ?? null),
    events,
  };
}
