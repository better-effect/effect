import { NamedError } from '@better-effect/kernel';

export class ExceptionsError extends NamedError('ExceptionsError')<{
  readonly message: string;
}> {}
