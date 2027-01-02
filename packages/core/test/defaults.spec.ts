import { isFunction } from '@better-effect/kernel/guards';
import { assert, describe, expect, it, rs } from '@rstest/core';
import { all, op, run } from '../src/index.ts';
import type { Clock, Op, RunContext } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { defectOf, flushAll, untilAborted } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';

type Guard<T> = (value: unknown) => value is T;

const isNumber: Guard<number> = (value): value is number => typeof value === 'number';
const isUnbounded: Guard<'unbounded'> = (value): value is 'unbounded' => value === 'unbounded';
const isRandom: Guard<() => number> = (value): value is () => number => isFunction(value);
const isSignal: Guard<AbortSignal> = (value): value is AbortSignal => value instanceof AbortSignal;
const isClock: Guard<Clock> = (value): value is Clock =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'now') === 'function' &&
  typeof Reflect.get(value, 'sleep') === 'function' &&
  typeof Reflect.get(value, 'monotonic') === 'function';

async function constant<T>(name: string, guard: Guard<T>): Promise<T> {
  const value: unknown = Reflect.get(await import('../src/index.ts'), name);
  assert(guard(value), `${name} is not exported with the expected shape`);
  return value;
}

async function withRandom(value: number, body: () => Promise<void>): Promise<void> {
  const spy = rs.spyOn(Math, 'random').mockReturnValue(value);
  try {
    await body();
  } finally {
    spy.mockRestore();
  }
}

function gatedOps(count: number, started: number[]): { ops: Op<number>[]; open: () => void } {
  const gate = deferred<undefined>();
  const ops = Array.from({ length: count }, (_, index) =>
    op('defaults-260')(async () => {
      started.push(index);
      await gate.promise;
      return index;
    }),
  );
  return {
    ops,
    open: () => {
      gate.resolve(undefined);
    },
  };
}

async function cancelledRun(grace: number | undefined) {
  const clock = manualClock();
  const controller = abortController();
  const started = deferred<undefined>();
  let detachedSignal: AbortSignal | undefined;
  const detached = op('detached')(async ({ signal }) => {
    detachedSignal = signal;
    started.resolve(undefined);
    return await untilAborted(signal);
  });
  const parent = op('parent')(async (ctx) => {
    ctx.waitUntil(detached);
    return Promise.resolve('parent');
  });
  const ctx: RunContext =
    grace === undefined
      ? { clock, signal: controller.signal }
      : { clock, signal: controller.signal, detachGraceMs: grace };
  const running = run(parent, {}, ctx);
  await started.promise;
  return {
    clock,
    controller,
    running,
    probe: settledProbe(running),
    aborted: () => detachedSignal?.aborted,
  };
}

describe('core/defaults', () => {
  it('[DF-02] each default constant holds its documented value', async () => {
    expect(await constant('DEFAULT_ATTEMPT', isNumber)).toBe(1);
    expect(await constant('DEFAULT_DETACH_GRACE', isNumber)).toBe(30000);
    expect(await constant('DEFAULT_CONCURRENCY', isUnbounded)).toBe('unbounded');
    expect((await constant('DEFAULT_SIGNAL', isSignal)).aborted).toBe(false);
    const random = await constant('DEFAULT_RANDOM', isRandom);
    await withRandom(0.5, async () => {
      expect(random()).toBe(Math.random());
      return Promise.resolve();
    });
    const clock = await constant('DEFAULT_CLOCK', isClock);
    expect(Object.isFrozen(clock)).toBe(true);
    expect(Object.keys(clock).toSorted()).toStrictEqual(['monotonic', 'now', 'sleep']);
  });

  it('[DF-03] attempt is the default 1, a caller value, or a defect when it is below 1', async () => {
    const attempt = await constant('DEFAULT_ATTEMPT', isNumber);
    const read = op('read-attempt')(async (ctx) => Promise.resolve(ctx.attempt));
    expect(await run(read, {})).toStrictEqual({ kind: 'ok', value: attempt });
    expect(await run(read, {}, { attempt: 3 })).toStrictEqual({ kind: 'ok', value: 3 });
    const defect = defectOf(await run(read, {}, { attempt: 0 }));
    expect(defect).toBeInstanceOf(RangeError);
  });

  it('[DF-04] the signal is the default one, or the one the caller passes', async () => {
    const signal = await constant('DEFAULT_SIGNAL', isSignal);
    const read = op('read-signal')(async (ctx) => Promise.resolve(ctx.signal));
    expect(await run(read, {})).toStrictEqual({ kind: 'ok', value: signal });
    const controller = abortController();
    const outcome = await run(read, {}, { signal: controller.signal });
    expect(outcome.kind === 'ok' ? outcome.value === controller.signal : false).toBe(true);
  });

  it('[DF-05] random is Math.random unless the caller passes one', async () => {
    await constant('DEFAULT_RANDOM', isRandom);
    const read = op('read-random')(async (ctx) => Promise.resolve(ctx.random()));
    await withRandom(0.25, async () => {
      expect(await run(read, {})).toStrictEqual({ kind: 'ok', value: 0.25 });
      expect(await run(read, {}, { random: () => 0.75 })).toStrictEqual({
        kind: 'ok',
        value: 0.75,
      });
    });
  });

  it('[DF-06] now reads the platform clock unless the caller passes a clock', async () => {
    await constant('DEFAULT_CLOCK', isClock);
    const read = op('read-now')(async (ctx) => Promise.resolve(ctx.now()));
    const before = Date.now();
    const outcome = await run(read, {});
    const after = Date.now();
    expect(outcome.kind === 'ok' && outcome.value >= before && outcome.value <= after).toBe(true);
    expect(await run(read, {}, { clock: manualClock(5) })).toStrictEqual({ kind: 'ok', value: 5 });
  });

  it('[DF-07] all starts every op at once by default and honours a caller limit', async () => {
    const unbounded = await constant('DEFAULT_CONCURRENCY', isUnbounded);
    const none: number[] = [];
    const bare = gatedOps(6, none);
    const bareRun = run(all(bare.ops), {});
    await flushAll();
    expect(none).toHaveLength(6);
    bare.open();
    expect((await bareRun).kind).toBe('ok');

    const named: number[] = [];
    const explicit = gatedOps(6, named);
    const explicitRun = run(all(explicit.ops, { concurrency: unbounded }), {});
    await flushAll();
    expect(named).toHaveLength(6);
    explicit.open();
    expect((await explicitRun).kind).toBe('ok');

    const limited: number[] = [];
    const two = gatedOps(6, limited);
    const twoRun = run(all(two.ops, { concurrency: 2 }), {});
    await flushAll();
    expect(limited).toHaveLength(2);
    two.open();
    expect((await twoRun).kind).toBe('ok');
  });

  it('[DF-08] detached work gets the default grace after a cancel, or the one the caller passes', async () => {
    const grace = await constant('DEFAULT_DETACH_GRACE', isNumber);
    const standard = await cancelledRun(undefined);
    standard.controller.abort('stop');
    await standard.clock.advance(grace - 1);
    expect(standard.aborted()).toBe(false);
    expect(standard.probe.isDone()).toBe(false);
    await standard.clock.advance(1);
    expect(standard.aborted()).toBe(true);
    expect(await standard.running).toStrictEqual({ kind: 'ok', value: 'parent' });

    const short = await cancelledRun(100);
    short.controller.abort('stop');
    await short.clock.advance(99);
    expect(short.aborted()).toBe(false);
    await short.clock.advance(1);
    expect(await short.running).toStrictEqual({ kind: 'ok', value: 'parent' });
  });
});
