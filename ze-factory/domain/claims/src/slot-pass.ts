import type { SkipCode } from '@better-effect/zf-model';
import type { CandidateMemory } from './candidate-ports.ts';
import type { SlotWalk } from './candidate-walk.ts';

export interface SlotPass {
  readonly at: number;
  readonly idleSince: number | undefined;
  readonly ended: 'claimed' | 'none' | 'stop';
  readonly skips: ReadonlyMap<SkipCode, number>;
}

export function beginPass(memory: CandidateMemory, slot: string): void {
  memory.tally.set(slot, new Map());
}

export function countSkip(memory: CandidateMemory, slot: string, code: SkipCode): void {
  const tally = memory.tally.get(slot) ?? new Map<SkipCode, number>();
  tally.set(code, (tally.get(code) ?? 0) + 1);
  memory.tally.set(slot, tally);
}

export function endPass(
  memory: CandidateMemory,
  slot: string,
  input: { readonly walked: SlotWalk['kind']; readonly now: number },
): void {
  const skips = memory.tally.get(slot) ?? new Map<SkipCode, number>();
  memory.tally.delete(slot);
  const previous = memory.passes.get(slot);
  if (input.walked === 'fatal' || input.walked === 'outage' || input.walked === 'cut') return;
  const idleSince = {
    claimed: undefined,
    none: previous?.idleSince ?? input.now,
    stop: previous?.idleSince,
  }[input.walked];
  memory.passes.set(slot, { at: input.now, idleSince, ended: input.walked, skips });
}
