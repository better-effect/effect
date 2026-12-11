import { NamedError } from '@better-effect/core';

export class ScriptIoError extends NamedError('ScriptIoError')<{
  readonly message: string;
  readonly code?: string | undefined;
}> {}
