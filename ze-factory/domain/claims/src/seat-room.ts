import { isFree } from './candidate-order.ts';
import { probeAllowance } from './candidate-holds.ts';
import { inFinishPool, slotParked } from '@better-effect/zf-model';
import type { DirectorState, SeatLine, SlotRecord } from '@better-effect/zf-model';

export interface SeatRoom {
  readonly has: (slot: string) => boolean;
  readonly take: (slot: string) => boolean;
}

const OPEN: SeatRoom = Object.freeze({ has: () => true, take: () => true });

function rests(state: DirectorState, record: SlotRecord, now: number): boolean {
  if (slotParked(state.holds ?? [], record.slot)) return true;
  return record.nextPickAt !== null && Date.parse(record.nextPickAt) > now;
}

function roomOf(state: DirectorState, line: SeatLine, now: number): number {
  const records = state.slots.filter((record) => line.slots.includes(record.slot));
  const pooled = records.filter(inFinishPool).length;
  const working = records.filter((record) => record.run !== null).length - pooled;
  const resting = records.filter((record) => record.run === null && rests(state, record, now));
  return line.seats - working - Math.max(0, pooled - line.spares) - resting.length;
}

export function seatRoomOf(
  state: DirectorState,
  lines: readonly SeatLine[] | undefined,
  now: number,
): SeatRoom {
  if (lines === undefined) return OPEN;
  const left = lines.map((line) => roomOf(state, line, now));
  const lineOf = new Map(lines.flatMap((line, at) => line.slots.map((slot) => [slot, at])));
  const has = (slot: string): boolean => {
    const at = lineOf.get(slot);
    return at === undefined || (left[at] ?? 0) > 0;
  };
  return {
    has,
    take: (slot) => {
      if (!has(slot)) return false;
      const at = lineOf.get(slot);
      if (at !== undefined) left[at] = (left[at] ?? 0) - 1;
      return true;
    },
  };
}

export function readySlotsOf(
  state: DirectorState,
  lines: readonly SeatLine[] | undefined,
  now: number,
  once: boolean,
): ReadonlySet<string> {
  const seats = seatRoomOf(state, lines, now);
  const allows = probeAllowance(state);
  const available = new Set<string>();
  for (const slot of state.slots) {
    if (
      isFree(slot, undefined, state, { now, once, shell: true }) &&
      seats.take(slot.slot) &&
      allows(slot)
    )
      available.add(slot.slot);
  }
  return available;
}
