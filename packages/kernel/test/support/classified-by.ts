import { airlock } from '../../src/airlock.ts';
import type { Op } from '../../src/types.ts';

export function classifiedBy<A, E>(
  classify: (thrown: unknown) => E,
  call: () => PromiseLike<A> | A,
): Op<A, E> {
  return airlock({ classify })(call);
}
