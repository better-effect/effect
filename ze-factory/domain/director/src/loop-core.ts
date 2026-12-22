import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { coreIsHeld } from './holds.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export function refreshCore(context: LoopContext, memory: LoopMemory): Op<void, StateError> {
  return op<{ errors: StateError }>('loop-refresh-server')(async (task) => {
    if (coreIsHeld(context)) return;
    const read = await task.use(settle(context.core.instanceID()));
    if (read.kind !== 'ok' || read.value === memory.coreID) return;
    const from = memory.coreID ?? null;
    memory.coreID = read.value;
    await task.use(context.cell.update((state) => ({ ...state, coreId: memory.coreID ?? null })));
    context.deps.log.event({
      event: 'core-changed',
      detail: { from, to: read.value ?? null },
    });
  });
}
