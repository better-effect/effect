import { execFileSync } from 'node:child_process';
import type { ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { GlobalProbeError } from '../errors.ts';

function failureOf(thrown: unknown): GlobalProbeError {
  const message = thrown instanceof Error ? thrown.message : String(thrown);
  return new GlobalProbeError(message, { cause: thrown });
}

export function execProbe<E>(
  file: string,
  args: readonly string[],
  options: ExecFileSyncOptionsWithStringEncoding,
  toFailure: (thrown: unknown) => E | undefined,
): SyncResult<string, E> {
  return airlockSync(() => execFileSync(file, [...args], options), toFailure);
}

export function readJsonFile<E>(
  file: string,
  toFailure: (thrown: unknown) => E | undefined,
): SyncResult<unknown, E> {
  return airlockSync((): unknown => JSON.parse(readFileSync(file, 'utf8')), toFailure);
}

export function parseJsonText<E>(
  text: string,
  toFailure: (thrown: unknown) => E | undefined,
): SyncResult<unknown, E> {
  return airlockSync((): unknown => JSON.parse(text), toFailure);
}

function packageDirectories(
  packagesDir: string,
  groups: readonly string[],
  manifestFile: string,
): readonly string[] {
  return groups
    .filter((group) => existsSync(join(packagesDir, group)))
    .flatMap((group) =>
      readdirSync(join(packagesDir, group), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(group, entry.name)),
    )
    .filter((directory) => existsSync(join(packagesDir, directory, manifestFile)));
}

export function listPackageDirectories(
  packagesDir: string,
  groups: readonly string[],
  manifestFile: string,
): SyncResult<readonly string[], GlobalProbeError> {
  return airlockSync(() => packageDirectories(packagesDir, groups, manifestFile), failureOf);
}

export function pathExists(file: string): SyncResult<boolean, GlobalProbeError> {
  return airlockSync(() => existsSync(file), failureOf);
}
