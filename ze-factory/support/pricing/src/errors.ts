import { NamedError } from '@better-effect/kernel';

export class PricingError extends NamedError('PricingError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}
