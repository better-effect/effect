import { describe, expect, it } from '@rstest/core';
import { err, fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { HeavyLanes } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { heavyQueue } from '../src/queue.ts';
import {
  fakeLanes,
  NEVER,
  POLL,
  prepareRequest,
  request,
  rigOf,
  shortGateRequest,
} from './support/fake-lanes-rig.ts';

describe('the groups of the heavy queue: unit tests generated from this BDD description: Given a queue with a long and a short group of lanes, When gates and prepare jobs of both groups run, wait or meet a held lane, Then a job of one group starts beside a job of the other one, each group keeps its own width, its own count and its own line, and lanes that cannot be used stop no job', () => {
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
});
