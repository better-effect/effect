// Internal call helper: bounds synchronous nesting of op calls so deep recursion cannot overflow the stack.
/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design */
import type { Result } from '../result.ts';

export const MAX_SYNC_DEPTH = 1000;

let depth = 0;

export function invoke<A, E, D, C>(
  target: (deps: D, ctx?: C) => Promise<Result<A, E>>,
  deps: D,
  ctx: C | undefined,
): Promise<Result<A, E>> {
  if (depth >= MAX_SYNC_DEPTH) {
    return Promise.resolve().then(() => target(deps, ctx));
  }
  depth += 1;
  try {
    return target(deps, ctx);
  } catch (thrown) {
    return rejectWith<A, E>(thrown);
  } finally {
    depth -= 1;
  }
}

function rejectWith<A, E>(reason: unknown): Promise<Result<A, E>> {
  return new Promise<Result<A, E>>((_resolve, reject) => {
    reject(reason);
  });
}
