import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK, err, fakeClock, ok, op, run, scope } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError, StateError, valueOp } from '@better-effect/zf-model';
import type { HeavyLanes, LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { heavyQueue } from '../src/queue.ts';
import type { HeavyRequest } from '../src/queue-state.ts';

const POLL = 500;
const NEVER = (): boolean => false;

function request(slot: string, label = `${slot}-cmd`): HeavyRequest {
  return { kind: 'gate', slot, issue: 7, label };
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
) {
  const clock = fakeClock();
  const log = fakeLog();
  const queue = heavyQueue(
    { clock, log, lanes, pid: 10, home: '/h' },
    { width, slowWaitMs, pollMs, beatMs },
  );
  const sleeping = (ms: number, value: string): Op<string> =>
    op('sleeping')(async () => {
      await clock.sleep(ms);
      return value;
    });
  const events = (slot: string): readonly string[] =>
    log.events.filter((event) => event.slot === slot).map((event) => event.event);
  return { clock, log, queue, lanes, sleeping, events };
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
        detail: { kind: 'gate', label: 'preflight', issue: 7, ahead: 0 },
      },
      { slot: 'one', event: 'heavy-started', detail: { waitMs: 0, lane: 0 } },
      {
        slot: 'one',
        event: 'heavy-ended',
        detail: { waitMs: 0, runMs: 30, result: 'ok', kind: 'gate' },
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
      detail: { waitMs: 1500 },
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
      detail: { waitMs: 0, runMs: 0, result: 'failed', kind: 'gate' },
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
      { clock, log, lanes: broken, pid: 10, home: '/h' },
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
    expect(log.events.at(1)).toStrictEqual({
      slot: 'one',
      event: 'heavy-started',
      detail: { waitMs: 0, lane: -1 },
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
      { clock: DEFAULT_CLOCK, log, lanes: broken, pid: 10, home: '/h' },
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
});
