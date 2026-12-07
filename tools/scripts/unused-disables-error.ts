import { NamedError } from '@better-effect/core';

export class UnusedDisablesSetupError extends NamedError('UnusedDisablesSetupError')<{
  readonly message: string;
}> {}
