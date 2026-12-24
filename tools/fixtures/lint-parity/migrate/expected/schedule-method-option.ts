import { retry } from '@better-effect/kit/schedule';
declare const x: unknown;
declare const fn: () => number;

export const method = Effect.retry(x, {
  times() {
    return 2;
  },
});
export const getter = Effect.retry(x, {
  get times() {
    return 2;
  },
});
export const counted = retry(x, { times: fn(), retryOnError: () => true });
