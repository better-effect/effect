import { NamedError } from '@better-effect/core';

export class ApiReportUsageError extends NamedError('ApiReportUsageError')<{
  readonly message: string;
}> {}
