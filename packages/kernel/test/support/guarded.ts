import type { airlock } from '../../src/airlock.ts';
import { NamedError } from '../../src/named-error.ts';
import type { Op } from '../../src/types.ts';

export class Slow extends NamedError('Slow')<{ readonly cause: unknown }> {}

export function guardedCall<A>(guard: typeof airlock, call: () => PromiseLike<A> | A): Op<A, Slow> {
  return guard({ classify: (cause) => new Slow({ cause }) })(call);
}
