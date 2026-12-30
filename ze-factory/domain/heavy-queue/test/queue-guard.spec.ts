import { describe, expect, it } from '@rstest/core';
import { fakeClock, ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HeavyLanes, LaneTaken } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { heavyQueue } from '../src/queue.ts';
import { heldDetail, holdOf } from '../src/queue-guard.ts';
import type { GuardRule, GuardView } from '../src/queue-guard.ts';
import { enqueue, emptyQueue } from '../src/queue-state.ts';
import type { HeavyJob, HeavyRequest } from '../src/queue-state.ts';

const POLL = 500;
const NEVER = (): boolean => false;
const LONG_RUN = 10_000;

function preflight(slot: string, follows = false): HeavyRequest {
  return {
    kind: 'gate',
    slot,
    issue: 7,
    label: `${slot}-cmd`,
    gate: 'preflight',
    ...(follows ? { follows: true } : {}),
  };
}

function shortGate(slot: string): HeavyRequest {
  return { kind: 'gate', slot, issue: 7, label: `${slot}-lint`, gate: 'vocabulary' };
}

function prepare(slot: string): HeavyRequest {
  return { kind: 'prepare', slot, issue: 7, label: `${slot}-install` };
}

function fakeLanes(width: number): HeavyLanes {
  const held = new Set<number>();
  const takeLane = (): LaneTaken | undefined => {
    for (let lane = 0; lane < width; lane += 1) {
      if (!held.has(lane)) {
        held.add(lane);
        return {
          lane,
          release: () => async () => {
            held.delete(lane);
            return Promise.resolve(ok(undefined));
          },
          refresh: () => async () => Promise.resolve(ok(undefined)),
        };
      }
    }
    return undefined;
  };
  return { take: () => async () => Promise.resolve(ok(takeLane())) };
}

interface RigInput {
  readonly loadLimit?: number;
  readonly staggerMs?: number;
  readonly load?: () => number;
  readonly width?: number;
  readonly maxPassed?: number;
  readonly lanes?: HeavyLanes;
}

function rigOf(input: RigInput = {}) {
  const clock = fakeClock();
  const log = fakeLog();
  const shown = { value: 0 };
  const width = input.width ?? 4;
  const load = input.load ?? ((): number => shown.value);
  const queue = heavyQueue(
    {
      clock,
      log,
      lanes: input.lanes ?? fakeLanes(width),
      shortLanes: fakeLanes(4),
      pid: 10,
      home: '/h',
      load,
    },
    {
      width,
      shortWidth: 4,
      slowWaitMs: 600_000,
      pollMs: POLL,
      beatMs: 1_000_000,
      ...(input.loadLimit === undefined ? {} : { loadLimit: input.loadLimit }),
      ...(input.staggerMs === undefined ? {} : { staggerMs: input.staggerMs }),
      ...(input.maxPassed === undefined ? {} : { maxPassed: input.maxPassed }),
    },
  );
  const sleeping = (ms: number, value: string): Op<string> =>
    op('sleeping')(async () => {
      await clock.sleep(ms);
      return value;
    });
  const events = (slot: string): readonly string[] =>
    log.events.filter((event) => event.slot === slot).map((event) => event.event);
  const held = (slot: string) =>
    log.events.filter((event) => event.slot === slot && event.event === 'heavy-held');
  const polls = async (count: number): Promise<void> => {
    for (let n = 0; n < count; n += 1) await clock.advance(POLL);
  };
  return { clock, log, queue, shown, sleeping, events, held, polls };
}

async function heldOverdue(rig: ReturnType<typeof rigOf>): Promise<readonly Promise<unknown>[]> {
  rig.shown.value = 0.9;
  const jobs = [
    run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
    run(rig.queue.run(preflight('two'), NEVER, rig.sleeping(1, 'b'))),
    run(rig.queue.run(preflight('three', true), NEVER, rig.sleeping(1, 'c'))),
  ];
  await rig.polls(4);
  expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-held']);
  expect(rig.events('three')).toContain('heavy-ended');
  return jobs;
}

