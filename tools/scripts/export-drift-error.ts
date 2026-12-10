import { NamedError } from '@better-effect/core';

export class TreeError extends NamedError('TreeError')<{
  readonly message: string;
  readonly checkout: boolean;
}> {}
