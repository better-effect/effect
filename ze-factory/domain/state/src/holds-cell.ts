import type { Op } from '@better-effect/kernel';
import { startedHold } from '@better-effect/zf-model';
import type {
  DirectorState,
  HoldPolicy,
  HoldRecord,
  SlotParkCause,
  SlotRecord,
  StateError,
} from '@better-effect/zf-model';
import type { StateCell } from './state-cell.ts';

export function holdsOf(state: DirectorState): readonly HoldRecord[] {
  return state.holds ?? [];
}

function withHolds(
  f: (holds: readonly HoldRecord[]) => readonly HoldRecord[],
): (state: DirectorState) => DirectorState {
  return (state) => {
    const current = holdsOf(state);
    const next = f(current);
    return next === current ? state : { ...state, holds: next };
  };
}

export function updateHolds(
  cell: StateCell,
  f: (holds: readonly HoldRecord[]) => readonly HoldRecord[],
): Op<DirectorState, StateError> {
  return cell.update(withHolds(f));
}

function sessionSet(
  state: DirectorState,
  slot: string,
  patch: Partial<SlotRecord['session']>,
  resume?: (record: SlotRecord) => SlotRecord,
): DirectorState {
  return {
    ...state,
    slots: state.slots.map((record) => {
      if (record.slot !== slot) return record;
      const next = { ...record, session: { ...record.session, ...patch } };
      return resume === undefined ? next : resume(next);
    }),
  };
}

export function parkSlot(
  cell: StateCell,
  input: {
    readonly slot: string;
    readonly cause: SlotParkCause;
    readonly evidence: string;
    readonly now: number;
    readonly policy: HoldPolicy;
  },
): Op<DirectorState, StateError> {
  return cell.update((state) => {
    if (!state.slots.some((record) => record.slot === input.slot)) return state;
    const parked = sessionSet(state, input.slot, { state: 'needs-person' });
    const holds = startedHold(holdsOf(parked), {
      scope: `slot:${input.slot}`,
      cause: input.cause,
      evidence: input.evidence,
      now: input.now,
      policy: input.policy,
    });
    return { ...parked, holds };
  });
}

export function unparkSlot(
  cell: StateCell,
  input: {
    readonly slot: string;
    readonly session: 'not-started' | 'cleared';
    readonly resume?: (record: SlotRecord) => SlotRecord;
    readonly still?: (state: DirectorState) => boolean;
  },
): Op<DirectorState, StateError> {
  return cell.update((state) => {
    const { slot, session, resume, still } = input;
    if (still !== undefined && !still(state)) return state;
    const scope = `slot:${slot}`;
    const patch =
      session === 'cleared'
        ? { state: 'cleared' as const }
        : { state: 'not-started' as const, clearedAt: null, startedIn: null };
    const holds = holdsOf(state).filter((record) => record.scope !== scope);
    return sessionSet({ ...state, holds }, slot, patch, resume);
  });
}
