import { op } from '@better-effect/kernel';
import { continueRun, refusal } from '@better-effect/zf-claims/internal/continue-run.ts';
import type { FinishDeps } from './finish-types.ts';
import type { WiringContext } from './loop-context.ts';
import type { RunRecord, SlotRecord, WorkState } from '@better-effect/zf-model/internal/model.ts';
import type { Claimed } from '@better-effect/zf-claims/internal/claim-types.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { claimPortsOf, recordOf } from './wiring-deps.ts';

interface Continuable {
  readonly record: SlotRecord;
  readonly run: RunRecord;
  readonly state: WorkState;
}

function continuable(c: WiringContext, slot: string): Continuable | undefined {
  const record = recordOf(c, slot);
  const run = record?.run;
  if (record === undefined || run === null || run === undefined || run.state === 'job') {
    return undefined;
  }
  return { record, run, state: run.state };
}

export function continueOf(c: WiringContext): FinishDeps['continuePaused'] {
  return (slot) =>
    op<{ errors: StateError }>('wiring-continue-paused')(async (ctx): Promise<Claimed> => {
      const found = continuable(c, slot);
      if (found === undefined) return ctx.fail(refusal(slot, 'no run'));
      return ctx.use(continueRun(claimPortsOf(c), { ...found, policy: c.plan.vendorPolicy }));
    });
}
