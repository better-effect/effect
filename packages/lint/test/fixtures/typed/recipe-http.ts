import type { Op } from '@better-effect/core';

export type FailureTag<E> = E extends { readonly _tag: infer T extends string } ? T : never;

export type FailureMap<E> = {
  readonly [K in FailureTag<E>]: number | ((error: Extract<E, { readonly _tag: K }>) => Response);
};

export interface OpRouteOptions<E> {
  readonly failures: FailureMap<E>;
}

export declare function opRoute<A, E, D>(
  op: Op<A, E, D>,
  options: OpRouteOptions<E>,
): (request: Request) => Promise<Response>;
