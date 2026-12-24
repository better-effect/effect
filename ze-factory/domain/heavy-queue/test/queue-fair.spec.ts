import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { heavyQueue } from '../src/queue.ts';
import {
  DEFAULT_MAX_PASSED,
  aheadOf,
  emptyQueue,
  end,
  enqueue,
  isOverdue,
  latestOf,
  mayStart,
  start,
} from '../src/queue-state.ts';
import type { HeavyRequest, QueueState } from '../src/queue-state.ts';

const POLL = 500;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const WINDOW = 20 * SECOND;
const SHORT_LANES = 3;
const LIVE_SLOTS = 8;
const NEVER = (): boolean => false;

const PREPARE: HeavyRequest = {
  kind: 'prepare',
  slot: 'fresh',
  issue: 9,
  label: 'pnpm install --frozen-lockfile --prefer-offline',
};

function command(slot: string): HeavyRequest {
  return { kind: 'request', slot, issue: 7, label: 'node rstest.js run', follows: true };
}

function preflight(slot: string, follows = false): HeavyRequest {
  return {
    kind: 'gate',
    slot,
    issue: 7,
    label: `${slot}.log`,
    gate: 'preflight',
    ...(follows ? { follows: true } : {}),
  };
}

function rigOf(maxPassed?: number, width = 1) {
  const clock = fakeClock();
  const log = fakeLog();
  const queue = heavyQueue(
    {
      clock,
      log,
      lanes: memoryLanes(width),
      shortLanes: memoryLanes(SHORT_LANES),
      pid: 10,
      home: '/h',
    },
    {
      width,
      shortWidth: SHORT_LANES,
      slowWaitMs: MINUTE * 60,
      pollMs: POLL,
      beatMs: MINUTE * 60,
      followWindowMs: WINDOW,
      ...(maxPassed === undefined ? {} : { maxPassed }),
    },
  );
  const sleeping = (ms: number): Op<string> =>
    op('sleeping')(async () => {
      await clock.sleep(ms);
      return 'v';
    });
  const pass = async (ms: number): Promise<void> => {
    for (let gone = 0; gone < ms; gone += POLL) {
      await clock.advance(POLL);
      await clock.advance(0);
    }
  };
  const startsOf = (slot: string) =>
    log.events.filter((event) => event.slot === slot && event.event === 'heavy-started');
  return { clock, log, queue, sleeping, pass, startsOf };
}

function busyTeam(rig: ReturnType<typeof rigOf>) {
  const working = { on: true };
  const loop = async (slot: string): Promise<void> => {
    while (working.on) await run(rig.queue.run(command(slot), NEVER, rig.sleeping(5 * SECOND)));
  };
  const loops = Array.from({ length: LIVE_SLOTS }, async (_, at) => loop(`live-${String(at)}`));
  return {
    stop: async (): Promise<void> => {
      working.on = false;
      await rig.pass(2 * MINUTE);
      await Promise.all(loops);
    },
  };
}

async function displacedBy(rig: ReturnType<typeof rigOf>): Promise<readonly Promise<unknown>[]> {
  const first = run(rig.queue.run(preflight('a'), NEVER, rig.sleeping(SECOND)));
  await rig.pass(POLL);
  const overdue = run(rig.queue.run(preflight('b'), NEVER, rig.sleeping(SECOND)));
  await rig.pass(SECOND);
  const rerun = run(rig.queue.run(preflight('a', true), NEVER, rig.sleeping(SECOND)));
  await rig.pass(4 * SECOND);
  expect(rig.startsOf('a')).toHaveLength(2);
  expect(rig.startsOf('b')).toHaveLength(1);
  return [first, overdue, rerun];
}

function added(state: QueueState, request: HeavyRequest) {
  const entered = enqueue(state, request, 0);
  return { state: entered.state, job: entered.job };
}

