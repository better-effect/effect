import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run, scope } from '@better-effect/kernel';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { turnLook } from '../src/queue-look.ts';
import { heavyQueue } from '../src/queue.ts';
import type { HeavyQueueOptions } from '../src/queue.ts';
import type { HeavyRequest } from '../src/queue-state.ts';
import { turnWake } from '../src/queue-wake.ts';

const POLL = 500;
const NEVER = (): boolean => false;

function lookOf() {
  const clock = fakeClock();
  const open = new Set<string>();
  const asked: (readonly string[])[] = [];
  const looks = turnLook<string, string>(clock, turnWake(clock), POLL, {
    asksOf: (items) => {
      asked.push(items);
      return items;
    },
    decide: (item) => (open.has(item) ? `go ${item}` : undefined),
  });
  const told: string[] = [];
  const wait = async (item: string) => {
    const done = await run(looks.wait(item));
    if (done.kind === 'ok') told.push(done.value);
    return done;
  };
  return { clock, open, asked, looks, told, wait };
}

function queueOf(options: Partial<HeavyQueueOptions>) {
  const clock = fakeClock();
  const log = fakeLog();
  let loads = 0;
  const queue = heavyQueue(
    {
      clock,
      log,
      lanes: memoryLanes(1),
      shortLanes: memoryLanes(1),
      prepareLanes: memoryLanes(1),
      pid: 1,
      home: '/h',
      cores: 4,
      load: () => {
        loads += 1;
        return 0;
      },
    },
    {
      width: 1,
      shortWidth: 1,
      prepareWidth: 1,
      slowWaitMs: 5000,
      pollMs: POLL,
      beatMs: 1e9,
      sharedLook: true,
      ...options,
    },
  );
  const ask = async (request: Partial<HeavyRequest>, cancelled = NEVER, ms = 10_000) =>
    run(
      queue.run(
        { kind: 'gate', slot: 's', issue: 1, label: 'x', ...request },
        cancelled,
        op('work')(async () => clock.sleep(ms)),
      ),
    );
  const slotsOf = (event: string): readonly (string | undefined)[] =>
    log.events.filter((one) => one.event === event).map((one) => one.slot);
  return { clock, ask, slotsOf, loads: () => loads };
}

