import { NamedError } from '@better-effect/core';

export class ExportMigrationError extends NamedError('ExportMigrationError')<{
  readonly message: string;
}> {}