describe('no job starves in the heavy queue: unit tests generated from this BDD description: Given slots whose models ask for one command after the other with the flag follows, as in the live run of 2026-12-24, When a newly claimed slot queues the first step of its prepare, Then at most a fixed number of later jobs may start before it, a short lane never stays empty for a slot that might come back, a background job has the same bound, a job that was passed too often also takes a lane that a follow window holds, a job whose own slot runs is not counted as passed, an overdue job that takes a reserved lane uses that reservation up, so the reservations never exceed the lanes, and the start event tells the kind, the label and how often the job was passed (HVQ-100 to HVQ-110)', () => {
  it('[HVQ-100] a room prepare starts within two minutes while eight slots keep the three short lanes full with commands that follow (valid)', async () => {
    const rig = rigOf();
    const team = busyTeam(rig);
    await rig.pass(10 * SECOND);
    const prepare = run(rig.queue.run(PREPARE, NEVER, rig.sleeping(SECOND)));
    await rig.pass(2 * MINUTE);
    const starts = rig.startsOf(PREPARE.slot);
    await team.stop();
    await prepare;
    expect(starts).toHaveLength(1);
    expect(starts[0]?.detail).toMatchObject({ kind: 'prepare', label: PREPARE.label });
    expect(starts[0]?.detail?.['passed']).toBeGreaterThanOrEqual(DEFAULT_MAX_PASSED);
    expect(starts[0]?.detail?.['passed']).toBeLessThan(DEFAULT_MAX_PASSED + SHORT_LANES);
  });

  it('[HVQ-101] a short lane that a slot freed goes to the next waiting slot after one poll, whatever the follow window is (valid)', async () => {
    const rig = rigOf();
    const slots = ['a', 'b', 'c'];
    const first = slots.map(async (slot) =>
      run(rig.queue.run(command(slot), NEVER, rig.sleeping(SECOND))),
    );
    await rig.pass(POLL);
    const prepare = run(rig.queue.run(PREPARE, NEVER, rig.sleeping(SECOND)));
    await rig.pass(3 * SECOND);
    expect(rig.startsOf(PREPARE.slot)).toHaveLength(1);
    await Promise.all([...first, prepare]);
  });

  it('[HVQ-102] a bound of 0 starts the jobs in the order in which they queued, also before a job that follows (valid)', () => {
    const fresh = added(emptyQueue(0), PREPARE);
    const follow = added(fresh.state, command('a'));
    expect(mayStart(follow.state, fresh.job.id, 1)).toBe(true);
    expect(mayStart(follow.state, follow.job.id, 1)).toBe(false);
    expect(aheadOf(follow.state, follow.job.id)).toBe(1);
  });

  it('[HVQ-103] a following job may pass a waiting job up to the bound and then waits behind it (valid, invalid)', () => {
    let state = emptyQueue(2);
    const fresh = added(state, PREPARE);
    state = fresh.state;
    for (const slot of ['a', 'b']) {
      const follow = added(state, command(slot));
      expect(mayStart(follow.state, follow.job.id, 1)).toBe(true);
      state = end(start(follow.state, follow.job.id), follow.job.id);
    }
    const late = added(state, command('c'));
    expect(isOverdue(late.state, latestOf(late.state, fresh.job))).toBe(true);
    expect(mayStart(late.state, late.job.id, 1)).toBe(false);
    expect(mayStart(late.state, fresh.job.id, 1)).toBe(true);
  });

  it('[HVQ-104] a background job that was passed up to the bound goes before a claimed slot (valid)', () => {
    const ahead = added(emptyQueue(1), { ...PREPARE, slot: 'ahead', background: true });
    const claimed = added(ahead.state, PREPARE);
    expect(mayStart(claimed.state, claimed.job.id, 1)).toBe(true);
    const after = end(start(claimed.state, claimed.job.id), claimed.job.id);
    const next = added(after, { ...PREPARE, slot: 'other' });
    expect(mayStart(next.state, ahead.job.id, 1)).toBe(true);
    expect(mayStart(next.state, next.job.id, 1)).toBe(false);
  });

  it('[HVQ-105] a job whose own slot runs, an older job that starts and a job of the other group do not count as a pass (invalid)', () => {
    const running = added(emptyQueue(), command('a'));
    const own = added(start(running.state, running.job.id), command('a'));
    const long = enqueue(own.state, preflight('b'), 0, 'long');
    const older = added(long.state, command('c'));
    const newer = added(older.state, command('d'));
    const passedBy = (state: QueueState) =>
      [own.job, long.job, newer.job].map((job) => latestOf(state, job).passed);
    expect(passedBy(start(newer.state, older.job.id))).toStrictEqual([0, 0, 0]);
    expect(latestOf(start(newer.state, newer.job.id), older.job).passed).toBe(1);
  });

  it('[HVQ-106] a job that left the line keeps the facts it had, and an unknown id starts nothing (exceptional)', () => {
    const one = added(emptyQueue(), PREPARE);
    const gone = start(one.state, one.job.id);
    expect(latestOf(gone, one.job)).toBe(one.job);
    expect(start(gone, 99)).toBe(gone);
  });

  it('[HVQ-107] a preflight that was passed up to the bound takes the long lane although a follow window is open (exceptional)', async () => {
    const rig = rigOf(1);
    const first = run(rig.queue.run(preflight('a'), NEVER, rig.sleeping(SECOND)));
    await rig.pass(POLL);
    const other = run(rig.queue.run(preflight('b'), NEVER, rig.sleeping(SECOND)));
    await rig.pass(SECOND);
    await first;
    const rerun = run(rig.queue.run(preflight('a', true), NEVER, rig.sleeping(SECOND)));
    await rig.pass(2 * SECOND);
    await rerun;
    expect(rig.startsOf('a')).toHaveLength(2);
    await rig.pass(SECOND);
    expect(rig.startsOf('b')).toHaveLength(1);
    await rig.pass(SECOND);
    await other;
  });

  it('[HVQ-108] with one long lane an overdue preflight uses up the window that it passed, so its own rerun starts at once (valid)', async () => {
    const rig = rigOf(1);
    const jobs = await displacedBy(rig);
    const rerun = run(rig.queue.run(preflight('b', true), NEVER, rig.sleeping(SECOND)));
    await rig.pass(POLL);
    expect(rig.startsOf('b')).toHaveLength(2);
    await rig.pass(2 * SECOND);
    await Promise.all([...jobs, rerun]);
  });

  it('[HVQ-109] with two long lanes and one long job an overdue preflight on the reserved lane uses the window up, so its own rerun starts at once (valid)', async () => {
    const rig = rigOf(1, 2);
    const busy = run(rig.queue.run(preflight('c'), NEVER, rig.sleeping(MINUTE)));
    await rig.pass(POLL);
    const jobs = await displacedBy(rig);
    const rerun = run(rig.queue.run(preflight('b', true), NEVER, rig.sleeping(SECOND)));
    await rig.pass(POLL);
    expect(rig.startsOf('b')).toHaveLength(2);
    await rig.pass(MINUTE);
    await Promise.all([...jobs, busy, rerun]);
  });

  it('[HVQ-110] with two long lanes an overdue preflight that takes the free lane leaves the window of the other slot, whose rerun starts beside it (exceptional)', async () => {
    const rig = rigOf(0, 2);
    const first = run(rig.queue.run(preflight('a'), NEVER, rig.sleeping(SECOND)));
    await rig.pass(2 * SECOND);
    await first;
    const other = run(rig.queue.run(preflight('b'), NEVER, rig.sleeping(5 * SECOND)));
    await rig.pass(POLL);
    expect(rig.startsOf('b')).toHaveLength(1);
    expect(rig.queue.spare?.('long')).toBe(false);
    const rerun = run(rig.queue.run(preflight('a', true), NEVER, rig.sleeping(SECOND)));
    await rig.pass(POLL);
    expect(rig.startsOf('a')).toHaveLength(2);
    await rig.pass(5 * SECOND);
    await Promise.all([other, rerun]);
  });
});
