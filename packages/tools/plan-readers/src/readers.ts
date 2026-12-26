import path from 'node:path';
import { API_REPORT_GENERATOR, DOC_PAGES_GENERATOR } from './configs.ts';
import type { Edge, GeneratedRule, RepositoryIndex } from './repository.ts';

export interface Reader {
  readonly path: string;
  readonly reason: string;
}

export const LINE_PREFIX = 'plan-readers:';
export const FIX_LINE =
  'Fix: add a file block for each, or one line in "Readers" that says why it stays green.';
const NAME_MINIMUM = 4;
const DEFAULT_NAME = 'default';
const SPEC_SUFFIX = '.spec.ts';

type Finder = (changed: string, index: RepositoryIndex) => readonly Reader[];

function importersOf(
  start: string,
  index: RepositoryIndex,
  follows: (edge: Edge) => boolean,
): ReadonlySet<string> {
  const backwards = new Map<string, string[]>();
  for (const edge of index.edges) {
    if (!follows(edge)) continue;
    const from = backwards.get(edge.to);
    if (from === undefined) backwards.set(edge.to, [edge.from]);
    else from.push(edge.from);
  }
  const found = new Set([start]);
  for (const file of found) {
    for (const from of backwards.get(file) ?? []) found.add(from);
  }
  return found;
}

function reexportersOf(changed: string, index: RepositoryIndex): ReadonlySet<string> {
  return importersOf(changed, index, (edge) => edge.kind === 'reexport');
}

function importers(changed: string, index: RepositoryIndex): readonly Reader[] {
  return index.edges
    .filter((edge) => edge.to === changed)
    .map((edge) => ({
      path: edge.from,
      reason: `${edge.kind === 'import' ? 'imports' : 're-exports'} ${edge.specifier}`,
    }));
}

function namingSpecs(changed: string, index: RepositoryIndex): readonly Reader[] {
  const names = (index.exports.get(changed) ?? [])
    .filter((name) => name.length >= NAME_MINIMUM && name !== DEFAULT_NAME)
    .toSorted();
  const entries = reexportersOf(changed, index);
  const through = index.edges
    .filter((edge) => edge.kind === 'import' && edge.to !== changed && entries.has(edge.to))
    .filter((edge) => edge.from.endsWith(SPEC_SUFFIX))
    .toSorted((left, right) => left.to.localeCompare(right.to, 'en'));
  return through.flatMap((edge) => {
    const words = index.words.get(edge.from);
    const name = names.find((candidate) => words?.has(candidate) === true);
    return name === undefined
      ? []
      : [{ path: edge.from, reason: `names ${name} (via ${edge.to})` }];
  });
}

function configReaders(changed: string, index: RepositoryIndex): readonly Reader[] {
  const covers = (glob: string): boolean => path.posix.matchesGlob(changed, glob);
  return index.configs.flatMap((config) => {
    const excluded = config.excludes.some((glob) => covers(glob));
    const name = config.names.find(
      (candidate) => candidate === changed || (!excluded && covers(candidate)),
    );
    return name === undefined ? [] : [{ path: config.path, reason: `names ${name}` }];
  });
}

function packageOf(file: string, index: RepositoryIndex): string | undefined {
  return [...index.entries.keys()]
    .filter((folder) => file.startsWith(`${folder}/`))
    .toSorted((left, right) => right.length - left.length)
    .at(0);
}

function packageFiles(
  folder: string,
  rule: GeneratedRule,
  index: RepositoryIndex,
): readonly string[] {
  return [...index.tracked].filter(
    (file) => file.startsWith(`${folder}/`) && path.posix.matchesGlob(file, rule.pattern),
  );
}

