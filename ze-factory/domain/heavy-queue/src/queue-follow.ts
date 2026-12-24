import type { HeavyGroup } from './queue-state.ts';

export interface FollowWindow {
  readonly open: (group: HeavyGroup, slot: string, now: number) => void;
  readonly close: (group: HeavyGroup, slot: string) => void;
  readonly keep: (group: HeavyGroup, most: number, now: number) => void;
  readonly owns: (group: HeavyGroup, slot: string, now: number) => boolean;
  readonly others: (group: HeavyGroup, slot: string, now: number) => number;
  readonly count: (group: HeavyGroup, now: number) => number;
}

export function followWindow(ms: number): FollowWindow {
  const until: Record<HeavyGroup, Map<string, number>> = {
    long: new Map<string, number>(),
    short: new Map<string, number>(),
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
      if (ms > 0) until[group].set(slot, now + ms);
    },
    close: (group, slot) => {
      until[group].delete(slot);
    },
    keep: (group, most, now) => {
      const slots = live(group, now);
      for (const [slot] of slots.slice(0, Math.max(0, slots.length - most))) {
        until[group].delete(slot);
      }
    },
    owns: (group, slot, now) => live(group, now).some(([own]) => own === slot),
    others: (group, slot, now) => live(group, now).filter(([own]) => own !== slot).length,
    count: (group, now) => live(group, now).length,
  };
}
