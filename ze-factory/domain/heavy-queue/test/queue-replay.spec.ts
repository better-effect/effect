import { describe, expect, it, rstest } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { CONFIG, LIVE, POLL, rigOf } from './support/queue-rig.ts';
import type { QueueConfig } from './support/queue-rig.ts';

const NOT_QUEUED: readonly string[] = [
  'clean-tree',
  'has-commits',
  'remote-moved',
  'red-scope',
  'main-merge',
  'closed-folders',
  'test-ids',
  'frozen-paths',
];
const LIGHT: readonly string[] = [
  'clean-room',
  'vocabulary',
  'red-proof',
  'red-repository',
  'red-coverage',
  'api-report',
  'green-repository',
  'repo-checks',
];
const HEAVY: readonly string[] = ['red-lint-types', 'lint-types'];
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

describe('replay of a measured wait: unit tests generated from this BDD description: Given the heavyQueue block and the localGates of the config file of the repository, and three running gate rounds with sixteen waiting ones, as a run met them when its clean-room gate of five seconds queued with 19 jobs ahead, When the queue serves the rounds, Then the gates that lint and typecheck for minutes are in the long group and every gate that ends within a minute is in the short group, no finished gate keeps a lane, the clean room starts in a quarter of the time that the work ahead needs on the live widths, and a stopped wait ends (HVQ-100 to HVQ-103)', () => {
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
