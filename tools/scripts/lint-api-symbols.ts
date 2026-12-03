// What the `lint:api` reader and its rules both ask about files. A rule imports from here, never a value
// from `lint-api.ts`, which imports the rules.
import path from 'node:path';

/** The path of `file` from `root`, with `/` separators. */
export function relativeFile(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}
