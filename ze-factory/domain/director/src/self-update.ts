import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_MAX_WAIT_MINUTES, holdPolicyOf, startedHold } from '@better-effect/zf-model';
import type {
  BaseFollowConfig,
  DirectorState,
  StartPlan,
  StateError,
} from '@better-effect/zf-model';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import type { BaseStand } from '@better-effect/zf-worktrees';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { dropReload, noteReload, reloadTakes } from './reload-rules.ts';
import type { StopSignal } from './steps.ts';
import { wakeTick } from './stop-seams.ts';
import { ignoredChange, watchedPaths } from './watched-paths.ts';

const SELF_KEY = 'self-update';
const SELF_HOLD = Object.freeze({ scope: 'runner', cause: 'self-update' } as const);
const PATHS_SHOWN = 5;
const MINUTE_MS = 60_000;
export const QUIET_LOOK_MS = 120_000;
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

function quietMsOf(base: BaseFollowConfig): number {
  return (base.selfUpdateQuietMinutes ?? 0) * MINUTE_MS;
}

function maxMsOf(base: BaseFollowConfig): number {
  return (base.selfUpdateMaxWaitMinutes ?? DEFAULT_MAX_WAIT_MINUTES) * MINUTE_MS;
}

export function selfUpdateCheckDue(memory: LoopMemory, checkedAt: number, now: number): boolean {
  const { dueAt } = memory.selfUpdate;
  return dueAt !== undefined && now >= dueAt && checkedAt < dueAt;
}

export function quietLookDue(
  context: LoopContext,
  memory: LoopMemory,
  checkedAt: number,
  now: number,
): boolean {
  if (memory.selfUpdate.dueAt === undefined) return false;
  return quietMsOf(context.plan.config.base) > 0 && now - checkedAt >= QUIET_LOOK_MS;
}

function changedAgain(context: LoopContext, from: string, to: string): Op<boolean> {
  return op('self-update-changed-again')(async (task) => {
    const { config } = context.plan;
    const found = await task.use(settle(context.git.changedFiles(from, to, watchedPaths(config))));
    return found.kind === 'ok' && found.value.some((path) => !ignoredChange(config, path));
  });
}

export function noteQuiet(context: LoopContext, memory: LoopMemory, stand: BaseStand): Op<void> {
  return op('self-update-quiet')(async (task) => {
    const { selfUpdate } = memory;
    const { base } = context.plan.config;
    const quietMs = quietMsOf(base);
    const from = selfUpdate.lookedAt;
    const to = stand.newer?.sha;
    selfUpdate.lookedAt = to;
    if (quietMs === 0 || selfUpdate.dueAt === undefined || selfUpdate.firstAt === undefined) return;
    if (from === undefined || to === undefined || from === to) return;
    if (!(await task.use(changedAgain(context, from, to)))) return;
    const now = context.deps.clock.now();
    const dueAt = Math.min(now + quietMs, selfUpdate.firstAt + maxMsOf(base));
    if (dueAt <= selfUpdate.dueAt) return;
    context.deps.log.event({
      event: 'self-update-waits-on',
      detail: { minutes: Math.round((dueAt - now) / MINUTE_MS), sha: to },
    });
    selfUpdate.dueAt = dueAt;
  });
}

function firstWaitMsOf(context: LoopContext): number {
  const { base } = context.plan.config;
  return Math.max(waitMsOf(context), Math.min(quietMsOf(base), maxMsOf(base)));
}

function noteWait(context: LoopContext, stand: BaseStand): void {
  context.deps.log.event({
    event: 'self-update-waits',
    detail: {
      minutes: firstWaitMsOf(context) / MINUTE_MS,
      paths: (stand.changed ?? []).slice(0, PATHS_SHOWN),
    },
  });
}

function noteForResume(context: LoopContext, memory: LoopMemory, stand: BaseStand): void {
  const { selfUpdate } = memory;
  if (!stand.newerSelf && stand.pendingSelf !== true) {
    selfUpdate.dueAt = undefined;
    selfUpdate.firstAt = undefined;
    return;
  }
  const now = context.deps.clock.now();
  if (selfUpdate.dueAt === undefined) {
    selfUpdate.firstAt = now;
    selfUpdate.dueAt = now + firstWaitMsOf(context);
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
