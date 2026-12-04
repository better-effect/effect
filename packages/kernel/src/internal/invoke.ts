/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design */
import type { OpResult, Result } from '../result.ts';

export const MAX_SYNC_DEPTH = 1000;

let depth = 0;

// eslint-disable-next-line @better-effect/no-comments -- publicExports is not wired for the kernel until #1158; delete this line then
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
    return Promise.resolve().then(async () => direct(await op(deps, ctx)));
  }
  depth += 1;
  try {
    return op(deps, ctx).then(direct);
  } catch (thrown) {
    return rejectWith<A, E>(thrown);
  } finally {
    depth -= 1;
  }
}

function direct<A, E>(result: Result<A, E>): OpResult<A, E> {
  if (result.kind === 'ok' || result.kind === 'failure') return result;
  throw result.kind === 'defect' ? result.defect : result.reason;
}

function rejectWith<A, E>(reason: unknown): Promise<OpResult<A, E>> {
  return new Promise<OpResult<A, E>>((_resolve, reject) => {
    reject(reason);
  });
}
