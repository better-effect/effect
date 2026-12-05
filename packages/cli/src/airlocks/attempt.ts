import { airlock, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';

export type Attempt<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly error: unknown };

const capture = Object.freeze(
  airlock({ classify: (thrown: unknown): unknown => thrown, retryOnError: false }),
);

function failureOf(result: Exclude<Result<unknown, unknown>, { readonly kind: 'ok' }>): unknown {
  switch (result.kind) {
    case 'failure':
      return result.error;
    case 'defect':
      return result.defect;
    case 'aborted':
      return result.reason;
    default:
      return result satisfies never;
  }
}

export async function attempt<Value>(
  call: () => PromiseLike<Value> | Value,
): Promise<Attempt<Value>> {
  const result = await run(capture(call));
  return result.kind === 'ok'
    ? { ok: true, value: result.value }
    : { ok: false, error: failureOf(result) };
}
