import { causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { Claimed } from '@better-effect/zf-claims';
import { startCauseOf } from './finish-infra.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { noteBase, standHealed } from './loop-base.ts';
import { timedStep } from './loop-meter.ts';
import type { OrderOutcome } from './steps.ts';

const MAX_CAUSE = 120;

function clearEarly(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
): Op<'cleared' | 'kept', StateError> {
  return op<{ errors: StateError }>('slot-clear-early')(async (task) => {
    if (memory.signal.kind !== 'none') return 'kept';
    return task.use(
      context.steps.clearIfUsed({
        slot,
        next: memory.pending.get(slot),
        coreId: memory.coreID,
      }),
    );
  });
}

export function clearThenWarm(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
): Op<'warmed' | 'skipped', StateError> {
  return op<{ errors: StateError }>('slot-clear-then-warm')(async (task) => {
    await task.use(clearEarly(context, memory, slot));
    if (memory.signal.kind !== 'none') return 'skipped';
    const warmed = await task.use(context.steps.warmStart({ slot, coreId: memory.coreID }));
    return warmed === 'started' ? 'warmed' : 'skipped';
  });
}

type FromBase =
  | { readonly kind: 'no-base'; readonly cause: string }
  | { readonly kind: 'prepared'; readonly outcome: OrderOutcome };

export function baseThenOrder(
  context: LoopContext,
  memory: LoopMemory,
  claimed: Claimed,
): Op<FromBase, StateError> {
  return op<{ errors: StateError }>('slot-base-then-order')(async (task): Promise<FromBase> => {
    const { slot } = claimed;
    const base = await task.use(timedStep(memory, slot, 'base', standHealed(context, memory)));
    if (base.kind === 'defect' || base.kind === 'aborted') return panic(causeOf(base));
    if (base.kind === 'failure') {
      const { message } = base.error;
      const cause =
        startCauseOf(context.plan.config.faults, 'base-unavailable', message) ??
        `base-unavailable: ${message}`.slice(0, MAX_CAUSE);
      return { kind: 'no-base', cause };
    }
    await task.use(noteBase(context, memory, base.value));
    const outcome = await task.use(
      timedStep(
        memory,
        slot,
        'order',
        context.steps.prepareOrder({ claimed, base: base.value, signal: task.signal }),
      ),
    );
    return { kind: 'prepared', outcome };
  });
}
