import type { KeyValueStore, Op } from '@better-effect/core';
import { limiter } from '../src/index.ts';
import type { RateLimitExceeded } from '../src/index.ts';
import { expectType, typeOnly } from './support/expect-type.ts';

interface Flaky {
  readonly name: 'Flaky';
}

declare const target: Op<number, Flaky, { readonly id: number }>;
declare const store: KeyValueStore<string>;
declare const error: RateLimitExceeded;

typeOnly(() => {
  expectType<Op<number, Flaky | RateLimitExceeded, { readonly id: number }>>()(
    limiter({ limit: 1, window: 1000 })(target),
  );
  expectType<string | undefined>()(error.key);
  expectType<number>()(error.retryAfter);

  return [
    limiter({ limit: 1, window: 1000, store, key: 'a' }),
    limiter({ limit: 1, window: 1000, algorithm: 'fixed-window', wait: true }),
    // @ts-expect-error -- a store needs a key
    limiter({ limit: 1, window: 1000, store }),
    // @ts-expect-error -- a key needs a store
    limiter({ limit: 1, window: 1000, key: 'a' }),
    // @ts-expect-error -- window is required
    limiter({ limit: 1 }),
    // @ts-expect-error -- sliding is no algorithm
    limiter({ limit: 1, window: 1000, algorithm: 'sliding' }),
    // @ts-expect-error -- the option is window, not windowMs
    limiter({ limit: 1, window: 1000, windowMs: 1000 }),
  ];
});
