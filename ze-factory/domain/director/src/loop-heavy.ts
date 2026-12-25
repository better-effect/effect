import { heavyQueue } from '@better-effect/zf-heavy-queue';
import type { HeavyQueue } from '@better-effect/zf-heavy-queue';
import { homeOf } from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
import type { HeavyLanes, LaneGroup } from '@better-effect/zf-ports';
import type { LoopDeps } from './loop-context.ts';
import { detachedOf, lanesBeside } from './loop-jobs.ts';

export const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1000;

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
  const { load, cores, freeMemory } = deps.host;
  const shortLanes =
    shortByCores === undefined ? shortWidth : Math.max(shortWidth, cores ?? shortWidth);
  const lanesOf = (laneWidth: number, group: LaneGroup): HeavyLanes =>
    lanesBeside(deps.lanes(laneWidth, group), { ...beside, width: laneWidth, group });
  return heavyQueue(
    {
      clock: deps.clock,
      log: deps.log,
      lanes: lanesOf(width, 'long'),
      shortLanes: lanesOf(shortLanes, 'short'),
      ...(prepareWidth > 0 ? { prepareLanes: lanesOf(prepareWidth, 'prepare') } : {}),
      pid: deps.host.pid,
      home: homeOf(deps.env, deps.host.userHome),
      ...(load === undefined ? {} : { load }),
      ...(cores === undefined ? {} : { cores }),
      ...(freeMemory === undefined ? {} : { freeMemory }),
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
      followWindowMs: (config.heavyQueue.followWindowSeconds ?? 0) * MS_PER_SECOND,
    },
  );
}
