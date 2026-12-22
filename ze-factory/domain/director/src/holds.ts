import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { holdPolicyOf, sameHold, startedHold } from '@better-effect/zf-model';
import type { DirectorState, StateError } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import { breakerHolds, countersCleared } from './breakers.ts';
import type { HoldStart } from './breakers.ts';
import type { LoopContext } from './loop-context.ts';

function withStarts(
  state: DirectorState,
  starts: readonly HoldStart[],
  context: LoopContext,
  now: number,
): DirectorState {
  const { breakers } = context.plan.config;
  let holds = holdsOf(state);
  for (const start of starts) {
    holds = startedHold(holds, {
      scope: start.scope,
      cause: start.cause,
      evidence: start.evidence,
      now,
      policy: holdPolicyOf(breakers, start.scope, start.cause),
      ...(start.notBefore === undefined ? {} : { notBefore: start.notBefore }),
    });
  }
  return { ...state, holds, counters: countersCleared(state.counters, starts) };
}

export function startHolds(
  context: LoopContext,
  starts: readonly HoldStart[],
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-start')(async (task) => {
    if (starts.length === 0) return;
    const before = holdsOf(context.cell.get());
    await task.use(context.cell.update((state) => withStarts(state, starts, context, now)));
    for (const start of starts) {
      if (before.some((record) => sameHold(record, start))) continue;
      context.deps.log.event({
        event: 'hold-start',
        detail: { scope: start.scope, cause: start.cause, evidence: start.evidence },
      });
    }
  });
}

export function breakerStep(context: LoopContext, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-breakers')(async (task) => {
    const starts = breakerHolds({
      state: context.cell.get(),
      now,
      limits: context.knowledge.limits,
      breakers: context.plan.config.breakers,
    });
    await task.use(startHolds(context, starts, now));
  });
}
