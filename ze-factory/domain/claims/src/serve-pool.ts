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
  readonly deferred: readonly SlotRecord[];
  readonly left: readonly SlotRecord[];
  readonly terminal: Terminal | undefined;
}

interface Gate {
  halted: boolean;
  terminal: Terminal | undefined;
}

interface Served {
  readonly slot: SlotRecord;
  readonly walked: SlotWalk | undefined;
}

function halts(walked: SlotWalk): walked is Terminal {
  return walked.kind === 'fatal' || (walked.kind === 'outage' && walked.failure === 'rate-limited');
}

function resultOf(served: readonly Served[], gate: Gate): PoolResult {
  const claimed: Claimed[] = [];
  const idle: string[] = [];
  const deferred: SlotRecord[] = [];
  const left: SlotRecord[] = [];
  for (const { slot, walked } of served) {
    if (walked === undefined || walked.kind === 'cut') left.push(slot);
    else if (walked.kind === 'claimed') claimed.push(walked.claimed);
    else if (walked.kind === 'none') idle.push(slot.slot);
    else if (walked.kind === 'outage') deferred.push(slot);
  }
  return { claimed, idle, deferred, left, terminal: gate.terminal };
}

function settled(shared: Shared, gate: Gate, walked: SlotWalk): void {
  if (halts(walked)) {
    const first = gate.terminal === undefined;
    if (first || (walked.kind === 'fatal' && gate.terminal?.kind !== 'fatal')) {
      gate.terminal = walked;
    }
    gate.halted = true;
  }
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
        if (gate.halted || !input.hasRoom() || shared.keepGoing?.() === false) {
          return { slot, walked: undefined };
        }
        const walked = await inner.use(input.serve(slot));
        settled(shared, gate, walked);
        return { slot, walked };
      }),
    );
    const served = await ctx.use(all(lanes, { concurrency: input.width }));
    return resultOf(served, gate);
  });
}
