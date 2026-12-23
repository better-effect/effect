import path from 'node:path';
import type { HarnessPlace } from './contract.ts';

export const ADD_DIR = '--add-dir';

export function rootOf(place: HarnessPlace): string | undefined {
  return path.isAbsolute(place.root) ? place.root : undefined;
}

export function foldersOf(place: HarnessPlace): readonly string[] {
  return [...new Set(place.writable.filter((folder) => path.isAbsolute(folder)))];
}

export function addDirsOf(place: HarnessPlace): readonly string[] {
  return place.confine ? foldersOf(place).flatMap((folder) => [ADD_DIR, folder]) : [];
}

export function extraDirsOf(place: HarnessPlace): readonly string[] {
  return place.confine
    ? foldersOf(place)
        .filter((folder) => folder !== place.root)
        .flatMap((folder) => [ADD_DIR, folder])
    : [];
}

export function rootWordsOf(place: HarnessPlace, flag?: string): readonly string[] {
  const root = rootOf(place);
  if (root === undefined) return [];
  return flag === undefined ? [root] : [flag, root];
}

const UNSAFE_PATH: Readonly<RegExp> = Object.freeze(/["*?[\r\n]/u);
const GUARDED_GIT_FILES: readonly string[] = Object.freeze([
  'commondir',
  'gitdir',
  'config.worktree',
  'config',
]);

export function readOnlyOf(place: HarnessPlace): readonly string[] {
  return [...new Set((place.readOnly ?? []).filter((folder) => path.isAbsolute(folder)))];
}

export function gitDirGuardOf(gitDir: string): readonly string[] {
  return GUARDED_GIT_FILES.map((name) => path.join(gitDir, name));
}

export function isSafePath(folder: string): boolean {
  return !UNSAFE_PATH.test(folder);
}

export function unsafePathWhyOf(place: HarnessPlace): string | undefined {
  const bad = [place.root, ...place.writable, ...(place.readOnly ?? [])].find(
    (folder) => !isSafePath(folder),
  );
  return bad === undefined
    ? undefined
    : `the path ${JSON.stringify(bad)} holds a quote, a star, a question mark, a bracket or a line break`;
}
