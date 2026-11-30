// Minimal route recipe for the typed recipe rules (no-unmapped-failure, no-leaky-failure-body), written for this repository.
import type { Op } from '@better-effect/core';

/** Tag of every member of a failure union. */
export type FailureTag<E> = E extends { readonly _tag: infer T extends string } ? T : never;

/** One entry per failure tag: a status number or a function that builds the response. */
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
