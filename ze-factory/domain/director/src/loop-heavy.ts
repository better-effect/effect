import { heavyQueue } from '@better-effect/zf-heavy-queue';
import type { HeavyQueue } from '@better-effect/zf-heavy-queue';
import { homeOf } from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
import type { LoopDeps } from './loop-context.ts';

export const MS_PER_MINUTE = 60_000;

export function heavyQueueOf(
  config: Pick<DirectorConfig, 'heavyQueue'>,
  deps: Pick<LoopDeps, 'clock' | 'log' | 'lanes' | 'host' | 'env'>,
): HeavyQueue {
  const { width, slowWaitMinutes } = config.heavyQueue;
  return heavyQueue(
    {
      clock: deps.clock,
      log: deps.log,
      lanes: deps.lanes(width),
      pid: deps.host.pid,
      home: homeOf(deps.env, deps.host.userHome),
    },
    { width, slowWaitMs: slowWaitMinutes * MS_PER_MINUTE },
  );
}
