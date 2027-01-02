import { describe, expect, it } from '@rstest/core';
import { NamedError, op, run, unreachable } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { DISPOSED_MESSAGE, WIRE_DEFAULTS, wire } from '../src/wire.ts';
import type { FactoryContext, Wiring } from '../src/wire.ts';
import { abortSource } from './support/abort.ts';
import { early, flush, gate, watch } from './support/async.ts';
import { defectOf, reasonOf } from './support/outcomes.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';
import { acquire } from './support/resources.ts';
import { expectMutual } from './support/types.ts';

class SettingsMissing extends NamedError('SettingsMissing') {}

const settingsMissing = new SettingsMissing();

interface EagerRow {
  readonly title: string;
  readonly onBuildFailure: 'retry' | 'keep';
  readonly end: (context: FactoryContext<SettingsMissing>) => never;
  readonly expectEnding: (outcome: Result<unknown, unknown>) => void;
  readonly expectSecond: (outcome: Result<unknown, unknown>) => void;
  readonly calls: number;
}

const endWithDefect = (): never => unreachable('boom');

const shapeOf = (value: unknown): unknown =>
  value instanceof Error ? { name: value.name, message: value.message } : value;

const endWithFailure = (context: FactoryContext<SettingsMissing>): never =>
  context.fail(settingsMissing);

const expectDefect = (outcome: Result<unknown, unknown>): void => {
  expect(shapeOf(defectOf(outcome))).toStrictEqual({
    name: 'UnreachableError',
    message: 'unreachable: boom',
  });
};

const expectFailure = (outcome: Result<unknown, unknown>): void => {
  expect(assertFailure(outcome)).toBe(settingsMissing);
};

const expectReady = (outcome: Result<unknown, unknown>): void => {
  expect(assertOk(outcome)).toStrictEqual({ a: 'ready' });
};

const EAGER_ROWS: readonly EagerRow[] = [
  {
    title:
      '[WH-07] [regression] the first run reports an eager build that ended with a defect and then a new build',
    onBuildFailure: 'retry',
    end: endWithDefect,
    expectEnding: expectDefect,
    expectSecond: expectReady,
    calls: 2,
  },
  {
    title: '[WH-07] the first run reports an eager build that ended with a defect that is kept',
    onBuildFailure: 'keep',
    end: endWithDefect,
    expectEnding: expectDefect,
    expectSecond: expectDefect,
    calls: 1,
  },
  {
    title:
      '[WH-07] [regression] the first run reports an eager build that ended with a typed failure and then a new build',
    onBuildFailure: 'retry',
    end: endWithFailure,
    expectEnding: expectFailure,
    expectSecond: expectReady,
    calls: 2,
  },
  {
    title:
      '[WH-07] the first run reports an eager build that ended with a typed failure that is kept',
    onBuildFailure: 'keep',
    end: endWithFailure,
    expectEnding: expectFailure,
    expectSecond: expectFailure,
    calls: 1,
  },
];

function expectDisposed(outcome: Result<unknown, unknown>): void {
  expect(reasonOf(outcome)).toHaveProperty('message', DISPOSED_MESSAGE);
}

