import { readdirSync, readFileSync } from 'node:fs';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import { settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { ZE_FACTORY_ROOT } from './ze-factory-tags.ts';

const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(['node_modules', 'out-tsc', 'dist']);
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"])([^'"\n]+)\1/gu;
const TESTKIT_FOLDER = 'src/testkit/';
const TESTKIT_SPECIFIER = /(?:^|\/)(?:zf-)?testkit(?:\/|$)/u;

export interface ZfPackage {
  readonly folder: string;
  readonly group: string;
  readonly name: string;
  readonly short: string;
  readonly dependencies: readonly string[];
  readonly runtimeDependencies: readonly string[];
  readonly hasDependencies: boolean;
}

export type SourceRead =
  | { readonly kind: 'text'; readonly file: string; readonly text: string }
  | { readonly kind: 'unreadable'; readonly file: string };

function entriesOf(folder: string): readonly Dirent[] {
  const listed = settleSync(() => readdirSync(folder, { withFileTypes: true }));
  return listed.kind === 'ok' ? listed.value : [];
}

export function packageFolders(root: string = ZE_FACTORY_ROOT): readonly string[] {
  return entriesOf(root)
    .filter((group) => group.isDirectory() && !SKIPPED_FOLDERS.has(group.name))
    .flatMap((group) =>
      entriesOf(path.join(root, group.name))
        .filter((entry) => entry.isDirectory() && !SKIPPED_FOLDERS.has(entry.name))
        .map((entry) => `${group.name}/${entry.name}`),
    )
    .toSorted();
}

function filesUnder(root: string, relative: string): readonly string[] {
  return entriesOf(path.join(root, relative)).flatMap((entry) => {
    const next = `${relative}/${entry.name}`;
    if (SKIPPED_FOLDERS.has(entry.name)) return [];
    if (entry.isDirectory() && !entry.name.endsWith('.ts')) return filesUnder(root, next);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [next] : [];
  });
}

export function sourceFilesOf(root: string, folder: string): readonly string[] {
  return filesUnder(root, `${folder}/src`).toSorted();
}

export function sourceFiles(
  root: string = ZE_FACTORY_ROOT,
  groups?: readonly string[],
): readonly string[] {
  return packageFolders(root)
    .filter((folder) => groups === undefined || groups.includes(folder.split('/')[0] ?? ''))
    .flatMap((folder) => sourceFilesOf(root, folder));
}

export function readSource(root: string, file: string): SourceRead {
  const read = settleSync(() => readFileSync(path.join(root, file), 'utf8'));
  return read.kind === 'ok'
    ? { kind: 'text', file, text: read.value }
    : { kind: 'unreadable', file };
}

export function specifiersOf(text: string): readonly string[] {
  return [...text.matchAll(SPECIFIER)].map((match) => match[2] ?? '');
}

export function inTestkitFolder(file: string): boolean {
  return file.includes(`/${TESTKIT_FOLDER}`);
}

export function testkitImportProblems(root: string = ZE_FACTORY_ROOT): readonly string[] {
  return sourceFiles(root)
    .filter((file) => !inTestkitFolder(file))
    .flatMap((file) => {
      const source = readSource(root, file);
      if (source.kind === 'unreadable') return [`ze-factory/${file}: the file cannot be read`];
      return specifiersOf(source.text)
        .filter((specifier) => TESTKIT_SPECIFIER.test(specifier))
        .map(
          (specifier) => `ze-factory/${file}: a src file outside src/testkit imports ${specifier}`,
        );
    });
}

function readPackage(root: string, folder: string): ZfPackage | undefined {
  const read = settleSync((): unknown =>
    JSON.parse(readFileSync(path.join(root, folder, 'package.json'), 'utf8')),
  );
  const parsed: unknown = read.kind === 'ok' ? read.value : undefined;
  if (!isRecord(parsed) || typeof parsed['name'] !== 'string') return undefined;
  const [group = '', short = ''] = folder.split('/');
  const declared = parsed['dependencies'];
  const development = parsed['devDependencies'];
  const namesOf = (value: unknown): readonly string[] =>
    isRecord(value) ? Object.keys(value) : [];
  return {
    folder,
    group,
    name: parsed['name'],
    short,
    dependencies: [...namesOf(declared), ...namesOf(development)],
    runtimeDependencies: namesOf(declared),
    hasDependencies: isRecord(declared),
  };
}

export function readPackages(root: string = ZE_FACTORY_ROOT): readonly ZfPackage[] {
  return packageFolders(root).flatMap((folder) => {
    const found = readPackage(root, folder);
    return found === undefined ? [] : [found];
  });
}
