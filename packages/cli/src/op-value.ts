import { panic, run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';

export function valueOfResult<Value, Failure>(result: Result<Value, Failure>): Value {
  switch (result.kind) {
    case 'ok':
      return result.value;
    case 'failure':
      return panic(result.error);
    case 'defect':
      return panic(result.defect);
    case 'aborted':
      return panic(result.reason);
    default:
      return result satisfies never;
  }
}

export async function valueOfOp<Value>(target: Op<Value>): Promise<Value> {
  return valueOfResult(await run(target));
}

export function valuedOp<Args extends readonly unknown[], Value>(
  build: (...args: Args) => Op<Value>,
): (...args: Args) => Promise<Value> {
  return async (...args) => valueOfOp(build(...args));
}
