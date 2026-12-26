import { NamedError } from '@better-effect/kernel';

export class RuleFindingsError extends NamedError('RuleFindingsError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}
