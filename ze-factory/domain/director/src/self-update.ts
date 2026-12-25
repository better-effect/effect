import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { holdPolicyOf, startedHold } from '@better-effect/zf-model';
import type { DirectorState, StartPlan, StateError } from '@better-effect/zf-model';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import type { BaseStand } from '@better-effect/zf-worktrees';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { dropReload, noteReload, reloadTakes } from './reload-rules.ts';
import type { StopSignal } from './steps.ts';
import { wakeTick } from './stop-seams.ts';

const SELF_KEY = 'self-update';
const SELF_HOLD = Object.freeze({ scope: 'runner', cause: 'self-update' } as const);
const PATHS_SHOWN = 5;
const MINUTE_MS = 60_000;
const WHY = 'a newer agent-director or newer process files on main';

const SAID = Object.freeze({
  drain: Object.freeze({
    kind: 'self-update-drain',
    does: 'The runner drains and starts again.',
  }),
  resume: Object.freeze({
    kind: 'self-update-resume',
    does: 'The runner starts again and keeps its runs.',
  }),
});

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
  const kind = plan.config.base.selfUpdateStop;
  return { kind, by: undefined, reason: 'self-update', why: WHY };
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
    const { kind, does } = SAID[context.plan.config.base.selfUpdateStop];
    context.deps.log.event({ event: kind, detail: { paths } });
    context.deps.log.say(
      `contribute: the main branch holds a newer agent-director or newer process files (${paths.join(', ')}). ${does}`,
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

function noteRefused(
  context: LoopContext,
  memory: LoopMemory,
  sha: string | undefined,
  problems: readonly string[],
): void {
  const key = sha ?? '';
  if (memory.selfUpdate.refused === key) return;
  memory.selfUpdate.refused = key;
  context.deps.log.event({
    event: 'self-update-refused',
    detail: { sha: sha ?? null, problems: problems.slice(0, PATHS_SHOWN) },
  });
  context.deps.log.warn(
    `contribute: the newer agent-director on main does not start, so this runner goes on with the old code: ${problems.join('; ')}`,
  );
}

function checkedHold(
  context: LoopContext,
  memory: LoopMemory,
  stand: BaseStand,
): Op<void, StateError> {
  return op<{ errors: StateError }>('self-update-checked')(async (task) => {
    const { sha, problems } = await task.use(context.steps.checkNewCode());
    memory.selfUpdate.dueAt = context.deps.clock.now() + waitMsOf(context);
    if (sha === undefined || problems.length > 0) {
      noteRefused(context, memory, sha, problems);
      return;
    }
    if (memory.signal.kind !== 'none') return;
    memory.selfUpdate.moveTo = sha;
    await task.use(startHold(context, memory, stand));
    wakeTick(memory);
  });
}

function waitMsOf(context: LoopContext): number {
  return context.plan.config.base.selfUpdateWaitMinutes * MINUTE_MS;
}

export function selfUpdateCheckDue(memory: LoopMemory, checkedAt: number, now: number): boolean {
  const { dueAt } = memory.selfUpdate;
  return dueAt !== undefined && now >= dueAt && checkedAt < dueAt;
}

function noteWait(context: LoopContext, stand: BaseStand): void {
  context.deps.log.event({
    event: 'self-update-waits',
    detail: {
      minutes: context.plan.config.base.selfUpdateWaitMinutes,
      paths: (stand.changed ?? []).slice(0, PATHS_SHOWN),
    },
  });
}

function noteForResume(context: LoopContext, memory: LoopMemory, stand: BaseStand): void {
  const { selfUpdate } = memory;
  if (!stand.newerSelf && stand.pendingSelf !== true) {
    selfUpdate.dueAt = undefined;
    return;
  }
  const now = context.deps.clock.now();
  if (selfUpdate.dueAt === undefined) {
    selfUpdate.dueAt = now + waitMsOf(context);
    noteWait(context, stand);
  }
  if (now < selfUpdate.dueAt || !wanted(context, memory, stand)) return;
  if (memory.signal.kind === 'none') {
    memory.start(SELF_KEY, checkedHold(context, memory, stand));
  }
}

export function noteSelfUpdate(context: LoopContext, memory: LoopMemory, stand: BaseStand): void {
  if (!followsBase(context.plan)) return;
  const newer = reloadTakes(context, memory, stand);
  if (newer !== undefined) {
    if (stand.dirty.length === 0) noteReload(context, memory, newer);
    return;
  }
  dropReload(memory);
  if (context.plan.config.base.selfUpdateStop === 'resume') noteForResume(context, memory, stand);
  else if (wanted(context, memory, stand)) launch(context, memory, stand);
}
