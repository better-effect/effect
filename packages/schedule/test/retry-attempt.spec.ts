/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are methods meant to be destructured by bodies */

import { NamedError, op, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';

class Flaky extends NamedError('Flaky')<{ n: number }> {}

function failsOnce(seen: number[]): Op<string, Flaky> {
  return op<{ errors: Flaky }>('failsOnce')(({ attempt, fail }) => {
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
    const flaky = op<{ errors: Flaky }>('flaky')(({ attempt, fail }) => {
      seen.push(attempt);
      if (attempt < 3) return fail(new Flaky({ n: attempt }));
      return Promise.resolve('done');
    });
    expect(await run(retry(flaky, { times: 5, delay: 0 }))).toStrictEqual({
      kind: 'ok',
      value: 'done',
    });
    expect(seen).toStrictEqual([1, 2, 3]);
  });

  it('[DL-108] a direct run of the op starts at attempt 1', async () => {
    const seen: number[] = [];
    const once = op('once')(({ attempt }) => {
      seen.push(attempt);
      return Promise.resolve(attempt);
    });
    expect(await run(once)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual([1]);
  });

  it('[DL-210] a child used inside a retry reads the attempt of each try', async () => {
    const seen: number[] = [];
    const child = op('child')(({ attempt }) => {
      seen.push(attempt);
      return Promise.resolve(attempt);
    });
    const body = op<{ errors: Flaky }>('body')(async ({ attempt, use, fail }) => {
      await use(child);
      if (attempt < 3) return fail(new Flaky({ n: attempt }));
      return 'done';
    });
    expect(await run(retry(body, { times: 5, delay: 0 }))).toStrictEqual({
      kind: 'ok',
      value: 'done',
    });
    expect(seen).toStrictEqual([1, 2, 3]);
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
    expect(await run(outer)).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(inner).toStrictEqual([1, 2]);
    expect(around).toStrictEqual([3, 3]);
  });

  it('[DL-210] [regression] an inner retry policy sees try 1 for the first failure', async () => {
    const asked: number[] = [];
    const policy = (info: { readonly attempt: number }): number => {
      asked.push(info.attempt);
      return 0;
    };
    const helper = retry(failsOnce([]), { times: 1, policy });
    const outer = retry(onThirdTry(helper), { times: 2, delay: 0 });
    expect(await run(outer)).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(asked).toStrictEqual([1]);
  });
});
