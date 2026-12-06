import { describe, expect, it } from '@rstest/core';
import { airlock } from '../../kernel/src/airlock.ts';
import { reportEnding } from '../../kernel/src/internal/ending.ts';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { any, race } from '../src/race-any.ts';
import { resource } from '../src/resource.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import type { Op } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { untilAborted } from '../../kernel/test/support/ops.ts';

const boom = new Error('boom');
const gone = new Error('gone');

class Busy extends NamedError('Busy')<{ cause: unknown }> {
  readonly transient = true as const;
}

const waiting: Op<never> = op('characterization-waiting')<never>((ctx) => untilAborted(ctx.signal));

function throwingProducer(before: readonly Op<never>[]): Iterable<Op<never>> {
  return {
    [Symbol.iterator]: () => {
      let index = 0;
      return {
        next: (): IteratorResult<Op<never>> => {
          const value = before[index];
          index += 1;
          if (value === undefined) {
            throw boom;
          }
          return { done: false, value };
        },
      };
    },
  };
}

describe('core/src characterization (T-1241)', () => {
  it('airlock checks the abort before the retry count', async () => {
    const controller = new AbortController();
    let asked = 0;
    const random = (): number => {
      asked += 1;
      return 0.5;
    };
    const busy = airlock({
      classify: (thrown) => new Busy({ cause: thrown }),
      times: 0,
    })((signal) => untilAborted(signal).catch(() => Promise.reject(new Error('busy'))));
    const pending = run(busy, {}, { clock: manualClock(), random, signal: controller.signal });
    controller.abort('halt');
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(asked).toBe(0);
  });

  it('race and any treat a producer that throws first as a defect', async () => {
    expect(await run(race(throwingProducer([])))).toStrictEqual({
      kind: 'defect',
      defect: boom,
    });
    expect(await run(any(throwingProducer([])))).toStrictEqual({
      kind: 'defect',
      defect: boom,
    });
  });

  it('any aborts the started op when the producer throws later', async () => {
    const aborted: unknown[] = [];
    const watched: Op<never> = op('characterization-watched')<never>((ctx) =>
      untilAborted(ctx.signal).catch((reason: unknown) => {
        aborted.push(reason);
        throw reason;
      }),
    );
    expect(await run(any(throwingProducer([watched])))).toStrictEqual({
      kind: 'defect',
      defect: boom,
    });
    expect(aborted).toHaveLength(1);
  });

  it('any stops starting ops once the caller is aborted', async () => {
    const controller = new AbortController();
    const startedB: string[] = [];
    // A bare op function (no op() guard) so a start under an aborted signal is still recorded.
    const b: Op<never> = (_deps, ctx) => {
      startedB.push('b');
      return untilAborted(ctx?.signal ?? new AbortController().signal);
    };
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
              return { done: false, value: b };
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

  it('a race that started nothing because the caller aborted is aborted, not empty', async () => {
    const abortingEmpty = (controller: AbortController): Iterable<Op<never>> => ({
      [Symbol.iterator]: () => ({
        next: (): IteratorResult<Op<never>> => {
          controller.abort('halt');
          return { done: true, value: undefined };
        },
      }),
    });
    const first = new AbortController();
    expect(await run(race(abortingEmpty(first)), {}, { signal: first.signal })).toStrictEqual({
      kind: 'aborted',
      reason: 'halt',
    });
    const second = new AbortController();
    expect(await run(any(abortingEmpty(second)), {}, { signal: second.signal })).toStrictEqual({
      kind: 'aborted',
      reason: 'halt',
    });
  });

  it('settle trusts an aborted ending the op recorded for the value it throws', async () => {
    const recorded: Op<never> = (_deps, ctx) => {
      reportEnding(ctx, { kind: 'aborted', value: gone, errors: ['lost'] });
      return Promise.reject(gone);
    };
    expect(await run(settle(recorded))).toStrictEqual({
      kind: 'ok',
      value: { kind: 'aborted', reason: gone, errors: ['lost'] },
    });
  });

  it('resource keeps the abort reason when the shielded acquire throws after the abort', async () => {
    const controller = new AbortController();
    const gate = deferred<undefined>();
    const thrown = new Error('acquire');
    const acquire: Op<number> = op('characterization-acquire')(async () => {
      await gate.promise;
      throw thrown;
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

  it('resource keeps the abort reason when the release after an aborted acquire throws', async () => {
    const controller = new AbortController();
    const gate = deferred<undefined>();
    const thrown = new Error('release');
    const acquire: Op<number> = op('characterization-acquire-ok')(async () => {
      await gate.promise;
      return 1;
    });
    const pending = run(
      resource(acquire, () => {
        throw thrown;
      }),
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
