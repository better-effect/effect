import type { DirectorState, SlotRecord } from '@better-effect/zf-model';

const READING_PHASES: readonly string[] = Object.freeze(['ordered', 'launched', 'running']);

function hasOrder(slot: SlotRecord): boolean {
  return slot.role === 'worker' && READING_PHASES.includes(slot.phase) && slot.run !== null;
}

function readsMain(slot: SlotRecord): boolean {
  if (slot.phase === 'finishing') return true;
  if (slot.role !== 'worker') return slot.phase !== 'free';
  return hasOrder(slot) && slot.run?.worktree === null;
}

export function readersOf(state: DirectorState): number {
  return state.slots.filter(readsMain).length;
}

export function pageReadersOf(state: DirectorState): number {
  return state.slots.filter((slot) => hasOrder(slot) && !readsMain(slot)).length;
}
