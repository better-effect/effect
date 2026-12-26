import { orderChanged } from './order-seal.ts';
import { endingOf } from './finish-common.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CAP_DRAIN_CAUSE, STOP_CAUSE, timedBy } from '@better-effect/zf-model';
import type { StateError, WorkOrder } from '@better-effect/zf-model';
import { withEarlyEnd } from './finish-end-session.ts';
import { act } from './finish-act.ts';
import { close } from './finish-close.ts';
import { closeRound, heldOf } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import { parkedEnding, withSteadyGit } from './finish-infra.ts';
import { enterPool, finishingFrom } from './finish-pool.ts';
import { madeOrderOf, madeRequest } from './finish-made.ts';
import { intakeOf, orderOf } from './finish-intake.ts';
import type { Ending, FinishDeps, FinishRequest, FinishResult } from './finish-types.ts';
import { pushWork } from './wip-push.ts';
import { patchSlot } from '@better-effect/zf-state';

export { afterRun, RELEASE_OF, WORKTREE_OF } from './finish-state.ts';
export { releaseClaim, selfCheck } from './finish-release.ts';
export { removeWorktree } from './finish-worktree.ts';
export { traceBody } from './finish-trace.ts';
export type {
  Ending,
  FinishDeps,
  FinishRequest,
  FinishResult,
  MadeResult,
  Stopping,
} from './finish-types.ts';

function trueStopOf(d: FinishDeps, ending: Ending): Ending {
  if (ending.outcome !== 'stopped') return ending;
  if (d.capCut()) return { ...ending, cause: CAP_DRAIN_CAUSE };
  const unsaid = ending.cause === undefined || ending.cause === STOP_CAUSE;
  return unsaid && d.stopping() ? { ...ending, cause: d.stopCause?.() ?? ending.cause } : ending;
}

function settledEnding(d: FinishDeps, ending: Ending): Ending {
  return parkedEnding(d, trueStopOf(d, ending));
}

function resultOfChanged(r: FinishRequest, held: Held, stored: WorkOrder | undefined): boolean {
  return r.from === 'result' && orderChanged(held.run, stored);
}

function closeChanged(d: FinishDeps, r: FinishRequest): Op<FinishResult, StateError> {
  return close({
    d,
    r,
    slot: r.slot,
    ending: endingOf({
      outcome: 'failed',
      releaseReason: 'stopped',
      cause: 'work-order-changed',
      keepWorktree: true,
    }),
  });
}

function assigned(d: FinishDeps, held: Held, r: FinishRequest): WorkOrder | undefined {
  return r.from === 'made' && r.made !== undefined ? madeOrderOf(d, held, r.made) : undefined;
}

function turnKept(d: FinishDeps, slot: string, held: Held): Op<void, StateError> {
  return op<{ errors: StateError }>('finish-turn-kept')(async (ctx) => {
    await ctx.use(patchSlot(d.state, slot, finishingFrom));
    d.wip?.spent.delete(held.run.runId);
    await ctx.use(timedBy(d.meterOf?.(slot), 'finish:wip', pushWork(d, slot, held.run)));
  });
}

function inner(d: FinishDeps, first: FinishRequest): Op<FinishResult, StateError> {
  return op<{ errors: StateError }>('finish-run-inner')(async (ctx) => {
    const held = heldOf(d, first.slot);
    if (held === undefined) return { kind: 'no-run' };
    await ctx.use(turnKept(d, first.slot, held));
    const stored = await ctx.use(orderOf(d, held.run.runDir));
    if (resultOfChanged(first, held, stored)) return ctx.use(closeChanged(d, first));
    const r = await ctx.use(madeRequest(d, first, held, stored !== undefined));
    const order = stored ?? assigned(d, held, r);
    const intake = await ctx.use(
      timedBy(d.meterOf?.(r.slot), 'finish:intake', intakeOf(d, r, held, order)),
    );
    if (intake.kind === 'out') return intake.value;
    if (intake.kind === 'ending')
      return ctx.use(close({ d, r, slot: r.slot, ending: settledEnding(d, intake.ending) }));
    if (order === undefined) return { kind: 'no-run' };
    await ctx.use(closeRound(d, r.slot));
    await ctx.use(enterPool(d, r.slot, intake.result));
    const step = await ctx.use(act({ d, r, order, result: intake.result }));
    if (step.kind === 'out') return step.value;
    if (step.kind === 'ending') {
      return ctx.use(
        close({ d, r, slot: r.slot, ending: settledEnding(d, step.ending), result: intake.result }),
      );
    }
    return { kind: 'no-run' };
  });
}

export function finishRun(d: FinishDeps, r: FinishRequest): Op<FinishResult, StateError> {
  return op<{ errors: StateError }>('finish-run')(async (ctx) => {
    if (d.running.has(r.slot)) return { kind: 'busy' };
    if (heldOf(d, r.slot) === undefined) return { kind: 'no-run' };
    d.running.add(r.slot);
    try {
      return await ctx.use(
        withEarlyEnd(withSteadyGit(d, r.slot), r.slot, (deps) => inner(deps, r)),
      );
    } finally {
      d.running.delete(r.slot);
    }
  });
}
