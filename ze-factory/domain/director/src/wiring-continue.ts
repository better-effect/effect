import { op } from '@better-effect/kernel';
import { continueOutcome } from '@better-effect/zf-claims';
import type { FinishDeps } from './finish-types.ts';
import type { WiringContext } from './loop-context.ts';
import type { RunRecord, SlotRecord, WorkState, StateError } from '@better-effect/zf-model';
import type { ContinueResult } from '@better-effect/zf-claims';
import { slotOf } from '@better-effect/zf-state';
import { claimPortsOf } from './wiring-deps.ts';

interface Continuable {
  readonly record: SlotRecord;
  readonly run: RunRecord;
  readonly state: WorkState;
}

function continuable(c: WiringContext, slot: string): Continuable | undefined {
  const record = slotOf(c.cell.get(), slot);
  const run = record?.run;
  if (record === undefined || run === null || run === undefined || run.state === 'job') {
    return undefined;
  }
  return { record, run, state: run.state };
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
