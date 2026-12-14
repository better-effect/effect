import { run, unwrap } from '@better-effect/core';
import type { Op } from '@better-effect/core';

export async function promiseOfOp<Value>(target: Op<Value>): Promise<Value> {
  return unwrap(await run(target));
}

export function promisedOp<Args extends readonly unknown[], Value>(
  build: (...args: Args) => Op<Value>,
): (...args: Args) => Promise<Value> {
  return async (...args) => promiseOfOp(build(...args));
}
