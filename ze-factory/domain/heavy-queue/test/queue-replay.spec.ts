import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, rstest } from '@rstest/core';
import { fakeClock, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { DirectorConfig } from '@better-effect/zf-model';
import type { HeavyLanes } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { heavyQueue } from '../src/queue.ts';

type QueueConfig = DirectorConfig['heavyQueue'];

type FileConfig = Pick<DirectorConfig, 'heavyQueue' | 'localGates'>;

function isFileConfig(value: unknown): value is FileConfig {
  return (
    typeof value === 'object' && value !== null && 'heavyQueue' in value && 'localGates' in value
  );
}

function fileConfig(): FileConfig {
  const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return isFileConfig(value) ? value : panic(new Error(`${file} has no queue or no local gates`));
}

const CONFIG = fileConfig();
const LIVE: QueueConfig = {
  ...CONFIG.heavyQueue,
  width: 4,
  shortWidth: 3,
  longGates: ['preflight'],
};
const NOT_QUEUED: readonly string[] = [
  'clean-tree',
  'has-commits',
  'remote-moved',
  'red-scope',
  'main-merge',
  'frozen-paths',
];
const LIGHT: readonly string[] = ['clean-room', 'vocabulary'];
const HEAVY: readonly string[] = [
  'red-proof',
  'red-lint-types',
  'red-repository',
  'lint-types',
  'api-report',
];
const MS_PER_SECOND = 1000;
const POLL = 500;
const CHECK_MS = 5000;
const ROUND: readonly (readonly [string, number])[] = [
  ['clean-room', CHECK_MS],
  ['vocabulary', 20_000],
  ['red-proof', 6000],
  ['red-lint-types', 45_000],
];
const THINK_MS = 1000;
const RUNNING = 3;
const WAITING = 16;
const MINUTE = 60_000;
const REPLAY_LIMIT_MS = 30_000;
const LIVE_BOUND_MS =
  ((RUNNING + WAITING) * ROUND.reduce((sum, [, ms]) => sum + ms + THINK_MS, 0)) / LIVE.shortWidth;
const NEVER = (): boolean => false;

function counted(lanes: HeavyLanes, seen: string[]): HeavyLanes {
  return {
    take: (holder) => {
      seen.push(holder.label);
      return lanes.take(holder);
    },
  };
}

function rigOf(config: QueueConfig) {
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
  const sleeping = (ms: number): Op<void> =>
    op('sleeping')(async () => {
      await clock.sleep(ms);
    });
  return { clock, log, queue, sleeping, long, short };
}

async function replayOf(
  config: QueueConfig,
  cancel = false,
): Promise<{ readonly started: number | undefined; readonly ahead: number }> {
  const { clock, log, queue, sleeping } = rigOf(config);
  const gates = async (
    slot: string,
    steps: typeof ROUND,
    stopped: () => boolean,
  ): Promise<void> => {
    const sequence = {};
    for (const [gate, ms] of steps) {
      await run(
        queue.run(
          { kind: 'gate', slot, issue: 7, label: gate, gate, sequence },
          stopped,
          sleeping(ms),
        ),
      );
      await clock.sleep(THINK_MS);
    }
  };
  const all: Promise<void>[] = [];
  for (let at = 0; at < RUNNING + WAITING; at += 1) {
    all.push(gates(`slot-${String(at)}`, ROUND, NEVER));
    await clock.advance(1);
  }
  const queuedAt = clock.now();
  const mineOnly = ROUND.slice(0, 1);
  all.push(gates('measured', mineOnly, () => cancel && clock.now() - queuedAt >= POLL));
  await clock.advance(0);
  const mine = (event: string) =>
    log.events.find((each) => each.slot === 'measured' && each.event === event);
  let started: number | undefined;
  for (let waited = 0; waited < 30 * MINUTE; waited += POLL) {
    if (started === undefined && mine('heavy-started') !== undefined) started = waited;
    await clock.advance(POLL);
  }
  await Promise.all(all);
  return { started, ahead: Number(mine('heavy-queued')?.detail?.['ahead']) };
}

async function groupOf(gate: string): Promise<string> {
  const { clock, queue, sleeping, long, short } = rigOf(CONFIG.heavyQueue);
  const done = run(
    queue.run({ kind: 'gate', slot: 'a', issue: 7, label: gate, gate }, NEVER, sleeping(1)),
  );
  await clock.advance(0);
  await clock.advance(1);
  await done;
  return long.length > 0 && short.length === 0 ? 'long' : 'short';
}

rstest.setConfig({ testTimeout: REPLAY_LIMIT_MS });

describe('replay of a measured wait: unit tests generated from this BDD description: Given the heavyQueue block and the localGates of the config file of the repository, and three running gate rounds with sixteen waiting ones, as a run met them when its clean-room gate of five seconds queued with 19 jobs ahead, When the queue serves the rounds, Then every gate that uses many cores is in the long group and every other queued gate is in the short group, no finished gate keeps a lane, the clean room starts in a quarter of the time that the work ahead needs on the live widths, and a stopped wait ends (HVQ-100 to HVQ-103)', () => {
  it('[HVQ-100] the widths of the live run start the gate no later than the work ahead divided by the short lanes (valid)', async () => {
    const found = await replayOf(LIVE);
    expect(found.ahead).toBe(RUNNING + WAITING);
    expect(found.started).toBeLessThanOrEqual(LIVE_BOUND_MS);
  });

  it('[HVQ-101] the config of the repository starts the gate in a quarter of that time, and no later than the live widths do (valid)', async () => {
    const live = await replayOf(LIVE);
    const now = await replayOf(CONFIG.heavyQueue);
    expect(now.started).toBeLessThanOrEqual(LIVE_BOUND_MS / 4);
    expect(now.started).toBeLessThanOrEqual(live.started ?? 0);
  });

  it('[HVQ-102] a run that is stopped while it waits never starts the gate (exceptional)', async () => {
    expect((await replayOf(CONFIG.heavyQueue, true)).started).toBeUndefined();
  });

  it('[HVQ-103] each local gate of the config is known, the heavy ones take a long lane, the light ones a short lane, and at most three heavy gates run at once (valid, invalid)', async () => {
    const listed = [...(CONFIG.localGates?.red ?? []), ...(CONFIG.localGates?.green ?? [])];
    expect(
      listed.filter((gate) => ![...NOT_QUEUED, ...LIGHT, ...HEAVY].includes(gate)),
    ).toStrictEqual([]);
    expect(HEAVY.filter((gate) => !listed.includes(gate))).toStrictEqual([]);
    for (const gate of [...HEAVY, 'preflight']) expect(await groupOf(gate)).toBe('long');
    for (const gate of LIGHT) expect(await groupOf(gate)).toBe('short');
    expect(CONFIG.heavyQueue.width).toBeLessThanOrEqual(3);
    expect(CONFIG.heavyQueue.followWindowSeconds).toBe(0);
  });
});