function refusingLanes(width: number) {
  const inner = fakeLanes(width);
  const asked: string[] = [];
  const other = { refuses: false };
  const lanes: HeavyLanes = {
    take: (holder) => {
      asked.push(holder.slot);
      return other.refuses && holder.follows !== true
        ? async () => Promise.resolve(ok(undefined))
        : inner.take(holder);
    },
  };
  return { asked, other, lanes };
}

function jobOf(request: HeavyRequest): HeavyJob {
  return enqueue(emptyQueue(), request, 0, request.gate === 'preflight' ? 'long' : 'short').job;
}

const RULE: GuardRule = { loadLimit: 0.75, staggerMs: 90_000, load: () => 0.5 };
const VIEW: GuardView = { running: 1, lastStart: 0, now: 1000 };
const NONE = Number.NEGATIVE_INFINITY;

describe('long lane guard: unit tests generated from this BDD description: Given a heavy queue with a fake clock, fake lanes and a fake load, When a second preflight meets a running preflight under a load limit or a stagger time, or a job meets no guard, Then the second preflight waits while the load is at the limit or above it or the last start is too near, starts when the load drops or the time has passed, always starts when no preflight runs, is held and logged once, an overdue preflight that the guard or the host holds keeps no follow-up job from a free lane but keeps a later preflight from asking, and a short job, a follow-up job and a queue with the guard off are never held', () => {
  it('[HVQ-51] with no load limit and no stagger, a second preflight starts at once at any load and logs no heavy-held (valid)', async () => {
    const rig = rigOf();
    rig.shown.value = 9;
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
      run(rig.queue.run(preflight('two'), NEVER, rig.sleeping(LONG_RUN, 'b'))),
    ];
    await rig.clock.advance(0);
    expect(rig.events('one')).toStrictEqual(['heavy-queued', 'heavy-started']);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-started']);
    await rig.clock.advance(LONG_RUN);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(['ok', 'ok']);
  });

  it('[HVQ-52] a second preflight waits while the load is at the limit or above it, logs heavy-held once with the label, the reason load and the load, and starts at the poll after the load drops (valid)', async () => {
    const rig = rigOf({ loadLimit: 0.75 });
    rig.shown.value = 0.9;
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
      run(rig.queue.run(preflight('two'), NEVER, rig.sleeping(1, 'b'))),
    ];
    await rig.clock.advance(0);
    expect(rig.events('one')).toStrictEqual(['heavy-queued', 'heavy-started']);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-held']);
    expect(rig.held('two')).toStrictEqual([
      {
        slot: 'two',
        event: 'heavy-held',
        detail: { job: '0-10-2', label: 'two-cmd', why: 'load', load: 0.9 },
      },
    ]);
    await rig.polls(3);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-held']);
    rig.shown.value = 0.2;
    await rig.polls(1);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-held', 'heavy-started']);
    await rig.clock.advance(1);
    await rig.clock.advance(LONG_RUN);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(['ok', 'ok']);
  });

  it('[HVQ-53] a load exactly at the limit holds the second preflight and a load just under it lets it start (exceptional)', async () => {
    const rig = rigOf({ loadLimit: 0.75 });
    rig.shown.value = 0.75;
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
      run(rig.queue.run(preflight('two'), NEVER, rig.sleeping(1, 'b'))),
    ];
    await rig.clock.advance(0);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-held']);
    rig.shown.value = 0.74;
    await rig.polls(1);
    expect(rig.events('two')).toContain('heavy-started');
    await rig.clock.advance(1);
    await rig.clock.advance(LONG_RUN);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(['ok', 'ok']);
  });

  it('[HVQ-54] with a stagger of 2000 ms and no load limit, a second preflight waits for the stagger, logs heavy-held with the reason stagger, and starts at the first poll after the time has passed (valid)', async () => {
    const rig = rigOf({ staggerMs: 2000 });
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
      run(rig.queue.run(preflight('two'), NEVER, rig.sleeping(1, 'b'))),
    ];
    await rig.clock.advance(0);
    expect(rig.held('two').map((event) => event.detail)).toStrictEqual([
      { job: '0-10-2', label: 'two-cmd', why: 'stagger', load: 0 },
    ]);
    await rig.polls(3);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-held']);
    await rig.polls(1);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-held', 'heavy-started']);
    await rig.clock.advance(1);
    await rig.clock.advance(LONG_RUN);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(['ok', 'ok']);
  });

  it('[HVQ-55] the stagger counts from the last start of a long job, so a third preflight waits a full stagger after the second one (valid)', async () => {
    const rig = rigOf({ staggerMs: 1000 });
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
      run(rig.queue.run(preflight('two'), NEVER, rig.sleeping(LONG_RUN, 'b'))),
      run(rig.queue.run(preflight('three'), NEVER, rig.sleeping(LONG_RUN, 'c'))),
    ];
    await rig.clock.advance(0);
    await rig.polls(2);
    expect(rig.events('two')).toContain('heavy-started');
    expect(rig.events('three')).not.toContain('heavy-started');
    await rig.polls(1);
    expect(rig.events('three')).not.toContain('heavy-started');
    await rig.polls(1);
    expect(rig.events('three')).toContain('heavy-started');
    await rig.clock.advance(LONG_RUN);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(['ok', 'ok', 'ok']);
  });

  it('[HVQ-56] the first preflight starts at any load and with any stagger when no long job runs (exceptional)', async () => {
    const rig = rigOf({ loadLimit: 0.1, staggerMs: 1_000_000 });
    rig.shown.value = 50;
    const done = run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(1, 'a')));
    await rig.clock.advance(0);
    expect(rig.events('one')).toStrictEqual(['heavy-queued', 'heavy-started']);
    await rig.clock.advance(1);
    expect((await done).kind).toBe('ok');
  });

  it('[HVQ-57] a waiting preflight starts when the running one ends, although the load is high and the stagger has not passed (exceptional)', async () => {
    const rig = rigOf({ loadLimit: 0.5, staggerMs: 1_000_000 });
    rig.shown.value = 5;
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(300, 'a'))),
      run(rig.queue.run(preflight('two'), NEVER, rig.sleeping(1, 'b'))),
    ];
    await rig.clock.advance(0);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-held']);
    await rig.clock.advance(300);
    await rig.polls(2);
    expect(rig.events('two')).toContain('heavy-started');
    await rig.clock.advance(1);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(['ok', 'ok']);
  });

  it('[HVQ-58] a job with the flag follows is held by neither the load nor the stagger and does not set the time of the last long start (valid)', async () => {
    const rig = rigOf({ loadLimit: 0.5, staggerMs: 5000 });
    rig.shown.value = 5;
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
      run(rig.queue.run(preflight('two', true), NEVER, rig.sleeping(LONG_RUN, 'b'))),
    ];
    await rig.clock.advance(0);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-started']);
    expect(rig.held('two')).toStrictEqual([]);
    rig.shown.value = 0.1;
    await rig.clock.advance(0);
    const third = run(rig.queue.run(preflight('three'), NEVER, rig.sleeping(1, 'c')));
    await rig.clock.advance(0);
    expect(rig.events('three')).toStrictEqual(['heavy-queued', 'heavy-held']);
    await rig.polls(10);
    expect(rig.events('three')).toContain('heavy-started');
    await rig.clock.advance(1);
    await rig.clock.advance(LONG_RUN);
    expect((await Promise.all([...jobs, third])).map((done) => done.kind)).toStrictEqual([
      'ok',
      'ok',
      'ok',
    ]);
  });

  it('[HVQ-59] the short group is never held: a prepare job and a short gate start beside a running preflight at a high load with a stagger (valid)', async () => {
    const rig = rigOf({ loadLimit: 0.5, staggerMs: 100_000 });
    rig.shown.value = 5;
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
      run(rig.queue.run(prepare('two'), NEVER, rig.sleeping(1, 'b'))),
      run(rig.queue.run(shortGate('three'), NEVER, rig.sleeping(1, 'c'))),
      run(rig.queue.run(prepare('four'), NEVER, rig.sleeping(1, 'd'))),
    ];
    await rig.clock.advance(0);
    for (const slot of ['two', 'three', 'four']) {
      expect(rig.events(slot)).toStrictEqual(['heavy-queued', 'heavy-started']);
    }
    await rig.clock.advance(1);
    await rig.clock.advance(LONG_RUN);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual([
      'ok',
      'ok',
      'ok',
      'ok',
    ]);
  });

  it('[HVQ-60] a held job logs heavy-held once however many polls it waits, and a job that waits behind it logs its own one (valid)', async () => {
    const rig = rigOf({ loadLimit: 0.5 });
    rig.shown.value = 0.9;
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
      run(rig.queue.run(preflight('two'), NEVER, rig.sleeping(1, 'b'))),
      run(rig.queue.run(preflight('three'), NEVER, rig.sleeping(1, 'c'))),
    ];
    await rig.clock.advance(0);
    await rig.polls(8);
    expect(rig.held('two')).toHaveLength(1);
    expect(rig.held('three')).toHaveLength(1);
    expect(rig.held('one')).toHaveLength(0);
    rig.shown.value = 0.1;
    await rig.polls(2);
    await rig.clock.advance(1);
    await rig.clock.advance(LONG_RUN);
    await rig.polls(2);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(['ok', 'ok', 'ok']);
    expect(rig.held('two')).toHaveLength(1);
  });

  it('[HVQ-61] a load limit with no load reader, and a load that is not a number, hold nothing (invalid, exceptional)', async () => {
    const plain = heavyQueue(
      {
        clock: fakeClock(),
        log: fakeLog(),
        lanes: fakeLanes(2),
        shortLanes: fakeLanes(2),
        pid: 1,
        home: '/h',
      },
      { width: 2, slowWaitMs: 1000, loadLimit: 0.5 },
    );
    expect(plain.waitingSince('x')).toBeUndefined();
    const rig = rigOf({ loadLimit: 0.5, load: () => Number.NaN });
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
      run(rig.queue.run(preflight('two'), NEVER, rig.sleeping(LONG_RUN, 'b'))),
    ];
    await rig.clock.advance(0);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-started']);
    await rig.clock.advance(LONG_RUN);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(['ok', 'ok']);
  });

  it('[HVQ-62] a waiter that is cancelled while held is dropped and logs its heavy-held once (exceptional)', async () => {
    const rig = rigOf({ loadLimit: 0.5 });
    rig.shown.value = 0.9;
    let stop = false;
    const jobs = [
      run(rig.queue.run(preflight('one'), NEVER, rig.sleeping(LONG_RUN, 'a'))),
      run(rig.queue.run(preflight('two'), () => stop, rig.sleeping(1, 'b'))),
    ];
    await rig.clock.advance(0);
    stop = true;
    await rig.polls(1);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-held', 'heavy-dropped']);
    await rig.clock.advance(LONG_RUN);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(['ok', 'ok']);
  });
});

