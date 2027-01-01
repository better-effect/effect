import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { err, ok, op, panic } from '@better-effect/core';
import type { Work } from '@better-effect/core';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { wire } from '../src/index.ts';
import type { WireOptions } from '../src/index.ts';
import { early, untilAborted } from './support/async.ts';
import { detachOn, endWith, setup, tick } from './support/background.ts';

beforeEach(() => {
  rs.useFakeTimers();
});

afterEach(() => {
  rs.useRealTimers();
});

async function cancelled(signal: AbortSignal): Promise<void> {
  await rejectionOf(untilAborted(signal));
}

function withBackground(background: unknown): WireOptions {
  const options = {};
  Reflect.set(options, 'background', background);
  return options;
}

async function reportsOf(result: unknown): Promise<readonly unknown[]> {
  const { app, reported, dispose } = setup();
  endWith(app, result);
  await tick();
  await dispose();
  return reported;
}

describe('wire/background: what the sink reports', () => {
  it('[WBG-04] each ending reports its errors once and leaves the sibling alone', async () => {
    const { app, reported, detach, dispose } = setup();
    const failure = new Error('f');
    const defect = new Error('d');
    const reason = new Error('a');
    const lost = new Error('l');
    const broken = new Error('r');
    const aside = new Error('s');
    const expected = [failure, defect, lost, reason, broken, aside];
    const counts = (): number[] =>
      expected.map((error) => reported.filter((value) => value === error).length);
    let sibling = false;
    await detach(async (ctx) => {
      await ctx.sleep(5);
      sibling = true;
    });
    app.waitUntil(Promise.resolve(ok(1)));
    app.waitUntil(Promise.resolve(err(failure)));
    app.waitUntil(Promise.resolve({ kind: 'defect', defect, errors: [lost, defect] }));
    app.waitUntil(Promise.resolve({ kind: 'aborted', reason, errors: [aside] }));
    const rejected: Work = Promise.reject(broken);
    app.waitUntil(rejected);
    await detach(async () => {
      await Promise.resolve();
      return panic(defect);
    });
    await tick(5);
    expect(sibling).toBe(true);
    expect([counts(), reported.length]).toStrictEqual([[1, 2, 1, 1, 1, 1], 7]);
    await dispose();
    expect([counts(), reported.length]).toStrictEqual([[1, 2, 1, 1, 1, 1], 7]);
  });

  it('[WBG-13] after the deadline an error is reported once and the abort reason beside it is not', async () => {
    const { app, reported, dispose } = setup({ background: { deadline: 10 } });
    expect(typeof app.waitUntil).toBe('function');
    const failure = new Error('typed');
    const defect = new Error('defect');
    const failing = op<{ errors: Error }>('failing')(async ({ signal, fail }) => {
      await cancelled(signal);
      return fail(failure);
    });
    const handler = op('handler')(async (ctx) => {
      ctx.waitUntil(failing);
      return Promise.resolve();
    });
    await handler({}, { waitUntil: app.waitUntil, shutdown: app.shutdown });
    await detachOn(app, async ({ signal }) => {
      await cancelled(signal);
      return panic(defect);
    });
    const disposal = early(dispose());
    await tick(10);
    await disposal;
    expect(reported).toHaveLength(2);
    expect(new Set(reported)).toStrictEqual(new Set([failure, defect]));
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['5', 5],
    ['kind undefined', {}],
    ["kind 'unknown'", { kind: 'unknown' }],
  ])('[WBG-14] a task that ends with no result is one TypeError: %s', async (got, value) => {
    const [error, ...others] = await reportsOf(value);
    expect(others).toStrictEqual([]);
    expect(error).toBeInstanceOf(TypeError);
    expect(error).toHaveProperty(
      'message',
      `wire: a detached task must end with a result, got ${got}`,
    );
    expect(error).toHaveProperty('cause', value);
  });

  it('[WBG-19] each field of a result is read once', async () => {
    const failure = new Error('f');
    const reads: PropertyKey[] = [];
    const watched = new Proxy(
      { kind: 'failure', error: failure },
      {
        get(target, key): unknown {
          if (key !== 'then') reads.push(key);
          return Reflect.get(target, key);
        },
      },
    );
    expect(await reportsOf(watched)).toStrictEqual([failure]);
    expect(reads).toStrictEqual(['kind', 'error', 'errors']);
    let kinds = 0;
    const changing = {
      error: failure,
      defect: new Error('second read'),
      get kind(): string {
        kinds += 1;
        return kinds === 1 ? 'failure' : 'defect';
      },
    };
    const [first, ...others] = await reportsOf(changing);
    expect(first).toBe(failure);
    expect(others).toStrictEqual([]);
  });

  it('[WBG-20] an unreadable field is reported and the readable errors are kept', async () => {
    const main = new Error('main');
    const lost = new Error('lost');
    const thrown = new Error('getter');
    const badKind = {
      get kind(): string {
        return panic(thrown);
      },
    };
    const badMain = {
      kind: 'defect',
      get defect(): unknown {
        return panic(thrown);
      },
      errors: [lost],
    };
    const badErrors = {
      kind: 'failure',
      error: main,
      get errors(): unknown {
        return panic(thrown);
      },
    };
    const badItem = new Proxy([lost, main], {
      get: (target, key): unknown => (key === '1' ? panic(thrown) : Reflect.get(target, key)),
    });
    expect(await reportsOf(badKind)).toStrictEqual([thrown]);
    expect(await reportsOf(badMain)).toStrictEqual([thrown, lost]);
    expect(await reportsOf(badErrors)).toStrictEqual([main, thrown]);
    expect(await reportsOf({ kind: 'failure', error: main, errors: badItem })).toStrictEqual([
      main,
      lost,
      thrown,
    ]);
    const [kept, refused, ...more] = await reportsOf({ kind: 'failure', error: main, errors: 5 });
    expect(more).toStrictEqual([]);
    expect(kept).toBe(main);
    expect(refused).toBeInstanceOf(TypeError);
    expect(refused).toHaveProperty(
      'message',
      'wire: the errors of a detached task must be an array, got 5',
    );
  });

  it('[WBG-22] the same value is reported once and -0 stays -0', async () => {
    const reports = await reportsOf({
      kind: 'defect',
      defect: -0,
      errors: [Number.NaN, -0, Number.NaN, 0],
    });
    expect(reports).toHaveLength(3);
    expect(reports.map((value) => Object.is(value, -0))).toStrictEqual([true, false, false]);
    expect(reports.slice(1)).toStrictEqual([Number.NaN, 0]);
  });
});

