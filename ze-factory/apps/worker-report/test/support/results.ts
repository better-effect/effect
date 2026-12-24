import { panic } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';

export const NO_FAILURE_TEXT = 'no failure';

export function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : panic(new Error(`expected ok, got ${result.kind}`));
}

export function messageOf<A>(result: Result<A, { readonly message: string }>): string {
  return result.kind === 'failure' ? result.error.message : NO_FAILURE_TEXT;
}
