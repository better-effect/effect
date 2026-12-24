import type { DirectorState, SlotRecord } from '@better-effect/zf-model';
import type { WiringContext } from './loop-context.ts';
import { followsBase } from './self-update.ts';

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

export interface FollowInput {
  readonly follow: boolean;
  readonly mayMove: boolean;
  readonly pages: readonly string[];
  readonly watched: readonly string[];
  readonly ignored: (path: string) => boolean;
}

export function followOf(
  c: WiringContext,
  watched: readonly string[],
  ignored: (path: string) => boolean,
): FollowInput {
  const follow = followsBase(c.plan);
  const state = c.cell.get();
  const { processEntry, processFolder } = c.plan.config;
  const pages = pageReadersOf(state) === 0 ? [] : [processEntry, processFolder];
  return { follow, mayMove: readersOf(state) === 0, pages, watched, ignored };
}
