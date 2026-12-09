import { NamedError } from '@better-effect/core';

export class PackageCheckError extends NamedError('PackageCheckError')<{
  readonly message: string;
  readonly code: string | undefined;
}> {}
