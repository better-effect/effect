import { existsSync, readFileSync } from 'node:fs';
import { airlockSync, NamedError, notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';

export class BorderConfigError extends NamedError('BorderConfigError')<{
  readonly message: string;
  readonly file: string;
}> {}

function configError(file: string, problem: string, thrown: unknown): BorderConfigError {
  const detail = errorMessage(thrown);
  return new BorderConfigError({ file, message: `${problem} (${detail})` });
}

export const listProjectFolders: (dir: string) => readonly string[] = notImplemented;

export function hasEntry(file: string): boolean {
  return existsSync(file);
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
