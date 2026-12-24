import { run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { thenableOf } from '../../../kernel/test/support/thenable.ts';
import { retry } from '../src/index.ts';
import { failWith, scripted, sequence, succeed } from './support/ops.ts';
import { fail } from './support/retry.ts';
import type { Fail } from './support/retry.ts';

describe('schedule/retry predicates that return a thenable', () => {
  it('[RTH-01] [regression] a thenable from retryOnError decides the retry', async () => {
    const s = scripted<never, Fail>((attempt) => failWith(fail(attempt)));
    const outcome = await run(
      retry(s.op, { times: 5, retryOnError: (error) => thenableOf(error.n < 2) }),
    );
    expect(s.runs()).toBe(2);
    expect(outcome).toEqual({ kind: 'failure', error: fail(2) });
  });

  it('[RTH-02] [regression] a thenable from retryIf decides the retry', async () => {
    const s = scripted(sequence([succeed('first'), succeed('second')]));
    const outcome = await run(
      retry(s.op, { times: 5, retryIf: (value) => thenableOf(value === 'first') }),
    );
    expect(s.runs()).toBe(2);
    expect(outcome).toEqual({ kind: 'ok', value: 'second' });
  });

  it('[RTH-03] [regression] a thenable that rejects is a defect after one run', async () => {
    const boom = new Error('predicate boom');
    const failing = scripted(sequence([failWith(fail(1))]));
    const onError = await run(
      retry(failing.op, {
        times: 3,
        retryOnError: () => thenableOf<boolean>(Promise.reject(boom)),
      }),
    );
    expect(failing.runs()).toBe(1);
    expect(onError).toEqual({ kind: 'defect', defect: boom });

    const succeeding = scripted(sequence([succeed(1)]));
    const onValue = await run(
      retry(succeeding.op, { times: 3, retryIf: () => thenableOf<boolean>(Promise.reject(boom)) }),
    );
    expect(succeeding.runs()).toBe(1);
    expect(onValue).toEqual({ kind: 'defect', defect: boom });
  });
});
