import type { Result } from '@better-effect/core';

export const NO_FAILURE_TEXT = 'no failure';

export function messageOf<A>(result: Result<A, { readonly message: string }>): string {
  return result.kind === 'failure' ? result.error.message : NO_FAILURE_TEXT;
}