describe('shared look of the heavy queue: unit tests generated from this BDD description: Given many jobs that wait, When sharedLook is on, Then one timer looks for all of them (HQL-01), a wake looks at once and wins are told in order (HQL-02), a wake between two naps is not lost (HQL-03), a waiter that leaves hands the timer on (HQL-04), the last one leaves no timer (HQL-05), a job that comes in a round is asked in it (HQL-10), a job that waits again in the round of its turn gets the next turn at the next look (HQL-11), a cancelled job is dropped and a slow job is told once (HQL-06), the machine is read once for each look and not once for each waiter (HQL-07), and an upkeep job that a worker waits for takes a prepare lane only when upkeepLane says so (HQL-08, HQL-09)', () => {
  it('[HQL-01] three waiters share one timer and one look (valid)', async () => {
    const { clock, asked, open, told, wait } = lookOf();
    const jobs = ['a', 'b', 'c'].map(wait);
    await clock.advance(0);
    expect(clock.pending().filter(Number.isFinite)).toStrictEqual([POLL]);
    await clock.advance(POLL);
    expect(asked).toStrictEqual([['a', 'b', 'c']]);
    for (const item of ['a', 'b', 'c']) open.add(item);
    await clock.advance(POLL + 10);
    await Promise.all(jobs);
    expect(told).toStrictEqual(['go a', 'go b', 'go c']);
  });

  it('[HQL-02] a wake looks at once and tells only the winner (valid)', async () => {
    const { clock, open, looks, told, wait } = lookOf();
    const jobs = ['a', 'b', 'c'].map(wait);
    await clock.advance(100);
    open.add('b');
    looks.wake();
    await clock.advance(10);
    expect(told).toStrictEqual(['go b']);
    await clock.advance(10);
    open.add('a').add('c');
    looks.wake();
    await clock.advance(0);
    await clock.advance(10);
    await Promise.all(jobs);
    expect(told).toStrictEqual(['go b', 'go a', 'go c']);
  });

  it('[HQL-03] a wake while a round tells its winners gives one more look at once, and a wake with no waiter does nothing (exceptional)', async () => {
    const { clock, open, looks, told, wait, asked } = lookOf();
    looks.wake();
    const jobs = ['a', 'b'].map(wait);
    await clock.advance(0);
    expect(asked).toStrictEqual([]);
    open.add('b');
    looks.wake();
    await clock.advance(0);
    expect(told).toStrictEqual(['go b']);
    open.add('a');
    looks.wake();
    await clock.advance(5);
    await Promise.all(jobs);
    expect(told).toStrictEqual(['go b', 'go a']);
  });

  it('[HQL-10] a job that comes while a round tells its winners joins the line and is asked in the same round (exceptional)', async () => {
    const { clock, open, looks, told, wait, asked } = lookOf();
    open.add('a').add('b');
    const jobs = ['a', 'b'].map(wait);
    await clock.advance(0);
    expect(looks.isInRound()).toBe(false);
    looks.wake();
    await clock.advance(0);
    expect(told).toStrictEqual(['go a']);
    expect(looks.isInRound()).toBe(true);
    open.add('late');
    jobs.push(wait('late'));
    await clock.advance(1);
    await clock.advance(1);
    await Promise.all(jobs);
    expect(told).toStrictEqual(['go a', 'go b', 'go late']);
    expect(asked).toStrictEqual([['a', 'b'], ['b', 'late'], ['late']]);
    expect(looks.isInRound()).toBe(false);
  });

  it('[HQL-11] a job that waits again in the round of its turn is not told twice, and the next look tells it (invalid)', async () => {
    const { clock, open, looks, told, wait } = lookOf();
    open.add('a').add('b');
    const jobs = ['a', 'b'].map(wait);
    await clock.advance(0);
    looks.wake();
    await clock.advance(0);
    jobs.push(wait('a'));
    for (let ms = 0; ms < 5; ms += 1) await clock.advance(1);
    expect(told).toStrictEqual(['go a', 'go b']);
    await clock.advance(POLL);
    await Promise.all(jobs);
    expect(told).toStrictEqual(['go a', 'go b', 'go a']);
  });

  it('[HQL-04] the waiter with the timer is aborted and the others still get their look (exceptional)', async () => {
    const { clock, open, looks, told, wait } = lookOf();
    const kinds: string[] = [];
    await run(
      scope<undefined, never, object>(async (tasks) => {
        const first = tasks.spawn(looks.wait('a'));
        await clock.advance(1);
        const second = wait('b');
        await clock.advance(1);
        first.abort('stop');
        kinds.push((await first.done).kind);
        await clock.advance(0);
        open.add('b');
        await clock.advance(POLL + 10);
        kinds.push((await second).kind);
        return undefined;
      }),
    );
    expect(kinds).toStrictEqual(['aborted', 'ok']);
    expect(told).toStrictEqual(['go b']);
  });

  it('[HQL-05] after the last waiter no timer is left (valid)', async () => {
    const { clock, open, wait } = lookOf();
    open.add('a');
    const job = wait('a');
    await clock.advance(0);
    await clock.advance(POLL);
    await job;
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[HQL-06] a cancelled job is dropped at the next look and a slow job is told once (invalid)', async () => {
    const { clock, ask, slotsOf } = queueOf({ slowWaitMs: 1000 });
    let cancelled = false;
    const jobs = [ask({ slot: 'a' }), ask({ slot: 'b' }, () => cancelled), ask({ slot: 'c' })];
    await clock.advance(0);
    cancelled = true;
    await clock.advance(POLL);
    expect(slotsOf('heavy-dropped')).toStrictEqual(['b']);
    await clock.advance(20_000);
    await clock.advance(20_000);
    await Promise.all(jobs);
    expect(slotsOf('heavy-started')).toStrictEqual(['a', 'c']);
  });

  it('[HQL-07] a look over 200 waiters reads the machine a few times and the old way reads it for each waiter (valid, invalid)', async () => {
    const readsOf = async (sharedLook: boolean): Promise<number> => {
      const { clock, ask, loads } = queueOf({
        sharedLook,
        shortByCores: { loadPerCore: 0.1, minFreeMemoryPercent: 0 },
      });
      const jobs = Array.from({ length: 200 }, async (_, at) =>
        ask({ slot: `s${String(at)}` }, () => clock.now() > 2 * POLL, 3 * POLL),
      );
      await clock.advance(0);
      const before = loads();
      await clock.advance(POLL);
      const reads = loads() - before;
      await clock.advance(10 * POLL);
      await clock.advance(10 * POLL);
      await Promise.all(jobs);
      return reads;
    };
    expect(await readsOf(true)).toBeLessThan(5);
    expect(await readsOf(false)).toBeGreaterThanOrEqual(190);
  });

  it('[HQL-08] an upkeep job of a worker goes beside a short gate when upkeepLane is prepare (valid)', async () => {
    for (const [upkeepLane, started] of [
      ['prepare', ['gate', 'work']],
      ['short', ['gate']],
      [undefined, ['gate']],
    ] as const) {
      const { clock, ask, slotsOf } = queueOf(upkeepLane === undefined ? {} : { upkeepLane });
      const jobs = [ask({ slot: 'gate' }), ask({ slot: 'work', kind: 'upkeep' })];
      await clock.advance(POLL);
      expect(slotsOf('heavy-started')).toStrictEqual(started);
      await clock.advance(20_000);
      await clock.advance(20_000);
      await Promise.all(jobs);
    }
  });

  it('[HQL-09] a background upkeep job, and each upkeep job with no prepare lanes, stays in the short group (invalid)', async () => {
    for (const [options, more] of [
      [{}, { background: true }],
      [{ prepareWidth: 0 }, {}],
    ] as const) {
      const { clock, ask, slotsOf } = queueOf({ upkeepLane: 'prepare', ...options });
      const jobs = [ask({ slot: 'gate' }), ask({ slot: 'work', kind: 'upkeep', ...more })];
      await clock.advance(POLL);
      expect(slotsOf('heavy-started')).toStrictEqual(['gate']);
      await clock.advance(20_000);
      await clock.advance(20_000);
      await Promise.all(jobs);
    }
  });
});
