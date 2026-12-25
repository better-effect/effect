import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { GitError } from '@better-effect/zf-model';
import { failureOf, valueOf } from '@better-effect/zf-process-rules/testkit';
import { NETWORK_WAITS_MS, retryGit, retryable, tryGit, tryGitAgain } from '../src/git-retry.ts';

function flaky(answers: readonly (string | number)[]): {
  readonly make: () => Op<number, GitError>;
  readonly tries: () => number;
} {
  const queue = [...answers];
  let tries = 0;
  const make = (): Op<number, GitError> =>
    op<{ errors: GitError }>('flaky')(async (ctx) => {
      tries += 1;
      const next = queue.shift() ?? 0;
      return typeof next === 'number'
        ? Promise.resolve(next)
        : ctx.fail(new GitError({ message: `failed: ${next}`, args: [], stderr: next }));
    });
  return { make, tries: () => tries };
}

describe('git retry: unit tests generated from this BDD description: Given a git call that may fail, When it is tried again with a list of waits, Then a pass ends the tries, a network error is tried again once per wait, an error that names a missing ref or a missing repository is never tried again, the last error is the failure, and an empty list of waits means one try (ADGR-05)', () => {
  it('[ADGR-01] a call that passes at once is tried once and the value comes back (valid)', async () => {
    const call = flaky([7]);
    const out = valueOf(await run(retryGit(call.make, [0, 0])));
    expect([out, call.tries()]).toStrictEqual([7, 1]);
  });

  it('[ADGR-02] a call that fails twice and then passes is tried three times with two waits (valid)', async () => {
    const call = flaky(['a', 'b', 3]);
    const out = valueOf(await run(retryGit(call.make, [0, 0])));
    expect([out, call.tries()]).toStrictEqual([3, 3]);
  });

  it('[ADGR-03] a call that fails on every try fails with the last error, after one try more than there are waits (invalid)', async () => {
    const call = flaky(['a', 'b', 'c', 'd']);
    const failure = failureOf(await run(retryGit(call.make, [0, 0])));
    expect([failure.stderr, call.tries()]).toStrictEqual(['c', 3]);
  });

  it('[ADGR-04] an error that names a missing remote ref or a missing repository is tried once, and an empty list of waits means one try (exceptional)', async () => {
    const missing = flaky(["fatal: couldn't find remote ref pull/1/head", 5]);
    const tried = valueOf(await run(tryGitAgain(missing.make, [0, 0])));
    expect([tried.ok, missing.tries()]).toStrictEqual([false, 1]);
    const once = flaky(['a', 5]);
    expect(valueOf(await run(tryGitAgain(once.make, []))).ok).toBe(false);
    expect(once.tries()).toBe(1);
  });

  it('[ADGR-05] tryGit keeps the error and a detail that is the stderr, or the message when the stderr is empty, and the default waits are 2 s and 5 s (valid)', async () => {
    const quiet = valueOf(
      await run(
        tryGit(
          op<{ errors: GitError }>('quiet')(async (ctx) =>
            Promise.resolve(ctx.fail(new GitError({ message: 'boom', args: [], stderr: '' }))),
          ),
        ),
      ),
    );
    expect(quiet.ok ? '' : quiet.detail).toBe('boom');
    expect(retryable(new GitError({ message: 'x', args: [], stderr: 'unknown revision' }))).toBe(
      false,
    );
    expect(retryable(new GitError({ message: 'x', args: [], stderr: 'timeout' }))).toBe(true);
    expect(NETWORK_WAITS_MS).toStrictEqual([2000, 5000]);
  });
});