function kebabCase(name: string): string {
  return name
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replaceAll(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replaceAll('_', '-')
    .toLowerCase();
}

function docPages(
  changed: string,
  folder: string,
  entry: string,
  files: readonly string[],
  index: RepositoryIndex,
): readonly Reader[] {
  const published = new Set(index.exports.get(entry));
  return (index.exports.get(changed) ?? [])
    .filter((name) => name !== DEFAULT_NAME && published.has(name))
    .flatMap((name) => {
      const page = `${kebabCase(name)}.md`;
      return files
        .filter((file) => file.startsWith(`${folder}/`) && path.posix.basename(file) === page)
        .map((file) => ({ path: file, reason: `doc page of ${name}` }));
    });
}

function packageGenerated(
  changed: string,
  rule: GeneratedRule,
  index: RepositoryIndex,
): readonly Reader[] {
  const folder = packageOf(changed, index);
  if (folder === undefined) return [];
  const entry = index.entries.get(folder);
  if (entry === undefined || !reexportersOf(changed, index).has(entry)) return [];
  const files = packageFiles(folder, rule, index);
  if (rule.generator === DOC_PAGES_GENERATOR) {
    return docPages(changed, folder, entry, files, index);
  }
  const reason = `api report of ${path.posix.basename(folder)}`;
  return files.map((file) => ({ path: file, reason }));
}

function scriptGenerated(
  rule: GeneratedRule,
  reached: ReadonlySet<string>,
  index: RepositoryIndex,
): readonly Reader[] {
  if (!rule.scripts.some((script) => reached.has(script))) return [];
  const count = [...index.tracked].filter((file) =>
    path.posix.matchesGlob(file, rule.pattern),
  ).length;
  const files = count === 1 ? 'file' : 'files';
  const reason = `generated by ${rule.generator}, ${String(count)} ${files}`;
  return [{ path: rule.pattern, reason }];
}

function generatedReaders(changed: string, index: RepositoryIndex): readonly Reader[] {
  const reached = importersOf(changed, index, () => true);
  return index.generated.flatMap((rule) => {
    const ofPackage =
      rule.generator === API_REPORT_GENERATOR || rule.generator === DOC_PAGES_GENERATOR;
    return ofPackage
      ? packageGenerated(changed, rule, index)
      : scriptGenerated(rule, reached, index);
  });
}

function kitReexports(changed: string, index: RepositoryIndex): readonly Reader[] {
  const folder = packageOf(changed, index);
  const entry = folder === undefined ? undefined : index.entries.get(folder);
  if (folder === undefined || entry === undefined) return [];
  const reached = reexportersOf(changed, index);
  if (!reached.has(entry)) return [];
  return [...reached]
    .filter((file) => !file.startsWith(`${folder}/`))
    .map((file) => ({ path: file, reason: `re-exports ${entry}: a new export needs its line` }));
}

function mentionReaders(changed: string, index: RepositoryIndex): readonly Reader[] {
  const named = index.mentions.get(changed) ?? [];
  const parts = changed.split('/');
  const nearest = parts
    .map((_part, at) => parts.slice(0, parts.length - 1 - at).join('/'))
    .find((folder) => index.mentions.has(folder));
  const scanning = nearest === undefined ? [] : (index.mentions.get(nearest) ?? []);
  return [
    ...named.map((file) => ({ path: file, reason: 'holds this path as text' })),
    ...scanning.map((file) => ({
      path: file,
      reason: `holds the folder ${nearest ?? ''} as text`,
    })),
  ];
}

const FINDERS: readonly Finder[] = Object.freeze([
  importers,
  namingSpecs,
  configReaders,
  generatedReaders,
  kitReexports,
  mentionReaders,
]);

function sortedByPath(readers: readonly Reader[]): readonly Reader[] {
  return readers.toSorted((left, right) => left.path.localeCompare(right.path, 'en'));
}

export function findReaders(changed: readonly string[], index: RepositoryIndex): readonly Reader[] {
  const present = changed.filter((file) => index.tracked.has(file)).toSorted();
  const found = new Map<string, Reader>();
  const inRuleOrder = FINDERS.flatMap((finder) =>
    present.flatMap((file) => finder(file, index).filter((reader) => reader.path !== file)),
  );
  for (const reader of inRuleOrder) {
    if (!found.has(reader.path)) found.set(reader.path, reader);
  }
  return sortedByPath([...found.values()]);
}

export function renderReport(
  changed: readonly string[],
  missing: readonly Reader[],
  guide: string,
): readonly string[] {
  const subject =
    changed.length === 1
      ? `${changed[0] ?? ''} has`
      : `${String(changed.length)} changed files have`;
  const readers = missing.length === 1 ? 'reader' : 'readers';
  return [
    `${LINE_PREFIX} ${subject} ${String(missing.length)} ${readers} that the plan does not list.`,
    FIX_LINE,
    ...sortedByPath(missing).map((reader) => `  ${reader.path} (${reader.reason})`),
    `Guide: ${guide}`,
  ];
}
