import { AIRLOCK_RETRY_TIMES, run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_RETRY_TIMES, retry } from '../src/index.ts';
import { failWith, scripted, succeed } from './support/ops.ts';
import type { Step } from './support/ops.ts';
import { fail } from './support/retry.ts';
import type { Fail } from './support/retry.ts';

const SUCCESS_AT = 30;

function lateSuccess(attempt: number): Step<string, Fail> {
  return attempt < SUCCESS_AT ? failWith(fail(attempt)) : succeed('done');
}

function stopsAt(last: number): (info: { readonly attempt: number }) => number | undefined {
  return (info) => (info.attempt < last ? 0 : undefined);
}

describe('schedule/retry default count', () => {
  it('[RDC-01] a policy with no times is bounded by the default count', async () => {
    const s = scripted(lateSuccess);
    const outcome = await run(retry(s.op, { policy: stopsAt(SUCCESS_AT) }));
    expect(s.runs()).toBe(4);
    expect(outcome).toEqual({ kind: 'failure', error: fail(4) });
  });

  it('[RDC-02] a call with no times runs four times with no wait', async () => {
    const clock = fakeClock();

    const bare = scripted(lateSuccess);
    expect(await run(retry(bare.op), {}, { clock })).toEqual({ kind: 'failure', error: fail(4) });
    expect(bare.runs()).toBe(4);

    const empty = scripted(lateSuccess);
    expect(await run(retry(empty.op, {}), {}, { clock })).toEqual({
      kind: 'failure',
      error: fail(4),
    });
    expect(empty.runs()).toBe(4);

    const filtered = scripted(lateSuccess);
    expect(await run(retry(filtered.op, { retryOnError: 'Fail' }), {}, { clock })).toEqual({
      kind: 'failure',
      error: fail(4),
    });
    expect(filtered.runs()).toBe(4);
    expect(clock.pending).toEqual([]);

    const rejected = scripted(lateSuccess);
    expect(await run(retry(rejected.op, { retryOnError: () => false }))).toEqual({
      kind: 'failure',
      error: fail(1),
    });
    expect(rejected.runs()).toBe(1);
  });

  it('[RDC-03] [regression] the count or the policy ends the run, whichever comes first', async () => {
    const byPolicy = scripted(lateSuccess);
    expect(await run(retry(byPolicy.op, { policy: stopsAt(2) }))).toEqual({
      kind: 'failure',
      error: fail(2),
    });
    expect(byPolicy.runs()).toBe(2);

    const byCount = scripted(lateSuccess);
    expect(await run(retry(byCount.op, { times: 6, policy: stopsAt(SUCCESS_AT) }))).toEqual({
      kind: 'failure',
      error: fail(7),
    });
    expect(byCount.runs()).toBe(7);

    const once = scripted(lateSuccess);
    expect(await run(retry(once.op, { times: 0, policy: stopsAt(SUCCESS_AT) }))).toEqual({
      kind: 'failure',
      error: fail(1),
    });
    expect(once.runs()).toBe(1);
  });

  it('[RDC-04] the default count is a named export equal to the airlock default', async () => {
    expect(DEFAULT_RETRY_TIMES).toBe(3);
    expect(DEFAULT_RETRY_TIMES).toBe(AIRLOCK_RETRY_TIMES);
    const exported = Object.keys(await import('../src/index.ts'));
    expect(exported).not.toContain('DEFAULT_RETRY_POLICY');
    const s = scripted(lateSuccess);
    expect(await run(retry(s.op))).toEqual({ kind: 'failure', error: fail(4) });
    expect(s.runs()).toBe(DEFAULT_RETRY_TIMES + 1);
  });
});
