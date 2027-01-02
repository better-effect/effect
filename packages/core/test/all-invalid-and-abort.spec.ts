import { isRecordOrArray } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { all, allSettled } from '../src/all.ts';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { unreachable } from '../../kernel/src/unreachable.ts';
import type { AllOptions, Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import {
  abortAware,
  defectOf,
  failing,
  flush,
  flushAll,
  returning,
  settledPlain,
} from '../../kernel/test/support/ops.ts';
import { start } from './support/started.ts';
import { lingering } from './support/all.ts';

function counted(counter: { n: number }, value: number): Op<number> {
  return op('all-528')(async () => {
    counter.n += 1;
    return Promise.resolve(value);
  });
}

const isOptions = (value: unknown): value is AllOptions => isRecordOrArray(value);

function optionsWith(concurrency: unknown): AllOptions {
  const options: unknown = { concurrency };
  return isOptions(options) ? options : unreachable('options is an object');
}

describe('core/all', () => {
  const invalidValues: readonly unknown[] = [0, -1, 1.5, Number.NaN, 'x', Infinity];
  for (const value of invalidValues) {
    it(`[B-Effect-coreconc01-15] an invalid concurrency rejects with RangeError when the op runs: ${String(value)}`, async () => {
      const counter = { n: 0 };
      const options = optionsWith(value);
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
    const successSignal = abortController();
    const success = await settledPlain(all([returning(1), returning(2)]), {
      signal: successSignal.signal,
    });
    expect(success).toStrictEqual({ kind: 'ok', value: [1, 2] });
    expect(abortListenerCount(successSignal.signal)).toBe(0);

    const failureSignal = abortController();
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
      const longLived = abortController();
      for (let i = 0; i < 10_000; i += 1) {
        const result = await run(all([returning(i)]), {}, { signal: longLived.signal });
        if (result.kind !== 'ok' || result.value[0] !== i) {
          unreachable(`run ${String(i)} did not produce its value`);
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
