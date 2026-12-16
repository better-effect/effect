import { NamedError } from '../../src/index.ts';

export class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}
export class DbError extends NamedError('DbError')<{ readonly cause: unknown }> {}
export class Forbidden extends NamedError('Forbidden') {}

export async function entryNamespace(): Promise<Record<string, unknown>> {
  return { ...(await import('../../src/index.ts')) };
}
