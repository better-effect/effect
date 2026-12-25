import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK, err, fakeClock, ok, op, panic, run, scope } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError, StateError, valueOp } from '@better-effect/zf-model';
import type { HeavyLanes, LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { heavyQueue } from '../src/queue.ts';
import type { HeavyRequest } from '../src/queue-state.ts';

const POLL = 500;
const NEVER = (): boolean => false;

function request(slot: string, label = `${slot}-cmd`): HeavyRequest {
  return { kind: 'gate', slot, issue: 7, label, gate: 'preflight' };
}

function shortGateRequest(slot: string, gate = 'vocabulary'): HeavyRequest {
  return { kind: 'gate', slot, issue: 7, label: `${slot}-${gate}`, gate };
}

function prepareRequest(slot: string, label = `${slot}-install`): HeavyRequest {
  return { kind: 'prepare', slot, issue: 7, label };
}

interface FakeLanes extends HeavyLanes {
  readonly held: Set<number>;
  readonly holders: LaneHolder[];
  readonly beats: number[];
}

function fakeLanes(width: number, taken: readonly number[] = []): FakeLanes {
  const held = new Set<number>(taken);
  const holders: LaneHolder[] = [];
  const beats: number[] = [];
  const takeLane = (holder: LaneHolder): LaneTaken | undefined => {
    for (let lane = 0; lane < width; lane += 1) {
      if (!held.has(lane)) {
        held.add(lane);
        holders.push(holder);
        return {
          lane,
          release: () => async () => {
            held.delete(lane);
            return Promise.resolve(ok(undefined));
          },
          refresh: () => async () => {
            beats.push(lane);
            return Promise.resolve(ok(undefined));
          },
        };
      }
    }
    return undefined;
  };
  return {
    held,
    holders,
    beats,
    take: (holder) => async () => Promise.resolve(ok(takeLane(holder))),
  };
}

function rigOf(
  width: number,
  lanes: FakeLanes = fakeLanes(width),
  slowWaitMs = 60_000,
  pollMs = POLL,
  beatMs = 100_000,
  shortWidth = 1,
  shortLanes: FakeLanes = fakeLanes(shortWidth),
  longGates?: readonly string[],
) {
  const clock = fakeClock();
  const log = fakeLog();
  const queue = heavyQueue(
    { clock, log, lanes, shortLanes, pid: 10, home: '/h' },
    {
      width,
      shortWidth,
      slowWaitMs,
      pollMs,
      beatMs,
      ...(longGates === undefined ? {} : { longGates }),
    },
  );
  const sleeping = (ms: number, value: string): Op<string> =>
    op('sleeping')(async () => {
      await clock.sleep(ms);
      return value;
    });
  const events = (slot: string): readonly string[] =>
    log.events.filter((event) => event.slot === slot).map((event) => event.event);
  return { clock, log, queue, lanes, shortLanes, sleeping, events };
}

function spareRig(loadLimit: number, load: () => number, shortWidth = 1) {
  const clock = fakeClock();
  const queue = heavyQueue(
    {
      clock,
      log: fakeLog(),
      lanes: fakeLanes(1),
      shortLanes: fakeLanes(shortWidth),
      pid: 10,
      home: '/h',
      load,
    },
    { width: 1, shortWidth, slowWaitMs: 60_000, pollMs: POLL, beatMs: 100_000, loadLimit },
  );
  const sleeping = (ms: number): Op<string> =>
    op('sleeping')(async () => {
      await clock.sleep(ms);
      return 'v';
    });
  return { clock, queue, sleeping };
}

describe('heavy queue: unit tests generated from this BDD description: Given a heavy queue with a fake clock and fake lanes, When jobs run, wait, fail, are cancelled or meet a held lane, Then each job logs its queued, started and ended events with wait and run time, a cancelled waiter is dropped and leaves the line, every path frees the lane, a lane that another runner holds blocks the start, a runner waits one poll after it frees a lane, and a wider queue starts several jobs at once', () => {
  it('[HVQ-07] a job on a free queue logs queued, started and ended with its wait and run time and returns its value (valid)', async () => {
    const rig = rigOf(1);
    const done = run(rig.queue.run(request('one', 'preflight'), NEVER, rig.sleeping(30, 'v')));
    await rig.clock.advance(0);
    await rig.clock.advance(30);
    expect(await done).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'v', waitMs: 0, runMs: 30 },
    });
    expect(rig.log.events).toStrictEqual([
      {
        slot: 'one',
        event: 'heavy-queued',
        detail: {
          job: '0-10-1',
          kind: 'gate',
          group: 'long',
          label: 'preflight',
          issue: 7,
          ahead: 0,
        },
      },
      {
        slot: 'one',
        event: 'heavy-started',
        detail: {
          job: '0-10-1',
          kind: 'gate',
          group: 'long',
          label: 'preflight',
          waitMs: 0,
          lane: 0,
          passed: 0,
        },
      },
      {
        slot: 'one',
        event: 'heavy-ended',
        detail: {
          job: '0-10-1',
          group: 'long',
          label: 'preflight',
          waitMs: 0,
          runMs: 30,
          result: 'ok',
          kind: 'gate',
        },
      },
    ]);
    expect(rig.lanes.held.size).toBe(0);
    expect(rig.lanes.holders).toStrictEqual([
      {
        pid: 10,
        home: '/h',
        kind: 'gate',
        slot: 'one',
        issue: 7,
        label: 'preflight',
        since: 0,
      },
    ]);
  });

  it('[HVQ-08] a waiter whose cancel check turns true is dropped with the time it waited, takes no lane, and the job behind it still runs (valid)', async () => {
    const rig = rigOf(1);
    let stop = false;
    const first = run(rig.queue.run(request('one'), NEVER, rig.sleeping(2000, 'a')));
    await rig.clock.advance(0);
    const second = run(rig.queue.run(request('two'), () => stop, rig.sleeping(1, 'b')));
    const third = run(rig.queue.run(request('three'), NEVER, rig.sleeping(1, 'c')));
    await rig.clock.advance(0);
    await rig.clock.advance(1000);
    stop = true;
    await rig.clock.advance(500);
    expect(await second).toStrictEqual({ kind: 'ok', value: { kind: 'dropped' } });
    expect(rig.log.events.filter((event) => event.slot === 'two').at(-1)).toStrictEqual({
      slot: 'two',
      event: 'heavy-dropped',
      detail: { job: '0-10-2', label: 'two-cmd', waitMs: 1500 },
    });
    await rig.clock.advance(1500);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    expect(await first).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'a', waitMs: 0, runMs: 2000 },
    });
    expect(await third).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'c', waitMs: 2500, runMs: 1 },
    });
    expect(rig.lanes.holders.map((holder) => holder.slot)).toStrictEqual(['one', 'three']);
  });

  it('[HVQ-09] a failing job frees its lane, logs result failed and hands the failure back, and the next job starts (invalid)', async () => {
    const rig = rigOf(1);
    const broken = new ExecError({ message: 'pnpm broke', command: ['pnpm'], reason: 'failed' });
    const failing = async () => Promise.resolve(err(broken));
    const first = run(rig.queue.run(request('one'), NEVER, failing));
    await rig.clock.advance(0);
    expect(await first).toStrictEqual({ kind: 'failure', error: broken });
    expect(rig.lanes.held.size).toBe(0);
    expect(rig.log.events.at(-1)).toStrictEqual({
      slot: 'one',
      event: 'heavy-ended',
      detail: {
        job: '0-10-1',
        group: 'long',
        label: 'one-cmd',
        waitMs: 0,
        runMs: 0,
        result: 'failed',
        kind: 'gate',
      },
    });
    const second = run(rig.queue.run(request('two'), NEVER, rig.sleeping(1, 'ok')));
    await rig.clock.advance(0);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    expect((await second).kind).toBe('ok');
  });

  it('[HVQ-09B] a job that throws frees its lane and leaves the line, so the next job is not stuck (exceptional)', async () => {
    const rig = rigOf(1);
    const exploding = async () => Promise.reject(new Error('boom'));
    const first = await run(rig.queue.run(request('one'), NEVER, exploding));
    expect(first.kind).toBe('defect');
    expect(rig.lanes.held.size).toBe(0);
    expect(rig.events('one')).toStrictEqual(['heavy-queued', 'heavy-started', 'heavy-ended']);
    const second = run(rig.queue.run(request('two'), NEVER, rig.sleeping(1, 'ok')));
    await rig.clock.advance(0);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    expect((await second).kind).toBe('ok');
  });

  it('[HVQ-09C] a waiter that is aborted by its run leaves the line and the job behind it still starts (exceptional)', async () => {
    const rig = rigOf(1);
    const outcome = await run(
      scope(async (s) => {
        const first = s.spawn(rig.queue.run(request('one'), NEVER, rig.sleeping(1000, 'a')));
        await rig.clock.advance(0);
        const second = s.spawn(rig.queue.run(request('two'), NEVER, rig.sleeping(1, 'b')));
        const third = s.spawn(rig.queue.run(request('three'), NEVER, rig.sleeping(1, 'c')));
        await rig.clock.advance(0);
        second.abort(new Error('stopped'));
        const aborted = await second.done;
        await rig.clock.advance(1000);
        await rig.clock.advance(POLL);
        await rig.clock.advance(1);
        return [(await first.done).kind, aborted.kind, (await third.done).kind];
      }),
    );
    expect(outcome).toStrictEqual({ kind: 'ok', value: ['ok', 'aborted', 'ok'] });
    expect(rig.lanes.holders.map((holder) => holder.slot)).toStrictEqual(['one', 'three']);
  });

  it('[HVQ-10] a lane that another runner holds blocks the start, the slow line is said once, and the job starts at the first poll after the lane frees (valid)', async () => {
    const lanes = fakeLanes(1, [0]);
    const rig = rigOf(1, lanes, 60_000, 20_000);
    const done = run(rig.queue.run(request('one', 'preflight'), NEVER, rig.sleeping(1, 'v')));
    await rig.clock.advance(0);
    await rig.clock.advance(60_000);
    expect(rig.log.lines).toStrictEqual([
      'contribute  one: preflight waits 1 min for the heavy queue; running: another runner',
    ]);
    await rig.clock.advance(30_000);
    expect(rig.events('one')).toStrictEqual(['heavy-queued']);
    lanes.held.delete(0);
    await rig.clock.advance(10_000);
    await rig.clock.advance(1);
    expect(await done).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'v', waitMs: 100_000, runMs: 1 },
    });
    expect(rig.log.lines).toHaveLength(1);
  });

  it('[HVQ-11] after it frees a lane the queue waits one poll before the next job takes a lane (valid)', async () => {
    const rig = rigOf(1);
    const first = run(rig.queue.run(request('one'), NEVER, rig.sleeping(1000, 'a')));
    await rig.clock.advance(0);
    const second = run(rig.queue.run(request('two'), NEVER, rig.sleeping(1, 'b')));
    await rig.clock.advance(0);
    await rig.clock.advance(1000);
    expect(rig.events('two')).toStrictEqual(['heavy-queued']);
    await rig.clock.advance(POLL);
    expect(
      rig.log.events.filter((event) => event.event === 'heavy-started').map((e) => e.slot),
    ).toStrictEqual(['one', 'two']);
    await rig.clock.advance(1);
    expect((await first).kind).toBe('ok');
    expect(await second).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'b', waitMs: 1500, runMs: 1 },
    });
  });

  it('[HVQ-118] a waiting job stands back for one poll only, although jobs on the other lanes end again and again in that time (exceptional)', async () => {
    const rig = rigOf(3);
    const others = [1000, 1400, 1800].map(async (ms, at) =>
      run(rig.queue.run(request(`s${String(at)}`), NEVER, rig.sleeping(ms, 'a'))),
    );
    await rig.clock.advance(0);
    const waiting = run(rig.queue.run(request('s0'), NEVER, rig.sleeping(1, 'b')));
    await rig.clock.advance(3000);
    expect(await waiting).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'b', waitMs: 1800, runMs: 1 },
    });
    await Promise.all(others);
  });

  it('[HVQ-11B] a queue of width 2 starts two jobs on two lanes at once and holds the third until one ends (valid)', async () => {
    const rig = rigOf(2);
    const first = run(rig.queue.run(request('one'), NEVER, rig.sleeping(1000, 'a')));
    const second = run(rig.queue.run(request('two'), NEVER, rig.sleeping(2000, 'b')));
    const third = run(rig.queue.run(request('three'), NEVER, rig.sleeping(1, 'c')));
    await rig.clock.advance(0);
    expect(
      rig.log.events
        .filter((event) => event.event === 'heavy-started')
        .map((event) => [event.slot, event.detail?.['lane']]),
    ).toStrictEqual([
      ['one', 0],
      ['two', 1],
    ]);
    await rig.clock.advance(1000);
    await rig.clock.advance(POLL);
    expect(rig.events('three')).toStrictEqual(['heavy-queued', 'heavy-started']);
    await rig.clock.advance(1000);
    await rig.clock.advance(POLL);
    expect([(await first).kind, (await second).kind, (await third).kind]).toStrictEqual([
      'ok',
      'ok',
      'ok',
    ]);
    expect(rig.lanes.held.size).toBe(0);
  });

  it('[HVQ-11C] lanes that cannot be used are warned about once and the job runs without a lane (exceptional)', async () => {
    const clock = fakeClock();
    const log = fakeLog();
    const broken: HeavyLanes = {
      take: () => async () =>
        Promise.resolve(
          err(new StateError({ message: '/h/lanes: EACCES', file: '/h/lanes', problems: [] })),
        ),
    };
    const queue = heavyQueue(
      { clock, log, lanes: broken, shortLanes: fakeLanes(1), pid: 10, home: '/h' },
      { width: 1, slowWaitMs: 60_000, pollMs: POLL },
    );
    const done = await run(queue.run(request('one', 'pnpm preflight'), NEVER, valueOp('v')));
    expect(done).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'v', waitMs: 0, runMs: 0 },
    });
    expect(log.warnings).toStrictEqual([
      'heavy-queue: lanes are not usable (/h/lanes: EACCES); pnpm preflight runs without a lane',
    ]);
    const [queued, started] = log.events;
    expect(queued?.detail?.['job']).toMatch(/^[a-z0-9]+-\d+-1$/u);
    expect(started).toStrictEqual({
      slot: 'one',
      event: 'heavy-started',
      detail: {
        job: queued?.detail?.['job'],
        kind: 'gate',
        group: 'long',
        label: 'pnpm preflight',
        waitMs: 0,
        lane: -1,
        passed: 0,
      },
    });
  });

  it('[HVQ-21] the holder of a lane refreshes it on every beat while the job runs, and no beat comes after the job ended (valid)', async () => {
    const rig = rigOf(1, fakeLanes(1), 60_000, POLL, 100);
    const done = run(rig.queue.run(request('one', 'preflight'), NEVER, rig.sleeping(350, 'v')));
    await rig.clock.advance(0);
    await rig.clock.advance(350);
    expect((await done).kind).toBe('ok');
    expect(rig.lanes.beats).toStrictEqual([0, 0, 0]);
    await rig.clock.advance(1000);
    expect(rig.lanes.beats).toHaveLength(3);
    expect(rig.lanes.held.size).toBe(0);
  });

  it('[HVQ-22] a job that fails or is waiting does not beat, and a failing job stops its beat (invalid, exceptional)', async () => {
    const rig = rigOf(1, fakeLanes(1), 60_000, POLL, 100);
    const failing = run(
      rig.queue.run(
        request('one'),
        NEVER,
        op<{ errors: ExecError }>('fails')(async (ctx) => {
          await rig.clock.sleep(150);
          return ctx.fail(new ExecError({ message: 'boom', command: ['x'], reason: 'failed' }));
        }),
      ),
    );
    const waiting = run(rig.queue.run(request('two'), NEVER, rig.sleeping(1, 'b')));
    await rig.clock.advance(0);
    await rig.clock.advance(150);
    expect((await failing).kind).toBe('failure');
    expect(rig.lanes.beats).toStrictEqual([0]);
    await rig.clock.advance(1000);
    expect((await waiting).kind).toBe('ok');
    expect(rig.lanes.beats).toStrictEqual([0]);
  });

  it('[HVQ-23] lanes that cannot be used are warned about once per queue, not once per job (exceptional)', async () => {
    const log = fakeLog();
    const broken: HeavyLanes = {
      take: () => async () =>
        Promise.resolve(
          err(new StateError({ message: '/h/lanes: EACCES', file: '/h/lanes', problems: [] })),
        ),
    };
    const queue = heavyQueue(
      { clock: DEFAULT_CLOCK, log, lanes: broken, shortLanes: fakeLanes(1), pid: 10, home: '/h' },
      { width: 1, slowWaitMs: 60_000, pollMs: 1 },
    );
    for (const label of ['one', 'two', 'three']) {
      await run(queue.run(request(label, `pnpm ${label}`), NEVER, valueOp('v')));
    }
    expect(log.warnings).toStrictEqual([
      'heavy-queue: lanes are not usable (/h/lanes: EACCES); pnpm one runs without a lane',
    ]);
    expect(log.events.filter((event) => event.event === 'heavy-started')).toHaveLength(3);
  });

  it('[HVQ-24] waitingSince gives the queue time of a waiting job of the slot, and nothing once the job started, was dropped, or for another slot (valid, invalid, exceptional)', async () => {
    const rig = rigOf(1);
    expect(rig.queue.waitingSince('two')).toBeUndefined();
    const first = run(rig.queue.run(request('one'), NEVER, rig.sleeping(1000, 'a')));
    await rig.clock.advance(0);
    expect(rig.queue.waitingSince('one')).toBeUndefined();
    await rig.clock.advance(300);
    let cancelled = false;
    const second = run(rig.queue.run(request('two'), () => cancelled, rig.sleeping(1, 'b')));
    await rig.clock.advance(0);
    expect(rig.queue.waitingSince('two')).toBe(rig.clock.now());
    expect(rig.queue.waitingSince('one')).toBeUndefined();
    expect(rig.queue.waitingSince('three')).toBeUndefined();
    cancelled = true;
    await rig.clock.advance(POLL);
    expect((await second).kind).toBe('ok');
    expect(rig.queue.waitingSince('two')).toBeUndefined();
    await rig.clock.advance(1000);
    expect((await first).kind).toBe('ok');
  });
  it('[HVQ-35] a prepare job queued behind a running preflight starts at once on the lane of the short group (valid)', async () => {
    const rig = rigOf(1);
    const gate = run(rig.queue.run(request('one', 'preflight'), NEVER, rig.sleeping(1200, 'g')));
    await rig.clock.advance(0);
    const prepare = run(rig.queue.run(prepareRequest('two'), NEVER, rig.sleeping(3, 'p')));
    await rig.clock.advance(0);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-started']);
    expect(rig.lanes.held.size).toBe(1);
    expect(rig.shortLanes.holders.map((holder) => holder.kind)).toStrictEqual(['prepare']);
    await rig.clock.advance(3);
    expect(await prepare).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'p', waitMs: 0, runMs: 3 },
    });
    expect(rig.log.events.filter((event) => event.slot === 'two')).toStrictEqual([
      {
        slot: 'two',
        event: 'heavy-queued',
        detail: {
          job: '0-10-2',
          group: 'short',
          kind: 'prepare',
          label: 'two-install',
          issue: 7,
          ahead: 0,
        },
      },
      {
        slot: 'two',
        event: 'heavy-started',
        detail: {
          job: '0-10-2',
          kind: 'prepare',
          group: 'short',
          label: 'two-install',
          waitMs: 0,
          lane: 0,
          passed: 0,
        },
      },
      {
        slot: 'two',
        event: 'heavy-ended',
        detail: {
          job: '0-10-2',
          group: 'short',
          label: 'two-install',
          waitMs: 0,
          runMs: 3,
          result: 'ok',
          kind: 'prepare',
        },
      },
    ]);
    await rig.clock.advance(1200);
    expect((await gate).kind).toBe('ok');
    expect(rig.lanes.held.size).toBe(0);
    expect(rig.shortLanes.held.size).toBe(0);
  });

  it('[HVQ-36] two prepare jobs at shortWidth 1 run one after the other (valid, invalid)', async () => {
    const rig = rigOf(1);
    const first = run(rig.queue.run(prepareRequest('one'), NEVER, rig.sleeping(1000, 'a')));
    await rig.clock.advance(0);
    const second = run(rig.queue.run(prepareRequest('two'), NEVER, rig.sleeping(1, 'b')));
    await rig.clock.advance(0);
    expect(rig.events('two')).toStrictEqual(['heavy-queued']);
    await rig.clock.advance(1000);
    await rig.clock.advance(POLL);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-started']);
    await rig.clock.advance(1);
    expect((await first).kind).toBe('ok');
    expect(await second).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'b', waitMs: 1500, runMs: 1 },
    });
    expect(rig.shortLanes.held.size).toBe(0);
    expect(rig.lanes.holders).toStrictEqual([]);
  });

  it('[HVQ-37] a preflight queued behind a running prepare job starts at once on the lane of the long group (valid)', async () => {
    const rig = rigOf(1);
    const prepare = run(rig.queue.run(prepareRequest('one'), NEVER, rig.sleeping(1000, 'p')));
    await rig.clock.advance(0);
    const gate = run(rig.queue.run(request('two', 'preflight'), NEVER, rig.sleeping(5, 'g')));
    await rig.clock.advance(0);
    expect(rig.events('two')).toStrictEqual(['heavy-queued', 'heavy-started']);
    expect(rig.lanes.holders.map((holder) => holder.label)).toStrictEqual(['preflight']);
    await rig.clock.advance(5);
    expect((await gate).kind).toBe('ok');
    await rig.clock.advance(1000);
    expect((await prepare).kind).toBe('ok');
  });

  it('[HVQ-38] a shortWidth of 2 starts two short jobs at once and holds the third (valid)', async () => {
    const rig = rigOf(1, undefined, 60_000, POLL, 100_000, 2);
    const jobs = [
      run(rig.queue.run(prepareRequest('one'), NEVER, rig.sleeping(1000, 'one'))),
      run(rig.queue.run(prepareRequest('two'), NEVER, rig.sleeping(1000, 'two'))),
      run(rig.queue.run(prepareRequest('three'), NEVER, rig.sleeping(1000, 'three'))),
    ];
    await rig.clock.advance(0);
    expect(
      rig.log.events
        .filter((event) => event.event === 'heavy-started')
        .map((event) => [event.slot, event.detail?.['lane']]),
    ).toStrictEqual([
      ['one', 0],
      ['two', 1],
    ]);
    await rig.clock.advance(1000);
    await rig.clock.advance(POLL);
    expect(rig.events('three')).toStrictEqual(['heavy-queued', 'heavy-started']);
    await rig.clock.advance(1000);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(['ok', 'ok', 'ok']);
  });

  it('[HVQ-39] the ahead count of heavy-queued counts only the jobs of the same group, the preflights on one side and every other job on the other (valid)', async () => {
    const rig = rigOf(1);
    const jobs = [
      run(rig.queue.run(request('one'), NEVER, rig.sleeping(1000, 'a'))),
      run(rig.queue.run(request('two'), NEVER, rig.sleeping(1, 'b'))),
      run(rig.queue.run(prepareRequest('three'), NEVER, rig.sleeping(1000, 'c'))),
      run(rig.queue.run(shortGateRequest('four'), NEVER, rig.sleeping(1, 'd'))),
      run(rig.queue.run(request('five'), NEVER, rig.sleeping(1, 'e'))),
    ];
    await rig.clock.advance(0);
    const aheadOfSlot = (slot: string): unknown =>
      rig.log.events.find((event) => event.slot === slot && event.event === 'heavy-queued')
        ?.detail?.['ahead'];
    expect(['one', 'two', 'three', 'four', 'five'].map(aheadOfSlot)).toStrictEqual([0, 1, 0, 1, 2]);
    await rig.clock.advance(1000);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual([
      'ok',
      'ok',
      'ok',
      'ok',
      'ok',
    ]);
  });

  it('[HVQ-40] waitingSince is kept per job: a prepare that runs beside a preflight waits for nothing, and a second prepare waits from its own queue time (valid, invalid)', async () => {
    const rig = rigOf(1);
    const gate = run(rig.queue.run(request('one'), NEVER, rig.sleeping(2000, 'g')));
    await rig.clock.advance(0);
    const first = run(rig.queue.run(prepareRequest('two'), NEVER, rig.sleeping(2000, 'p')));
    await rig.clock.advance(0);
    await rig.clock.advance(100);
    const second = run(rig.queue.run(prepareRequest('three'), NEVER, rig.sleeping(1, 'q')));
    await rig.clock.advance(0);
    expect(rig.queue.waitingSince('one')).toBeUndefined();
    expect(rig.queue.waitingSince('two')).toBeUndefined();
    expect(rig.queue.waitingSince('three')).toBe(100);
    await rig.clock.advance(1900);
    expect((await gate).kind).toBe('ok');
    expect((await first).kind).toBe('ok');
    await rig.clock.advance(POLL);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    expect((await second).kind).toBe('ok');
    expect(rig.queue.waitingSince('three')).toBeUndefined();
  });

  it('[HVQ-41] short lanes that cannot be used are warned about once, the prepare job runs without a lane and the long group still takes its own lane (exceptional)', async () => {
    const clock = fakeClock();
    const log = fakeLog();
    const broken: HeavyLanes = {
      take: () => async () =>
        Promise.resolve(
          err(new StateError({ message: '/h/lanes: EACCES', file: '/h/lanes', problems: [] })),
        ),
    };
    const gateLanes = fakeLanes(1);
    const queue = heavyQueue(
      { clock, log, lanes: gateLanes, shortLanes: broken, pid: 10, home: '/h' },
      { width: 1, slowWaitMs: 60_000, pollMs: POLL },
    );
    const sleeping = (ms: number): Op<string> =>
      op('sleeping')(async () => {
        await clock.sleep(ms);
        return 'v';
      });
    const prepare = run(queue.run(prepareRequest('one', 'install'), NEVER, sleeping(1)));
    const gate = run(queue.run(request('two', 'preflight'), NEVER, sleeping(1)));
    await clock.advance(0);
    await clock.advance(1);
    expect((await prepare).kind).toBe('ok');
    expect((await gate).kind).toBe('ok');
    expect(log.warnings).toStrictEqual([
      'heavy-queue: lanes are not usable (/h/lanes: EACCES); install runs without a lane',
    ]);
    expect(gateLanes.holders.map((holder) => holder.label)).toStrictEqual(['preflight']);
    const laneOf = (slot: string): unknown =>
      log.events.find((event) => event.slot === slot && event.event === 'heavy-started')?.detail?.[
        'lane'
      ];
    expect([laneOf('one'), laneOf('two')]).toStrictEqual([-1, 0]);
  });
  it('[HVQ-43] a short gate queued behind a running preflight of another slot starts at once, and a preflight queued behind a running preflight waits for it (valid)', async () => {
    const rig = rigOf(1);
    const first = run(rig.queue.run(request('one', 'preflight'), NEVER, rig.sleeping(1200, 'a')));
    await rig.clock.advance(0);
    const second = run(rig.queue.run(request('two', 'preflight'), NEVER, rig.sleeping(1, 'b')));
    const short = run(
      rig.queue.run(shortGateRequest('three', 'clean-room'), NEVER, rig.sleeping(2, 'c')),
    );
    await rig.clock.advance(0);
    expect(rig.events('three')).toStrictEqual(['heavy-queued', 'heavy-started']);
    expect(rig.events('two')).toStrictEqual(['heavy-queued']);
    await rig.clock.advance(2);
    expect((await short).kind).toBe('ok');
    expect(rig.events('two')).toStrictEqual(['heavy-queued']);
    await rig.clock.advance(1198);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    expect((await first).kind).toBe('ok');
    expect(await second).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'b', waitMs: 1200 + POLL, runMs: 1 },
    });
  });

  it('[HVQ-44] a gate name that the list does not name is short, a job with no gate name is short, and a list of another name makes that gate long and the preflight short (valid, invalid)', async () => {
    const rig = rigOf(1, undefined, 60_000, POLL, 100_000, 6);
    const first = run(rig.queue.run(request('one'), NEVER, rig.sleeping(1000, 'a')));
    await rig.clock.advance(0);
    const names = ['vocabulary', 'clean-room', 'red-lint-types', 'rerun-affected', 'Preflight'];
    const others = [];
    for (const [at, gate] of names.entries()) {
      others.push(
        run(rig.queue.run(shortGateRequest(`s${String(at)}`, gate), NEVER, rig.sleeping(1, gate))),
      );
    }
    const plain = run(
      rig.queue.run(
        { kind: 'gate', slot: 'plain', issue: 7, label: 'x' },
        NEVER,
        rig.sleeping(1, 'p'),
      ),
    );
    await rig.clock.advance(0);
    expect(
      [...names.map((_, at) => `s${String(at)}`), 'plain'].map((slot) => rig.events(slot)),
    ).toStrictEqual(Array(6).fill(['heavy-queued', 'heavy-started']));
    await rig.clock.advance(1);
    expect((await Promise.all([...others, plain])).map((done) => done.kind)).toStrictEqual(
      Array(6).fill('ok'),
    );
    await rig.clock.advance(1000);
    expect((await first).kind).toBe('ok');
    const custom = rigOf(1, undefined, 60_000, POLL, 100_000, 1, undefined, ['clean-room']);
    const hold = run(
      custom.queue.run(shortGateRequest('one', 'clean-room'), NEVER, custom.sleeping(1000, 'a')),
    );
    await custom.clock.advance(0);
    const pre = run(custom.queue.run(request('two'), NEVER, custom.sleeping(1, 'b')));
    await custom.clock.advance(0);
    expect(custom.events('two')).toStrictEqual(['heavy-queued', 'heavy-started']);
    const more = run(
      custom.queue.run(shortGateRequest('three', 'clean-room'), NEVER, custom.sleeping(1, 'c')),
    );
    await custom.clock.advance(1);
    expect(custom.events('three')).toStrictEqual(['heavy-queued']);
    await custom.clock.advance(1000);
    await custom.clock.advance(POLL);
    await custom.clock.advance(1);
    expect([(await hold).kind, (await pre).kind, (await more).kind]).toStrictEqual([
      'ok',
      'ok',
      'ok',
    ]);
  });

  it('[HVQ-45] the long group keeps the width of the config while the short group uses shortWidth: a width of 2 starts two preflights at once beside one short job (valid)', async () => {
    const rig = rigOf(2);
    const jobs = [
      run(rig.queue.run(request('one'), NEVER, rig.sleeping(1000, 'a'))),
      run(rig.queue.run(request('two'), NEVER, rig.sleeping(1000, 'b'))),
      run(rig.queue.run(request('three'), NEVER, rig.sleeping(1, 'c'))),
      run(rig.queue.run(shortGateRequest('four'), NEVER, rig.sleeping(1000, 'd'))),
    ];
    await rig.clock.advance(0);
    expect(['one', 'two', 'three', 'four'].map((slot) => rig.events(slot).length)).toStrictEqual([
      2, 2, 1, 2,
    ]);
    await rig.clock.advance(1000);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    expect((await Promise.all(jobs)).map((done) => done.kind)).toStrictEqual(Array(4).fill('ok'));
  });

  it('[HVQ-46] a job queued after the lane was freed, when no other job waits in its group, starts at once with no poll, and a job of the other group that waits does not hold it back (valid)', async () => {
    const rig = rigOf(1);
    const first = run(rig.queue.run(prepareRequest('one', 'one-1'), NEVER, rig.sleeping(10, 'a')));
    await rig.clock.advance(0);
    await rig.clock.advance(10);
    expect((await first).kind).toBe('ok');
    const second = run(rig.queue.run(prepareRequest('one', 'one-2'), NEVER, rig.sleeping(10, 'b')));
    await rig.clock.advance(0);
    expect(
      rig.log.events.filter((event) => event.event === 'heavy-started').map((event) => event.slot),
    ).toStrictEqual(['one', 'one']);
    await rig.clock.advance(10);
    expect(await second).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ran', value: 'b', waitMs: 0, runMs: 10 },
    });
  });

  it('[HVQ-47] a preflight that waits for a foreign long lane does not hold back the next prepare job of the short group (valid, invalid)', async () => {
    const rig = rigOf(1, fakeLanes(1, [0]));
    const waiting = run(rig.queue.run(request('three'), NEVER, rig.sleeping(1, 'l')));
    const first = run(rig.queue.run(prepareRequest('one', 'one-1'), NEVER, rig.sleeping(10, 'a')));
    await rig.clock.advance(0);
    await rig.clock.advance(10);
    expect((await first).kind).toBe('ok');
    const again = run(rig.queue.run(prepareRequest('one', 'one-2'), NEVER, rig.sleeping(1, 'b')));
    await rig.clock.advance(0);
    expect(
      rig.log.events.filter((event) => event.event === 'heavy-started').map((event) => event.slot),
    ).toStrictEqual(['one', 'one']);
    await rig.clock.advance(1);
    expect((await again).kind).toBe('ok');
    rig.lanes.held.clear();
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    expect((await waiting).kind).toBe('ok');
  });
  it('[HVQ-69] an empty queue is spare for the short group and for the long group (valid)', () => {
    const rig = spareRig(0, () => 0);
    expect(rig.queue.spare?.('short')).toBe(true);
    expect(rig.queue.spare?.('long')).toBe(true);
  });

  it('[HVQ-70] the short group is not spare while a short job runs at the full width or while a short job waits (invalid)', async () => {
    const rig = spareRig(0, () => 0);
    const first = run(rig.queue.run(prepareRequest('one'), NEVER, rig.sleeping(1000)));
    await rig.clock.advance(0);
    expect(rig.queue.spare?.('short')).toBe(false);
    const second = run(rig.queue.run(prepareRequest('two'), NEVER, rig.sleeping(1)));
    await rig.clock.advance(0);
    expect(rig.queue.spare?.('short')).toBe(false);
    expect(rig.queue.spare?.('long')).toBe(true);
    await rig.clock.advance(1000);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    expect((await first).kind).toBe('ok');
    expect((await second).kind).toBe('ok');
    expect(rig.queue.spare?.('short')).toBe(true);
  });

  it('[HVQ-71] the queue is not spare when the load is at or over the limit, and a limit of 0 ignores the load, and a wider short group stays spare beside a running job (valid, invalid)', async () => {
    const busy = spareRig(0.75, () => 0.75);
    expect(busy.queue.spare?.('short')).toBe(false);
    const calm = spareRig(0.75, () => 0.5);
    expect(calm.queue.spare?.('short')).toBe(true);
    const off = spareRig(0, () => 99);
    expect(off.queue.spare?.('short')).toBe(true);
    const wide = spareRig(0, () => 0, 2);
    const job = run(wide.queue.run(prepareRequest('one'), NEVER, wide.sleeping(10)));
    await wide.clock.advance(0);
    expect(wide.queue.spare?.('short')).toBe(true);
    await wide.clock.advance(10);
    expect((await job).kind).toBe('ok');
  });

  it('[HVQ-72] a load reader that throws gives not spare and does not throw out of the check (exceptional)', () => {
    const rig = spareRig(0.75, () => panic(new Error('no load')));
    expect(rig.queue.spare?.('short')).toBe(false);
  });

  it('[HVQ-93] the depths name each group with its width, its running and its waiting jobs and the age of the oldest one (valid)', async () => {
    const rig = spareRig(0, () => 0);
    expect(rig.queue.depths?.()).toStrictEqual(
      ['long', 'short', 'prepare'].map((group) => ({
        group,
        width: group === 'prepare' ? 0 : 1,
        running: 0,
        waiting: 0,
        oldestMs: 0,
      })),
    );
    const first = run(rig.queue.run(prepareRequest('one'), NEVER, rig.sleeping(1000)));
    await rig.clock.advance(0);
    const second = run(rig.queue.run(prepareRequest('two'), NEVER, rig.sleeping(1)));
    await rig.clock.advance(400);
    const busy = rig.queue.depths?.().filter((depth) => depth.running + depth.waiting > 0);
    expect(busy).toHaveLength(1);
    expect(busy?.[0]).toMatchObject({ running: 1, waiting: 1, oldestMs: 400 });
    await rig.clock.advance(1000);
    await rig.clock.advance(POLL);
    await rig.clock.advance(1);
    expect([(await first).kind, (await second).kind]).toStrictEqual(['ok', 'ok']);
  });
});
