import type { HeavyGroup } from './queue-state.ts';

export const GROUPS: readonly HeavyGroup[] = Object.freeze(['long', 'short', 'prepare']);

export interface GroupUse {
  readonly running: number;
  readonly waiting: number;
}
export type GroupCounts = Readonly<Record<HeavyGroup, number>>;
export type GroupUses = Readonly<Record<HeavyGroup, GroupUse>>;

function leastOf(lanes: number, widths: GroupCounts, group: HeavyGroup): number {
  if (widths[group] === 0) return 0;
  const sum = GROUPS.reduce((total, each) => total + widths[each], 0);
  return Math.max(1, Math.min(widths[group], Math.floor((widths[group] * lanes) / sum)));
}

export function shareOf(
  lanes: number,
  widths: GroupCounts,
  uses: GroupUses,
  group: HeavyGroup,
): number {
  const kept = GROUPS.filter((each) => each !== group).map((each) => {
    const { running, waiting } = uses[each];
    return Math.max(running, Math.min(leastOf(lanes, widths, each), running + waiting));
  });
  const rest = lanes - kept.reduce((total, each) => total + each, 0);
  return Math.max(leastOf(lanes, widths, group), rest);
}
