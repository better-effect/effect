import { heavyQueue } from '@better-effect/zf-heavy-queue';
import type { HeavyQueue } from '@better-effect/zf-heavy-queue';
import { homeOf } from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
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
  const jobs = detachedOf(config, deps);
  return heavyQueue(
    {
      clock: deps.clock,
      log: deps.log,
      lanes: lanesBeside(deps.lanes(width, 'long'), { jobs, width, longGates, group: 'long' }),
      shortLanes: lanesBeside(deps.lanes(shortWidth, 'short'), {
        jobs,
        width: shortWidth,
        longGates,
        group: 'short',
      }),
      pid: deps.host.pid,
      home: homeOf(deps.env, deps.host.userHome),
      ...(deps.host.load === undefined ? {} : { load: deps.host.load }),
    },
    {
      width,
      shortWidth,
      longGates,
      slowWaitMs: slowWaitMinutes * MS_PER_MINUTE,
      loadLimit,
      staggerMs: staggerSeconds * MS_PER_SECOND,
      followWindowMs: (config.heavyQueue.followWindowSeconds ?? 0) * MS_PER_SECOND,
    },
  );
}
