import { existsSync, readFileSync } from 'node:fs';
import { airlockSync, NamedError } from '@better-effect/kernel';
import type { NamedErrorConstructor, SyncResult } from '@better-effect/kernel';

const BorderConfigBase: NamedErrorConstructor<'BorderConfigError'> = Object.freeze(
  NamedError('BorderConfigError'),
);

export class BorderConfigError extends BorderConfigBase<{
  readonly message: string;
  readonly file: string;
}> {}

function configError(file: string, problem: string, thrown: unknown): BorderConfigError {
  const detail = thrown instanceof Error ? thrown.message : String(thrown);
  return new BorderConfigError({ file, message: `${problem} (${detail})` });
}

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
