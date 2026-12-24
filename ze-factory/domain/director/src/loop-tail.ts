import { map } from '@better-effect/core';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export const TAIL_RECOVERY_KEY = 'tail-recovery';

export function tailRecoveryStep(context: LoopContext, memory: LoopMemory): void {
  if (memory.tailsRecovered || memory.signal.kind !== 'none') return;
  const recover = context.steps.recoverTails;
  if (recover === undefined) return;
  memory.tailsRecovered = true;
  memory.start(
    TAIL_RECOVERY_KEY,
    map(recover(), () => undefined),
  );
}
