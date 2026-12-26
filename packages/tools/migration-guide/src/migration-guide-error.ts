import { NamedError } from '@better-effect/core';

export class MigrationGuideError extends NamedError('MigrationGuideError')<{
  readonly message: string;
}> {}
