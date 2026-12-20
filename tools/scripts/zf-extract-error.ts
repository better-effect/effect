import { NamedError } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';

export class ExtractError extends NamedError('ExtractError')<{ readonly message: string }> {}

export function extractFailureOf(thrown: unknown): ExtractError {
  return new ExtractError({ message: errorMessage(thrown) });
}
