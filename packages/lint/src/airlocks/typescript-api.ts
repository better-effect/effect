import { airlockSync, NamedError } from '@better-effect/kernel';

export class TypeScriptApiError extends NamedError('TypeScriptApiError')<{
  readonly message: string;
  readonly cause: unknown;
}> {}

export const TYPESCRIPT_API_FAILED = 'a TypeScript API call failed';

export function readTypeScript<A>(read: () => A): A | undefined {
  const result = airlockSync(
    read,
    (thrown) => new TypeScriptApiError({ message: TYPESCRIPT_API_FAILED, cause: thrown }),
  );
  return result.kind === 'ok' ? result.value : undefined;
}
