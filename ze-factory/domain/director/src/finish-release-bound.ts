import { heldOf } from './finish-common.ts';
import type { CloseInput, FinishResult } from './finish-types.ts';

export function unknownBound(c: CloseInput): FinishResult | undefined {
  const { d, ending } = c;
  if (!ending.noWrite) return undefined;
  const held = heldOf(d, c.slot);
  if (held === undefined) return undefined;
  const { run } = held;
  const lease = d.releaseBy.get(run.runId) ?? run.leaseUntil;
  if (c.r.stopping === 'none' && Date.parse(lease) > d.clock.now()) {
    d.releaseBy.set(run.runId, lease);
    return { kind: 'wait', why: `the owner is unknown until the lease ${lease}` };
  }
  d.releaseBy.delete(run.runId);
  d.log.event({
    slot: c.slot,
    runId: run.runId,
    event: 'release-unknown-bound',
    detail: { leaseUntil: lease },
  });
  return undefined;
}
