/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design */
import { panic } from '../panic.ts';
import type { OpResult, Result } from '../result.ts';

export const MAX_SYNC_DEPTH = 1000;

let depth = 0;

/**
 * Calls an op with its deps and context and bounds synchronous nesting.
 * @internal
 * @see https://github.com/better-effect/effect/issues/1054
 */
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
  return panic(result.kind === 'defect' ? result.defect : result.reason);
}

function rejectWith<A, E>(reason: unknown): Promise<OpResult<A, E>> {
  return new Promise<OpResult<A, E>>((_resolve, reject) => {
    reject(reason);
  });
}
