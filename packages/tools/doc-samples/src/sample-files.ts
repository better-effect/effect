import { globSync } from 'node:fs';
import path from 'node:path';

export function sampleFiles(root: string, globs: readonly string[]): readonly string[] {
  return globSync([...globs], { cwd: root })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => !file.split('/').includes('node_modules'))
    .toSorted();
}
