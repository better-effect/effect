import type { CpuTargetConfig, CpuTimes } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import { cpuControl } from './cpu-control.ts';
import { GROUPS, shareOf } from './group-share.ts';
import type { GroupCounts, GroupUse } from './group-share.ts';
import { claimsIn, runningIn } from './queue-state.ts';
import type { HeavyGroup, QueueState } from './queue-state.ts';

export interface CpuLanesDeps {
  readonly log: Log;
  readonly cores?: number;
  readonly freeMemory?: () => number;
  readonly cpuTimes?: () => CpuTimes;
}

export interface CpuLanesRule {
  readonly cpuTarget?: CpuTargetConfig;
  readonly widths: GroupCounts;
}

function useOf(state: QueueState, group: HeavyGroup): GroupUse {
  const claimed = claimsIn(state, group).length;
  const listed = state.waiting.filter((job) => job.group === group).length;
  return { running: runningIn(state, group) + claimed, waiting: Math.max(0, listed - claimed) };
}

export function cpuLanes(
  deps: CpuLanesDeps,
  rule: CpuLanesRule,
): ((group: HeavyGroup, state: QueueState, now: number) => number) | undefined {
  const { cpuTarget, widths } = rule;
  const { log, cores, cpuTimes } = deps;
  if (cpuTarget === undefined || cores === undefined || cpuTimes === undefined) return undefined;
  const startLanes = GROUPS.reduce((total, group) => total + widths[group], 0);
  const control = cpuControl(
    { ...cpuTarget, cores, startLanes },
    { times: cpuTimes, freeMemory: () => deps.freeMemory?.() ?? 1 },
  );
  return (group, state, now) => {
    const uses = {
      long: useOf(state, 'long'),
      short: useOf(state, 'short'),
      prepare: useOf(state, 'prepare'),
    };
    const sumOf = (key: keyof GroupUse): number =>
      GROUPS.reduce((total, each) => total + uses[each][key], 0);
    const { lanes, detail } = control.lanesAt(now, {
      running: sumOf('running'),
      waiting: sumOf('waiting'),
    });
    if (detail !== undefined) log.event({ event: 'heavy-cpu', detail });
    return shareOf(lanes, widths, uses, group);
  };
}
