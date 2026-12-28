import type { HeavyGroup } from './queue-state.ts';

export interface FollowWindow {
  readonly open: (group: HeavyGroup, slot: string, now: number) => void;
  readonly close: (group: HeavyGroup, slot: string) => void;
  readonly keep: (group: HeavyGroup, most: number, now: number, wanted?: readonly string[]) => void;
  readonly owns: (group: HeavyGroup, slot: string, now: number) => boolean;
  readonly slots: (group: HeavyGroup, now: number) => readonly string[];
  readonly count: (group: HeavyGroup, now: number) => number;
}

export function followWindow(ms: number): FollowWindow {
  const until: Record<HeavyGroup, Map<string, number>> = {
    long: new Map<string, number>(),
    short: new Map<string, number>(),
    prepare: new Map<string, number>(),
  };
  const live = (group: HeavyGroup, now: number): readonly (readonly [string, number])[] => {
    const slots = until[group];
    for (const [slot, end] of slots) {
      if (end <= now) slots.delete(slot);
    }
    return [...slots];
  };
  return {
    open: (group, slot, now) => {
      if (ms > 0 && group === 'long') until[group].set(slot, now + ms);
    },
    close: (group, slot) => {
      until[group].delete(slot);
    },
    keep: (group, most, now, wanted = []) => {
      const slots = live(group, now).toSorted(
        ([a], [b]) => Number(wanted.includes(a)) - Number(wanted.includes(b)),
      );
      for (const [slot] of slots.slice(0, Math.max(0, slots.length - most))) {
        until[group].delete(slot);
      }
    },
    owns: (group, slot, now) => live(group, now).some(([own]) => own === slot),
    slots: (group, now) => live(group, now).map(([slot]) => slot),
    count: (group, now) => live(group, now).length,
  };
}
