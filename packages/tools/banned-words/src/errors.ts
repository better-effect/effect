import { NamedError } from '@better-effect/kernel';

export class AllowListError extends NamedError('AllowListError')<{
  readonly message: string;
}> {}
