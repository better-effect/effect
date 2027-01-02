import { op } from '@better-effect/kernel';
import { continueOutcome } from '@better-effect/zf-claims';
import type { FinishDeps } from './finish-types.ts';
import type { WiringContext } from './loop-context.ts';
import type { RunRecord, SlotRecord, WorkState, StateError } from '@better-effect/zf-model';
import type { ContinueResult } from '@better-effect/zf-claims';
import { claimPortsOf } from './wiring-deps.ts';
import { runRecordOf } from './wiring-place.ts';

interface Continuable {
  readonly record: SlotRecord;
  readonly run: RunRecord;
  readonly state: WorkState;
}

function continuable(c: WiringContext, slot: string): Continuable | undefined {
  const found = runRecordOf(c, slot);
  if (found === undefined || found.run.state === 'job') return undefined;
  return { record: found.record, run: found.run, state: found.run.state };
}

export function continueOf(c: WiringContext): FinishDeps['continuePaused'] {
  return (slot) =>
    op<{ errors: StateError }>('wiring-continue-paused')(async (ctx): Promise<ContinueResult> => {
      const found = continuable(c, slot);
      if (found === undefined) {
        return { kind: 'refused', why: 'no run', held: 'paused-run', side: 'director' };
      }
      return ctx.use(continueOutcome(claimPortsOf(c), { ...found, policy: c.plan.vendorPolicy }));
    });
}
