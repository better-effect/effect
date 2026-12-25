import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export interface TreeLock {
  readonly run: <A, E>(work: Op<A, E>, party?: string) => Op<A, E>;
}

interface Waiter {
  readonly party: string | undefined;
  readonly enter: () => void;
}

export function treeLock(): TreeLock {
  const waiting: Waiter[] = [];
  let held = 0;
  let holder: string | undefined;

  const together = (party: string | undefined): boolean =>
    held === 0 || (party !== undefined && party === holder);

  const admit = (): void => {
    for (let next = waiting[0]; next !== undefined && together(next.party); next = waiting[0]) {
      waiting.shift();
      holder = next.party;
      held += 1;
      next.enter();
    }
  };

  return {
    run: <A, E>(work: Op<A, E>, party?: string): Op<A, E> =>
      op<{ errors: E }>('tree-lock')(async (ctx) => {
        const entered = Promise.withResolvers<undefined>();
        waiting.push({
          party,
          enter: () => {
            entered.resolve(undefined);
          },
        });
        admit();
        await entered.promise;
        try {
          return await ctx.use(work);
        } finally {
          held -= 1;
          admit();
        }
      }),
  };
}
