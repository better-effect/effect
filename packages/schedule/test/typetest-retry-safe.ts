import { timeout } from '@better-effect/core';
import type { Op, TimeoutLimitError } from '@better-effect/core';
import { retry } from '../src/index.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';

interface Marker {
  readonly idempotent: true;
}
interface Flaky {
  readonly name: 'Flaky';
}

declare const plain: Op<number, Flaky, { readonly id: number }>;
declare const marked: Op<number, Flaky, { readonly id: number }> & Marker;
declare const noFailure: Op<number, never, { readonly id: number }>;
declare const anyFailure: Op<number, any, { readonly id: number }>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the any-typed failure edge is the scenario
declare const timedOutOnly: Op<number, TimeoutLimitError, { readonly id: number }>;

typeOnly(() => {
  const limited = timeout(plain, 1_000);
  const kept = retry(timeout(marked, 1_000), { times: 2 });
  expectEqual<typeof kept, Op<number, Flaky | TimeoutLimitError, { readonly id: number }>>();

  return [
    // @ts-expect-error -- markTheOpIdempotent: one more argument is expected
    retry(limited, { times: 2 }),
    kept,
    retry(plain, { times: 2 }),
    retry(noFailure, { times: 2 }),
    retry(anyFailure, { times: 2 }),
    // @ts-expect-error -- markTheOpIdempotent: one more argument is expected
    retry(timeout(marked, 1_000, { orElse: () => timedOutOnly }), { times: 2 }),
    // @ts-expect-error -- nothing is assignable to never
    retry(limited, { times: 2 }, true),
  ];
});
