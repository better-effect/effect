import { ownerUnknownCause, ownerWaitClassOf, ownerWaits } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import type { Step } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

export interface OwnerUnknown {
  readonly cls: FailureClass;
  readonly retryAfterMs?: number;
}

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
