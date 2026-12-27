import { NamedError } from '@better-effect/kernel';

export class ApiSpecTypesError extends NamedError('ApiSpecTypesError')<{
  readonly message: string;
}> {}
