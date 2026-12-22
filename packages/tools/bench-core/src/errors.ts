import { NamedError } from '@better-effect/kernel';

export class BenchError extends NamedError('BenchError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}
