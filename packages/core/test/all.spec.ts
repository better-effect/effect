import { describe, expect, it } from '@rstest/core';
import { all, allSettled } from '../src/all.ts';
import { op } from '../../kernel/src/op.ts';
import { recover } from '../src/recover.ts';
import { err, ok } from '../../kernel/src/result.ts';
import type { Result } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { map, mapError, orElse } from '../src/transform.ts';
import type { AllOptions, Op, OpContext } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { expectType } from '../../kernel/test/support/expect-type.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  abortAware,
  defectOf,
  delayed,
  failAfter,
  failing,
  failureOf,
  flush,
  flushAll,
  reasonOf,
  returning,
  settledPlain,
  spy,
  suppressedOf,
  throwNow,
  throwing,
} from '../../kernel/test/support/ops.ts';
import { start } from './support/started.ts';

// ---------------------------------------------------------------- fixtures

class Boom extends NamedError('Boom')<{ n: number }> {}

/** Logs start, waits `ms` on the run clock, logs done and returns `index`. Logs 'abort i' when its signal fires. */
function child(index: number, ms: number, log: string[]): Op<number> {
  return op('all-468')(async (ctx) => {
    log.push(`start ${String(index)}`);
    ctx.signal.addEventListener(
      'abort',
      () => {
        log.push(`abort ${String(index)}`);
      },
      { once: true },
    );
    await ctx.sleep(ms);
    log.push(`done ${String(index)}`);
    return index;
  });
}

/** Like `child` for named values: logs '<name> start' and '<name> done'. */
function named<A>(name: string, ms: number, value: A, log: string[]): Op<A> {
  return op('all-485')(async (ctx) => {
    log.push(`${name} start`);
    await ctx.sleep(ms);
    log.push(`${name} done`);
    return value;
  });
}

interface LingerOptions {
  /** How long the abort cleanup waits (not tied to any signal). */
  readonly cleanupMs?: number;
  /** When present the cleanup throws this instead of rethrowing the abort reason. */
  readonly cleanupError?: unknown;
}

/** Waits long; on abort records the reason seen, optionally cleans up for a while, then rethrows. */
function lingering(
  label: string,
  log: string[],
  reasons: unknown[],
  options: LingerOptions = {},
): Op<string> {
  return op('all-507')(async (ctx) => {
    try {
      await ctx.sleep(1_000_000);
      return label;
    } catch (thrown) {
      reasons.push(thrown);
      log.push(`abort ${label}`);
      if (options.cleanupMs !== undefined) {
        await ctx.sleep(options.cleanupMs, { signal: null });
      }
      if ('cleanupError' in options) {
        throwNow(options.cleanupError);
      }
      log.push(`clean ${label}`);
      throw thrown;
    }
  });
}

/** Counts how often its body ran. */
function counted(counter: { n: number }, value: number): Op<number> {
  return op('all-528')(() => {
    counter.n += 1;
    return Promise.resolve(value);
  });
}

function numberOp(n: number): Op<number, number> {
  return op<{ errors: number }>('all-535')((ctx) =>
    n % 2 === 0 ? ctx.fail(n) : Promise.resolve(n),
  );
}

function finishedOf(log: string[]): number[] {
  return log.filter((entry) => entry.startsWith('done ')).map((entry) => Number(entry.slice(5)));
}

function valueOf<A, E>(outcome: Result<A, E>): A {
  if (outcome.kind !== 'ok') {
    throw new Error('expected an ok outcome');
  }
  return outcome.value;
}

