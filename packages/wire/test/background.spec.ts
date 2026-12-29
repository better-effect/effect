import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { op, panic, run } from '@better-effect/core';
import type { Result, Work } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred, early, untilAborted, watch } from './support/async.ts';
import { detachOn, endWith, setup, tick } from './support/background.ts';
import { reasonOf, valueOf } from './support/outcomes.ts';
import { acquire, failingRelease } from './support/resources.ts';

beforeEach(() => {
  rs.useFakeTimers();
});

afterEach(() => {
  rs.useRealTimers();
});

const blocked = async (_deps: object, { signal }: FactoryContext): Promise<never> =>
  untilAborted(signal);

describe('wire/background: the order of disposal', () => {
  it('[WBG-01] the default deadline aborts at 30 000 ms and not before, then releases the deps', async () => {
    const { app, log, reported, detach, dispose } = setup();
    valueOf(await run(app));
    await detach(async ({ signal }) => untilAborted(signal));
    const disposal = early(dispose());
    const done = watch(disposal);
    await tick(29_999);
    expect([app.shutdown.aborted, done.isDone(), log]).toEqual([false, false, ['acquire db']]);
    await tick(1);
    await disposal;
    expect(app.shutdown.reason).toHaveProperty('message', 'wire: disposed');
    expect(reported).toEqual([app.shutdown.reason]);
    expect(log).toEqual(['acquire db', 'release db']);
  });

  it('[WBG-02] disposal waits for the cleanup of an aborted task before it releases the deps', async () => {
    const { app, log, detach, dispose } = setup({ background: { deadline: 10 } });
    valueOf(await run(app));
    const cleanup = deferred<undefined>();
    await detach(async ({ signal }) => {
      await Promise.allSettled([untilAborted(signal)]);
      await cleanup.promise;
      log.push('cleaned');
    });
    const disposal = early(dispose());
    await tick(1000);
    expect(log).toEqual(['acquire db']);
    cleanup.resolve(undefined);
    await disposal;
    expect(log).toEqual(['acquire db', 'cleaned', 'release db']);
  });

  it('[WBG-03] a task that ends exactly at the deadline is not aborted', async () => {
    const { log, reported, detach, dispose } = setup({ background: { deadline: 100 } });
    await detach(async (ctx) => ctx.sleep(100));
    const disposal = early(dispose());
    await tick(100);
    await disposal;
    expect(reported).toEqual([]);
    expect(log).toEqual([]);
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
    expect(reported).toEqual([app.shutdown.reason]);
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
    expect([ran, reported]).toEqual([false, [app.shutdown.reason]]);
  });

  it('[WBG-07] a second disposal shares the first and does not start the deadline again', async () => {
    const { detach, dispose } = setup({ background: { deadline: 100 } });
    await detach(async ({ signal }) => untilAborted(signal));
    const first = early(dispose());
    await tick(60);
    const second = early(dispose());
    await tick(40);
    await Promise.all([first, second]);
    expect(rs.getTimerCount()).toBe(0);
  });

  it.each([100, Infinity])(
    '[WBG-08] a task can start the disposal without a wait, deadline %s',
    async (deadline) => {
      const { app, reported, detach, dispose } = setup({ background: { deadline } });
      let disposal: Promise<void> | undefined;
      await detach(async () => {
        disposal = early(dispose());
        return Promise.resolve();
      });
      await tick();
      await disposal;
      expect([app.shutdown.aborted, reported, rs.getTimerCount()]).toEqual([true, [], 0]);
    },
  );

  it('[WBG-09] disposal aborts a running build at once and keeps its built value open until the work ends', async () => {
    const log: string[] = [];
    const seen: AbortSignal[] = [];
    const app = wire({
      db: () => acquire(log, 'db'),
      slow: async (_deps: object, { signal }: FactoryContext) => {
        seen.push(signal);
        return untilAborted(signal);
      },
    });
    expect(typeof app.waitUntil).toBe('function');
    const building = early(run(app));
    const work = deferred<Result<number, never>>();
    app.waitUntil(work.promise);
    await tick();
    const disposal = early(Promise.resolve(app[Symbol.asyncDispose]()));
    const done = watch(disposal);
    expect(seen.map((signal) => signal.aborted)).toEqual([true]);
    await tick(1000);
    expect([done.isDone(), log]).toEqual([false, ['acquire db']]);
    expect(reasonOf(await building)).toHaveProperty('message', 'wire: disposed');
    work.resolve({ kind: 'ok', value: 1 });
    await disposal;
    expect(log).toEqual(['acquire db', 'release db']);
  });

  it('[WBG-10] deadline 0 aborts on the next timer turn', async () => {
    const { app, detach, dispose } = setup({ background: { deadline: 0 } });
    await detach(async ({ signal }) => untilAborted(signal));
    const disposal = early(dispose());
    expect(app.shutdown.aborted).toBe(false);
    await tick();
    await disposal;
    expect(app.shutdown.aborted).toBe(true);
  });

  it('[WBG-15] a task that races the disposal against its signal leaves at the deadline', async () => {
    const { app, log, detach, dispose } = setup({ background: { deadline: 100 } });
    valueOf(await run(app));
    await detach(async ({ signal }) => Promise.race([dispose(), untilAborted(signal)]));
    const disposal = early(dispose());
    const done = watch(disposal);
    await tick(99);
    expect(done.isDone()).toBe(false);
    await tick(1);
    await disposal;
    expect(log).toEqual(['acquire db', 'release db']);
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
    expect([done.isDone(), log, rs.getTimerCount()]).toEqual([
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
    expect([(await building).kind, reported]).toEqual(['aborted', []]);
    work.resolve({ kind: 'ok', value: 1 });
    await disposal;
    expect([log, reported]).toEqual([['acquire db', 'release db'], ['cleanup bad']]);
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
    const caller = abortController();
    const leaving = early(run(left, {}, { signal: caller.signal }));
    await tick();
    caller.abort(new Error('gone'));
    expect(reasonOf(await leaving)).toBe(caller.signal.reason);
    expect(log).toEqual(['acquire a', 'release a', 'acquire b', 'release b']);
    work.resolve({ kind: 'ok', value: 1 });
    await Promise.all([failing[Symbol.asyncDispose](), left[Symbol.asyncDispose]()]);
  });

  it('[WBG-21] waitUntil returns nothing and takes 2 000 tasks at once', async () => {
    const { app, reported, dispose } = setup({ background: { deadline: 100 } });
    expect(typeof app.waitUntil).toBe('function');
    const works = Array.from({ length: 2000 }, () => deferred<Result<number, never>>());
    const sink: (work: Work) => unknown = app.waitUntil;
    const returned = new Set(works.map((work) => sink(work.promise)));
    expect([...returned]).toEqual([undefined]);
    const disposal = early(dispose());
    const done = watch(disposal);
    for (const work of works.slice(0, -1)) work.resolve({ kind: 'ok', value: 1 });
    await tick(50);
    expect(done.isDone()).toBe(false);
    works.at(-1)?.resolve({ kind: 'ok', value: 1 });
    await disposal;
    endWith(app, { kind: 'ok', value: 1 });
    expect(reported).toEqual([]);
  });

  it.each([100, Infinity])(
    '[WBG-23] the disposal waits for a task that awaits it, deadline %s',
    async (deadline) => {
      const { app, log, detach, dispose } = setup({ background: { deadline } });
      valueOf(await run(app));
      const rescue = deferred<undefined>();
      await detach(async () => Promise.race([dispose(), rescue.promise]));
      const disposal = early(dispose());
      const done = watch(disposal);
      await tick(1000);
      expect([done.isDone(), log, app.shutdown.aborted]).toEqual([
        false,
        ['acquire db'],
        deadline === 100,
      ]);
      rescue.resolve(undefined);
      await disposal;
      expect(log).toEqual(['acquire db', 'release db']);
    },
  );
});
