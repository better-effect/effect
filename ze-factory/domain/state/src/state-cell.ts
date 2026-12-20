import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { DirectorState, SlotRecord } from '@better-effect/zf-model/internal/model.ts';
import type { StateStore } from '@better-effect/zf-ports/internal/files.ts';

export interface StateCell {
  get: () => DirectorState;
  update: (f: (state: DirectorState) => DirectorState) => Op<DirectorState, StateError>;
}

export function stateCell(store: StateStore, initial: DirectorState): StateCell {
  let current = initial;
  let tail: Promise<void> = Promise.resolve();
  return {
    get: () => current,
    update: (f) =>
      op<{ errors: StateError }>('state-cell-update')(async (ctx) => {
        const previous = tail;
        let release: () => void = () => undefined;
        tail = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        try {
          const next = f(current);
          if (next === current) return current;
          await ctx.use(store.write(next));
          current = next;
          return next;
        } finally {
          release();
        }
      }),
  };
}

function patchedSlot(
  slot: string,
  f: (record: SlotRecord) => SlotRecord,
): (state: DirectorState) => DirectorState {
  return (state) =>
    state.slots.some((record) => record.slot === slot)
      ? {
          ...state,
          slots: state.slots.map((record) => (record.slot === slot ? f(record) : record)),
        }
      : state;
}

export function patchSlot(
  cell: StateCell,
  slot: string,
  f: (record: SlotRecord) => SlotRecord,
): Op<DirectorState, StateError> {
  return cell.update(patchedSlot(slot, f));
}
