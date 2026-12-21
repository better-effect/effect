import { airlock, panic } from '@better-effect/core';
import type { Airlock, Op } from '@better-effect/core';
import { untilAborted } from '../until-aborted.ts';

const guard: Airlock<never> = Object.freeze(
  airlock<never>({ classify: panic, retryOnError: false }),
);

export function guarded<A>(call: () => A | PromiseLike<A>): Op<Awaited<A>> {
  return guard(async (signal): Promise<Awaited<A>> => await untilAborted(signal, call()));
}
