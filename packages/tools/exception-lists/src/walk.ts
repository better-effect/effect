import { readdirSync } from 'node:fs';
import path from 'node:path';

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
