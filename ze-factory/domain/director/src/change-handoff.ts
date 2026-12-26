import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RunRecord, StateError } from '@better-effect/zf-model';
import { changeDigest, isSettledHandoff } from '@better-effect/zf-work-order';
import type { SettledChange } from '@better-effect/zf-work-order';
import { heldOf, patchRun } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import { stop } from './proposal-common.ts';

export function settledBaseOf(run: Pick<RunRecord, 'proposal'>): string | undefined {
  return run.proposal?.verified === true ? run.proposal.base : undefined;
}

export function settledOf(run: Pick<RunRecord, 'proposal'>): SettledChange {
  const { proposal } = run;
  const settledBase = settledBaseOf(run);
  if (proposal === undefined || settledBase === undefined) return {};
  if (settledBase !== proposal.head) return { settledBase };
  const { handoff } = proposal;
  return handoff === undefined ? {} : { settledBase, settledDigest: handoff };
}

export function settledHandoff(a: ActInput): ActInput {
  const run = heldOf(a.d, a.r.slot)?.run;
  const { change, ...rest } = a.result;
  if (run === undefined || change === undefined) return a;
  return isSettledHandoff(a.result, settledOf(run)) ? { ...a, result: rest } : a;
}

export function handoffVerified(
  a: ActInput,
  held: Held,
  gated: string,
): Op<Step | undefined, StateError> {
  return op<{ errors: StateError }>('change-handoff-verified')(async (ctx) => {
    const receipt = held.run.proposal;
    if (receipt?.head !== gated) return stop('worktree-changed-outside-director');
    const { change } = a.result;
    const handoff = change === undefined ? {} : { handoff: changeDigest(change) };
    await ctx.use(
      patchRun(a.d, held.slot.slot, (run) => ({
        ...run,
        proposal: { ...receipt, verified: true, ...handoff },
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
