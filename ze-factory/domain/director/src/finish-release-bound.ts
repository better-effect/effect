import { heldOf } from './finish-common.ts';
import type { CloseInput, FinishResult } from './finish-types.ts';

export function unknownBound(c: CloseInput): FinishResult | undefined {
  const { d, ending } = c;
  if (!ending.noWrite) return undefined;
  const held = heldOf(d, c.slot);
  if (held === undefined) return undefined;
  const lease = held.run.leaseUntil;
  if (c.r.stopping === 'none' && Date.parse(lease) > d.clock.now()) {
    return { kind: 'wait', why: `the owner is unknown until the lease ${lease}` };
  }
  d.log.event({
    slot: c.slot,
    runId: held.run.runId,
    event: 'release-unknown-bound',
    detail: { leaseUntil: lease },
  });
  return undefined;
}
