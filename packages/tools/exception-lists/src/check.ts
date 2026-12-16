import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { listsInFileName, listsInSource } from './detect.ts';
import { KNOWN_LISTS } from './known-lists.ts';
import { KNOWN_SCRIPTS_FILE, SCRIPTS_FOLDER } from './model.ts';
import type { DetectedList, KnownList } from './model.ts';
import { formatGoneScript, formatNewScript, goneScripts, newScripts } from './new-scripts.ts';
import { formatStale, formatUnknown, staleLists, unknownLists } from './report.ts';
import { SKIPPED_FOLDERS, walk } from './walk.ts';

const isSource = (name: string): boolean => name.endsWith('.ts') && !name.endsWith('.d.ts');

export function detectLists(root: string): readonly DetectedList[] {
  return walk(root, '.', SKIPPED_FOLDERS).flatMap((file) => [
    ...listsInFileName(file),
    ...(isSource(file) ? listsInSource(file, readFileSync(path.join(root, file), 'utf8')) : []),
  ]);
}

export function checkLists(
  root: string,
  known: readonly KnownList[] = KNOWN_LISTS,
): readonly string[] {
  const detected = detectLists(root);
  return [
    ...unknownLists(detected, known).map(formatUnknown),
    ...staleLists(detected, known).map(formatStale),
  ];
}

export function presentScripts(root: string): readonly string[] {
  return existsSync(path.join(root, SCRIPTS_FOLDER))
    ? walk(root, SCRIPTS_FOLDER, ['node_modules'])
    : [];
}

export function knownScripts(root: string): readonly string[] {
  const parsed: unknown = JSON.parse(readFileSync(path.join(root, KNOWN_SCRIPTS_FILE), 'utf8'));
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === 'string')
    : [];
}

export function checkScripts(
  root: string,
  known: readonly string[] = knownScripts(root),
): readonly string[] {
  const present = presentScripts(root);
  return [
    ...newScripts(present, known).map(formatNewScript),
    ...goneScripts(present, known).map(formatGoneScript),
  ];
}

export function check(root: string): readonly string[] {
  return [...checkLists(root), ...checkScripts(root)];
}
