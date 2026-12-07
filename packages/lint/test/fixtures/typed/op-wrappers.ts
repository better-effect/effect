import type { Op } from '@better-effect/core';

export { op } from '@better-effect/core';
export declare function softened<A, E, R>(
  target: Op<A, E, R>,
  ms: number,
): NoInfer<Op<A, E | Error, R>>;
