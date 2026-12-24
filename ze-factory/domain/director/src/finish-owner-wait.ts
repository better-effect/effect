import {
  FAILURE_CLASSES,
  LEASE_MS,
  ownerUnknownCause,
  ownerWaitClassOf,
  ownerWaits,
} from '@better-effect/zf-model';
import type { FailureClass, RunRecord } from '@better-effect/zf-model';
import type { EffectEnd } from '@better-effect/zf-effects';
import type { Held, Step } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

export interface OwnerUnknown {
  readonly cls: FailureClass;
  readonly retryAfterMs?: number;
}

export const SNAPSHOT_UNREADABLE = 'snapshot-unreadable';
const TRANSIENT_EXTRA_LEASES = 2;

const READ_WAIT_CLASSES: readonly FailureClass[] = Object.freeze([
  'outage',
  'rate-limited',
  'ambiguous-write',
  'unrecognized',
]);

export function ownerWait(a: ActInput, unknown: OwnerUnknown): Step | undefined {
  if (!ownerWaits(unknown.cls) || a.r.stopping === 'now') return undefined;
  const after = unknown.retryAfterMs;
  return {
    kind: 'out',
    value: {
      kind: 'wait',
      why: ownerUnknownCause(unknown.cls),
      ...(after === undefined ? {} : { until: a.d.clock.now() + after }),
    },
  };
}

export function ownerWaitOfCause(a: ActInput, cause: string): Step | undefined {
  const cls = ownerWaitClassOf(cause);
  return cls === undefined ? undefined : ownerWait(a, { cls });
}

export function readFailureOf(end: EffectEnd): FailureClass | undefined {
  if (!('cause' in end) || end.cause !== SNAPSHOT_UNREADABLE) return undefined;
  const text = end.detail ?? '';
  return FAILURE_CLASSES.find((cls) => text === cls || text.startsWith(`${cls}: `));
}

export function readWaitEnd(run: RunRecord): number {
  const since = Date.parse(run.lastActivityAt ?? run.phaseAt);
  return Number.isFinite(since) ? since + LEASE_MS : 0;
}

export function transientWaitEnd(run: RunRecord): number {
  return readWaitEnd(run) + TRANSIENT_EXTRA_LEASES * LEASE_MS;
}

export function readWait(a: ActInput, held: Held, end: EffectEnd): Step | undefined {
  const cls = readFailureOf(end);
  if (!('cause' in end) || cls === undefined || !READ_WAIT_CLASSES.includes(cls)) return undefined;
  if (a.r.stopping === 'now') return undefined;
  const waitEnd = ownerWaits(cls) ? transientWaitEnd(held.run) : readWaitEnd(held.run);
  if (a.d.clock.now() >= waitEnd) return undefined;
  const why = `${SNAPSHOT_UNREADABLE}: ${cls}`;
  a.d.log.event({
    slot: held.slot.slot,
    runId: held.run.runId,
    event: 'finish-read-failed',
    detail: {
      index: end.index,
      effectsDone: held.run.effectsDone,
      cause: why,
      reason: end.detail ?? cls,
    },
  });
  return { kind: 'out', value: { kind: 'wait', why } };
}
