import { slotOf } from '@better-effect/zf-state';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { claimSoon, launchSlot } from './loop-work.ts';
import { syncResultWatches } from './loop-results.ts';

export function wakeSlot(context: LoopContext, memory: LoopMemory, slot: string): void {
  if (memory.tasks.has(slot)) {
    memory.slotWakes.add(slot);
    return;
  }
  memory.slotWakes.delete(slot);
  const record = slotOf(context.cell.get(), slot);
  if (record !== undefined) launchSlot(context, memory, record);
}

export function afterTask(
  context: LoopContext,
  memory: LoopMemory,
  input: { readonly key: string; readonly hadRun: boolean },
): void {
  const { key, hadRun } = input;
  const record = slotOf(context.cell.get(), key);
  if (record === undefined) return;
  if (memory.tick > 0) syncResultWatches(context, memory);
  if (hadRun && record.run === null) {
    if (memory.claimTask !== undefined) memory.freedInClaim = true;
    memory.wake.wake();
  }
  if (record.run === null) claimSoon(context, memory);
  if (memory.slotWakes.has(key)) wakeSlot(context, memory, key);
}
