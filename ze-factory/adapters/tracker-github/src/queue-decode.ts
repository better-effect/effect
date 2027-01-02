import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { GroupRun, QueueEvent, QueueState } from '@better-effect/zf-model';
import { numberField, recordField, textField } from './row-fields.ts';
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
