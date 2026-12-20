import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { MAX_GATE_ROUNDS } from '@better-effect/zf-model/internal/constants.ts';
import type { OrderInput } from '@better-effect/zf-model/internal/documents.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { Ending, FinishDeps, FinishResult } from './finish-types.ts';
import type { RunRecord, SlotRecord } from '@better-effect/zf-model/internal/model.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';

export interface Held {
  readonly slot: SlotRecord;
  readonly run: RunRecord;
}

export function heldOf(d: FinishDeps, slot: string): Held | undefined {
  const record = d.state.get().slots.find((item) => item.slot === slot);
  return record?.run === null || record?.run === undefined
    ? undefined
    : { slot: record, run: record.run };
}

export function patchRun(
  d: FinishDeps,
  slot: string,
  f: (run: RunRecord) => RunRecord,
): Op<void, StateError> {
  return op<{ errors: StateError }>('patch-run')(async (ctx) => {
    await ctx.use(
      patchSlot(d.state, slot, (record) =>
        record.run === null ? record : { ...record, run: f(record.run) },
      ),
    );
  });
}

export function endingOf(patch: Partial<Ending> & Pick<Ending, 'outcome'>): Ending {
  return {
    releaseReason: undefined,
    cause: undefined,
    routeLine: undefined,
    made: false,
    noWrite: false,
    kept: false,
    moved: false,
    retry: undefined,
    stop: undefined,
    reason: undefined,
    extra: [],
    keepWorktree: false,
    read: [],
    offPath: [],
    ...patch,
  };
}

export type Step =
  | { readonly kind: 'go' }
  | { readonly kind: 'ending'; readonly ending: Ending }
  | { readonly kind: 'out'; readonly value: FinishResult };

export function roundOrFail(
  d: FinishDeps,
  slot: string,
  run: RunRecord,
  input: {
    readonly cause: string;
    readonly lines: readonly string[];
    readonly files: readonly OrderInput[];
    readonly effectsDone?: number;
  },
): Op<Step, StateError> {
  return op<{ errors: StateError }>('finish-round')(async (ctx) => {
    const round = run.gateRounds + 1;
    if (round > MAX_GATE_ROUNDS) {
      return {
        kind: 'ending',
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: input.cause,
          reason: input.lines.join(' '),
          keepWorktree: true,
        }),
      };
    }
    await ctx.use(patchRun(d, slot, (record) => ({ ...record, gateRounds: round })));
    await ctx.use(patchSlot(d.state, slot, (record) => ({ ...record, phase: 'running' })));
    const followUp = await ctx.use(
      d.followUp({
        slot,
        kind: input.effectsDone === undefined ? 'gate' : 'refused',
        lines: input.lines,
        files: input.files,
        effectsDone: input.effectsDone ?? 0,
      }),
    );
    return { kind: 'out', value: { kind: 'follow-up', followUp } };
  });
}
