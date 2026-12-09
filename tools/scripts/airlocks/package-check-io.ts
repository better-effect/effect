import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { airlock, ok, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { PackageCheckError } from '../package-check-error.ts';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';

const MISSING_CODE = 'ENOENT';
const NOT_DIRECTORY_CODE = 'ENOTDIR';
const ABSENT_SLOT_CODES: readonly (string | undefined)[] = Object.freeze([
  MISSING_CODE,
  NOT_DIRECTORY_CODE,
]);

function classified(thrown: unknown): PackageCheckError {
  const message = errorMessage(thrown);
  return new PackageCheckError({ message, code: errorCode(thrown) });
}

async function attempt<A>(read: () => A): Promise<Result<A, PackageCheckError>> {
  const door = airlock({ classify: classified, retryOnError: false });
  return run(door(read));
}

export async function listDirectory(
  folder: string,
): Promise<Result<readonly string[], PackageCheckError>> {
  const listed = await attempt(() => readdirSync(folder));
  if (listed.kind !== 'failure') return listed;
  if (listed.error.code === MISSING_CODE) return ok([]);
  if (listed.error.code !== NOT_DIRECTORY_CODE) return listed;
  const there = await attempt(() => existsSync(folder));
  if (there.kind !== 'ok') return there;
  return there.value ? listed : ok([]);
}

export async function hasDirectoryEntry(file: string): Promise<Result<boolean, PackageCheckError>> {
  const looked = await attempt(() => lstatSync(file));
  if (looked.kind === 'ok') return ok(true);
  if (looked.kind !== 'failure') return looked;
  return ABSENT_SLOT_CODES.includes(looked.error.code) ? ok(false) : looked;
}

export async function readJson(file: string): Promise<Result<unknown, PackageCheckError>> {
  return attempt((): unknown => JSON.parse(readFileSync(file, 'utf8')));
}
