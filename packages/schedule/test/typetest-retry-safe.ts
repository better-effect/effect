/* rslint-disable @typescript-eslint/no-unused-vars -- compile-time fixture: values exist only to be checked by the type checker */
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
declare const anyFailure: Op<number, any, { readonly id: number }>; // rslint-disable-line @typescript-eslint/no-explicit-any -- the any-typed failure edge is the scenario
declare const timedOutOnly: Op<number, TimeoutLimitError, { readonly id: number }>;

typeOnly(() => {
  /* eslint-disable @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run */
  // @ts-expect-error -- markTheOpIdempotent: one more argument is expected
  retry(timeout(plain, 1_000), { times: 2 });
  /* eslint-enable @better-effect/no-floating-op */

  const kept = retry(timeout(marked, 1_000), { times: 2 });
  expectEqual<typeof kept, Op<number, Flaky | TimeoutLimitError, { readonly id: number }>>();

  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  retry(plain, { times: 2 });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  retry(noFailure, { times: 2 });

  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  retry(anyFailure, { times: 2 });

  /* eslint-disable @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run */
  // @ts-expect-error -- markTheOpIdempotent: one more argument is expected
  retry(timeout(marked, 1_000, { orElse: () => timedOutOnly }), { times: 2 });
  /* eslint-enable @better-effect/no-floating-op */

  /* eslint-disable @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run */
  /* oxlint-disable @better-effect/suggest-extract -- the repeated call is the scenario itself */
  // @ts-expect-error -- nothing is assignable to never
  retry(timeout(plain, 1_000), { times: 2 }, true);
  /* eslint-enable @better-effect/no-floating-op */
  /* oxlint-enable @better-effect/suggest-extract */
});
