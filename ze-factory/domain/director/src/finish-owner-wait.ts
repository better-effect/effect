import { ownerUnknownCause, ownerWaitClassOf, ownerWaits } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import type { Step } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

export interface OwnerUnknown {
  readonly cls: FailureClass;
  readonly retryAfterMs?: number;
}

const RATE_LIMITED: FailureClass = 'rate-limited';

export function limitWait(
  a: ActInput,
  end: { readonly cause: string; readonly retryAfterMs?: number | undefined },
): Step | undefined {
  if (end.cause !== RATE_LIMITED || a.r.stopping === 'now') return undefined;
  return waitStep(a, RATE_LIMITED, end.retryAfterMs);
}

export function ownerWait(a: ActInput, unknown: OwnerUnknown): Step | undefined {
  if (!ownerWaits(unknown.cls) || a.r.stopping === 'now') return undefined;
  return waitStep(a, ownerUnknownCause(unknown.cls), unknown.retryAfterMs);
}

function waitStep(a: ActInput, why: string, after: number | undefined): Step {
  return {
    kind: 'out',
    value: {
      kind: 'wait',
      why,
      ...(after === undefined ? {} : { until: a.d.clock.now() + after }),
    },
  };
}

export function ownerWaitOfCause(a: ActInput, cause: string): Step | undefined {
  const cls = ownerWaitClassOf(cause);
  return cls === undefined ? undefined : ownerWait(a, { cls });
}
