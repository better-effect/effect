import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { err, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import type { Op } from '../src/types.ts';
import { unreachable } from '../src/unreachable.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';
import { flush, settledPlain, throwNow } from './support/ops.ts';
import { NONE, NotFound } from './support/op-fixtures.ts';
import { asOp, callWith } from './support/call.ts';

describe('core/op', () => {
  it('[B-Effect-coreconc02-01] [regression] building an op and calling a factory runs nothing', () => {
    let counter = 0;
    const factory = (x: number) =>
      op('factory')(async () => {
        counter += 1;
        return Promise.resolve(x);
      });
    const built = factory(1);
    expect(counter).toBe(0);
    const wrapped = asOp(async (options) => {
      const result = await callWith(built, options);
      return result.kind === 'ok' ? ok(result.value + 1) : result;
    });
    expect(typeof wrapped).toBe('function');
    expect(counter).toBe(0);
  });

  it('[B-Effect-coreconc02-01] each run executes the body once with fresh state', async () => {
    let executions = 0;
    const counting = op('counting')(async () => {
      executions += 1;
      let n = 0;
      n += 1;
      return Promise.resolve(n);
    });
    expect(await counting(NONE)).toEqual(ok(1));
    expect(await counting(NONE)).toEqual(ok(1));
    expect(executions).toBe(2);
  });

  it('[B-Effect-coreconc02-01] sub-ops run in await order, mixing resolved and truly async ones', async () => {
    const log: string[] = [];
    const gate = deferred<undefined>();
    const a = op('a')(async () => {
      log.push('a');
      return Promise.resolve(1);
    });
    const b = op('b')(async () => {
      log.push('b');
      await gate.promise;
      return 2;
    });
    const main = op('main')(async (ctx) => (await ctx.use(a)) + (await ctx.use(b)));
    const running = main(NONE);
    await flush();
    expect(log).toEqual(['a', 'b']);
    gate.resolve(undefined);
    expect(await running).toEqual(ok(3));
    expect(log).toEqual(['a', 'b']);
  });

  it('[B-Effect-coreconc02-01] an op stored as a method reads this', async () => {
    const addFive = op('addFive')(async () => Promise.resolve(5));
    const holder = {
      value: 10,
      build() {
        return op('op-626')(async (ctx) => (await ctx.use(addFive)) + this.value);
      },
    };
    expect(await holder.build()(NONE)).toEqual(ok(15));
  });

  it('[B-Effect-coreconc02-01] a loop of one hundred awaited sub-ops', async () => {
    const sub = (i: number) => op('sub')(async () => Promise.resolve(i));
    const total = op('total')(async (ctx) => {
      let sum = 0;
      for (let i = 0; i < 100; i += 1) {
        sum += await ctx.use(sub(i));
      }
      return sum;
    });
    expect(await total(NONE)).toEqual(ok(4950));
  });

  it('[B-Effect-coreconc02-01] construction has no side effects even when the body starts synchronously', async () => {
    const log: string[] = [];
    const factory = () =>
      op('factory')(async () => {
        log.push('ran');
        await Promise.resolve();
        return 0;
      });
    const built = factory();
    expect(log).toEqual([]);
    await built(NONE);
    expect(log).toEqual(['ran']);
  });

  it('[B-Effect-coreconc02-01] the call returns a promise and never throws synchronously', async () => {
    const boom = new Error('before first await');
    const throwing = op('throwing')<number>(() => throwNow(boom));
    const pending = throwing(NONE);
    expect(pending).toBeInstanceOf(Promise);
    await expect(pending).rejects.toBe(boom);
  });

  it('[B-Effect-coreconc01-14] use yields the value of the sub-op', async () => {
    const sub = op('sub')(async () => Promise.resolve(1));
    const main = op('main')(async (ctx) => ctx.use(sub));
    const result = await main(NONE);
    expect(result).toEqual(ok(1));
  });

  it("[B-Effect-coreconc01-14] use hands over this run's deps and context", async () => {
    const deps = { tag: 'd' };
    const clock = manualClock();
    const random = (): number => 0.5;
    let seenDeps: object | undefined;
    let seenOptions: unknown;
    const sub = asOp<readonly [string, boolean, boolean], never, { tag: string }>(
      async (options) => {
        seenDeps = options?.deps;
        seenOptions = options;
        return Promise.resolve(
          ok([
            options?.deps?.tag ?? '',
            options?.clock === clock,
            options?.random === random,
          ] as const),
        );
      },
    );
    const main = op<{ deps: { tag: string } }>('main')(async (ctx) => ctx.use(sub));
    const options = { deps, clock, random };
    const result = await callWith(main, options);
    expect(result).toEqual(ok(['d', true, true]));
    expect(Object.is(seenDeps, deps)).toBe(true);
    expect(seenOptions).toMatchObject({ ...options, attempt: 1 });
  });

  it("[B-Effect-coreconc01-14] the body's return value becomes the ok result", async () => {
    const value = { n: 1 };
    const main = op('main')(async () => Promise.resolve(value));
    const result = await main(NONE);
    expect(result).toEqual({ kind: 'ok', value: { n: 1 } });
    expect(result.kind === 'ok' && result.value).toBe(value);
  });

  it('[B-Effect-coreconc01-11] a failed Result is converted to a typed failure inside a body', async () => {
    const loaded = ((): Result<number, NotFound> => err(new NotFound({ id: '1' })))();
    const main = op<{ errors: NotFound }>('main')(async (ctx) => {
      if (loaded.kind === 'failure') return Promise.resolve(ctx.fail(loaded.error));
      if (loaded.kind !== 'ok') return unreachable(`unexpected ${loaded.kind}`);
      return loaded.value;
    });
    const result = await main(NONE);
    expect(result.kind === 'ok').toBe(false);
    expect(result.kind === 'failure' && result.error).toBe(
      loaded.kind === 'failure' && loaded.error,
    );
    expect(Object.keys(result).toSorted()).toEqual(['error', 'kind']);
  });

  it('[B-Effect-coreconc01-11] a successful Result is read as a value', async () => {
    const loaded = ((): Result<number, NotFound> => ok(7))();
    const main = op<{ errors: NotFound }>('main')(async (ctx) => {
      if (loaded.kind === 'failure') return Promise.resolve(ctx.fail(loaded.error));
      if (loaded.kind !== 'ok') return unreachable(`unexpected ${loaded.kind}`);
      return loaded.value;
    });
    expect(await main(NONE)).toEqual({ kind: 'ok', value: 7 });
  });

  it('[PC-053:02] a built op reads a changing deps getter once on each call', async () => {
    let reads = 0;
    let current = { n: 1 };
    const options = Object.defineProperty({}, 'deps', {
      enumerable: true,
      get: () => {
        reads += 1;
        return current;
      },
    });
    const changing = op<{ deps: { n: number } }>('changing')(
      async ({ deps }) => await Promise.resolve(deps.n),
    );

    expect(await callWith(changing, options)).toEqual(ok(1));
    expect(reads).toBe(1);
    current = { n: 2 };
    expect(await callWith(changing, options)).toEqual(ok(2));
    expect(reads).toBe(2);
  });

  it('[PC-053:06] a built op reads non-enumerable deps once and keeps the reference', async () => {
    const deps = { n: 1 };
    let reads = 0;
    const options = Object.defineProperty({}, 'deps', {
      enumerable: false,
      get: () => {
        reads += 1;
        return deps;
      },
    });
    const seesCallerDeps = op<{ deps: { n: number } }>('seesCallerDeps')(
      async (ctx) => await Promise.resolve(Object.is(ctx.deps, deps)),
    );

    expect(await callWith(seesCallerDeps, options)).toEqual(ok(true));
    expect(reads).toBe(1);
  });

  it('[PC-053:07] a built op rejects with the error of a non-enumerable deps getter', async () => {
    const thrown = new Error('deps getter');
    const options = Object.defineProperty({}, 'deps', {
      enumerable: false,
      get: () => throwNow(thrown),
    });
    const needsDeps = op<{ deps: { n: number } }>('needsDeps')(
      async ({ deps }) => await Promise.resolve(deps.n),
    );

    await expect(callWith(needsDeps, options)).rejects.toBe(thrown);
  });

  it('[B-Effect-coreconc02-02] fail after an earlier success reports the failure and stops the body', async () => {
    const log: string[] = [];
    const first = op('first')(async () => Promise.resolve(1));
    const error = new NotFound({ id: 'x' });
    const main = op<{ errors: NotFound }>('main')(async (ctx) => {
      const value = await ctx.use(first);
      if (value === 1) return ctx.fail(error);
      log.push('after fail');
      return value;
    });
    const outcome = await settledPlain(main);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error).toBe(error);
    expect(log).toEqual([]);
  });

  it('[B-Effect-coreconc02-02] a plain Error thrown before the first await is a defect', async () => {
    const boom = new Error('sync');
    const main = op('main')<number>(() => throwNow(boom));
    let pending: Promise<unknown> | undefined;
    expect(() => {
      pending = main(NONE);
    }).not.toThrow();
    await expect(pending).rejects.toBe(boom);
    expect(await settledPlain(main)).toEqual({ kind: 'defect', defect: boom });
    const outcome = await settledPlain(main);
    expect(outcome.kind === 'defect' && outcome.defect).toBe(boom);
  });

  it('[B-Effect-coreconc01-01] a non-Error value thrown synchronously is passed through untouched', async () => {
    const reports: unknown[] = [];
    const onReport = (reason: unknown): void => {
      reports.push(reason);
    };
    process.on('unhandledRejection', onReport);
    process.on('uncaughtException', onReport);
    try {
      const thrown = { message: 'boom' };
      const main = op('main')<number>(() => throwNow(thrown));
      const outcome = await settledPlain(main);
      expect(outcome.kind).toBe('defect');
      expect(outcome.kind === 'defect' && Object.is(outcome.defect, thrown)).toBe(true);
      await flush();
      await flush();
      expect(reports).toEqual([]);
    } finally {
      process.off('unhandledRejection', onReport);
      process.off('uncaughtException', onReport);
    }
  });

  it('[B-Effect-coreconc01-01] a throw after an await is a defect as well', async () => {
    const sub = op('sub')(async () => Promise.resolve(1));
    const main = op('main')(async (ctx) => {
      await ctx.use(sub);
      return throwNow('late');
    });
    expect(await settledPlain(main)).toEqual({
      kind: 'defect',
      defect: 'late',
    });
  });

  const thrownValues: readonly (readonly [string, () => unknown])[] = [
    ['undefined', () => undefined],
    ['null', () => null],
    ['0', () => 0],
    ['a NamedError failure instance', () => new NotFound({ id: 't' })],
    ['a frozen plain object', () => Object.freeze({ frozen: true })],
  ];
  for (const [label, make] of thrownValues) {
    it(`[B-Effect-coreconc01-01] any thrown value is kept as it is (${label})`, async () => {
      const value = make();
      const main = op('main')<number>(() => throwNow(value));
      await expect(main(NONE)).rejects.toBe(value);
    });
  }

  it('[B-Effect-coreconc01-75] finally runs when the body fails', async () => {
    const log: string[] = [];
    const error = new NotFound({ id: '1' });
    const main = op<{ errors: NotFound }>('main')(async (ctx) => {
      try {
        await Promise.resolve();
        return ctx.fail(error);
      } finally {
        log.push('cleanup');
      }
    });
    const outcome = await settledPlain(main);
    expect(log).toEqual(['cleanup']);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error).toBe(error);
  });

  it('[B-Effect-coreconc01-75] a typed failure of a sub-op stops the enclosing body at that await', async () => {
    const log: string[] = [];
    const error = new NotFound({ id: '2' });
    const sub: Op<number, NotFound, object> = async () => Promise.resolve(err(error));
    const main = op<{ errors: NotFound }>('main')(async (ctx) => {
      try {
        await ctx.use(sub);
        log.push('after');
        return 0;
      } finally {
        log.push('cleanup');
      }
    });
    const result = await main(NONE);
    expect(result).toEqual({ kind: 'failure', error });
    expect(result.kind === 'failure' && result.error).toBe(error);
    expect(log).toEqual(['cleanup']);
  });

  const anyFailures: readonly (readonly [string, unknown])[] = [
    ['text', 'text'],
    ['undefined', undefined],
    ['zero', 0],
    ['an object', { reason: 'obj' }],
  ];
  for (const [label, value] of anyFailures) {
    it(`[B-Effect-coreconc02-02] any value can be the failure (${label})`, async () => {
      const main = op<{ errors: unknown }>('main')(async (ctx) => Promise.resolve(ctx.fail(value)));
      const result = await main(NONE);
      expect(result.kind === 'ok').toBe(false);
      expect(result.kind === 'failure' && Object.is(result.error, value)).toBe(true);
    });
  }
});
