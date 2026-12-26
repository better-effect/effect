import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { CpuTargetConfig } from '@better-effect/zf-model';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../../src/memory-lanes.ts';
import { heavyQueue } from '../../src/queue.ts';
import type { HeavyQueue } from '../../src/queue.ts';
import type { HeavyRequest } from '../../src/queue-state.ts';

export const JOB_MS = 60_000;
export const POLL_MS = 500;

export function requestOf(slot: string, more: Partial<HeavyRequest> = {}): HeavyRequest {
  return { kind: 'gate', slot, issue: 7, label: 'gate', beside: true, ...more };
}

export interface CpuRig {
  readonly log: ReturnType<typeof fakeLog>;
  readonly queue: HeavyQueue;
  readonly ask: (request: HeavyRequest, ms?: number) => Promise<unknown>;
  readonly started: () => readonly string[];
  readonly pass: (ms: number, step?: number) => Promise<void>;
}

export function cpuRig(options: {
  readonly cpuTarget?: CpuTargetConfig;
  readonly backgroundAgeMs?: number;
  readonly share?: number;
}): CpuRig {
  const { share = 0.3, ...rest } = options;
  const clock = fakeClock({ now: 0 });
  const log = fakeLog();
  const queue = heavyQueue(
    {
      clock,
      log,
      lanes: memoryLanes(24),
      shortLanes: memoryLanes(24),
      pid: 1,
      home: '/h',
      cores: 16,
      freeMemory: () => 0.6,
      cpuTimes: () => ({ busy: clock.now() * share, total: clock.now() }),
    },
    { width: 1, shortWidth: 2, slowWaitMs: 1e9, pollMs: POLL_MS, beatMs: 1e9, ...rest },
  );
  const work = (ms: number): Op<void> =>
    op('work')(async () => {
      await clock.sleep(ms);
    });
  const ask = async (request: HeavyRequest, ms = JOB_MS): Promise<unknown> =>
    run(queue.run(request, () => false, work(ms)));
  const started = (): readonly string[] =>
    log.events.filter(({ event }) => event === 'heavy-started').map(({ slot }) => slot ?? '');
  const pass = async (ms: number, step = POLL_MS): Promise<void> => {
    for (let gone = 0; gone < ms; gone += step) await clock.advance(step);
  };
  return { log, queue, ask, started, pass };
}
