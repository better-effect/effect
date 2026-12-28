import { describe, expect, it } from '@rstest/core';
import { NamedError } from '../src/named-error.ts';
import { op } from '../src/op.ts';
import { ok } from '../src/result.ts';
import type { RunContext } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';
import { flush, settledPlain, throwNow } from './support/ops.ts';
import { settledProbe } from './support/unhandled.ts';
import { asOp, callWith } from './support/call.ts';

describe('core/op', () => {
  it('[B-Clock-coreconc01-01] [regression] the default now follows wall time', async () => {
    const main = op('main')(async (ctx) => Promise.resolve(ctx.now()));
    const before = Date.now();
    const result = await callWith(main);
    const after = Date.now();
    expect(result.kind === 'ok').toBe(true);
    const value = result.kind === 'ok' ? result.value : Number.NaN;
    expect(value).toBeGreaterThanOrEqual(before);
    expect(value).toBeLessThanOrEqual(after);
  });

  it('[B-Clock-coreconc01-01] now follows wall-clock jumps in both directions', async () => {
    const clock = manualClock(0);
    const gates = [deferred<undefined>(), deferred<undefined>(), deferred<undefined>()];
    const main = op('main')(async (ctx) => {
      const readings: number[] = [];
      for (const gate of gates) {
        await gate.promise;
        readings.push(ctx.now());
      }
      return readings;
    });
    const running = callWith(main, { clock });
    const jumps = [5000, 9000, 1000];
    for (const [index, wall] of jumps.entries()) {
      clock.setWall(wall);
      gates[index]?.resolve(undefined);
      await flush();
    }
    const result = await running;
    expect(result).toEqual(ok([5000, 9000, 1000]));
    const last = result.kind === 'ok' ? (result.value[2] ?? 0) : 0;
    expect(BigInt(last) * 1_000_000n).toBe(1_000_000_000n);
  });

  it('[B-Clock-coreconc01-02] the default clock has a monotonic reading that never decreases', async () => {
    const probe = asOp(async (options) => Promise.resolve(ok(options?.clock)));
    const main = op('main')(async (ctx) => ctx.use(probe));
    const result = await callWith(main);
    const clock = result.kind === 'ok' ? result.value : undefined;
    expect(typeof clock?.monotonic).toBe('function');
    let previous = clock?.monotonic?.() ?? Number.NaN;
    for (let i = 0; i < 1000; i += 1) {
      const reading = clock?.monotonic?.() ?? Number.NaN;
      expect(reading).toBeGreaterThanOrEqual(previous);
      previous = reading;
    }
  });

  it('[B-Clock-coreconc01-02] the manual clock moves wall time and monotonic time apart', async () => {
    const clock = manualClock(1000);
    const main = op<{ deps: { clock: ReturnType<typeof manualClock> } }>('main')(async ({
      deps,
    }) => {
      deps.clock.setWall(0);
      const afterSet = deps.clock.monotonic();
      await deps.clock.advance(100);
      return [afterSet, deps.clock.monotonic(), deps.clock.now()];
    });
    expect(await Promise.allSettled([callWith(main, { deps: { clock } })])).toStrictEqual([
      { status: 'fulfilled', value: ok([0, 100, 100]) },
    ]);
  });

  it('[B-Effect-coreconc01-44] elapsed time is measured with the monotonic reading, not with now differences', async () => {
    const clock = manualClock(5000);
    let wallDifference = Number.NaN;
    const main = op<{ deps: { clock: ReturnType<typeof manualClock> } }>('main')(async ({
      deps,
    }) => {
      const m0 = deps.clock.monotonic();
      const n0 = deps.clock.now();
      await deps.clock.advance(100);
      deps.clock.setWall(0);
      const m1 = deps.clock.monotonic();
      wallDifference = deps.clock.now() - n0;
      return m1 - m0;
    });
    expect(await Promise.allSettled([callWith(main, { deps: { clock } })])).toStrictEqual([
      { status: 'fulfilled', value: ok(100) },
    ]);
    expect(wallDifference).toBeLessThan(0);
  });

  it('[S-core-02] [regression] the default context has a never-aborting signal', async () => {
    const main = op('main')(async ({ signal }) =>
      Promise.resolve([signal.aborted, signal instanceof AbortSignal, signal] as const),
    );
    const first = await callWith(main);
    const second = await callWith(main);
    expect(first.kind === 'ok' && [first.value[0], first.value[1]]).toEqual([false, true]);
    expect(
      first.kind === 'ok' && second.kind === 'ok' && Object.is(first.value[2], second.value[2]),
    ).toBe(true);
  });

  it('[S-core-31] [regression] default random is Math.random in [0, 1)', async () => {
    const main = op('main')(async (ctx) => Promise.resolve(ctx.random()));
    const real = Math.random;
    Math.random = () => 0.25;
    try {
      expect(await callWith(main)).toEqual(ok(0.25));
    } finally {
      Math.random = real;
    }
    for (let i = 0; i < 200; i += 1) {
      const result = await callWith(main);
      const value = result.kind === 'ok' ? result.value : Number.NaN;
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('[S-core-31] an overriding random source drives every draw', async () => {
    const values = [0.1, 0.9, 0.5];
    let cursor = 0;
    const source = (): number => {
      const value = values[cursor % values.length] ?? Number.NaN;
      cursor += 1;
      return value;
    };
    const sub = asOp(async (options) =>
      Promise.resolve(ok([options?.random?.() ?? Number.NaN, options?.random === source] as const)),
    );
    const main = op('main')(async (ctx) => {
      const draws = [ctx.random(), ctx.random()];
      const [third, sameSource] = await ctx.use(sub);
      return [...draws, third, sameSource] as const;
    });
    expect(await callWith(main, { random: source })).toEqual(ok([0.1, 0.9, 0.5, true]));
  });

  it('[S-core-30] an overriding clock drives now and sleep', async () => {
    const clock = manualClock(1000);
    const main = op('main')(async (ctx) => {
      await ctx.sleep(50);
      return ctx.now();
    });
    const running = callWith(main, { clock });
    const state = settledProbe(running);
    await flush();
    expect(state.isDone()).toBe(false);
    await clock.advance(50);
    expect(await running).toEqual(ok(1050));
  });

  it('[S-core-02] [regression] unknown context fields reach sub-ops unchanged', async () => {
    const span = { id: 'span-1' };
    const extra: object = { tracer: span };
    const ctx: RunContext = extra;
    let seen: unknown;
    const inner = asOp(async (received) => {
      seen = received === undefined ? undefined : Reflect.get(received, 'tracer');
      return Promise.resolve(ok(1));
    });
    const outer = op('outer')(async (context) => context.use(inner));
    expect(await callWith(outer, ctx)).toEqual(ok(1));
    expect(Object.is(seen, span)).toBe(true);
  });

  const defineCounting = (): {
    readonly count: () => number;
    readonly restore: () => void;
  } => {
    const RealError = globalThis.Error;
    let constructed = 0;
    function countingError(message?: string, options?: ErrorOptions): unknown {
      constructed += 1;
      return Reflect.construct(RealError, [message, options], new.target);
    }
    const prototype: unknown = Object.create(RealError.prototype, {
      constructor: { value: countingError, configurable: true, writable: true },
    });
    Object.setPrototypeOf(countingError, RealError);
    Object.defineProperty(countingError, 'prototype', { value: prototype });
    Object.defineProperty(globalThis, 'Error', {
      value: countingError,
      configurable: true,
      writable: true,
    });
    return {
      count: () => constructed,
      restore: () => {
        Object.defineProperty(globalThis, 'Error', {
          value: RealError,
          configurable: true,
          writable: true,
        });
      },
    };
  };

  it('[B-StackCapture-coreother04-01] [regression] a successful run constructs no Error', async () => {
    const realLimit = Error.stackTraceLimit;
    const counting = defineCounting();
    try {
      for (const limit of [0, 100]) {
        Error.stackTraceLimit = limit;
        const clock = manualClock();
        const sub = op('sub')(async () => Promise.resolve(1));
        const main = op('main')(async (ctx) => {
          await ctx.sleep(5);
          return (await ctx.use(sub)) + 1;
        });
        const running = callWith(main, { clock });
        await clock.advance(5);
        expect(await running).toEqual(ok(2));
      }
      expect(counting.count()).toBe(0);
    } finally {
      counting.restore();
      Error.stackTraceLimit = realLimit;
    }
  });

  it('[B-StackCapture-coreother04-01] [regression] a stack is captured only when a failure is created', async () => {
    const counting = defineCounting();
    try {
      class Missing extends NamedError('Missing')<{ id: string }> {}
      const failing = op<{ errors: Missing }>('failing')(async (ctx) =>
        Promise.resolve(ctx.fail(new Missing({ id: '1' }))),
      );
      const failure = await callWith(failing);
      expect(failure.kind === 'ok').toBe(false);
      expect(counting.count()).toBe(1);
      const throwing = op('throwing')<number>(() => throwNow(new Error('x')));
      const outcome = await settledPlain(throwing);
      expect(outcome.kind).toBe('defect');
      expect(counting.count()).toBe(2);
    } finally {
      counting.restore();
    }
  });

  it("[B-Effect-coreconc02-01] user functions of the context are called with the platform's this", async () => {
    const clock = manualClock(7);
    const main = op('main')(async (ctx) => {
      const detached: {
        now: () => number;
        sleep: (ms: number) => Promise<void>;
        random: () => number;
      } = ctx;
      const { now, sleep, random } = detached;
      const draw = random();
      const started = now();
      await sleep(1);
      return [draw, started] as const;
    });
    const running = callWith(main, { clock, random: () => 0.75 });
    await flush();
    await clock.advance(1);
    expect(await running).toEqual(ok([0.75, 7]));
  });
});
