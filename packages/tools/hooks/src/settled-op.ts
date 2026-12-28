import { causeOf, panic } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';

export async function settledOp<A>(
  ended: Promise<Result<A, ScriptIoError>>,
  fail: (error: ScriptIoError) => never,
): Promise<A> {
  const result = await ended;
  if (result.kind === 'ok') return result.value;
  return result.kind === 'failure' ? fail(result.error) : panic(causeOf(result));
}
