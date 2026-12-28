import { describe, expect, it } from '@rstest/core';
import { reportEnding } from '../../kernel/src/internal/ending.ts';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { any, race } from '../src/race-any.ts';
import { resource } from '../src/resource.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { classifiedWithoutRetry } from '../../kernel/test/support/classified-without-retry.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { abortAware, onAbort, throwNow, untilAborted } from '../../kernel/test/support/ops.ts';
import { asOp } from '../../kernel/test/support/call.ts';
import type { CallObject } from '../../kernel/test/support/call.ts';

const boom = new Error('boom');
const gone = new Error('gone');

class Busy extends NamedError('Busy')<{ cause: unknown }> {
  readonly transient = true as const;
}

const waiting: Op<never> = abortAware();

function throwingProducer(before: readonly Op<never>[]): Iterable<Op<never>> {
  return {
    [Symbol.iterator]: () => {
      let index = 0;
      return {
        next: (): IteratorResult<Op<never>> => {
          const value = before[index];
          index += 1;
          if (value === undefined) {
            return throwNow(boom);
          }
          return { done: false, value };
        },
      };
    },
  };
}

describe('core/src characterization (T-1241)', () => {
  it('[CSC-01] [regression] airlock checks the abort before the retry count', async () => {
    const controller = abortController();
    let asked = 0;
    const random = (): number => {
      asked += 1;
      return 0.5;
    };
    const busy = classifiedWithoutRetry(
      (thrown) => new Busy({ cause: thrown }),
      async (signal) => {
        const failing = deferred<never>();
        onAbort(signal, () => {
          failing.reject(new Error('busy'));
        });
        return failing.promise;
      },
    );
    const pending = run(busy, {}, { clock: manualClock(), random, signal: controller.signal });
    controller.abort('halt');
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(asked).toBe(0);
  });

  it('[CSC-02] [regression] race and any treat a producer that throws first as a defect', async () => {
    expect(await run(race(throwingProducer([])))).toStrictEqual({
      kind: 'defect',
      defect: boom,
    });
    expect(await run(any(throwingProducer([])))).toStrictEqual({
      kind: 'defect',
      defect: boom,
    });
  });

  it('[CSC-03] [regression] any aborts the started op when the producer throws later', async () => {
    const aborted: unknown[] = [];
    const watched: Op<never> = op('characterization-watched')<never>(async (ctx) => {
      onAbort(ctx.signal, () => {
        aborted.push(ctx.signal.reason);
      });
      return untilAborted(ctx.signal);
    });
    expect(await run(any(throwingProducer([watched])))).toStrictEqual({
      kind: 'defect',
      defect: boom,
    });
    expect(aborted).toHaveLength(1);
  });

  it('[CSC-04] [regression] any stops starting ops once the caller is aborted', async () => {
    const controller = abortController();
    const startedB: string[] = [];
    const unguardedB: Op<never> = asOp(async function (options?: CallObject, legacy?: CallObject) {
      startedB.push('b');
      return untilAborted((legacy ?? options)?.signal ?? abortController().signal);
    });
    const input: Iterable<Op<never>> = {
      [Symbol.iterator]: () => {
        let step = 0;
        return {
          next: (): IteratorResult<Op<never>> => {
            step += 1;
            if (step === 1) {
              return { done: false, value: waiting };
            }
            if (step === 2) {
              controller.abort('halt');
              return { done: false, value: unguardedB };
            }
            return { done: true, value: undefined };
          },
        };
      },
    };
    expect(await run(any(input), {}, { signal: controller.signal })).toStrictEqual({
      kind: 'aborted',
      reason: 'halt',
    });
    expect(startedB).toStrictEqual([]);
  });

  it('[CSC-05] [regression] a race that started nothing because the caller aborted is aborted, not empty', async () => {
    const abortingEmpty = (controller: AbortController): Iterable<Op<never>> => ({
      [Symbol.iterator]: () => ({
        next: (): IteratorResult<Op<never>> => {
          controller.abort('halt');
          return { done: true, value: undefined };
        },
      }),
    });
    const first = abortController();
    expect(await run(race(abortingEmpty(first)), {}, { signal: first.signal })).toStrictEqual({
      kind: 'aborted',
      reason: 'halt',
    });
    const second = abortController();
    expect(await run(any(abortingEmpty(second)), {}, { signal: second.signal })).toStrictEqual({
      kind: 'aborted',
      reason: 'halt',
    });
  });

  it('[CSC-06] [regression] settle trusts an aborted ending the op recorded for the value it throws', async () => {
    const recorded: Op<never> = asOp(async function (options?: CallObject, legacy?: CallObject) {
      reportEnding(legacy ?? options, { kind: 'aborted', value: gone, errors: ['lost'] });
      return Promise.reject(gone);
    });
    expect(await run(settle(recorded))).toStrictEqual({
      kind: 'ok',
      value: { kind: 'aborted', reason: gone, errors: ['lost'] },
    });
  });

  it('[CSC-07] [regression] resource keeps the abort reason when the shielded acquire throws after the abort', async () => {
    const controller = abortController();
    const gate = deferred<undefined>();
    const thrown = new Error('acquire');
    const acquire: Op<number> = op('characterization-acquire')(async () => {
      await gate.promise;
      return throwNow(thrown);
    });
    const pending = run(
      resource(acquire, () => undefined),
      {},
      { signal: controller.signal },
    );
    controller.abort('halt');
    gate.resolve(undefined);
    expect(await pending).toStrictEqual({
      kind: 'defect',
      defect: thrown,
      errors: ['halt'],
    });
  });

  it('[CSC-08] [regression] resource keeps the abort reason when the release after an aborted acquire throws', async () => {
    const controller = abortController();
    const gate = deferred<undefined>();
    const thrown = new Error('release');
    const acquire: Op<number> = op('characterization-acquire-ok')(async () => {
      await gate.promise;
      return 1;
    });
    const pending = run(
      resource(acquire, () => throwNow(thrown)),
      {},
      { signal: controller.signal },
    );
    controller.abort('halt');
    gate.resolve(undefined);
    expect(await pending).toStrictEqual({
      kind: 'defect',
      defect: thrown,
      errors: ['halt'],
    });
  });
});