describe('wire/background: the options', () => {
  it('[WBG-11] a refused option throws at the call, before an eager build', () => {
    const text =
      'wire: background.deadline must be a number of milliseconds, 0 or more (Infinity waits for all work), got ';
    const rows: readonly (readonly [unknown, Error])[] = [
      [{ deadline: -1 }, new RangeError(`${text}-1`)],
      [{ deadline: Number.NaN }, new RangeError(`${text}NaN`)],
      [{ deadline: null }, new TypeError(`${text}null`)],
      [{ deadline: '5' }, new TypeError(`${text}'5'`)],
      [null, new TypeError('wire: background must be an object, got null')],
      [5, new TypeError('wire: background must be an object, got 5')],
    ];
    let calls = 0;
    const factories = {
      a: () => {
        calls += 1;
        return 1;
      },
    };
    for (const [background, error] of rows) {
      const build = (): unknown => wire(factories, { ...withBackground(background), eager: true });
      expect(build).toThrow(error);
      expect(build).toThrow(error instanceof RangeError ? RangeError : TypeError);
    }
    const thrown = new Error('getter');
    const inner = {
      get deadline(): number {
        return panic(thrown);
      },
    };
    const outer = {
      eager: true,
      get background(): { readonly deadline: number } {
        return panic(thrown);
      },
    };
    expect(() => wire(factories, { background: inner, eager: true })).toThrow(thrown);
    expect(() => wire(factories, outer)).toThrow(thrown);
    expect(calls).toBe(0);
  });

  it('[WBG-12] background and its deadline are read once, at the call', async () => {
    const reads: string[] = [];
    let deadline = 50;
    const background = {
      get deadline(): number {
        reads.push('deadline');
        return deadline;
      },
    };
    const options = {
      onError: (): void => undefined,
      get background(): { readonly deadline: number } {
        reads.push('background');
        return background;
      },
    };
    const app = wire({ a: () => 1 }, options);
    deadline = 5000;
    await detachOn(app, async ({ signal }) => untilAborted(signal));
    const disposal = early(Promise.resolve(app[Symbol.asyncDispose]()));
    await tick(49);
    expect(app.shutdown.aborted).toBe(false);
    await tick(1);
    await disposal;
    expect([app.shutdown.aborted, reads]).toStrictEqual([true, ['background', 'deadline']]);
  });
});
