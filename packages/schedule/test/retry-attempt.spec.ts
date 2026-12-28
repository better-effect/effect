import { NamedError, op, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { callWith } from '../../kernel/test/support/call.ts';
import { defectOf, reasonOf, throwNow } from '../../kernel/test/support/ops.ts';
import { retry } from '../src/index.ts';
import { ignoresAbort } from './support/breaker.ts';

class Flaky extends NamedError('Flaky')<{ n: number }> {}

function failsOnce(seen: number[]): Op<string, Flaky> {
  return op<{ errors: Flaky }>('failsOnce')(async ({ attempt, fail }) => {
    seen.push(attempt);
    if (attempt < 2) return fail(new Flaky({ n: attempt }));
    return Promise.resolve('inner');
  });
}

function onThirdTry(helper: Op<unknown, Flaky>): Op<string, Flaky> {
  return op<{ errors: Flaky }>('onThirdTry')(async ({ attempt, use, fail }) => {
    if (attempt < 3) return fail(new Flaky({ n: attempt }));
    await use(helper);
    return 'done';
  });
}

describe('schedule/retry-attempt', () => {
  it('[DL-108] each retry sets the attempt on the op context', async () => {
    const seen: number[] = [];
    const flaky = op<{ errors: Flaky }>('flaky')(async ({ attempt, fail }) => {
      seen.push(attempt);
      if (attempt < 3) return fail(new Flaky({ n: attempt }));
      return Promise.resolve('done');
    });
    expect(await run(retry(flaky, { times: 5, delay: 0 }))).toEqual({ kind: 'ok', value: 'done' });
    expect(seen).toEqual([1, 2, 3]);
  });

  it('[DL-108] a direct run of the op starts at attempt 1', async () => {
    const seen: number[] = [];
    const once = op('once')(async ({ attempt }) => {
      seen.push(attempt);
      return Promise.resolve(attempt);
    });
    expect(await run(once)).toEqual({ kind: 'ok', value: 1 });
    expect(seen).toEqual([1]);
  });

  it('[DL-210] a child used inside a retry reads the attempt of each try', async () => {
    const seen: number[] = [];
    const child = op('child')(async ({ attempt }) => {
      seen.push(attempt);
      return Promise.resolve(attempt);
    });
    const body = op<{ errors: Flaky }>('body')(async ({ attempt, use, fail }) => {
      await use(child);
      if (attempt < 3) return fail(new Flaky({ n: attempt }));
      return 'done';
    });
    expect(await run(retry(body, { times: 5, delay: 0 }))).toEqual({ kind: 'ok', value: 'done' });
    expect(seen).toEqual([1, 2, 3]);
  });

  it('[DL-210] an inner retry counts from one and the helper keeps the outer attempt', async () => {
    const inner: number[] = [];
    const around: number[] = [];
    const helper = op<{ errors: Flaky }>('helper')(async (ctx) => {
      around.push(ctx.attempt);
      await ctx.use(retry(failsOnce(inner), { times: 1, delay: 0 }));
      around.push(ctx.attempt);
    });
    const outer = retry(onThirdTry(helper), { times: 2, delay: 0 });
    expect(await run(outer)).toEqual({ kind: 'ok', value: 'done' });
    expect(inner).toEqual([1, 2]);
    expect(around).toEqual([3, 3]);
  });

  it('[PC-053:11] both attempts of a retry see the deps of one getter read', async () => {
    const deps = { tag: 'original' };
    let reads = 0;
    const options = Object.defineProperty({}, 'deps', {
      enumerable: true,
      get: () => {
        reads += 1;
        return reads === 1 ? deps : throwNow(new Error('second read'));
      },
    });
    const seen: unknown[] = [];
    const target = op<{ errors: Flaky; deps: { tag: string } }>('target')(async (ctx) => {
      seen.push(ctx.deps);
      if (ctx.attempt < 2) return ctx.fail(new Flaky({ n: ctx.attempt }));
      return Promise.resolve('done');
    });

    const result = await callWith(retry(target, { times: 1, delay: 0 }), options);

    expect(result).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(reads).toBe(1);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(deps);
    expect(seen[1]).toBe(deps);
  });

  it('[DL-210] [regression] an inner retry policy sees try 1 for the first failure', async () => {
    const asked: number[] = [];
    const policy = (info: { readonly attempt: number }): number => {
      asked.push(info.attempt);
      return 0;
    };
    const helper = retry(failsOnce([]), { times: 1, policy });
    const outer = retry(onThirdTry(helper), { times: 2, delay: 0 });
    expect(await run(outer)).toEqual({ kind: 'ok', value: 'done' });
    expect(asked).toEqual([1]);
  });

  it('[RENV-01] [regression] retry refuses an invalid attempt of the caller before the target runs', async () => {
    const unused = ignoresAbort();
    const outcome = await run(retry(unused.op, { times: 1 }), {}, { attempt: 0 });
    expect(defectOf(outcome)).toStrictEqual(
      new RangeError('attempt must be a whole number of 1 or more'),
    );
    expect(unused.runs()).toBe(0);
  });

  it('[RENV-02] [regression] retry keeps the reason of an already aborted signal and does not run the target', async () => {
    const unused = ignoresAbort();
    const reason = new Error('gone');
    const signal = AbortSignal.abort(reason);
    const outcome = await run(retry(unused.op, { times: 1 }), {}, { signal });
    expect(reasonOf(outcome)).toBe(reason);
    expect(unused.runs()).toBe(0);
  });
});
