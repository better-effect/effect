import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fakeClock, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { DirectorConfig } from '@better-effect/zf-model';
import type { HeavyLanes } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../../src/memory-lanes.ts';
import { heavyQueue } from '../../src/queue.ts';

export type QueueConfig = DirectorConfig['heavyQueue'];

type FileConfig = Pick<DirectorConfig, 'heavyQueue' | 'localGates'>;

function isFileConfig(value: unknown): value is FileConfig {
  return (
    typeof value === 'object' && value !== null && 'heavyQueue' in value && 'localGates' in value
  );
}

function fileConfig(): FileConfig {
  const file = path.resolve(import.meta.dirname, '../../../../config/ze-factory.json');
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return isFileConfig(value) ? value : panic(new Error(`${file} has no queue or no local gates`));
}

export const CONFIG = fileConfig();
export const LIVE: QueueConfig = {
  ...CONFIG.heavyQueue,
  width: 4,
  shortWidth: 3,
  longGates: ['preflight'],
};
export const POLL = 500;
const MS_PER_SECOND = 1000;

function counted(lanes: HeavyLanes, seen: string[]): HeavyLanes {
  return {
    take: (holder) => {
      seen.push(holder.label);
      return lanes.take(holder);
    },
  };
}

export interface QueueRig {
  readonly clock: ReturnType<typeof fakeClock>;
  readonly log: ReturnType<typeof fakeLog>;
  readonly queue: ReturnType<typeof heavyQueue>;
  readonly pause: (ms: number) => Promise<void>;
  readonly sleeping: (ms: number) => Op<void>;
  readonly long: string[];
  readonly short: string[];
}

export function rigOf(config: QueueConfig): QueueRig {
  const clock = fakeClock();
  const log = fakeLog();
  const long: string[] = [];
  const short: string[] = [];
  const queue = heavyQueue(
    {
      clock,
      log,
      lanes: counted(memoryLanes(config.width), long),
      shortLanes: counted(memoryLanes(config.shortWidth), short),
      pid: 1,
      home: '/h',
    },
    {
      width: config.width,
      shortWidth: config.shortWidth,
      longGates: config.longGates,
      slowWaitMs: 600_000,
      pollMs: POLL,
      beatMs: 1e9,
      staggerMs: config.staggerSeconds * MS_PER_SECOND,
      followWindowMs: (config.followWindowSeconds ?? 0) * MS_PER_SECOND,
    },
  );
  const pause = async (ms: number): Promise<void> => {
    if (ms > 0) await clock.sleep(ms);
  };
  const sleeping = (ms: number): Op<void> =>
    op('sleeping')(async () => {
      await pause(ms);
    });
  return { clock, log, queue, pause, sleeping, long, short };
}
