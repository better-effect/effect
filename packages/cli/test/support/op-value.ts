import { run, unwrap } from '@better-effect/core';
import type { Op } from '@better-effect/core';

export async function valueOfOp<Value>(target: Op<Value>): Promise<Value> {
  return unwrap(await run(target));
}

export function valuedOp<Args extends readonly unknown[], Value>(
  build: (...args: Args) => Op<Value>,
): (...args: Args) => Promise<Value> {
  return async (...args) => valueOfOp(build(...args));
}
