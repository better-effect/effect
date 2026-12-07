import { unwrap } from '@better-effect/core';

export function rethrow(cause: unknown): never {
  return unwrap<never, never>({ kind: 'defect', defect: cause });
}
