import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RunRecord, StateError } from '@better-effect/zf-model';
import { isChangeHandoff } from '@better-effect/zf-work-order';
import { heldOf, patchRun } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import { stop } from './proposal-common.ts';

export function settledBaseOf(run: Pick<RunRecord, 'proposal'>): string | undefined {
  return run.proposal?.verified === true ? run.proposal.base : undefined;
}

export function settledHandoff(a: ActInput): ActInput {
  const run = heldOf(a.d, a.r.slot)?.run;
  const { change, ...rest } = a.result;
  const base = run === undefined ? undefined : settledBaseOf(run);
  return isChangeHandoff(a.result) && change?.base === base ? { ...a, result: rest } : a;
}

export function handoffVerified(
  a: ActInput,
  held: Held,
  gated: string,
): Op<Step | undefined, StateError> {
  return op<{ errors: StateError }>('change-handoff-verified')(async (ctx) => {
    const receipt = held.run.proposal;
    if (receipt?.head !== gated) return stop('worktree-changed-outside-director');
    await ctx.use(
      patchRun(a.d, held.slot.slot, (run) => ({
        ...run,
        proposal: { ...receipt, verified: true },
      })),
    );
    a.d.log.event({
      slot: held.slot.slot,
      runId: held.run.runId,
      event: 'change-handoff',
      detail: { head: gated },
    });
    return undefined;
  });
}
