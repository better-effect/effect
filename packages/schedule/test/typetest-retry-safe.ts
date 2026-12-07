/* eslint-disable @typescript-eslint/no-unused-vars -- compile-time fixture: values exist only to be checked by the type checker */
import { timeout } from '@better-effect/core';
import type { Op, TimeoutLimitError } from '@better-effect/core';
import { retry } from '../src/index.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';

// The marker, spelled structurally (core's own `Idempotent` shape) so this fixture needs no core runtime export.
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
  // [DL-48 DV-38 invalid] unmarked op that can fail with TimeoutLimitError
  // @ts-expect-error markTheOpIdempotent: one more argument is expected
  retry(timeout(plain, 1_000), { times: 2 });

  // [DL-48 DV-38] marked op with TimeoutLimitError
  const kept = retry(timeout(marked, 1_000), { times: 2 });
  expectEqual<typeof kept, Op<number, Flaky | TimeoutLimitError, { readonly id: number }>>();

  // [DL-48 DV-38] failures without TimeoutLimitError are unaffected
  retry(plain, { times: 2 });
  retry(noFailure, { times: 2 });

  // [DL-48 DV-38 exceptional] any-typed failure is not checked
  retry(anyFailure, { times: 2 });

  // [DL-48 DV-38 invalid] a fallback drops the marker; the fallback itself can time out
  // @ts-expect-error markTheOpIdempotent: one more argument is expected
  retry(timeout(marked, 1_000, { orElse: () => timedOutOnly }), { times: 2 });

  // [DL-48 DV-38 invalid] no value can fill the extra argument
  // @ts-expect-error nothing is assignable to never
  retry(timeout(plain, 1_000), { times: 2 }, true);
});
