import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Ownership } from '@better-effect/zf-sessions';
import type { LoopMemory } from './loop-context.ts';

export function ownershipOf(memory: LoopMemory, slot: string): Ownership {
  const seen = memory.beats.get(slot)?.ownership();
  if (seen === 'verified') return 'own';
  return seen === 'lost' ? 'lost' : 'unknown';
}

export function ownershipNow(memory: LoopMemory, slot: string, recheck: boolean): Op<Ownership> {
  return op('slot-ownership-now')(async (ctx) => {
    const beat = memory.beats.get(slot);
    if (recheck && beat?.ownership() === 'unknown') await ctx.use(settle(beat.beatNow()));
    return ownershipOf(memory, slot);
  });
}
