import { NamedError } from '@better-effect/kernel';

export class WorkerReportError extends NamedError('WorkerReportError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}
