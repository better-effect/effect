import { describe, expect, it } from '@rstest/core';
import { all, allSettled } from '../src/all.ts';
import { op } from '../../kernel/src/op.ts';
import { err, ok } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { map } from '../src/transform.ts';
import type { AllOptions, Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { expectType } from '../../kernel/test/support/expect-type.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { delayed, failAfter, failing, onAbort, returning } from '../../kernel/test/support/ops.ts';
import { start } from './support/started.ts';
import { lingering } from './support/all.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';

function child(index: number, ms: number, log: string[]): Op<number> {
  return op('all-468')(async (ctx) => {
    log.push(`start ${String(index)}`);
    onAbort(ctx.signal, () => {
      log.push(`abort ${String(index)}`);
    });
    await ctx.sleep(ms);
    log.push(`done ${String(index)}`);
    return index;
  });
}

function named<A>(name: string, ms: number, value: A, log: string[]): Op<A> {
  return op('all-485')(async (ctx) => {
    log.push(`${name} start`);
    await ctx.sleep(ms);
    log.push(`${name} done`);
    return value;
  });
}

function finishedOf(log: string[]): number[] {
  return log.filter((entry) => entry.startsWith('done ')).map((entry) => Number(entry.slice(5)));
}

describe('core/all', () => {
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

  const orderRows: readonly {
    readonly name: string;
    readonly options?: AllOptions;
  }[] = [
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
    const controller = abortController();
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
      const value = assertOk(result);
      expect(Reflect.ownKeys(value)).toStrictEqual(['a', sym]);
      expect(Reflect.get(value, 'a')).toBe(1);
      expect(Reflect.get(value, sym)).toBe(2);

      const failed = await run(all({ a: returning(1), [sym]: failing('boom') }, options));
      expect(failed).toStrictEqual({ kind: 'failure', error: 'boom' });

      const settledRecord = assertOk(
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
        return xs.filter((_, i) => keep[i] === true);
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
      op<{ deps: { tag: string } }>('reader')(async (ctx) =>
        Promise.resolve({
          tag: ctx.deps.tag,
          at: ctx.now(),
          aborted: ctx.signal.aborted,
        }),
      );
    const controller = abortController();
    const result = await run(
      all([reader(), reader(), reader()]),
      { tag: 'T' },
      { clock: manualClock(100), signal: controller.signal },
    );
    const seen = assertOk(result);
    expect(seen).toHaveLength(3);
    for (const entry of seen) {
      expect(entry).toStrictEqual({ tag: 'T', at: 100, aborted: false });
    }
  });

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
});
