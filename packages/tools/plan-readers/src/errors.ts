import { NamedError } from '@better-effect/kernel';

export class PlanReadersError extends NamedError('PlanReadersError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}
