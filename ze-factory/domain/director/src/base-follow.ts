import type { DirectorState, SlotRecord } from '@better-effect/zf-model';
import type { WiringContext } from './loop-context.ts';
import { followsBase } from './self-update.ts';

const READING_PHASES: readonly string[] = Object.freeze(['ordered', 'launched', 'running']);

function readsMain(slot: SlotRecord): boolean {
  if (slot.phase === 'finishing') return true;
  if (slot.role !== 'worker') return slot.phase !== 'free';
  const reading = READING_PHASES.includes(slot.phase);
  return reading && slot.run !== null && slot.run.worktree === null;
}

export function readersOf(state: DirectorState): number {
  return state.slots.filter(readsMain).length;
}

export interface FollowInput {
  readonly follow: boolean;
  readonly mayMove: boolean;
  readonly watched: readonly string[];
  readonly ignored: (path: string) => boolean;
}

export function followOf(
  c: WiringContext,
  watched: readonly string[],
  ignored: (path: string) => boolean,
): FollowInput {
  const follow = followsBase(c.plan);
  return { follow, mayMove: readersOf(c.cell.get()) === 0, watched, ignored };
}
