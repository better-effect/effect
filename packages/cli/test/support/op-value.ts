import { causeOf, panic, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';

export async function valueOfOp<Value>(target: Op<Value>): Promise<Value> {
  const result = await run(target);
  return result.kind === 'ok' ? result.value : panic(causeOf(result));
}

export function valuedOp<Args extends readonly unknown[], Value>(
  build: (...args: Args) => Op<Value>,
): (...args: Args) => Promise<Value> {
  return async (...args) => valueOfOp(build(...args));
}
