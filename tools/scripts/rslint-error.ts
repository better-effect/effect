import { NamedError } from '@better-effect/core';

export class RslintStartError extends NamedError('RslintStartError')<{
  readonly message: string;
}> {}
