import type { Op } from '@better-effect/core';
import { retry } from '../src/index.ts';
import { DEFAULT_RETRY_AFTER } from '../src/retry.ts';
import { expectType, typeOnly } from './support/expect-type.ts';

interface Throttled {
  readonly name: 'Throttled';
  readonly retryAfter: number;
}
interface Broken {
  readonly name: 'Broken';
}

declare const load: Op<string, Throttled | Broken>;

typeOnly(() => [
  retry(load, {
    times: 3,
    retryAfter: (error) => {
      expectType<Throttled | Broken>()(error);
      return error.name === 'Throttled' ? error.retryAfter : undefined;
    },
  }),

  retry(load, { times: 3, retryAfter: false }),

  retry(load, { times: 3, retryAfter: DEFAULT_RETRY_AFTER }),

  retry(load, {
    times: 3,
    retryAfter: (error) => {
      // @ts-expect-error -- a field that only one failure has cannot be read from the union
      const field: unknown = error.retryAfter;
      return typeof field === 'number' ? field : undefined;
    },
  }),

  // @ts-expect-error -- retryAfter takes false or a reader, not true
  retry(load, { times: 3, retryAfter: true }),

  // @ts-expect-error -- retryAfter takes false or a reader, not a number
  retry(load, { times: 3, retryAfter: 700 }),

  retry(load, {
    times: 3,
    // @ts-expect-error -- a reader answers a number or undefined, not text
    retryAfter: () => 'soon',
  }),

  retry(load, {
    times: 3,
    // @ts-expect-error -- a reader typed for fewer failures than the op can produce is refused
    retryAfter: (error: Throttled) => error.retryAfter,
  }),
]);
