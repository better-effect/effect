import { NamedError } from '@better-effect/core';

export class DocsNavError extends NamedError('DocsNavError')<{
  readonly message: string;
}> {}
