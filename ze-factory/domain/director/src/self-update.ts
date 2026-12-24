import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { holdPolicyOf, startedHold } from '@better-effect/zf-model';
import type { DirectorState, StartPlan, StateError } from '@better-effect/zf-model';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import type { BaseStand } from '@better-effect/zf-worktrees';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import type { StopSignal } from './steps.ts';

const SELF_KEY = 'self-update';
const SELF_HOLD = Object.freeze({ scope: 'runner', cause: 'self-update' } as const);
const PATHS_SHOWN = 5;
export const SELF_UPDATE_STOP = 'drain' satisfies StopSignal['kind'];
const WHY = 'a newer agent-director or newer process files on main';

export function followsBase(plan: StartPlan): boolean {
  return plan.config.base.follow && plan.flags.pinnedBase !== true;
}

export function selfUpdateHeld(state: DirectorState): boolean {
  return holdsOf(state).some(
    (record) => record.scope === SELF_HOLD.scope && record.cause === SELF_HOLD.cause,
  );
}

export function selfUpdateSignal(plan: StartPlan, state: DirectorState): StopSignal | undefined {
  if (!followsBase(plan) || !selfUpdateHeld(state)) return undefined;
  return { kind: SELF_UPDATE_STOP, by: undefined, reason: 'self-update', why: WHY };
}

function startHold(
  context: LoopContext,
  memory: LoopMemory,
  stand: BaseStand,
): Op<void, StateError> {
  return op<{ errors: StateError }>('self-update-hold')(async (task) => {
    const paths = (stand.changed ?? []).slice(0, PATHS_SHOWN);
    const policy = holdPolicyOf(context.plan.config.breakers, 'runner', 'self-update');
    const now = context.deps.clock.now();
    await task.use(
      updateHolds(context.cell, (holds) =>
        startedHold(holds, { ...SELF_HOLD, evidence: paths.join(', '), now, policy }),
      ),
    );
    if (memory.selfUpdateSaid) return;
    memory.selfUpdateSaid = true;
    context.deps.log.event({ event: 'self-update-drain', detail: { paths } });
    context.deps.log.say(
      `contribute: the main branch holds a newer agent-director or newer process files (${paths.join(', ')}). The runner drains and starts again.`,
    );
  });
}

function wanted(context: LoopContext, memory: LoopMemory, stand: BaseStand): boolean {
  if (!followsBase(context.plan) || memory.tasks.has(SELF_KEY)) return false;
  if (stand.dirty.length > 0) return false;
  return (stand.newerSelf || stand.pendingSelf === true) && !selfUpdateHeld(context.cell.get());
}

function launch(context: LoopContext, memory: LoopMemory, stand: BaseStand): void {
  memory.start(SELF_KEY, startHold(context, memory, stand));
}

export function noteSelfUpdate(context: LoopContext, memory: LoopMemory, stand: BaseStand): void {
  if (wanted(context, memory, stand)) launch(context, memory, stand);
}
