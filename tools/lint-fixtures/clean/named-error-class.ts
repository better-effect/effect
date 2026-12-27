import { NamedError } from '@better-effect/core';

export class FixtureLookupError extends NamedError('FixtureLookupError')<{
  readonly key: string;
}> {}
