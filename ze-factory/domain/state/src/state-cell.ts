import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf } from '@better-effect/zf-model';
import type { StateError, DirectorState, SlotRecord } from '@better-effect/zf-model';
import type { StateStore } from '@better-effect/zf-ports';

export type StateHealth =
  | { readonly kind: 'ok' }
  | { readonly kind: 'unwritten'; readonly since: number; readonly error: string };

export interface StateCell {
  get: () => DirectorState;
  update: (f: (state: DirectorState) => DirectorState) => Op<DirectorState, StateError>;
  health: () => StateHealth;
}

export interface StateCellOptions {
  readonly keepOnFailure?: boolean;
  readonly clock?: () => number;
}

export function stateCell(
  store: StateStore,
  initial: DirectorState,
  options: StateCellOptions = {},
): StateCell {
  let current = initial;
  let health: StateHealth = { kind: 'ok' };
  let tail: Promise<void> = Promise.resolve();
  const keep = options.keepOnFailure === true;
  const clock = options.clock ?? Date.now;
  const noted = (error: string): StateHealth =>
    health.kind === 'unwritten'
      ? { ...health, error }
      : { kind: 'unwritten', since: clock(), error };
  return {
    get: () => current,
    health: () => health,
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
          if (!keep) {
            await ctx.use(store.write(next));
            current = next;
            return next;
          }
          const written = await ctx.use(
            settle(
              op<{ errors: StateError }>('state-write')(async (inner) =>
                inner.use(store.write(next)),
              ),
            ),
          );
          if (written.kind === 'aborted') return current;
          health = written.kind === 'ok' ? { kind: 'ok' } : noted(messageOf(written));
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
