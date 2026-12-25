import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { HeavyLanes } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { heavyQueue } from '../src/queue.ts';
import {
  DEFAULT_MAX_PASSED,
  aheadOf,
  drop,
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

function rigOf(
  maxPassed?: number,
  width = 1,
  shortLanes: HeavyLanes = memoryLanes(SHORT_LANES),
  askMs = 0,
) {
  const clock = fakeClock();
  const log = fakeLog();
  const longLanes = memoryLanes(width);
  const slowLanes: HeavyLanes = {
    take: (holder) =>
      op<{ errors: StateError }>('slow-take')(async (ctx) => {
        await clock.sleep(askMs);
        return ctx.use(longLanes.take(holder));
      }),
  };
  const queue = heavyQueue(
    {
      clock,
      log,
      lanes: askMs > 0 ? slowLanes : longLanes,
      shortLanes,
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

const STEP = 100;
const PHASE = 4 * STEP;

async function passFinely(rig: ReturnType<typeof rigOf>, ms: number): Promise<void> {
  for (let gone = 0; gone < ms; gone += STEP) {
    await rig.clock.advance(STEP);
    await rig.clock.advance(0);
  }
}

async function oneSharedLane(maxPassed: number) {
  const shortLanes = memoryLanes(SHORT_LANES);
  for (let lane = 1; lane < SHORT_LANES; lane += 1) {
    await run(
      shortLanes.take({
        pid: 20,
        home: '/other',
        kind: 'gate',
        slot: `other-${String(lane)}`,
        issue: 1,
        label: 'lint',
        since: 0,
      }),
    );
  }
  const rig = rigOf(maxPassed, 1, shortLanes);
  const slots = ['a', 'b'].map(async (slot) => {
    for (let job = 0; job < 3; job += 1) {
      await run(rig.queue.run(command(slot), NEVER, rig.sleeping(SECOND)));
    }
  });
  await passFinely(rig, PHASE);
  return { rig, slots };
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

describe('no job starves in the heavy queue: unit tests generated from this BDD description: Given slots whose models ask for one command after the other with the flag follows, as in the live run of 2026-12-24, When a newly claimed slot queues the first step of its prepare, Then at most a fixed number of later jobs may start before it, a short lane never stays empty for a slot that might come back, a background job has the same bound, a job that was passed too often also takes a lane that a follow window holds, a job whose own slot runs is not counted as passed, an overdue job that takes a reserved lane uses that reservation up, so the reservations never exceed the lanes, and the first reservation to end is one that no rerun waits for, while an overdue job can start no job that is not overdue asks for a lane, so another runner that holds lanes does not make it wait longer, an overdue job that leaves the queue holds nobody back, and the start event tells the kind, the label and how often the job was passed (HVQ-100 to HVQ-113 and HVQ-128)', () => {
  it('[HVQ-121] a room prepare starts within two minutes while eight slots keep the three short lanes full with commands that follow (valid)', async () => {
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

  it('[HVQ-122] a short lane that a slot freed goes to the next waiting slot after one poll, whatever the follow window is (valid)', async () => {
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

  it('[HVQ-123] a bound of 0 starts the jobs in the order in which they queued, also before a job that follows (valid)', () => {
    const fresh = added(emptyQueue(0), PREPARE);
    const follow = added(fresh.state, command('a'));
    expect(mayStart(follow.state, fresh.job.id, 1)).toBe(true);
    expect(mayStart(follow.state, follow.job.id, 1)).toBe(false);
    expect(aheadOf(follow.state, follow.job.id)).toBe(1);
  });

  it('[HVQ-124] a following job may pass a waiting job up to the bound and then waits behind it (valid, invalid)', () => {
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

  it('[HVQ-128] with both long lanes kept for two slots an overdue preflight that takes its lane first ends the window that no rerun waits for, so the waiting rerun of the older window starts beside it (exceptional)', async () => {
    const rig = rigOf(1, 2, memoryLanes(SHORT_LANES), SECOND);
    const jobs = [
      run(rig.queue.run(preflight('a'), NEVER, rig.sleeping(SECOND))),
      run(rig.queue.run(preflight('b'), NEVER, rig.sleeping(2 * SECOND))),
    ];
    await rig.pass(4 * SECOND);
    jobs.push(run(rig.queue.run(preflight('c'), NEVER, rig.sleeping(8 * SECOND))));
    await rig.pass(POLL);
    jobs.push(run(rig.queue.run(preflight('b', true), NEVER, rig.sleeping(STEP))));
    await passFinely(rig, SECOND + 2 * STEP);
    expect([rig.startsOf('b').length, rig.startsOf('c').length]).toStrictEqual([2, 0]);
    jobs.push(run(rig.queue.run(preflight('a', true), NEVER, rig.sleeping(SECOND))));
    await rig.pass(3 * SECOND);
    expect([rig.startsOf('c').length, rig.startsOf('a').length]).toStrictEqual([1, 2]);
    await rig.pass(WINDOW + 8 * SECOND);
    await Promise.all(jobs);
  });

  it('[HVQ-111] with one lane left by another runner an overdue job gets the next free lane although later jobs poll first after each release (valid)', async () => {
    const { rig, slots } = await oneSharedLane(2);
    const prepare = run(rig.queue.run(PREPARE, NEVER, rig.sleeping(SECOND)));
    await passFinely(rig, 20 * SECOND);
    await Promise.all([...slots, prepare]);
    expect(rig.startsOf(PREPARE.slot)).toMatchObject([{ detail: { passed: 2 } }]);
    expect([...rig.startsOf('a'), ...rig.startsOf('b')]).toHaveLength(6);
  });

  it('[HVQ-112] an overdue job holds back the later jobs of its group on a free lane, and holds back nobody after it left, while its own slot runs or in the other group (valid, invalid)', () => {
    const fresh = added(emptyQueue(1), PREPARE);
    const passing = added(fresh.state, command('a'));
    const overdue = end(start(passing.state, passing.job.id), passing.job.id);
    const late = added(overdue, command('b'));
    expect(mayStart(late.state, late.job.id, SHORT_LANES)).toBe(false);
    expect(mayStart(late.state, fresh.job.id, SHORT_LANES)).toBe(true);
    expect(mayStart(drop(late.state, fresh.job.id), late.job.id, SHORT_LANES)).toBe(true);
    expect(mayStart(start(late.state, fresh.job.id), late.job.id, SHORT_LANES)).toBe(true);
    const own = added(late.state, command(PREPARE.slot));
    expect(mayStart(start(own.state, own.job.id), late.job.id, SHORT_LANES)).toBe(true);
    const long = enqueue(late.state, preflight('c'), 0, 'long');
    expect(mayStart(long.state, long.job.id, 1)).toBe(true);
  });

  it('[HVQ-113] an overdue job that is cancelled while it waits for the shared lane is dropped and the later jobs go on (exceptional)', async () => {
    const { rig, slots } = await oneSharedLane(1);
    let cancelled = false;
    const prepare = run(rig.queue.run(PREPARE, () => cancelled, rig.sleeping(SECOND)));
    await passFinely(rig, 2 * SECOND);
    cancelled = true;
    await passFinely(rig, 20 * SECOND);
    await Promise.all([...slots, prepare]);
    expect(rig.startsOf(PREPARE.slot)).toStrictEqual([]);
    expect([...rig.startsOf('a'), ...rig.startsOf('b')]).toHaveLength(6);
  });
});