describe('queue guard rule: unit tests generated from this BDD description: Given a guard rule with a load limit, a stagger time and a load reader, When holdOf looks at a job with a count of running long jobs and the time of the last long start, Then it names the reason stagger or load for a long job that must wait, returns nothing for a short job, a follow-up job, a lone long job or a rule that is off, and heldDetail rounds the load to two digits', () => {
  it('[HVQ-126] a follow-up job takes the free lane beside an overdue preflight that the load holds, and the preflight starts when the load drops (valid)', async () => {
    const rig = rigOf({ loadLimit: 0.75, width: 2, maxPassed: 1 });
    const jobs = await heldOverdue(rig);
    const rerun = run(rig.queue.run(preflight('four', true), NEVER, rig.sleeping(1, 'd')));
    await rig.polls(2);
    expect(rig.events('four')).toStrictEqual(['heavy-queued', 'heavy-started', 'heavy-ended']);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-held']);
    rig.shown.value = 0.2;
    await rig.polls(2);
    expect(rig.events('two')).toContain('heavy-started');
    await rig.clock.advance(LONG_RUN);
    await Promise.all([...jobs, rerun]);
  });

  it('[HVQ-127] while the host refuses an overdue preflight because another runner holds a lane at a high load, a follow-up job takes the free lane and a later preflight does not ask (exceptional)', async () => {
    const host = refusingLanes(2);
    const rig = rigOf({ loadLimit: 0.75, width: 2, maxPassed: 1, lanes: host.lanes });
    const jobs = await heldOverdue(rig);
    host.other.refuses = true;
    await rig.clock.advance(LONG_RUN);
    await rig.polls(2);
    const rerun = run(rig.queue.run(preflight('four', true), NEVER, rig.sleeping(1, 'd')));
    const later = run(rig.queue.run(preflight('five'), NEVER, rig.sleeping(1, 'e')));
    await rig.polls(3);
    expect(rig.events('four')).toStrictEqual(['heavy-queued', 'heavy-started', 'heavy-ended']);
    expect(rig.events('two')).not.toContain('heavy-started');
    expect(host.asked.filter((slot) => slot === 'two').length).toBeGreaterThan(1);
    expect(host.asked).not.toContain('five');
    host.other.refuses = false;
    await rig.polls(6);
    expect(host.asked.slice(-2)).toStrictEqual(['two', 'five']);
    await Promise.all([...jobs, later, rerun]);
  });

  it('[HVQ-63] holdOf names stagger before load, load when the stagger has passed, and nothing when both are fine (valid)', () => {
    const job = jobOf(preflight('one'));
    expect(holdOf(job, RULE, VIEW)).toStrictEqual({ why: 'stagger', load: 0.5 });
    expect(holdOf(job, RULE, { ...VIEW, now: 90_000 })).toBeUndefined();
    expect(holdOf(job, { ...RULE, load: () => 0.75 }, { ...VIEW, now: 90_000 })).toStrictEqual({
      why: 'load',
      load: 0.75,
    });
    expect(holdOf(job, RULE, { ...VIEW, lastStart: NONE })).toBeUndefined();
  });

  it('[HVQ-64] holdOf returns nothing for a short job, a job that follows, a lone long job and a rule that is off (invalid)', () => {
    const view: GuardView = { running: 1, lastStart: 999, now: 1000 };
    const busy: GuardRule = { loadLimit: 0.1, staggerMs: 90_000, load: () => 9 };
    expect(holdOf(jobOf(preflight('one')), busy, view)).toStrictEqual({ why: 'stagger', load: 9 });
    expect(holdOf(jobOf(prepare('one')), busy, view)).toBeUndefined();
    expect(holdOf(jobOf(shortGate('one')), busy, view)).toBeUndefined();
    expect(holdOf(jobOf(preflight('one', true)), busy, view)).toBeUndefined();
    expect(holdOf(jobOf(preflight('one')), busy, { ...view, running: 0 })).toBeUndefined();
    expect(
      holdOf(jobOf(preflight('one')), { loadLimit: 0, staggerMs: 0, load: () => 9 }, view),
    ).toBeUndefined();
  });

  it('[HVQ-65] holdOf does not call the load reader when the rule is off, and heldDetail rounds the load to two digits (exceptional)', () => {
    let calls = 0;
    const off: GuardRule = {
      loadLimit: 0,
      staggerMs: 0,
      load: () => {
        calls += 1;
        return 1;
      },
    };
    expect(holdOf(jobOf(preflight('one')), off, VIEW)).toBeUndefined();
    expect(calls).toBe(0);
    const job = jobOf(preflight('one'));
    expect(heldDetail(job, { why: 'load', load: 0.123_456 })).toStrictEqual({
      job: '0-1',
      label: 'one-cmd',
      why: 'load',
      load: 0.12,
    });
  });
});
