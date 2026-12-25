import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { SlotRecord, StateError } from '@better-effect/zf-model';
import type { Shared, SlotWalk } from './candidate-walk.ts';
import type { Claimed } from './claim-types.ts';

type Terminal = Extract<SlotWalk, { readonly kind: 'outage' | 'fatal' }>;

export interface PoolResult {
  readonly claimed: readonly Claimed[];
  readonly idle: readonly string[];
  readonly terminal: Terminal | undefined;
}

interface Gate {
  halted: boolean;
  terminal: Terminal | undefined;
}

type Served = { readonly slot: SlotRecord; readonly walked: SlotWalk } | undefined;

function isTerminal(walked: SlotWalk): walked is Terminal {
  return walked.kind === 'outage' || walked.kind === 'fatal';
}

function resultOf(served: readonly Served[], gate: Gate): PoolResult {
  const claimed: Claimed[] = [];
  const idle: string[] = [];
  for (const each of served) {
    if (each?.walked.kind === 'claimed') claimed.push(each.walked.claimed);
    if (each?.walked.kind === 'none') idle.push(each.slot.slot);
  }
  return { claimed, idle, terminal: gate.terminal };
}

function settled(shared: Shared, gate: Gate, walked: SlotWalk): void {
  if (isTerminal(walked)) {
    gate.terminal ??= walked;
    gate.halted = true;
  }
  if (walked.kind === 'cut') gate.halted = true;
  if (walked.kind === 'claimed') shared.onClaimed?.(walked.claimed);
}

export function servePool(
  shared: Shared,
  input: {
    readonly free: readonly SlotRecord[];
    readonly width: number;
    readonly hasRoom: () => boolean;
    readonly serve: (slot: SlotRecord) => Op<SlotWalk, StateError>;
  },
): Op<PoolResult, StateError> {
  return op<{ errors: StateError }>('candidate-serve-pool')(async (ctx) => {
    const gate: Gate = { halted: false, terminal: undefined };
    const lanes = input.free.map((slot) =>
      op<{ errors: StateError }>('candidate-serve-lane')(async (inner): Promise<Served> => {
        if (gate.halted || !input.hasRoom() || shared.keepGoing?.() === false) return undefined;
        const walked = await inner.use(input.serve(slot));
        settled(shared, gate, walked);
        return { slot, walked };
      }),
    );
    const served = await ctx.use(all(lanes, { concurrency: input.width }));
    return resultOf(served, gate);
  });
}