describe('core/all', () => {
  // ------------------------------------------------------------------ shape and order

  it('[B-Effect-coreconc01-22] a tuple of ops gives a tuple of values typed per position', async () => {
    const result = await run(all([returning(1), returning(2), returning(3)]));
    expect(result).toStrictEqual({ kind: 'ok', value: [1, 2, 3] });
    if (result.kind === 'ok') {
      expectType<[number, number, number]>()(result.value);
    }
  });

  it('[B-Effect-coreconc01-22] a record of ops gives a record typed per key', async () => {
    const result = await run(all({ a: returning(1), b: returning('2'), c: returning(true) }));
    expect(result).toStrictEqual({ kind: 'ok', value: { a: 1, b: '2', c: true } });
    if (result.kind === 'ok') {
      expectType<{ a: number; b: string; c: boolean }>()(result.value);
    }
  });

  const orderRows: ReadonlyArray<{
    readonly name: string;
    readonly options?: AllOptions;
  }> = [
    { name: 'concurrency 1', options: { concurrency: 1 } },
    { name: 'concurrency 2', options: { concurrency: 2 } },
    { name: "concurrency 'unbounded'", options: { concurrency: 'unbounded' } },
    { name: 'no options' },
  ];
  for (const row of orderRows) {
    it(`[B-Effect-coreconc01-15] values come back in input order whatever the concurrency: ${row.name}`, async () => {
      const ops = [delayed(20, 'a'), delayed(5, 'b'), delayed(1, 'c')];
      const started = await start(all(ops, row.options));
      await started.clock.advance(30);
      expect(await started.pending).toStrictEqual({
        kind: 'ok',
        value: ['a', 'b', 'c'],
      });
    });
  }

  it('[B-Effect-coreconc01-15] the empty list and the empty record', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const ctx = { clock, signal: controller.signal };
    expect(await run(all([]), {}, ctx)).toStrictEqual({ kind: 'ok', value: [] });
    expect(await run(all({}), {}, ctx)).toStrictEqual({ kind: 'ok', value: {} });
    expect(clock.pending()).toBe(0);
    expect(abortListenerCount(controller.signal)).toBe(0);
    expect(controller.signal.aborted).toBe(false);
  });

  for (const concurrency of [1, 2]) {
    it(`[B-Effect-coreconc01-20] a record keeps string and symbol keys in key order: concurrency ${String(concurrency)}`, async () => {
      const sym = Symbol('s');
      const options: AllOptions = { concurrency };
      const result = await run(all({ a: returning(1), [sym]: returning(2) }, options));
      expect(result.kind).toBe('ok');
      const value = valueOf(result);
      expect(Reflect.ownKeys(value)).toStrictEqual(['a', sym]);
      expect(Reflect.get(value, 'a')).toBe(1);
      expect(Reflect.get(value, sym)).toBe(2);

      const failed = await run(all({ a: returning(1), [sym]: failing('boom') }, options));
      expect(failed).toStrictEqual({ kind: 'failure', error: 'boom' });

      const settledRecord = valueOf(
        await run(allSettled({ a: returning(1), [sym]: returning(2) })),
      );
      expect(Reflect.ownKeys(settledRecord)).toStrictEqual(['a', sym]);
      expect(Reflect.get(settledRecord, 'a')).toStrictEqual(ok(1));
      expect(Reflect.get(settledRecord, sym)).toStrictEqual(ok(2));
    });
  }

  it('[B-Effect-coreconc01-21] key order does not depend on which op finishes first', async () => {
    const together = await start(all({ a: delayed(20, 'A'), b: returning('B') }));
    const settledRun = await start(allSettled({ a: delayed(20, 'A'), b: returning('B') }));
    const withFailure = await start(allSettled({ a: delayed(20, 'A'), b: failing('boom') }));
    await Promise.all([
      together.clock.advance(20),
      settledRun.clock.advance(20),
      withFailure.clock.advance(20),
    ]);
    const first = await together.pending;
    const second = await settledRun.pending;
    const third = await withFailure.pending;
    expect(first).toStrictEqual({ kind: 'ok', value: { a: 'A', b: 'B' } });
    expect(first.kind === 'ok' ? Object.keys(first.value) : []).toStrictEqual(['a', 'b']);
    expect(second.kind === 'ok' ? Object.keys(second.value) : []).toStrictEqual(['a', 'b']);
    expect(third).toStrictEqual({
      kind: 'ok',
      value: { a: ok('A'), b: err('boom') },
    });
    expect(third.kind === 'ok' ? Object.keys(third.value) : []).toStrictEqual(['a', 'b']);
  });

  it('[B-Effect-coreconc01-25] the filter recipe keeps input order', async () => {
    const check = (x: number): Op<boolean> => delayed(x === 1 ? 20 : 0, x % 2 === 1);
    const filterOdd = (xs: number[]): Op<number[]> =>
      op('filterOdd')(async (ctx) => {
        const keep = await ctx.use(all(xs.map(check), { concurrency: 2 }));
        return xs.filter((_, i) => keep[i]);
      });
    const five = await start(filterOdd([1, 2, 3, 4, 5]));
    await five.clock.advance(20);
    expect(await five.pending).toStrictEqual({ kind: 'ok', value: [1, 3, 5] });
    const two = await start(filterOdd([1, 2]));
    await two.clock.advance(20);
    expect(await two.pending).toStrictEqual({ kind: 'ok', value: [1] });
  });

  it("[B-Effect-coreconc01-15] ops share the caller's deps, signal and clock", async () => {
    const reader = (): Op<{ tag: string; at: number; aborted: boolean }, never, { tag: string }> =>
      op<{ deps: { tag: string } }>('reader')((ctx) =>
        Promise.resolve({
          tag: ctx.deps.tag,
          at: ctx.now(),
          aborted: ctx.signal.aborted,
        }),
      );
    const controller = new AbortController();
    const result = await run(
      all([reader(), reader(), reader()]),
      { tag: 'T' },
      { clock: manualClock(100), signal: controller.signal },
    );
    const seen = valueOf(result);
    expect(seen).toHaveLength(3);
    for (const entry of seen) {
      expect(entry).toStrictEqual({ tag: 'T', at: 100, aborted: false });
    }
  });

  // ------------------------------------------------------------------ concurrency

  it('[B-Effect-coreconc01-86] without options all ops start at once', async () => {
    const log: string[] = [];
    const started = await start(all([named('x', 50, 'a', log), named('y', 1, 1, log)]));
    expect(log).toStrictEqual(['x start', 'y start']);
    await started.clock.advance(1);
    expect(log).toStrictEqual(['x start', 'y start', 'y done']);
    await started.clock.advance(49);
    expect(log).toStrictEqual(['x start', 'y start', 'y done', 'x done']);
    expect(await started.pending).toStrictEqual({ kind: 'ok', value: ['a', 1] });
  });

  it('[B-Effect-coreconc01-86] with concurrency 1 x runs first and y after it', async () => {
    const log: string[] = [];
    const started = await start(
      all([named('x', 50, 'a', log), named('y', 1, 1, log)], {
        concurrency: 1,
      }),
    );
    expect(log).toStrictEqual(['x start']);
    await started.clock.advance(49);
    expect(log).toStrictEqual(['x start']);
    await started.clock.advance(1);
    expect(log).toStrictEqual(['x start', 'x done', 'y start']);
    await started.clock.advance(1);
    expect(log).toStrictEqual(['x start', 'x done', 'y start', 'y done']);
    expect(await started.pending).toStrictEqual({ kind: 'ok', value: ['a', 1] });
  });

  it('[B-Effect-coreconc01-86] concurrency 2 runs both at once and a failure of y aborts x', async () => {
    const log: string[] = [];
    const reasons: unknown[] = [];
    const x = lingering('x', log, reasons);
    const started = await start(all([x, failAfter(10, 'boom')], { concurrency: 2 }));
    await started.clock.advance(10);
    expect(log).toContain('abort x');
    expect(await started.pending).toStrictEqual({ kind: 'failure', error: 'boom' });
  });

  it('[B-Effect-coreconc01-86] combining values is plain code over the result', async () => {
    const combined = map(all([returning('a'), returning(1)]), ([a, b]) => a + String(b));
    expect(await run(combined)).toStrictEqual({ kind: 'ok', value: 'a1' });
  });

  for (const n of [1, 2, 3]) {
    it(`[B-Effect-coreconc01-15] at most n ops run at once and the next starts when a slot frees: n = ${String(n)}`, async () => {
      const state = { running: 0, max: 0 };
      const starts: number[] = [];
      const slow = (i: number): Op<number> =>
        op('slow')(async (ctx) => {
          state.running += 1;
          state.max = Math.max(state.max, state.running);
          starts.push(i);
          await ctx.sleep(100);
          state.running -= 1;
          return i;
        });
      const started = await start(all([1, 2, 3, 4, 5].map(slow), { concurrency: n }));
      expect(starts).toStrictEqual([1, 2, 3, 4, 5].slice(0, n));
      await started.clock.advance(100);
      expect(starts).toStrictEqual([1, 2, 3, 4, 5].slice(0, Math.min(5, 2 * n)));
      await started.clock.advance(1000);
      expect(state.max).toBe(n);
      expect(await started.pending).toStrictEqual({
        kind: 'ok',
        value: [1, 2, 3, 4, 5],
      });
    });
  }

  it('[B-Effect-coreconc01-16] sequential run aborted by the caller in the middle', async () => {
    const log: string[] = [];
    const started = await start(
      all(
        [1, 2, 3].map((i) => child(i, 300, log)),
        { concurrency: 1 },
      ),
    );
    await started.clock.advance(800);
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(finishedOf(log)).toStrictEqual([1, 2]);
    expect(log).toContain('start 3');
    expect(log).toContain('abort 3');
    expect(log).not.toContain('start 4');
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-Effect-coreconc01-16] unbounded run aborted early records nothing', async () => {
    const log: string[] = [];
    const started = await start(all([1, 2, 3].map((i) => child(i, 150, log))));
    await started.clock.advance(50);
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(finishedOf(log)).toStrictEqual([]);
    for (const i of [1, 2, 3]) {
      expect(log).toContain(`abort ${String(i)}`);
    }
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-Effect-coreconc01-16] concurrency 2 aborted at 350 ms', async () => {
    const log: string[] = [];
    const started = await start(
      all(
        [1, 2, 3, 4].map((i) => child(i, 200, log)),
        { concurrency: 2 },
      ),
    );
    await started.clock.advance(350);
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(finishedOf(log)).toStrictEqual([1, 2]);
    expect(log).toContain('start 3');
    expect(log).toContain('start 4');
    expect(log).toContain('abort 3');
    expect(log).toContain('abort 4');
    expect(log.filter((entry) => entry.startsWith('start '))).toHaveLength(4);
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });

  // ------------------------------------------------------------------ fail-fast

  it('[B-Effect-coreconc01-17] the first failure aborts the running ops and prevents later ones', async () => {
    const recorded: number[] = [];
    const aborted: number[] = [];
    const sleeper = (i: number): Op<number, string> =>
      op<{ errors: string }>('sleeper')(async (ctx) => {
        try {
          await ctx.sleep(i * 100);
        } catch (thrown) {
          aborted.push(i);
          throw thrown;
        }
        recorded.push(i);
        if (i === 3) {
          return ctx.fail('boom');
        }
        return i;
      });
    const started = await start(all([1, 2, 3, 4, 5].map(sleeper)));
    await started.clock.advance(300);
    expect(await started.pending).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(started.clock.monotonic()).toBe(300);
    expect(recorded).toStrictEqual([1, 2, 3]);
    expect(aborted.toSorted()).toStrictEqual([4, 5]);
  });

  it('[B-Effect-coreconc01-24] bounded fail-fast aborts the running children in start order and never starts the rest', async () => {
    const log: string[] = [];
    const reasons: unknown[] = [];
    const c4 = op('c4')(() => {
      log.push('start 4');
      return Promise.resolve('four');
    });
    const ops = [
      lingering('1', log, reasons),
      failAfter(100, 'boom'),
      lingering('3', log, reasons),
      c4,
    ];
    const started = await start(all(ops, { concurrency: 3 }));
    await started.clock.advance(100);
    const outcome = await started.pending;
    expect(log).toStrictEqual(['abort 1', 'clean 1', 'abort 3', 'clean 3']);
    expect(log).not.toContain('start 4');
    expect(outcome).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(suppressedOf(outcome)).toBeUndefined();
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc01-17] siblings see the failure as their abort reason', async () => {
    const failure = { code: 'F' };
    const reasons: unknown[] = [];
    const log: string[] = [];
    const first = await start(all([lingering('s', log, reasons), failing(failure)]));
    const outcome = await first.pending;
    expect(failureOf(outcome)).toBe(failure);
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(failure);

    const defect = new Error('defect-reason');
    const defectReasons: unknown[] = [];
    const second = await start(all([lingering('s', log, defectReasons), throwing(defect)]));
    const defectOutcome = await second.pending;
    expect(defectOf(defectOutcome)).toBe(defect);
    expect(defectReasons).toHaveLength(1);
    expect(defectReasons[0]).toBe(defect);
  });

  it("[B-Effect-coreconc01-17] all waits for the aborted siblings' cleanup before it ends", async () => {
    const log: string[] = [];
    const sibling = lingering('sibling', log, [], { cleanupMs: 30 });
    const started = await start(all([sibling, failAfter(10, 'boom')]));
    await started.clock.advance(10);
    expect(started.isDone()).toBe(false);
    expect(log).toStrictEqual(['abort sibling']);
    await started.clock.advance(30);
    expect(log).toStrictEqual(['abort sibling', 'clean sibling']);
    expect(await started.pending).toStrictEqual({ kind: 'failure', error: 'boom' });
  });

  it('[B-Cause-coreconc01-02] when only aborts end the run, the outcome is aborted with the first reason', async () => {
    const started = await start(all([abortAware(), abortAware(), abortAware()]));
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(suppressedOf(outcome)).toBeUndefined();

    const mixed = await start(all([abortAware(), failAfter(10, 'boom')]));
    await mixed.clock.advance(10);
    mixed.controller.abort('halt');
    const mixedOutcome = await mixed.pending;
    expect(mixedOutcome.kind).not.toBe('aborted');
    expect(failureOf(mixedOutcome)).toBe('boom');
  });

  // ------------------------------------------------------------------ precedence and aggregate

  it('[B-Cause-coreconc01-03] a defect wins over a failure and the failure is errors', async () => {
    const x = new Error('defect-x');
    const outcome = await settledPlain(all([failing('boom'), throwing(x)]));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(x);
    expect(suppressedOf(outcome)).toStrictEqual(['boom']);
  });

  it('[B-Cause-coreconc01-03] a failure wins over an independent abort and the abort is errors', async () => {
    const log: string[] = [];
    const started = await start(
      all([lingering('sibling', log, [], { cleanupMs: 30 }), failAfter(10, 'boom')]),
    );
    await started.clock.advance(10);
    started.controller.abort('halt');
    await started.clock.advance(30);
    expect(await started.pending).toStrictEqual({
      kind: 'failure',
      error: 'boom',
      errors: ['halt'],
    });
  });

  it('[B-Cause-coreconc01-03] two defects become one AggregateError in observation order', async () => {
    const x1 = new Error('x1');
    const x2 = new Error('x2');
    const outcome = await settledPlain(all([throwing(x1), throwing(x2)]));
    const aggregate = defectOf(outcome);
    expect(aggregate).toBeInstanceOf(AggregateError);
    const errors = aggregate instanceof AggregateError ? (aggregate.errors as unknown[]) : [];
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBe(x1);
    expect(errors[1]).toBe(x2);
    const viaRun = await run(all([throwing(x1), throwing(x2)]));
    expect(viaRun.kind).toBe('defect');
    expect(viaRun.kind === 'defect' && viaRun.defect instanceof AggregateError).toBe(true);
  });

  it('[B-Cause-coreconc01-03] one aborted, one threw, two failed in one run', async () => {
    const x = new Error('defect-x');
    const go = deferred<undefined>();
    const afterGo = (end: () => never): Op<never> =>
      op('all-926')<never>(async () => {
        await go.promise;
        return end();
      });
    const failWith = (error: string): Op<never, string> =>
      op<{ errors: string }>('failWith')(async (ctx) => {
        await go.promise;
        return ctx.fail(error);
      });
    const started = await start(
      all([abortAware(), afterGo(() => throwNow(x)), failWith('f1'), failWith('f2')]),
    );
    go.resolve(undefined);
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(x);
    const lost = suppressedOf(outcome) ?? [];
    expect(lost).toHaveLength(3);
    expect(new Set(lost)).toStrictEqual(new Set(['f1', 'f2', 'halt']));
    expect(lost.indexOf('f1')).toBeLessThan(lost.indexOf('f2'));
  });

  it('[B-Effect-coreconc01-18] an external abort and a child whose cleanup throws', async () => {
    const cleanupError = new Error('cleanup-c');
    const log: string[] = [];
    const started = await start(all([lingering('a', log, [], { cleanupError }), abortAware()]));
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect(suppressedOf(outcome)).toStrictEqual(['halt']);
  });

  it('[B-Effect-coreconc01-18] an external abort arriving after a sibling already failed', async () => {
    const log: string[] = [];
    const started = await start(
      all([lingering('slow', log, [], { cleanupMs: 30 }), failing('boom')]),
    );
    expect(log).toStrictEqual(['abort slow']);
    started.controller.abort('halt');
    await started.clock.advance(30);
    expect(await started.pending).toStrictEqual({
      kind: 'failure',
      error: 'boom',
      errors: ['halt'],
    });
  });

  it("[B-Effect-coreconc01-18] a failure together with a sibling's cleanup defect", async () => {
    const cleanupError = new Error('cleanup-c');
    const started = await start(all([lingering('a', [], [], { cleanupError }), failing('boom')]));
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect(suppressedOf(outcome)).toStrictEqual(['boom']);
  });

  const wrapperRows: ReadonlyArray<string> = [
    'orElse(all, spy)',
    'recover(all, { Boom: spy }) with a tagged failure',
    'map(orElse(all, onFailure), onSuccess)',
    'orElse(all, () => undefined)',
  ];
  for (const wrapper of wrapperRows) {
    it(`[B-Effect-coreconc01-88] recovery never hides a defect that came with a typed failure: ${wrapper}`, async () => {
      const x = new Error('defect-x');
      const handler = spy((e: unknown) => `handled ${String(e)}`);
      const onSuccess = spy((value: string) => `folded ${value}`);
      const combined = all([failing('boom'), throwing(x)]);
      const taggedCombined = all([failing(new Boom({ n: 1 })), throwing(x)]);
      let target: Op<unknown, unknown>;
      switch (wrapper) {
        case 'orElse(all, spy)':
          target = orElse(combined, handler.fn);
          break;
        case 'recover(all, { Boom: spy }) with a tagged failure':
          target = recover(taggedCombined, { Boom: handler.fn });
          break;
        case 'map(orElse(all, onFailure), onSuccess)':
          target = map(
            orElse(combined, () => 'fallback'),
            (value) => onSuccess.fn(String(value)),
          );
          break;
        default:
          target = orElse(combined, () => undefined);
          break;
      }
      const outcome = await settledPlain(target);
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(x);
      expect(handler.calls).toStrictEqual([]);
      expect(onSuccess.calls).toStrictEqual([]);
    });
  }

  it('[B-Effect-coreconc01-88] a failure together with a sibling abort is still recoverable', async () => {
    const make = () => all([failAfter(10, 'boom'), abortAware()]);
    const onFailure = spy((e: string) => `f:${e}`);
    const onSuccess = spy((value: unknown) => `folded ${String(value)}`);
    const plain = spy((e: string) => `recovered ${e}`);
    const undef = spy((e: string) => (e === '' ? 'x' : undefined));

    const a = await start(orElse(make(), plain.fn));
    await a.clock.advance(10);
    expect(await a.pending).toStrictEqual({ kind: 'ok', value: 'recovered boom' });

    const b = await start(map(orElse(make(), onFailure.fn), onSuccess.fn));
    await b.clock.advance(10);
    expect(await b.pending).toStrictEqual({ kind: 'ok', value: 'folded f:boom' });

    const c = await start(orElse(make(), undef.fn));
    await c.clock.advance(10);
    expect(await c.pending).toStrictEqual({ kind: 'ok', value: undefined });

    expect(plain.calls).toHaveLength(1);
    expect(onFailure.calls).toHaveLength(1);
    expect(onSuccess.calls).toHaveLength(1);
    expect(undef.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-88] mapError changes only the typed failure and keeps defect and abort', async () => {
    const mapper = spy((e: string) => `mapped:${e}`);
    const x = new Error('defect-x');
    const failed = await settledPlain(mapError(all([failing('boom')]), mapper.fn));
    expect(failed).toStrictEqual({ kind: 'failure', error: 'mapped:boom' });
    const defect = await settledPlain(mapError(all([throwing(x)]), mapper.fn));
    expect(defect.kind).toBe('defect');
    expect(defectOf(defect)).toBe(x);
    const started = await start(mapError(all([abortAware()]), mapper.fn));
    started.controller.abort('halt');
    const aborted = await started.pending;
    expect(reasonOf(aborted)).toBe('halt');
    expect(mapper.calls).toStrictEqual([['boom']]);
  });

  // ------------------------------------------------------------------ iterables

  const iterableRows: ReadonlyArray<{
    readonly name: string;
    readonly make: () => Iterable<Op<number>>;
  }> = [
    { name: 'an array', make: () => [returning(1), returning(2)] },
    { name: 'a Set of ops', make: () => new Set([returning(1), returning(2)]) },
    {
      name: "a generator function's iterator",
      make: () =>
        (function* () {
          yield returning(1);
          yield returning(2);
        })(),
    },
    {
      name: 'the values of a Map',
      make: () =>
        new Map([
          ['a', returning(1)],
          ['b', returning(2)],
        ]).values(),
    },
  ];
  for (const row of iterableRows) {
    it(`[B-Effect-coreconc01-19] any iterable of ops is accepted: ${row.name}`, async () => {
      expect(await run(all(row.make()))).toStrictEqual({ kind: 'ok', value: [1, 2] });
    });
  }

  it('[B-Effect-coreconc01-19] under bounded concurrency the next op is pulled only when a slot frees', async () => {
    const log: string[] = [];
    const generator = function* (): Generator<Op<number>> {
      for (const i of [1, 2, 3, 4, 5]) {
        log.push(`pull ${String(i)}`);
        yield delayed(100, i);
      }
    };
    const started = await start(all(generator(), { concurrency: 2 }));
    expect(log).toStrictEqual(['pull 1', 'pull 2']);
    await started.clock.advance(100);
    expect(log).toStrictEqual(['pull 1', 'pull 2', 'pull 3', 'pull 4']);
    await started.clock.advance(1000);
    expect(await started.pending).toStrictEqual({
      kind: 'ok',
      value: [1, 2, 3, 4, 5],
    });
  });

  it('[B-Effect-coreconc01-19] a producer that throws aborts the running ops and ends as a defect', async () => {
    const producerError = new Error('producer-p');
    const cleanupError = new Error('cleanup-c');
    const make = (cleanup: { cleanupError: unknown } | undefined, log: string[]) =>
      (function* (): Generator<Op<string>> {
        yield lingering('long', log, [], cleanup ?? {});
        throw producerError;
      })();

    const plainLog: string[] = [];
    const plain = await start(all(make(undefined, plainLog), { concurrency: 2 }));
    const plainOutcome = await plain.pending;
    expect(plainLog).toStrictEqual(['abort long', 'clean long']);
    expect(plainOutcome.kind).toBe('defect');
    expect(defectOf(plainOutcome)).toBe(producerError);

    const throwingLog: string[] = [];
    const withCleanup = await start(all(make({ cleanupError }, throwingLog), { concurrency: 2 }));
    const cleanupOutcome = await withCleanup.pending;
    expect(throwingLog).toStrictEqual(['abort long']);
    expect(defectOf(cleanupOutcome)).toBe(cleanupError);
    expect(suppressedOf(cleanupOutcome)).toStrictEqual([producerError]);
  });

  it('[B-Effect-coreconc01-19] a single-use generator is consumed per run', async () => {
    const source = (function* (): Generator<Op<number>> {
      yield returning(1);
      yield returning(2);
    })();
    const o = all(source);
    expect(await run(o)).toStrictEqual({ kind: 'ok', value: [1, 2] });
    expect(await run(o)).toStrictEqual({ kind: 'ok', value: [] });
  });

  it('[B-Effect-coreconc01-19] a bounded run does not pull the iterable once the run has failed', async () => {
    const log: string[] = [];
    const generator = function* (): Generator<Op<number, string>> {
      for (const i of [1, 2, 3]) {
        log.push(`pull ${String(i)}`);
        yield i === 1 ? failing('boom') : returning(i);
      }
    };
    const result = await run(all(generator(), { concurrency: 1 }));
    expect(result).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(log).toStrictEqual(['pull 1']);
  });

  // ------------------------------------------------------------------ allSettled

  it('[B-Effect-coreconc01-23] allSettled runs every op even after a failure', async () => {
    const log: string[] = [];
    const a = op('a')(() => {
      log.push('one');
      return Promise.resolve(1);
    });
    const b = op<{ errors: string }>('b')((ctx) => {
      log.push('two');
      return ctx.fail('boom');
    });
    const c = op('c')(() => {
      log.push('three');
      return Promise.resolve(3);
    });
    const result = await run(allSettled([a, b, c], { concurrency: 1 }));
    expect(log).toStrictEqual(['one', 'two', 'three']);
    expect(result).toStrictEqual({ kind: 'ok', value: [ok(1), err('boom'), ok(3)] });
  });

  it('[B-Effect-coreconc01-23] allSettled on a record gives one Result per key in key order', async () => {
    const result = await run(
      allSettled({ a: returning(1), b: failing('boom'), c: returning(true) }),
    );
    expect(result).toStrictEqual({
      kind: 'ok',
      value: { a: ok(1), b: err('boom'), c: ok(true) },
    });
    if (result.kind === 'ok') {
      expectType<{
        a: Result<number, never>;
        b: Result<never, string>;
        c: Result<boolean, never>;
      }>()(result.value);
      expect(Object.keys(result.value)).toStrictEqual(['a', 'b', 'c']);
    }
  });

  const partitionRows: ReadonlyArray<{
    readonly name: string;
    readonly options: AllOptions;
  }> = [
    { name: 'concurrency 1', options: { concurrency: 1 } },
    { name: "concurrency 'unbounded'", options: { concurrency: 'unbounded' } },
  ];
  for (const row of partitionRows) {
    it(`[B-Effect-coreconc01-23] partition and validate recipes over allSettled keep input order: ${row.name}`, async () => {
      const results = valueOf(await run(allSettled([0, 1, 2, 3, 4, 5].map(numberOp), row.options)));
      const values: number[] = [];
      const failures: number[] = [];
      for (const r of results) {
        if (r.kind === 'ok') {
          values.push(r.value);
        } else if (r.kind === 'failure') {
          failures.push(r.error);
        }
      }
      expect(values).toStrictEqual([1, 3, 5]);
      expect(failures).toStrictEqual([0, 2, 4]);
    });
  }

  it('[B-Effect-coreconc01-23] all-success and all-failure partitions', async () => {
    const good = valueOf(await run(allSettled([1, 3, 5].map(numberOp))));
    expect(good).toStrictEqual([ok(1), ok(3), ok(5)]);
    expect(good.filter((r) => r.kind !== 'ok')).toHaveLength(0);
    const bad = valueOf(await run(allSettled([0, 2, 4].map(numberOp))));
    expect(bad).toStrictEqual([err(0), err(2), err(4)]);
    expect(bad.filter((r) => r.kind === 'ok')).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-23] allSettled with an empty input and with every shape', async () => {
    expect(await run(allSettled([]))).toStrictEqual({ kind: 'ok', value: [] });
    expect(await run(allSettled({}))).toStrictEqual({ kind: 'ok', value: {} });
    expect(await run(allSettled(new Set([returning(1)])))).toStrictEqual({
      kind: 'ok',
      value: [ok(1)],
    });
  });

  it('[B-Effect-coreconc01-23] a defect still stops allSettled', async () => {
    const x = new Error('defect-x');
    const log: string[] = [];
    const started = await start(
      allSettled([returning(1), throwAfter10(x), lingering('3', log, [])]),
    );
    await started.clock.advance(10);
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(x);
    expect(log).toContain('abort 3');
  });

  it('[B-Effect-coreconc01-23] a caller abort still stops allSettled', async () => {
    const log: string[] = [];
    const reasons: unknown[] = [];
    const started = await start(
      allSettled(['1', '2', '3'].map((label) => lingering(label, log, reasons))),
    );
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(reasons).toStrictEqual(['halt', 'halt', 'halt']);
    expect(log.filter((entry) => entry.startsWith('clean '))).toHaveLength(3);
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });

  // ------------------------------------------------------------------ invalid

  const invalidValues: ReadonlyArray<unknown> = [0, -1, 1.5, Number.NaN, 'x', Infinity];
  for (const value of invalidValues) {
    it(`[B-Effect-coreconc01-15] an invalid concurrency rejects with RangeError when the op runs: ${String(value)}`, async () => {
      const counter = { n: 0 };
      const options = { concurrency: value } as AllOptions;
      const o = all([counted(counter, 1), counted(counter, 2)], options);
      const outcome = await settledPlain(o);
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBeInstanceOf(RangeError);
      expect(counter.n).toBe(0);
    });
  }

  it('[B-Effect-coreconc01-15] the same invalid values are rejected by allSettled', async () => {
    const counter = { n: 0 };
    const outcome = await settledPlain(allSettled([counted(counter, 1)], { concurrency: 0 }));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBeInstanceOf(RangeError);
    expect(counter.n).toBe(0);
  });

  it('[B-Effect-coreconc01-17] if one op fails the whole all fails with that failure', async () => {
    const bad = { code: 'bad' };
    const result = await run(all([returning(1), failing(bad)]));
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error : undefined).toBe(bad);
  });

  // ------------------------------------------------------------------ exceptional

  it("[B-Effect-coreconc01-16] caller abort aborts every running op with the caller's reason and awaits them", async () => {
    const log: string[] = [];
    const reasons: unknown[] = [];
    const children = ['1', '2', '3'].map((label) =>
      lingering(label, log, reasons, { cleanupMs: 20 }),
    );
    const started = await start(all(children));
    started.controller.abort('halt');
    await flush();
    expect(started.isDone()).toBe(false);
    await started.clock.advance(20);
    const outcome = await started.pending;
    expect(reasons).toStrictEqual(['halt', 'halt', 'halt']);
    expect(log.filter((entry) => entry.startsWith('clean '))).toHaveLength(3);
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });

  it("[B-Effect-coreconc01-16] no abort listener is left on the caller's signal", async () => {
    const successSignal = new AbortController();
    const success = await settledPlain(all([returning(1), returning(2)]), {
      signal: successSignal.signal,
    });
    expect(success).toStrictEqual({ kind: 'ok', value: [1, 2] });
    expect(abortListenerCount(successSignal.signal)).toBe(0);

    const failureSignal = new AbortController();
    const failed = await settledPlain(all([abortAware(), failing('boom')]), {
      signal: failureSignal.signal,
    });
    expect(failed).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(abortListenerCount(failureSignal.signal)).toBe(0);

    const abortedRun = await start(all([abortAware(), abortAware()]));
    abortedRun.controller.abort('halt');
    expect(await abortedRun.pending).toStrictEqual({
      kind: 'aborted',
      reason: 'halt',
    });
    expect(abortListenerCount(abortedRun.controller.signal)).toBe(0);

    const warnings: string[] = [];
    const onWarning = (warning: Error): void => {
      warnings.push(warning.name);
    };
    process.on('warning', onWarning);
    try {
      const longLived = new AbortController();
      for (let i = 0; i < 10_000; i += 1) {
        const result = await run(all([returning(i)]), {}, { signal: longLived.signal });
        if (result.kind !== 'ok' || result.value[0] !== i) {
          throw new Error(`run ${String(i)} did not produce its value`);
        }
      }
      expect(abortListenerCount(longLived.signal)).toBe(0);
      await flushAll();
      expect(warnings.filter((name) => name === 'MaxListenersExceededWarning')).toStrictEqual([]);
    } finally {
      process.off('warning', onWarning);
    }
  });

  it('[B-Effect-coreconc01-17] building all runs nothing', async () => {
    const counters = [{ n: 0 }, { n: 0 }];
    const ops = counters.map((counter, i) => counted(counter, i));
    let pulled = 0;
    const generator = (function* (): Generator<Op<number>> {
      pulled += 1;
      yield returning(1);
    })();
    const o = all(ops);
    const fromGenerator = all(generator);
    const settledOp = allSettled(ops);
    expect(counters.map((c) => c.n)).toStrictEqual([0, 0]);
    expect(pulled).toBe(0);
    expect(typeof o).toBe('function');
    expect(typeof fromGenerator).toBe('function');
    expect(typeof settledOp).toBe('function');
    expect(await run(o)).toStrictEqual({ kind: 'ok', value: [0, 1] });
    expect(await run(o)).toStrictEqual({ kind: 'ok', value: [0, 1] });
    expect(counters.map((c) => c.n)).toStrictEqual([2, 2]);
  });
});

/** A defect thrown after 10 ms on the run clock. */
function throwAfter10(thrown: unknown): Op<never> {
  return op('all-1369')<never>(async (ctx: OpContext<never, object>) => {
    await ctx.sleep(10);
    return throwNow(thrown);
  });
}
