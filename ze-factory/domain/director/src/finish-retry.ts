import type { LoopMemory } from './loop-context.ts';

const FIRST_WAIT_MS = 30_000;
const LONGEST_WAIT_MS = 300_000;

export function noteFinishWait(memory: LoopMemory, slot: string, now: number): void {
  const before = memory.finishRetry.get(slot);
  const wait = before === undefined ? FIRST_WAIT_MS : Math.min(before.wait * 2, LONGEST_WAIT_MS);
  memory.finishRetry.set(slot, { at: now + wait, wait });
}

export function clearFinishWait(memory: LoopMemory, slot: string): void {
  memory.finishRetry.delete(slot);
}

export function finishWaitOver(memory: LoopMemory, slot: string, now: number): boolean {
  const held = memory.finishRetry.get(slot);
  return held === undefined || now >= held.at;
}
