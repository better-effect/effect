import { readdirSync } from 'node:fs';
import path from 'node:path';

export const SKIPPED_FOLDERS: readonly string[] = Object.freeze([
  '.git',
  '.nx',
  '.astro',
  '.worktrees',
  'node_modules',
  'dist',
  'out-tsc',
  'coverage',
  'fixtures',
  '__fixtures__',
  'lint-fixtures',
]);

export function walk(root: string, folder: string, skipped: readonly string[]): readonly string[] {
  return readdirSync(path.join(root, folder), { withFileTypes: true })
    .flatMap((entry) => {
      const relative = path.posix.join(folder, entry.name);
      if (entry.isDirectory()) {
        return skipped.includes(entry.name) ? [] : walk(root, relative, skipped);
      }
      return entry.isFile() ? [relative] : [];
    })
    .toSorted();
}
