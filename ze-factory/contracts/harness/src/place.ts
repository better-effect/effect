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

export function rootWordsOf(place: HarnessPlace, flag?: string): readonly string[] {
  const root = rootOf(place);
  if (root === undefined) return [];
  return flag === undefined ? [root] : [flag, root];
}
