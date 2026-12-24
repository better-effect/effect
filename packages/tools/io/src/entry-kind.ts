import type { Dirent, Stats } from 'node:fs';
import type { EntryKind } from './airlocks/io.ts';

export function kindOfEntry(entry: Dirent | Stats): EntryKind {
  if (entry.isSymbolicLink()) return 'link';
  if (entry.isDirectory()) return 'directory';
  return entry.isFile() ? 'file' : 'missing';
}
