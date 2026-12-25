import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../../src/memory-lanes.ts';
import { heavyQueue } from '../../src/queue.ts';
import type { HeavyRequest } from '../../src/queue-state.ts';
import { RESTART_WINDOW } from '../fixtures/restart-window.ts';
import type { QueueConfig } from './queue-rig.ts';

const STEP_MS = 1000;
const CORES = 16;
const LOAD_WINDOW_S = 60;
const KINDS = { r: 'request', g: 'gate', u: 'upkeep', p: 'prepare' } as const;

interface Job {
  readonly atMs: number;
  readonly request: HeavyRequest;
  readonly runS: number;
  readonly beside: number;
}
export interface Host {
  readonly otherLoad: number;
  readonly slowdown: number;
}
export interface Replayed {
  readonly medianS: number;
  readonly maxS: number;
  readonly started: number;
  readonly peakLoad: number;
}

function isKind(value: string): value is keyof typeof KINDS {
  return Object.hasOwn(KINDS, value);
}

function jobOf(line: string): Job {
  const [at = '0', type = 'sr', slot = '0', runS = '1', beside = '1'] = line.split(':');
  const code = type.slice(1);
  const kind = isKind(code) ? KINDS[code] : 'gate';
  return {
    atMs: Number(at) * 1000,
    runS: Number(runS),
    beside: Number(beside),
    request: {
      kind,
      slot: `slot-${slot}`,
      issue: 1,
      label: kind,
      beside: true,
      ...(type.startsWith('l') ? { gate: 'lint-types' } : {}),
      ...(kind === 'request' ? { follows: true } : {}),
    },
  };
}

function middleOf(values: readonly number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

export async function replayRestart(config: QueueConfig, host: Host): Promise<Replayed> {
  const clock = fakeClock({ now: 0 });
  const log = fakeLog();
  let running = 0;
  let load = host.otherLoad;
  let peakLoad = 0;
  const lanes = memoryLanes(config.width);
  const queue = heavyQueue(
    {
      clock,
      log,
      lanes,
      shortLanes: memoryLanes(CORES),
      prepareLanes: memoryLanes(config.prepareWidth ?? 1),
      pid: 1,
      home: '/h',
      load: () => load / CORES,
      cores: CORES,
      freeMemory: () => 1,
    },
    {
      width: config.width,
      shortWidth: config.shortWidth,
      prepareWidth: config.prepareWidth ?? 1,
      longGates: config.longGates,
      slowWaitMs: 1e9,
      pollMs: STEP_MS,
      beatMs: 1e9,
      ...(config.shortByCores === undefined ? {} : { shortByCores: config.shortByCores }),
    },
  );
  const workOf = (job: Job): Op<void> =>
    op('replay-job')(async () => {
      running += 1;
      let left = job.runS;
      while (left > 0) {
        await clock.sleep(STEP_MS);
        left -= (job.beside / Math.max(1, running)) ** host.slowdown;
      }
      running -= 1;
    });
  const jobs = RESTART_WINDOW.join(' ').split(' ').map(jobOf);
  const asked: Promise<unknown>[] = [];
  while (asked.length < jobs.length || running > 0 || queueWaits(log.events)) {
    const now = clock.now();
    for (const job of jobs.slice(asked.length)) {
      if (job.atMs > now) break;
      asked.push(run(queue.run(job.request, () => false, workOf(job))));
    }
    await clock.advance(0);
    load += (host.otherLoad + running - load) * (1 - Math.exp(-1 / LOAD_WINDOW_S));
    peakLoad = Math.max(peakLoad, load);
    await clock.advance(STEP_MS);
  }
  await Promise.all(asked);
  const waits = log.events
    .filter((each) => each.event === 'heavy-started' && each.detail?.['group'] === 'short')
    .map((each) => Number(each.detail?.['waitMs']) / 1000);
  return {
    medianS: middleOf(waits),
    maxS: Math.max(...waits),
    started: waits.length,
    peakLoad,
  };
}

function queueWaits(events: readonly { readonly event: string }[]): boolean {
  const count = (name: string): number => events.filter(({ event }) => event === name).length;
  return count('heavy-queued') > count('heavy-started');
}
