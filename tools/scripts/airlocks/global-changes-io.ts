import { readFileSync } from 'node:fs';
import { airlockSync } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';

export function readJsonFile<E>(
  file: string,
  toFailure: (thrown: unknown) => E | undefined,
): SyncResult<unknown, E> {
  return airlockSync((): unknown => JSON.parse(readFileSync(file, 'utf8')), toFailure);
}
