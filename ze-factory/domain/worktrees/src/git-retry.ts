import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';

export const NETWORK_WAITS_MS: readonly number[] = Object.freeze([2_000, 5_000]);
export const NO_RETRY_TEXT: Readonly<RegExp> = Object.freeze(
  /couldn't find remote ref|not a git repository|bad revision|unknown revision/iu,
);

export type Tried<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly error: GitError; readonly detail: string };

export function tryGit<A>(source: Op<A, GitError>): Op<Tried<A>> {
  return recover(
    map(source, (value): Tried<A> => ({ ok: true, value })),
    {
      GitError: (error): Tried<A> => ({
        ok: false,
        error,
        detail: error.stderr === '' ? error.message : error.stderr,
      }),
    },
  );
}

export function retryable(error: GitError): boolean {
  return !NO_RETRY_TEXT.test(`${error.stderr} ${error.message}`);
}

export function tryGitAgain<A>(
  make: () => Op<A, GitError>,
  waits: readonly number[],
): Op<Tried<A>> {
  return op('try-git-again')(async (ctx) => {
    let last = await ctx.use(tryGit(make()));
    for (const wait of waits) {
      if (last.ok || !retryable(last.error)) return last;
      await ctx.sleep(wait);
      last = await ctx.use(tryGit(make()));
    }
    return last;
  });
}

export function retryGit<A>(
  make: () => Op<A, GitError>,
  waits: readonly number[],
): Op<A, GitError> {
  return op<{ errors: GitError }>('retry-git')(async (ctx) => {
    const done = await ctx.use(tryGitAgain(make, waits));
    return done.ok ? done.value : ctx.fail(done.error);
  });
}
