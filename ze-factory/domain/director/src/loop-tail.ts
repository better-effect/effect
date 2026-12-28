import { map } from '@better-effect/core';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export const TAIL_RECOVERY_KEY = 'tail-recovery';
export const TAIL_RECOVERY_EVERY_MS = 60_000;

function due(memory: LoopMemory, now: number): boolean {
  if (memory.signal.kind !== 'none' || memory.tasks.has(TAIL_RECOVERY_KEY)) return false;
  const last = memory.tailRecoveryAt;
  return last === undefined || now - last >= TAIL_RECOVERY_EVERY_MS;
}

export function tailRecoveryStep(context: LoopContext, memory: LoopMemory): void {
  const recover = context.steps.recoverTails;
  const now = context.deps.clock.now();
  if (memory.claimFirst.on && memory.tick <= 1) return;
  if (recover === undefined || !due(memory, now)) return;
  memory.tailRecoveryAt = now;
  memory.start(
    TAIL_RECOVERY_KEY,
    map(recover(), () => undefined),
  );
}
