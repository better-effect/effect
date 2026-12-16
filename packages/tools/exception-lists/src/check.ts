import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { listsInFileName, listsInSource } from './detect.ts';
import type { DetectedList, GateConfig, KnownList } from './model.ts';
import { formatGoneScript, formatNewScript, goneScripts, newScripts } from './new-scripts.ts';
import { formatStale, formatUnknown, staleLists, unknownLists } from './report.ts';
import { walk } from './walk.ts';

const isSource = (name: string): boolean => name.endsWith('.ts') && !name.endsWith('.d.ts');

function knownListOf(value: unknown): KnownList | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const field = (key: string): unknown => Reflect.get(value, key);
  const [file, name, removedBy, rule] = ['file', 'name', 'removedBy', 'rule'].map(field);
  if (typeof file !== 'string' || typeof name !== 'string' || typeof removedBy !== 'string') {
    return undefined;
  }
  return typeof rule === 'string' ? { file, name, removedBy, rule } : { file, name, removedBy };
}

function jsonArray(root: string, file: string): readonly unknown[] {
  const parsed: unknown = JSON.parse(readFileSync(path.join(root, file), 'utf8'));
  return Array.isArray(parsed) ? parsed : [];
}

export function knownLists(root: string, config: GateConfig): readonly KnownList[] {
  return jsonArray(root, config.knownLists).flatMap((item) => knownListOf(item) ?? []);
}

export function knownScripts(root: string, config: GateConfig): readonly string[] {
  return jsonArray(root, config.knownScripts).filter(
    (item): item is string => typeof item === 'string',
  );
}

export function detectLists(root: string, config: GateConfig): readonly DetectedList[] {
  return walk(root, '.', config.skipped).flatMap((file) => [
    ...listsInFileName(file),
    ...(isSource(file)
      ? listsInSource(file, readFileSync(path.join(root, file), 'utf8'), config.settingFactory)
      : []),
  ]);
}

export function checkLists(
  root: string,
  config: GateConfig,
  known: readonly KnownList[] = knownLists(root, config),
): readonly string[] {
  const detected = detectLists(root, config);
  return [
    ...unknownLists(detected, known).map(formatUnknown),
    ...staleLists(detected, known).map((list) => formatStale(list, config.knownLists)),
  ];
}

export function presentScripts(root: string, config: GateConfig): readonly string[] {
  return existsSync(path.join(root, config.scripts))
    ? walk(root, config.scripts, ['node_modules'])
    : [];
}

export function checkScripts(
  root: string,
  config: GateConfig,
  known: readonly string[] = knownScripts(root, config),
): readonly string[] {
  const present = presentScripts(root, config);
  return [
    ...newScripts(present, known).map((file) => formatNewScript(file, config.scripts)),
    ...goneScripts(present, known).map((file) => formatGoneScript(file, config.knownScripts)),
  ];
}

export function check(root: string, config: GateConfig): readonly string[] {
  return [...checkLists(root, config), ...checkScripts(root, config)];
}
