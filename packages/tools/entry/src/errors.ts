import { NamedError } from '@better-effect/kernel';

export class RepoRootNotFoundError extends NamedError('RepoRootNotFoundError')<{
  readonly cwd: string;
  readonly message: string;
}> {}
