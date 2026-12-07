/* eslint-disable @typescript-eslint/no-unused-vars -- compile-time fixture: values exist only to be checked by the type checker */
import { idempotent } from '../src/idempotent.ts';
import type { Idempotent } from '../src/idempotent.ts';
import { timeout } from '../src/timeout.ts';
import type { TimeoutLimitError } from '../../kernel/src/named-error.ts';
import type { Op } from '../../kernel/src/types.ts';
import {
  expectAssignable,
  expectEqual,
  expectNotAssignable,
  typeOnly,
} from '../../kernel/test/support/expect-type.ts';

declare const plain: Op<number, string, { readonly id: number }>;

typeOnly(() => {
  const marked = idempotent(plain);
  expectEqual<typeof marked, Op<number, string, { readonly id: number }> & Idempotent>();

  const kept = timeout(marked, 10);
  expectEqual<
    typeof kept,
    Op<number, string | TimeoutLimitError, { readonly id: number }> & Idempotent
  >();

  const unmarked = timeout(plain, 10);
  expectEqual<typeof unmarked, Op<number, string | TimeoutLimitError, { readonly id: number }>>();
  expectNotAssignable<Idempotent, typeof unmarked>();

  const withFallback = timeout(marked, 10, { orElse: () => plain });
  expectNotAssignable<Idempotent, typeof withFallback>();
  expectAssignable<Idempotent, typeof kept>();

  // @ts-expect-error -- the marker is read-only
  marked.idempotent = true;
  // @ts-expect-error -- a number is not an op
  idempotent(42);
  // @ts-expect-error -- a plain object is not an op
  idempotent({});
});
