import { NamedError, notImplemented } from '@better-effect/kernel';

export class TypeScriptApiError extends NamedError('TypeScriptApiError')<{
  readonly message: string;
  readonly cause: unknown;
}> {}

export const readTypeScript: <A>(read: () => A) => A | undefined = notImplemented;
