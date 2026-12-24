import { NamedError } from '@better-effect/kernel';

export class OtelReportError extends NamedError('OtelReportError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class SetupError extends NamedError('SetupError')<{
  readonly message: string;
  readonly code: number;
}> {}
