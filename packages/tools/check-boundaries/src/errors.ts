import { NamedError } from '@better-effect/kernel';

export class BoundaryCheckError extends NamedError('BoundaryCheckError')<{
  readonly message: string;
}> {}
