import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from './errors.ts';

export type Attempt<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly detail: string };

export interface SerialLock {
  readonly run: <A, E>(work: Op<A, E>) => Op<A, E>;
}
export function attemptGit<A>(source: Op<A, GitError>): Op<Attempt<A>> {
  return recover(
    map(source, (value): Attempt<A> => ({ ok: true, value })),
    {
      GitError: (error): Attempt<A> => ({
        ok: false,
        detail: error.stderr === '' ? error.message : error.stderr,
      }),
    },
  );
}

export function serialLock(): SerialLock {
  let tail: Promise<void> = Promise.resolve();
  return {
    run: <A, E>(work: Op<A, E>): Op<A, E> =>
      op<{ errors: E }>('serial-lock')(async (ctx) => {
        const before = tail;
        let release: () => void = () => undefined;
        tail = new Promise<void>((resolve) => {
          release = resolve;
        });
        await before;
        try {
          return await ctx.use(work);
        } finally {
          release();
        }
      }),
  };
}
