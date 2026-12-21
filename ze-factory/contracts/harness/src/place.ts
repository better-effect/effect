import path from 'node:path';
import type { HarnessPlace } from './contract.ts';

export const ADD_DIR = '--add-dir';

export function rootOf(place: HarnessPlace | undefined): string | undefined {
  return place !== undefined && path.isAbsolute(place.root) ? place.root : undefined;
}

export function foldersOf(place: HarnessPlace | undefined): readonly string[] {
  if (place === undefined) return [];
  return [...new Set(place.writable.filter((folder) => path.isAbsolute(folder)))];
}

export function addDirsOf(place: HarnessPlace | undefined): readonly string[] {
  return foldersOf(place).flatMap((folder) => [ADD_DIR, folder]);
}

export function rootWordsOf(place: HarnessPlace | undefined, flag?: string): readonly string[] {
  const root = rootOf(place);
  if (root === undefined) return [];
  return flag === undefined ? [root] : [flag, root];
}
