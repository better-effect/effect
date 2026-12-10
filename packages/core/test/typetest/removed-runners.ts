import { airlock } from '../../src/index.ts';
import { expectType } from '../../../kernel/test/support/expect-type.ts';

// @ts-expect-error -- runOrThrow is not exported any more
export type { runOrThrow } from '../../src/index.ts';
// @ts-expect-error -- OpFailure is not exported any more
export type { OpFailure } from '../../src/index.ts';
// @ts-expect-error -- fromPromise is replaced by airlock
export type { fromPromise } from '../../src/index.ts';
// @ts-expect-error -- Outcome is gone, Result is the one result type
export type { Outcome } from '../../src/index.ts';

expectType<typeof airlock>()(airlock);
