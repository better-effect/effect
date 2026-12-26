import { causeOf, unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';

export const NO_FAILURE_TEXT = 'no failure';

export function valueOf<A, E>(result: Result<A, E>): A {
  if (result.kind === 'ok') return result.value;
  return unreachable(`expected ok, got ${result.kind}: ${errorMessage(causeOf(result))}`);
}

export function messageOf<A>(result: Result<A, { readonly message: string }>): string {
  return result.kind === 'failure' ? result.error.message : NO_FAILURE_TEXT;
}
