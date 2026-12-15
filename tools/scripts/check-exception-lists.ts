import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { KNOWN_LISTS } from './exception-lists-known.ts';
import type { KnownList } from './exception-lists-known.ts';
import {
  formatStale,
  formatUnknown,
  listsInFileName,
  listsInSource,
  staleLists,
  unknownLists,
} from './exception-lists.ts';
import type { DetectedList } from './exception-lists.ts';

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

const USAGE = 'usage: node tools/scripts/check-exception-lists.ts (no arguments)';
const EXIT_FINDINGS = 1;
const EXIT_USAGE = 2;

const isSource = (name: string): boolean => name.endsWith('.ts') && !name.endsWith('.d.ts');

function walk(root: string, folder: string): readonly string[] {
  return readdirSync(path.join(root, folder), { withFileTypes: true })
    .flatMap((entry) => {
      const relative = path.posix.join(folder, entry.name);
      if (entry.isDirectory())
        return SKIPPED_FOLDERS.includes(entry.name) ? [] : walk(root, relative);
      return entry.isFile() ? [relative] : [];
    })
    .toSorted();
}

export function detectLists(root: string): readonly DetectedList[] {
  return walk(root, '.').flatMap((file) => [
    ...listsInFileName(file),
    ...(isSource(file) ? listsInSource(file, readFileSync(path.join(root, file), 'utf8')) : []),
  ]);
}

export function check(root: string, known: readonly KnownList[] = KNOWN_LISTS): readonly string[] {
  const detected = detectLists(root);
  return [
    ...unknownLists(detected, known).map(formatUnknown),
    ...staleLists(detected, known).map(formatStale),
  ];
}

export function main(args: readonly string[], cwd: string): number {
  if (args.length > 0) {
    console.error(USAGE);
    return EXIT_USAGE;
  }
  const findings = check(cwd);
  if (findings.length === 0) {
    console.log(`exception-lists: ${String(KNOWN_LISTS.length)} known lists, no new list`);
    return 0;
  }
  for (const finding of findings) console.error(finding);
  console.error(`exception-lists: ${String(findings.length)} findings`);
  return EXIT_FINDINGS;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), process.cwd());
}
