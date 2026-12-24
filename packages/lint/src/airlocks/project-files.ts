import { existsSync, readFileSync } from 'node:fs';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { configError } from '../kit/border-config-error.ts';
import type { BorderConfigError } from '../kit/border-config-error.ts';

export function hasEntry(file: string): SyncResult<boolean, BorderConfigError> {
  return airlockSync(
    () => existsSync(file),
    (thrown) => configError(file, 'cannot be checked', thrown),
  );
}

export function readProjectFile(file: string): SyncResult<string | undefined, BorderConfigError> {
  return airlockSync(
    () => (existsSync(file) ? readFileSync(file, 'utf8') : undefined),
    (thrown) => configError(file, 'cannot be read', thrown),
  );
}

export function parseJsonText(text: string, file: string): SyncResult<unknown, BorderConfigError> {
  return airlockSync(
    (): unknown => JSON.parse(text),
    (thrown) => configError(file, 'is not valid JSON', thrown),
  );
}
