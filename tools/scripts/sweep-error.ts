import { NamedError } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';

export class SweepError extends NamedError('SweepError')<{ readonly message: string }> {}

export function sweepFailureOf(thrown: unknown): SweepError {
  return new SweepError({ message: errorMessage(thrown) });
}
