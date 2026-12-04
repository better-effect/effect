// Internal call helper: bounds synchronous nesting of op calls so deep recursion cannot overflow the stack.
/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design */
import type { OpResult, Result } from '../result.ts';

export const MAX_SYNC_DEPTH = 1000;

let depth = 0;

export function invoke<A, E, D, C>(
  target: (deps: D, ctx?: C) => Promise<Result<A, E>>,
  deps: D,
  ctx: C | undefined,
): Promise<OpResult<A, E>> {
  if (depth >= MAX_SYNC_DEPTH) {
    return Promise.resolve().then(async () => direct(await target(deps, ctx)));
  }
  depth += 1;
  try {
    return target(deps, ctx).then(direct);
  } catch (thrown) {
    return rejectWith<A, E>(thrown);
  } finally {
    depth -= 1;
  }
}

// An op called directly ends ok or failure; a defect or an abort it reports as data travels as a rejection instead.
function direct<A, E>(result: Result<A, E>): OpResult<A, E> {
  if (result.kind === 'ok' || result.kind === 'failure') return result;
  throw result.kind === 'defect' ? result.defect : result.reason;
}

function rejectWith<A, E>(reason: unknown): Promise<OpResult<A, E>> {
  return new Promise<OpResult<A, E>>((_resolve, reject) => {
    reject(reason);
  });
}
