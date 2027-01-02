import { describe, expect, it } from '@rstest/core';
import { all, allSettled } from '../src/all.ts';
import { op } from '../../kernel/src/op.ts';
import { err, ok } from '../../kernel/src/result.ts';
import type { Result } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import type { AllOptions, Op, OpContext } from '../../kernel/src/types.ts';
import { expectType } from '../../kernel/test/support/expect-type.ts';
import {
  defectOf,
  delayed,
  failing,
  returning,
  suppressedOf,
  throwNow,
} from '../../kernel/test/support/ops.ts';
import { start } from './support/started.ts';
import { lingering } from './support/all.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';

function numberOp(n: number): Op<number, number> {
  return op<{ errors: number }>('all-535')(async (ctx) =>
    n % 2 === 0 ? ctx.fail(n) : Promise.resolve(n),
  );
}

function throwAfter10(thrown: unknown): Op<never> {
  return op('all-1369')<never>(async (ctx: OpContext<never, object>) => {
    await ctx.sleep(10);
    return throwNow(thrown);
  });
}

describe('core/all', () => {
  const iterableRows: readonly {
    readonly name: string;
    readonly make: () => Iterable<Op<number>>;
  }[] = [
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
        return throwNow(producerError);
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

  it('[B-Effect-coreconc01-23] allSettled runs every op even after a failure', async () => {
    const log: string[] = [];
    const a = op('a')(async () => {
      log.push('one');
      return Promise.resolve(1);
    });
    const b = op<{ errors: string }>('b')((ctx) => {
      log.push('two');
      return ctx.fail('boom');
    });
    const c = op('c')(async () => {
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

  const partitionRows: readonly {
    readonly name: string;
    readonly options: AllOptions;
  }[] = [
    { name: 'concurrency 1', options: { concurrency: 1 } },
    { name: "concurrency 'unbounded'", options: { concurrency: 'unbounded' } },
  ];
  for (const row of partitionRows) {
    it(`[B-Effect-coreconc01-23] partition and validate recipes over allSettled keep input order: ${row.name}`, async () => {
      const results = assertOk(
        await run(allSettled([0, 1, 2, 3, 4, 5].map(numberOp), row.options)),
      );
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
    const good = assertOk(await run(allSettled([1, 3, 5].map(numberOp))));
    expect(good).toStrictEqual([ok(1), ok(3), ok(5)]);
    expect(good.filter((r) => r.kind !== 'ok')).toHaveLength(0);
    const bad = assertOk(await run(allSettled([0, 2, 4].map(numberOp))));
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
});
