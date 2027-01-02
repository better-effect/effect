import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { err, op, panic, run } from '@better-effect/core';
import type { Result, Work } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext, WireOptions } from '../src/index.ts';
import { deferred, early, gate, untilAborted, watch } from './support/async.ts';
import { detachOn, endWith, setup, tick } from './support/background.ts';
import { reasonOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { acquire, failingRelease } from './support/resources.ts';

beforeEach(() => {
  rs.useFakeTimers();
});

afterEach(() => {
  rs.useRealTimers();
});

const blocked = async (_deps: object, { signal }: FactoryContext): Promise<never> =>
  untilAborted(signal);

function withBackground(background: unknown): WireOptions {
  const options = {};
  Reflect.set(options, 'background', background);
  return options;
}

async function reactions(count = 20): Promise<void> {
  if (count === 0) return;
  await Promise.resolve();
  await reactions(count - 1);
}

describe('wire/background: the order of disposal', () => {
  it.each([
    ['no background', {}],
    ['an empty background', withBackground({})],
    ['a deadline of undefined', withBackground({ deadline: undefined })],
  ])(
    '[WBG-01] the default deadline aborts at 30 000 ms and not before, then releases the deps: %s',
    async (_name, options) => {
      const { app, log, reported, detach, dispose } = setup(options);
      assertOk(await run(app));
      await detach(async ({ signal }) => untilAborted(signal));
      const disposal = early(dispose());
      const done = watch(disposal);
      await tick(29_999);
      expect([app.shutdown.aborted, done.isDone(), log]).toStrictEqual([
        false,
        false,
        ['acquire db'],
      ]);
      await tick(1);
      await disposal;
      expect(app.shutdown.reason).toHaveProperty('name', 'WireDisposedError');
      expect(app.shutdown.reason).toHaveProperty('message', 'wire: disposed');
      expect(reported).toHaveLength(1);
      expect(reported[0]).toBe(app.shutdown.reason);
      expect(log).toStrictEqual(['acquire db', 'release db']);
    },
  );

  it('[WBG-02] disposal waits for the cleanup of an aborted task before it releases the deps', async () => {
    const { app, log, detach, dispose } = setup({ background: { deadline: 10 } });
    assertOk(await run(app));
    const cleanup = deferred<undefined>();
    await detach(async ({ signal }) => {
      await rejectionOf(untilAborted(signal));
      await cleanup.promise;
      log.push('cleaned');
    });
    const disposal = early(dispose());
    await tick(1000);
    expect(log).toStrictEqual(['acquire db']);
    cleanup.resolve(undefined);
    await disposal;
    expect(log).toStrictEqual(['acquire db', 'cleaned', 'release db']);
  });

  it('[WBG-03] a task that ends exactly at the deadline is not aborted', async () => {
    const { log, reported, detach, dispose } = setup({ background: { deadline: 100 } });
    await detach(async (ctx) => ctx.sleep(100));
    const disposal = early(dispose());
    await tick(100);
    await disposal;
    expect(reported).toStrictEqual([]);
    expect(log).toStrictEqual([]);
  });

  it('[WBG-05] work that a task detaches during the drain shares the deadline', async () => {
    const { app, reported, detach, dispose } = setup({ background: { deadline: 100 } });
    await detach(async (ctx) => {
      await ctx.sleep(60);
      ctx.waitUntil(op('nested')(async ({ signal }) => untilAborted(signal)));
    });
    const disposal = early(dispose());
    await tick(99);
    expect(app.shutdown.aborted).toBe(false);
    await tick(1);
    await disposal;
    expect(reported).toStrictEqual([app.shutdown.reason]);
  });

  it('[WBG-06] work that arrives after disposal gets an aborted signal and its body does not run', async () => {
    const { app, reported, detach, dispose } = setup();
    await dispose();
    let ran = false;
    await detach(async () => {
      ran = true;
      return Promise.resolve();
    });
    await tick();
    expect([ran, reported]).toStrictEqual([false, [app.shutdown.reason]]);
  });

  it('[WBG-07] a second disposal shares the first and does not start the deadline again', async () => {
    const { app, detach, dispose } = setup({ background: { deadline: 100 } });
    await detach(async ({ signal }) => untilAborted(signal));
    const first = early(dispose());
    const firstDone = watch(first);
    await tick(60);
    const second = early(dispose());
    const secondDone = watch(second);
    await tick(39);
    expect([firstDone.isDone(), secondDone.isDone(), app.shutdown.aborted]).toStrictEqual([
      false,
      false,
      false,
    ]);
    await tick(1);
    await Promise.all([first, second]);
    expect(rs.getTimerCount()).toBe(0);
  });

  it.each([
    [100, 99],
    [Infinity, 60_000],
  ])(
    '[WBG-08] a task can start the disposal without a wait, deadline %s',
    async (deadline, held) => {
      const { app, reported, detach, dispose } = setup({ background: { deadline } });
      const order: string[] = [];
      const finish = gate();
      let disposal: Promise<void> | undefined;
      const disposeThenNote = async (): Promise<void> => {
        await dispose();
        order.push('disposed');
      };
      await detach(async () => {
        disposal = early(disposeThenNote());
        await finish.promise;
        order.push('task ends');
      });
      await tick(held);
      expect([disposal instanceof Promise, order, app.shutdown.aborted]).toStrictEqual([
        true,
        [],
        false,
      ]);
      finish.resolve();
      await disposal;
      expect([order, app.shutdown.aborted, reported, rs.getTimerCount()]).toStrictEqual([
        ['task ends', 'disposed'],
        true,
        [],
        0,
      ]);
    },
  );

  it.each([
    ['before', {}, undefined],
    [
      'past',
      { background: { deadline: 10 } },
      expect.objectContaining({ message: 'wire: disposed' }),
    ],
  ])(
    '[WBG-09] disposal aborts a running build at once and keeps its built value open until the work ends, %s the deadline',
    async (_when, options: WireOptions, shutdownReason: unknown) => {
      const log: string[] = [];
      const seen: AbortSignal[] = [];
      const app = wire(
        {
          db: () => acquire(log, 'db'),
          slow: async (_deps: object, { signal }: FactoryContext) => {
            seen.push(signal);
            return untilAborted(signal);
          },
        },
        options,
      );
      expect(typeof app.waitUntil).toBe('function');
      const building = early(run(app));
      const work = deferred<Result<number, never>>();
      app.waitUntil(work.promise);
      await tick();
      const disposal = early(Promise.resolve(app[Symbol.asyncDispose]()));
      const done = watch(disposal);
      expect(seen.map((signal) => signal.aborted)).toStrictEqual([true]);
      await tick(1000);
      expect([done.isDone(), log]).toStrictEqual([false, ['acquire db']]);
      expect(app.shutdown.reason).toStrictEqual(shutdownReason);
      expect(reasonOf(await building)).toHaveProperty('message', 'wire: disposed');
      work.resolve({ kind: 'ok', value: 1 });
      await disposal;
      expect(log).toStrictEqual(['acquire db', 'release db']);
    },
  );

  it('[WBG-10] deadline 0 aborts on the next timer turn', async () => {
    const { app, detach, dispose } = setup({ background: { deadline: 0 } });
    await detach(async ({ signal }) => untilAborted(signal));
    const disposal = early(dispose());
    await reactions();
    expect(app.shutdown.aborted).toBe(false);
    await tick();
    await disposal;
    expect(app.shutdown.aborted).toBe(true);
  });

  it('[WBG-15] a task that races the disposal against its signal leaves at the deadline', async () => {
    const { app, log, detach, dispose } = setup({ background: { deadline: 100 } });
    assertOk(await run(app));
    await detach(async ({ signal }) => Promise.race([dispose(), untilAborted(signal)]));
    const disposal = early(dispose());
    const done = watch(disposal);
    await tick(99);
    expect(done.isDone()).toBe(false);
    await tick(1);
    await disposal;
    expect(log).toStrictEqual(['acquire db', 'release db']);
  });

  it('[WBG-16] a task that waits for the build of its wiring does not block the disposal', async () => {
    const log: string[] = [];
    const app = wire(
      { db: () => acquire(log, 'db'), slow: blocked },
      { background: { deadline: Infinity } },
    );
    await detachOn(app, async () => run(app));
    await tick();
    const disposal = early(Promise.resolve(app[Symbol.asyncDispose]()));
    const done = watch(disposal);
    await tick(1000);
    expect([done.isDone(), log, rs.getTimerCount()]).toStrictEqual([
      true,
      ['acquire db', 'release db'],
      0,
    ]);
  });

  it('[WBG-17] a cleanup error of a build that waited for the work goes to onError once', async () => {
    const log: string[] = [];
    const reported: unknown[] = [];
    const app = wire(
      { db: () => failingRelease(log, 'db', 'cleanup bad'), slow: blocked },
      {
        onError: (error) => {
          reported.push(error);
        },
      },
    );
    expect(typeof app.waitUntil).toBe('function');
    const building = early(run(app));
    const work = deferred<Result<number, never>>();
    app.waitUntil(work.promise);
    await tick();
    const disposal = early(Promise.resolve(app[Symbol.asyncDispose]()));
    await tick();
    expect([(await building).kind, reported]).toStrictEqual(['aborted', []]);
    work.resolve({ kind: 'ok', value: 1 });
    await disposal;
    expect([log, reported]).toStrictEqual([['acquire db', 'release db'], ['cleanup bad']]);
  });

  it('[WBG-18] without disposal, a build that fails or is left releases its values while work runs', async () => {
    const log: string[] = [];
    const failing = wire({
      db: () => acquire(log, 'a'),
      bad: async () => {
        await Promise.resolve();
        return panic(new Error('build bad'));
      },
    });
    expect(typeof failing.waitUntil).toBe('function');
    const work = deferred<Result<number, never>>();
    failing.waitUntil(work.promise);
    expect((await run(failing)).kind).toBe('defect');
    const left = wire({ db: () => acquire(log, 'b'), slow: blocked });
    left.waitUntil(work.promise);
    const caller = wire({ a: () => 1 });
    const leaving = early(run(left, {}, { signal: caller.shutdown }));
    await tick();
    await caller[Symbol.asyncDispose]();
    expect(reasonOf(await leaving)).toBe(caller.shutdown.reason);
    expect(log).toStrictEqual(['acquire a', 'release a', 'acquire b', 'release b']);
    const stop = wire({ a: () => 1 });
    const stopped = wire({ db: () => acquire(log, 'c'), slow: blocked }, { signal: stop.shutdown });
    stopped.waitUntil(work.promise);
    const waiting = early(run(stopped));
    await tick();
    await stop[Symbol.asyncDispose]();
    expect(reasonOf(await waiting)).toBe(stop.shutdown.reason);
    expect(log.slice(4)).toStrictEqual(['acquire c', 'release c']);
    work.resolve({ kind: 'ok', value: 1 });
    await Promise.all(
      [failing, left, stopped].map(async (wiring) => wiring[Symbol.asyncDispose]()),
    );
  });

  it.each([
    ['first', 0],
    ['last', 1999],
  ])(
    '[WBG-21] waitUntil returns nothing and takes 2 000 tasks at once, the %s one pending last',
    async (_name, held) => {
      const { app, reported, dispose } = setup({ background: { deadline: 100 } });
      expect(typeof app.waitUntil).toBe('function');
      const works = Array.from({ length: 2000 }, () => deferred<Result<number, Error>>());
      const failures = works.map((_work, index) => new Error(`task ${index}`));
      const sink: (work: Work) => unknown = app.waitUntil;
      const returned = new Set(works.map((work) => sink(work.promise)));
      expect([...returned]).toStrictEqual([undefined]);
      expect(Reflect.has(app, 'size')).toBe(false);
      const disposal = early(dispose());
      const done = watch(disposal);
      for (const [index, failure] of failures.entries()) {
        if (index !== held) works[index]?.resolve(err(failure));
      }
      await tick(50);
      expect(done.isDone()).toBe(false);
      works[held]?.resolve(err(failures[held] ?? new Error('no task')));
      await disposal;
      endWith(app, { kind: 'ok', value: 1 });
      const seen = new Set(reported);
      expect([reported.length, seen.size]).toStrictEqual([2000, 2000]);
      expect(failures.filter((failure) => !seen.has(failure))).toStrictEqual([]);
    },
  );

  it.each([100, Infinity])(
    '[WBG-23] the disposal waits for a task that awaits it, deadline %s',
    async (deadline) => {
      const { app, log, detach, dispose } = setup({ background: { deadline } });
      assertOk(await run(app));
      const rescue = deferred<undefined>();
      await detach(async () => Promise.race([dispose(), rescue.promise]));
      const disposal = early(dispose());
      const done = watch(disposal);
      await tick(60_000);
      expect([done.isDone(), log, app.shutdown.aborted]).toStrictEqual([
        false,
        ['acquire db'],
        deadline === 100,
      ]);
      rescue.resolve(undefined);
      await disposal;
      expect(log).toStrictEqual(['acquire db', 'release db']);
    },
  );
});