describe('wire/wiring-handle', () => {
  it('[WH-01] the wiring is the op that builds its deps once', async () => {
    let calls = 0;
    const app = wire({
      a: () => {
        calls += 1;
        return 1;
      },
    });
    expect(typeof app).toBe('function');
    expect(await run(app)).toStrictEqual({ kind: 'ok', value: { a: 1 } });
    const live = await abortSource();
    expect(await run(app, {}, { signal: live.signal })).toStrictEqual({
      kind: 'ok',
      value: { a: 1 },
    });
    const reads = op('reads')(async (ctx) => (await ctx.use(app)).a);
    expect(await run(reads)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(calls).toBe(1);
  });

  it('[WH-02] the handle is a disposable op with a read-only built flag', () => {
    const app = wire({ a: () => 1 });
    expectMutual<typeof app, Wiring<{ readonly a: () => number }>>();
    expectMutual<typeof app.built, boolean>();
    const asOp: Op<{ readonly a: number }> = app;
    const asDisposable: AsyncDisposable = app;
    const assign = (): void => {
      // @ts-expect-error -- built is read-only
      app.built = true;
    };
    const misconfigured = (): unknown =>
      // @ts-expect-error -- eager takes a boolean
      wire({ a: () => 1 }, { eager: 'yes' });
    expect([asOp, asDisposable]).toStrictEqual([app, app]);
    expect([typeof assign, typeof misconfigured]).toStrictEqual(['function', 'function']);
    const flag = Object.getOwnPropertyDescriptor(app, 'built');
    expect(typeof flag?.get).toBe('function');
    expect(flag).toMatchObject({ set: undefined, enumerable: false });
    expect(Symbol.asyncDispose in app).toBe(true);
  });

  it('[WH-03] the named defaults are lazy and retry a failed build', () => {
    expect(WIRE_DEFAULTS).toStrictEqual({
      eager: false,
      onBuildFailure: 'retry',
      backgroundDeadline: 30_000,
    });
  });

  it('[WH-04] the built flag is true only while a completed build is current', async () => {
    const opening = gate();
    let calls = 0;
    const app = wire({
      a: async () => {
        calls += 1;
        await opening.promise;
        return 1;
      },
    });
    expect(app.built).toBe(false);
    expect(calls).toBe(0);
    const first = early(run(app));
    await flush();
    expect(app.built).toBe(false);
    opening.resolve();
    expect(assertOk(await first)).toStrictEqual({ a: 1 });
    expect(app.built).toBe(true);
    const disposing = app[Symbol.asyncDispose]();
    expect(app.built).toBe(false);
    await disposing;
  });

  it('[WH-05] the built flag stays false after a failed build and turns true after a later one', async () => {
    let calls = 0;
    const app = wire({
      a: () => {
        calls += 1;
        return calls === 1 ? unreachable('first call') : calls;
      },
    });
    expect(shapeOf(defectOf(await run(app)))).toStrictEqual({
      name: 'UnreachableError',
      message: 'unreachable: first call',
    });
    expect(app.built).toBe(false);
    expect(assertOk(await run(app))).toStrictEqual({ a: 2 });
    expect(app.built).toBe(true);
  });

  it('[WH-06] an eager wiring starts its build at once and a lazy one on the first run', async () => {
    let calls = 0;
    const factories = {
      a: () => {
        calls += 1;
        return 1;
      },
    };
    const eager = wire(factories, { eager: true });
    expect(calls).toBe(1);
    expect(assertOk(await run(eager))).toStrictEqual({ a: 1 });
    expect(calls).toBe(1);
    const unset = wire(factories);
    const lazy = wire(factories, { eager: false });
    expect(calls).toBe(1);
    expect(assertOk(await run(unset))).toStrictEqual({ a: 1 });
    expect(assertOk(await run(lazy))).toStrictEqual({ a: 1 });
    expect(calls).toBe(3);
  });

  it.each(EAGER_ROWS)('$title', async (row) => {
    let calls = 0;
    const app = wire(
      {
        a: (_deps: object, context: FactoryContext<SettingsMissing>) => {
          calls += 1;
          return calls === 1 ? row.end(context) : 'ready';
        },
      },
      { eager: true, onBuildFailure: row.onBuildFailure },
    );
    await flush();
    row.expectEnding(await run(app));
    row.expectSecond(await run(app));
    expect(calls).toBe(row.calls);
  });

  it('[WH-08] a run that leaves does not abort the eager build', async () => {
    const opening = gate();
    const seen: AbortSignal[] = [];
    const app = wire(
      {
        a: async (_deps: object, { signal }: FactoryContext) => {
          seen.push(signal);
          await opening.promise;
          return 1;
        },
      },
      { eager: true },
    );
    const leaver = await abortSource();
    const leaving = early(run(app, {}, { signal: leaver.signal }));
    await flush();
    await leaver.abort();
    expect(reasonOf(await leaving)).toBe(leaver.signal.reason);
    expect(seen.map((signal) => signal.aborted)).toStrictEqual([false]);
    opening.resolve();
    expect(assertOk(await run(app))).toStrictEqual({ a: 1 });
    expect(seen).toHaveLength(1);
  });

  it('[WH-09] disposal aborts an eager build and releases what it built once', async () => {
    const opening = gate();
    const log: string[] = [];
    const seen: AbortSignal[] = [];
    const app = wire(
      {
        held: () => acquire(log, 'held'),
        slow: async (_deps: object, { signal }: FactoryContext) => {
          seen.push(signal);
          await opening.promise;
          return 1;
        },
      },
      { eager: true },
    );
    await flush();
    const disposing = early(Promise.resolve(app[Symbol.asyncDispose]()));
    const disposal = watch(disposing);
    expect(seen.map((signal) => signal.aborted)).toStrictEqual([true]);
    await flush();
    expect(disposal.isDone()).toBe(false);
    opening.resolve();
    await disposing;
    expect(log).toStrictEqual(['acquire held', 'release held']);
    expectDisposed(await run(app));
    expect(seen).toHaveLength(1);
  });

  it('[WH-09] [regression] an eager build aborted by the wiring signal is not kept', async () => {
    const opening = gate();
    const shutdown = await abortSource();
    let calls = 0;
    const app = wire(
      {
        a: async () => {
          calls += 1;
          await opening.promise;
          return 1;
        },
      },
      { eager: true, onBuildFailure: 'keep', signal: shutdown.signal },
    );
    expect(calls).toBe(1);
    await shutdown.abort();
    opening.resolve();
    await flush();
    expect(reasonOf(await run(app))).toBe(shutdown.signal.reason);
    expect(calls).toBe(2);
  });

  it('[WH-10] a wiring disposed before its first run never builds', async () => {
    let calls = 0;
    const app = wire({
      a: () => {
        calls += 1;
        return 1;
      },
    });
    await app[Symbol.asyncDispose]();
    expectDisposed(await run(app));
    await app[Symbol.asyncDispose]();
    expect(calls).toBe(0);
  });

  it('[WH-10] a wiring disposed after a failed build does not build again', async () => {
    let calls = 0;
    const app = wire({
      a: () => {
        calls += 1;
        return unreachable('boom');
      },
    });
    expectDefect(await run(app));
    await app[Symbol.asyncDispose]();
    expectDisposed(await run(app));
    expect(calls).toBe(1);
  });

  it('[WH-10] an eager wiring disposed after its build does not build again', async () => {
    let calls = 0;
    const app = wire(
      {
        a: () => {
          calls += 1;
          return 1;
        },
      },
      { eager: true },
    );
    await flush();
    await app[Symbol.asyncDispose]();
    expectDisposed(await run(app));
    expect(calls).toBe(1);
  });
});
