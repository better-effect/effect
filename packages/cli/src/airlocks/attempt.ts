import { airlock, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';

const capture = Object.freeze(
  airlock({ classify: (thrown: unknown): unknown => thrown, retryOnError: false }),
);

export async function attempt<Value>(
  call: () => PromiseLike<Value> | Value,
): Promise<Result<Value, unknown>> {
  return run(capture(call));
}
