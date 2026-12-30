import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { holdLifted, holdPolicyOf, startedHold } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import type { BaseStand } from '@better-effect/zf-worktrees';
import { pageReadersOf, readersOf } from './base-follow.ts';
import { standOnce } from './loop-base.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import {
  followsBase,
  noteQuiet,
  noteSelfUpdate,
  quietLookDue,
  selfUpdateCheckDue,
} from './self-update.ts';

export const BASE_CHECK_MS = 600_000;
const HOUR_MS = 3_600_000;
const BASE_KEY = 'base-follow';
const BASE_HOLD = Object.freeze({ scope: 'runner', cause: 'base-move' } as const);

function baseHeld(context: LoopContext): boolean {
  return holdsOf(context.cell.get()).some(
    (record) => record.scope === BASE_HOLD.scope && record.cause === BASE_HOLD.cause,
  );
}

function checkDue(context: LoopContext, memory: LoopMemory, now: number): boolean {
  if (memory.baseCheckAt === undefined || now - memory.baseCheckAt >= BASE_CHECK_MS) return true;
  if (selfUpdateCheckDue(memory, memory.baseCheckAt, now)) return true;
  if (quietLookDue(context, memory, memory.baseCheckAt, now)) return true;
  const state = context.cell.get();
  return baseHeld(context) && readersOf(state) === 0 && pageReadersOf(state) === 0;
}

function lagHold(
  context: LoopContext,
  since: number,
  now: number,
  stand: BaseStand,
): Op<void, StateError> {
  return op<{ errors: StateError }>('base-lag-hold')(async (task) => {
    const hours = Math.floor((now - since) / HOUR_MS);
    const evidence = `the main clone is ${String(hours)} hours behind ${context.plan.flags.baseRef} at ${stand.mainSha}`;
    const policy = holdPolicyOf(context.plan.config.breakers, 'runner', 'base-move');
    await task.use(
      updateHolds(context.cell, (holds) =>
        startedHold(holds, { ...BASE_HOLD, evidence, now, policy }),
      ),
    );
    context.deps.log.event({ event: 'hold-started', detail: { cause: 'base-move', hours } });
    context.deps.log.warn(
      `contribute: the main clone is ${String(hours)} hours behind ${context.plan.flags.baseRef}; the claims wait until it can move`,
    );
  });
}

function lagLifted(context: LoopContext): Op<void, StateError> {
  return op<{ errors: StateError }>('base-lag-lifted')(async (task) => {
    await task.use(updateHolds(context.cell, (holds) => holdLifted(holds, BASE_HOLD)));
    context.deps.log.event({ event: 'hold-lifted', detail: { cause: 'base-move' } });
  });
}

function lagStep(
  context: LoopContext,
  memory: LoopMemory,
  stand: BaseStand,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('base-lag-step')(async (task) => {
    const lagging = stand.behind === true && stand.pendingSelf !== true;
    if (!lagging) {
      memory.laggingSince = undefined;
      if (baseHeld(context)) await task.use(lagLifted(context));
      return;
    }
    memory.laggingSince ??= now;
    const limit = context.plan.config.base.maxLagHours * HOUR_MS;
    if (now - memory.laggingSince > limit && !baseHeld(context)) {
      await task.use(lagHold(context, memory.laggingSince, now, stand));
    }
  });
}

function followStep(context: LoopContext, memory: LoopMemory, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('base-follow-step')(async (task) => {
    const read = await standOnce(context, memory);
    if (read.kind !== 'ok') {
      context.deps.log.event({
        event: 'base-follow-failed',
        detail: { reason: read.kind === 'failure' ? read.error.message : read.kind },
      });
      return;
    }
    await task.use(noteQuiet(context, memory, read.value));
    noteSelfUpdate(context, memory, read.value);
    await task.use(lagStep(context, memory, read.value, now));
  });
}

function launch(context: LoopContext, memory: LoopMemory, now: number): void {
  memory.baseCheckAt = now;
  memory.start(BASE_KEY, followStep(context, memory, now));
}

export function baseStep(context: LoopContext, memory: LoopMemory): void {
  if (!followsBase(context.plan) || memory.tasks.has(BASE_KEY)) return;
  const now = context.deps.clock.now();
  if (checkDue(context, memory, now)) launch(context, memory, now);
}
