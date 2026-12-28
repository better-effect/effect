import path from 'node:path';
import { isRecord, outcomeMessage } from '@better-effect/kernel/guards';
import { MISSING_CODE, parseJsonSync, readTextSync } from '@better-effect/tools-io/script-io';

export const EXIT_PASS = 0;
export const EXIT_PROBLEMS = 1;
export const EXIT_USAGE = 2;
export const USAGE = 'usage: docs-ci-pins <recipes folder>';

const KINDS = Object.freeze([
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
]);
const SECTIONS_THAT_HOLD_A_PEER = Object.freeze([
  'dependencies',
  'devDependencies',
  'optionalDependencies',
]);
const EXACT_VERSION = Object.freeze(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/u);
const OWN_SCOPE = '@better-effect/';
const WORKSPACE_PROTOCOL = 'workspace:';
const LOCKFILE = 'pnpm-lock.yaml';

type Manifest = Readonly<Record<string, unknown>>;

const unquoted = (text: string): string => text.replace(/^'(.*)'$/u, '$1');

function indentedBlock(lines: readonly string[], header: string, depth: number): readonly string[] {
  const start = lines.findIndex(
    (line) => unquoted(line.trim()) === header && indentOf(line) === depth,
  );
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.trim() !== '' && indentOf(line) <= depth);
  return end === -1 ? rest : rest.slice(0, end);
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function entryOf(lines: readonly string[], name: string): readonly string[] | undefined {
  const at = lines.findIndex(
    (line) => indentOf(line) === 6 && unquoted(line.trim().slice(0, -1)) === name,
  );
  return at === -1 ? undefined : lines.slice(at + 1, at + 3);
}

function fieldOf(entry: readonly string[], field: string): string {
  const prefix = `${field}:`;
  const line = entry.map((text) => text.trim()).find((text) => text.startsWith(prefix));
  return unquoted(line?.slice(prefix.length).trim() ?? '');
}

function lockProblems(
  importerLines: readonly string[],
  kind: string,
  name: string,
  pin: string,
): readonly string[] {
  const sections = kind === 'peerDependencies' ? SECTIONS_THAT_HOLD_A_PEER : [kind];
  const entry = sections
    .map((section) => entryOf(indentedBlock(importerLines, `${section}:`, 4), name))
    .find((found) => found !== undefined);
  if (entry === undefined)
    return [`${name} in ${kind} is missing in ${LOCKFILE}; run pnpm install`];
  const specifier = fieldOf(entry, 'specifier');
  const [version = ''] = fieldOf(entry, 'version').split('(');
  if (specifier === pin && version === pin) return [];
  return [
    `${name} in ${kind} is "${pin}", but ${LOCKFILE} has specifier "${specifier}" and version "${version}"; run pnpm install`,
  ];
}

function isOptionalPeer(manifest: Manifest, kind: string, name: string): boolean {
  const meta = manifest['peerDependenciesMeta'];
  if (kind !== 'peerDependencies' || !isRecord(meta)) return false;
  const entry = meta[name];
  return isRecord(entry) && entry['optional'] === true;
}

function kindProblems(
  manifest: Manifest,
  importerLines: readonly string[],
  kind: string,
): readonly string[] {
  const dependencies = manifest[kind] ?? {};
  if (!isRecord(dependencies)) return [`${kind} is not an object`];
  return Object.entries(dependencies).flatMap(([name, pin]) => {
    if (typeof pin !== 'string')
      return [`${name} in ${kind} is not a string; pin an exact version`];
    if (name.startsWith(OWN_SCOPE) && pin.startsWith(WORKSPACE_PROTOCOL)) return [];
    if (!EXACT_VERSION.test(pin)) return [`${name} is "${pin}" in ${kind}; pin an exact version`];
    if (isOptionalPeer(manifest, kind, name)) return [];
    return lockProblems(importerLines, kind, name, pin);
  });
}

export function checkRecipePins(
  manifestText: string,
  lockText: string,
  importer: string,
): readonly string[] {
  const parsed = parseJsonSync(manifestText, 'the manifest');
  if (parsed.kind !== 'ok') return [outcomeMessage(parsed)];
  const manifest = parsed.value;
  if (!isRecord(manifest)) return ['the manifest is not a JSON object'];
  const importers = indentedBlock(lockText.split(/\r?\n/u), 'importers:', 0);
  const importerLines = indentedBlock(importers, `${importer}:`, 2);
  return KINDS.flatMap((kind) => kindProblems(manifest, importerLines, kind));
}

function findNearestLock(folder: string) {
  const read = readTextSync(path.join(folder, LOCKFILE), LOCKFILE);
  const parent = path.dirname(folder);
  if (read.kind === 'failure' && read.error.code === MISSING_CODE && parent !== folder) {
    return findNearestLock(parent);
  }
  return { folder, read };
}

export function main(args: readonly string[], cwd: string, log: (line: string) => void): number {
  const [given] = args;
  if (given === undefined) {
    log(USAGE);
    return EXIT_USAGE;
  }
  const recipes = path.resolve(cwd, given);
  const manifest = readTextSync(path.join(recipes, 'package.json'), `${given}/package.json`);
  if (manifest.kind !== 'ok') {
    log(outcomeMessage(manifest));
    return EXIT_PROBLEMS;
  }
  const lock = findNearestLock(recipes);
  if (lock.read.kind !== 'ok') {
    log(outcomeMessage(lock.read));
    return EXIT_PROBLEMS;
  }
  const relative = path.relative(lock.folder, recipes).split(path.sep).join('/');
  const importer = relative === '' ? '.' : relative;
  const problems = checkRecipePins(manifest.value, lock.read.value, importer);
  for (const problem of problems) log(`${given}/package.json: ${problem}`);
  return problems.length === 0 ? EXIT_PASS : EXIT_PROBLEMS;
}
