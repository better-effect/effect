import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { heavyQueue } from '../src/queue.ts';

const POLL = 500;
const CHECK_MS = 5000;

const STEP_MS: readonly number[] = [CHECK_MS, 20_000, 6000, 45_000];
const THINK_MS = 1000;
const RUNNING = 3;
const WAITING = 16;
const MINUTE = 60_000;
const NEVER = (): boolean => false;

interface Replay {
  readonly started: number | undefined;
  readonly ahead: number;
}

async function replayOf(
  shortWidth: number,
  chain: readonly number[],
  cancel = false,
): Promise<Replay> {
  const clock = fakeClock();
  const log = fakeLog();
  const queue = heavyQueue(
    { clock, log, lanes: memoryLanes(1), shortLanes: memoryLanes(shortWidth), pid: 1, home: '/h' },
    {
      width: 1,
      shortWidth,
      slowWaitMs: 600_000,
      pollMs: POLL,
      beatMs: 1e9,
      followWindowMs: 20_000,
    },
  );
  const sleeping = (ms: number): Op<void> =>
    op('sleeping')(async () => {
      await clock.sleep(ms);
    });
  const gates = async (
    slot: string,
    steps: readonly number[],
    stopped: () => boolean,
  ): Promise<void> => {
    const sequence = {};
    for (const [at, ms] of steps.entries()) {
      const label = `gate-${String(at)}`;
      await run(
        queue.run({ kind: 'gate', slot, issue: 7, label, sequence }, stopped, sleeping(ms)),
      );
      await clock.sleep(THINK_MS);
    }
  };
  const all: Promise<void>[] = [];
  for (let at = 0; at < RUNNING + WAITING; at += 1) {
    all.push(gates(`slot-${String(at)}`, chain, NEVER));
    await clock.advance(1);
  }
  const queuedAt = clock.now();
  all.push(gates('measured', [CHECK_MS], () => cancel && clock.now() - queuedAt >= MINUTE));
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

describe('replay of a measured wait: unit tests generated from this BDD description: Given three running gate rounds and sixteen waiting ones, as a run met them when its clean-room gate of five seconds queued with 19 jobs ahead, When the queue serves the rounds with the follow window set, Then no short lane stays idle between two gates, the wait is the work ahead divided by the lanes, five lanes cut it, and a stopped wait ends (HVQ-100 to HVQ-102)', () => {
  it('[HVQ-100] on three lanes the gate waits for the work ahead only: the window adds no idle time (valid)', async () => {
    const found = await replayOf(3, STEP_MS);
    const work = (RUNNING + WAITING) * STEP_MS.reduce((sum, ms) => sum + ms + THINK_MS, 0);
    expect(found.ahead).toBe(RUNNING + WAITING);
    expect(found.started).toBeLessThanOrEqual(work / 3);
  });

  it('[HVQ-101] five lanes start the gate in at most two thirds of the wait on three lanes (valid)', async () => {
    const three = await replayOf(3, STEP_MS);
    const five = await replayOf(5, STEP_MS);
    expect(five.started).toBeLessThanOrEqual(((three.started ?? 0) * 2) / 3);
  });

  it('[HVQ-102] a run that is stopped after a minute of waiting never starts the gate (exceptional)', async () => {
    expect((await replayOf(3, STEP_MS, true)).started).toBeUndefined();
  });
});
