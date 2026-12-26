import { heavyQueue, mostLanesOf } from '@better-effect/zf-heavy-queue';
import type { HeavyQueue, HeavyQueueOptions } from '@better-effect/zf-heavy-queue';
import { homeOf } from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
import type { HeavyLanes, LaneGroup } from '@better-effect/zf-ports';
import type { LoopDeps } from './loop-context.ts';
import { detachedOf, lanesBeside } from './loop-jobs.ts';

export const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1000;

type QueueConfig = DirectorConfig['heavyQueue'];
type CpuRule = Pick<QueueConfig, 'cpuTarget'> & { readonly most: number };

function cpuRuleOf(config: QueueConfig, host: LoopDeps['host']): CpuRule {
  const { cpuTarget } = config;
  const { cores, cpuTimes } = host;
  if (cpuTarget === undefined || cores === undefined || cpuTimes === undefined) return { most: 0 };
  return { cpuTarget, most: mostLanesOf({ ...cpuTarget, cores }) };
}

function hostReadsOf(
  host: LoopDeps['host'],
): Pick<LoopDeps['host'], 'load' | 'cores' | 'freeMemory' | 'cpuTimes'> {
  const { load, cores, freeMemory, cpuTimes } = host;
  return {
    ...(load === undefined ? {} : { load }),
    ...(cores === undefined ? {} : { cores }),
    ...(freeMemory === undefined ? {} : { freeMemory }),
    ...(cpuTimes === undefined ? {} : { cpuTimes }),
  };
}

function lineRulesOf(
  config: QueueConfig,
): Pick<HeavyQueueOptions, 'backgroundAgeMs' | 'keepPlacesMs' | 'sharedLook' | 'upkeepLane'> {
  const { backgroundAgeSeconds, keepPlacesMinutes, sharedLook, upkeepLane } = config;
  return {
    ...(backgroundAgeSeconds === undefined
      ? {}
      : { backgroundAgeMs: backgroundAgeSeconds * MS_PER_SECOND }),
    ...(keepPlacesMinutes === undefined ? {} : { keepPlacesMs: keepPlacesMinutes * MS_PER_MINUTE }),
    ...(sharedLook === undefined ? {} : { sharedLook }),
    ...(upkeepLane === undefined ? {} : { upkeepLane }),
  };
}

export function heavyQueueOf(
  config: Pick<DirectorConfig, 'heavyQueue' | 'detachedJobs'>,
  deps: Pick<LoopDeps, 'clock' | 'log' | 'lanes' | 'host' | 'env' | 'jobs'>,
): HeavyQueue {
  const { width, shortWidth, longGates, slowWaitMinutes, loadLimit, staggerSeconds } =
    config.heavyQueue;
  const prepareWidth = config.heavyQueue.prepareWidth ?? 0;
  const jobs = detachedOf(config, deps);
  const beside = { jobs, longGates, preparesApart: prepareWidth > 0 };
  const { shortByCores } = config.heavyQueue;
  const { cores } = deps.host;
  const { most, ...cpuTarget } = cpuRuleOf(config.heavyQueue, deps.host);
  const shortLanes =
    shortByCores === undefined ? shortWidth : Math.max(shortWidth, cores ?? shortWidth);
  const lanesOf = (laneWidth: number, group: LaneGroup): HeavyLanes =>
    lanesBeside(deps.lanes(Math.max(laneWidth, most), group), {
      ...beside,
      width: Math.max(laneWidth, most),
      group,
    });
  return heavyQueue(
    {
      clock: deps.clock,
      log: deps.log,
      lanes: lanesOf(width, 'long'),
      shortLanes: lanesOf(shortLanes, 'short'),
      ...(prepareWidth > 0 ? { prepareLanes: lanesOf(prepareWidth, 'prepare') } : {}),
      pid: deps.host.pid,
      home: homeOf(deps.env, deps.host.userHome),
      ...hostReadsOf(deps.host),
    },
    {
      width,
      shortWidth,
      prepareWidth,
      longGates,
      slowWaitMs: slowWaitMinutes * MS_PER_MINUTE,
      loadLimit,
      staggerMs: staggerSeconds * MS_PER_SECOND,
      ...(shortByCores === undefined ? {} : { shortByCores }),
      ...cpuTarget,
      ...lineRulesOf(config.heavyQueue),
      followWindowMs: (config.heavyQueue.followWindowSeconds ?? 0) * MS_PER_SECOND,
    },
  );
}
