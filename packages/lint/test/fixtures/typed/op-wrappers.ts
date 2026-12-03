// A local module between a typed rule fixture and core: it re-exports `op` and declares a combinator
// with the return shape of the combinators of core.
import type { Op } from '@better-effect/core';

export { op } from '@better-effect/core';
export declare function softened<A, E, R>(
  target: Op<A, E, R>,
  ms: number,
): NoInfer<Op<A, E | Error, R>>;
