import { basename, dirname, join, resolve } from 'node:path';
import { homeOf, profileFolderOf } from '@better-effect/zf-model';
import type { HarnessID } from '@better-effect/zf-model';
import type { SyncResult } from '@better-effect/kernel';
import type { Env } from './target.ts';

export const HEAD_SIZE = 65_536;
export const SESSION_NAME: Readonly<RegExp> = Object.freeze(/^[\w-]+$/u);

const DIRECTORY_FIELD: Readonly<RegExp> = Object.freeze(/"cwd":"(?<directory>(?:[^"\\]|\\.)*)"/u);

export interface SessionFiles {
  readonly exists: (path: string) => boolean;
  readonly list: (folder: string) => readonly string[];
  readonly head: (file: string) => string;
  readonly queryDirectory: (database: string, sql: string) => string | undefined;
}

export type SessionDirectory = (
  files: SessionFiles,
  home: string,
  session: string,
  now: number,
  root?: string,
) => string | undefined;

export type RealPath = (target: string) => SyncResult<string, unknown>;

export function realPathOr(realPath: RealPath, target: string): string {
  const found = realPath(target);
  return found.kind === 'ok' ? found.value : target;
}

export function isFileLink(realPath: RealPath, file: string): boolean {
  const inFolder = join(realPathOr(realPath, dirname(file)), basename(file));
  const real = realPathOr(realPath, file);
  return real !== file && real !== inFolder;
}

export function namesByFile(
  realPath: RealPath,
  discovered: readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const found = new Map<string, Set<string>>();
  for (const name of discovered) {
    const real = realPathOr(realPath, name);
    const names = found.get(real) ?? new Set<string>();
    names.add(name);
    if (isFileLink(realPath, name)) names.add(real);
    found.set(real, names);
  }
  return new Map([...found].map(([real, names]) => [real, [...names]]));
}

export function uniqueByRealPath(
  targets: readonly string[],
  realPath: RealPath,
): readonly string[] {
  const keys = targets.map((target) => realPathOr(realPath, target));
  return targets.filter((_, index) => keys.findIndex((key) => key === keys[index]) === index);
}

export function harnessHomeOf(input: {
  readonly named?: string | undefined;
  readonly userHome: string;
  readonly folder: string;
}): string {
  const named = (input.named ?? '').trim();
  return named === '' ? join(input.userHome, input.folder) : named;
}

export function sessionRootsOf(
  harness: { readonly id: HarnessID; readonly variable: string; readonly folder: string },
  env: Env,
  userHome: string,
): readonly string[] {
  const { id, variable, folder } = harness;
  const homes = [
    harnessHomeOf({ named: env[variable], userHome, folder }),
    join(userHome, folder),
    profileFolderOf(homeOf(env, userHome), id),
  ];
  return [...new Set(homes.map((home) => resolve(home, 'sessions')))];
}

export function directoryIn(text: string): string | undefined {
  const found = DIRECTORY_FIELD.exec(text)?.groups?.['directory'];
  return found === undefined ? undefined : found.replaceAll(String.raw`\\`, '\\');
}

export function headDirectory(files: SessionFiles, file: string | undefined): string | undefined {
  return file === undefined ? undefined : directoryIn(files.head(file));
}
