import { panic } from '../panic.ts';
import { causeOf } from '../result.ts';
import type { OpResult, Result } from '../result.ts';

export const MAX_SYNC_DEPTH = 1000;

// eslint-disable-next-line local/no-module-state -- the one process-wide counter that bounds nested synchronous invokes (DL-159, DL-183)
let depth = 0;

/**
 * Calls an op with the deps and the context that the caller gives, both unchanged.
 *
 * @internal
 * @see https://better-effect.dev/api/core/Op
 */
// eslint-disable-next-line @typescript-eslint/promise-function-async -- return the trampoline chain directly and restore depth before settlement
export function invoke<A, E, D, C>(
  op: (deps: D, ctx?: C) => Promise<Result<A, E>>,
  deps: D,
  ctx: C | undefined,
): Promise<OpResult<A, E>> {
  if (depth >= MAX_SYNC_DEPTH) {
    // eslint-disable-next-line promise/prefer-await-to-then -- the trampoline keeps the settlement order of the chain
    return Promise.resolve().then(async () => direct(await op(deps, ctx)));
  }
  depth += 1;
  try {
    // eslint-disable-next-line promise/prefer-await-to-then -- the trampoline keeps the settlement order of the chain
    return op(deps, ctx).then(direct);
  } catch (error) {
    return rejectWith<A, E>(error);
  } finally {
    depth -= 1;
  }
}

function direct<A, E>(result: Result<A, E>): OpResult<A, E> {
  if (result.kind === 'ok' || result.kind === 'failure') return result;
  return panic(causeOf(result));
}

// eslint-disable-next-line @typescript-eslint/promise-function-async -- keep synchronous failures on the same rejection turn
function rejectWith<A, E>(reason: unknown): Promise<OpResult<A, E>> {
  return new Promise<OpResult<A, E>>((_resolve, reject) => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design
    reject(reason);
  });
}
