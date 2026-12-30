import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fail } from 'node:assert/strict';
import { errorMessage, isRecord } from '@better-effect/kernel/guards';
import { git, readJsonFile } from '@better-effect/tools-io';

const MANIFEST = 'package.json';
const ANY_FOLDER = '*';
const WORKSPACE_ENTRY = Object.freeze(/^\s*-\s*['"]?([^'"\s]+)['"]?\s*$/u);
const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(['node_modules']);

export interface DiscoveredNames {
  readonly nodeLibrarySources?: string;
  readonly packageSources: string;
  readonly topLevelFolders: string;
  readonly rootFiles: string;
}

export interface LintDiscovery {
  readonly workspaceFile: string;
  readonly packagesFolders: readonly string[];
  readonly sourceGlob: string;
  readonly rootLocationFiles: readonly string[];
  readonly layoutReaders: readonly string[];
  readonly names: DiscoveredNames;
}

function isFolderName(name: string): boolean {
  return name !== '' && !name.startsWith('.') && !SKIPPED_FOLDERS.has(name);
}

function trackedFolders(root: string): readonly string[] {
  const listed = git(root, ['ls-files', '-z']);
  if (listed.kind === 'ok') {
    return listed.value
      .toString('utf8')
      .split('\0')
      .filter((file) => file.includes('/'))
      .map((file) => file.split('/')[0] ?? '');
  }
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

function workspaceGlobs(root: string, workspaceFile: string): readonly string[] {
  const lines = readFileSync(path.join(root, workspaceFile), 'utf8').split('\n');
  const start = lines.findIndex((line) => line.trim() === 'packages:');
  const globs: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const found = WORKSPACE_ENTRY.exec(line);
    if (found?.[1] === undefined) break;
    globs.push(found[1]);
  }
  return globs;
}

export function topLevelFolders(root: string, workspaceFile: string): readonly string[] {
  const firsts = workspaceGlobs(root, workspaceFile).map((glob) => glob.split('/')[0] ?? glob);
  const folders = [...firsts, ...trackedFolders(root)].filter(isFolderName);
  return Object.freeze([...new Set(folders)].toSorted());
}

function holdsManifest(folder: string): boolean {
  return readdirSync(folder).includes(MANIFEST);
}

function subFolders(root: string, parent: string): readonly string[] {
  const folder = path.join(root, parent);
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isFolderName(entry.name))
    .map((entry) => (parent === '' ? entry.name : `${parent}/${entry.name}`));
}

function packagesOfGlob(root: string, glob: string): readonly string[] {
  let candidates: readonly string[] = [''];
  for (const segment of glob.split('/')) {
    candidates =
      segment === ANY_FOLDER
        ? candidates.flatMap((parent) => subFolders(root, parent))
        : candidates.map((parent) => (parent === '' ? segment : `${parent}/${segment}`));
  }
  return candidates.filter(
    (folder) => existsSync(path.join(root, folder)) && holdsManifest(path.join(root, folder)),
  );
}

export function workspacePackages(
  root: string,
  workspaceFile: string,
  packagesFolders: readonly string[],
): readonly string[] {
  const globs = workspaceGlobs(root, workspaceFile).filter((glob) =>
    packagesFolders.includes(glob.split('/')[0] ?? ''),
  );
  return Object.freeze(
    [...new Set(globs.flatMap((glob) => packagesOfGlob(root, glob)))].toSorted(),
  );
}

export function rootFiles(root: string, candidates: readonly string[]): readonly string[] {
  const present = new Set(readdirSync(root));
  return Object.freeze(candidates.filter((file) => present.has(file)));
}

export function pathFreePackages(root: string, discovery: LintDiscovery): readonly string[] {
  const readers = new Set(discovery.layoutReaders);
  return workspacePackages(root, discovery.workspaceFile, discovery.packagesFolders).filter(
    (folder) => !readers.has(folder),
  );
}

function isNodeLibrary(root: string, folder: string): boolean {
  const file = path.join(root, folder, 'project.json');
  if (!readdirSync(path.join(root, folder)).includes('project.json')) return false;
  const read = readJsonFile(file);
  if (read.kind === 'defect') fail(`${file}: ${errorMessage(read.defect)}`);
  if (read.kind === 'failure') fail(`${file}: ${read.error.message}`);
  const tags = isRecord(read.value) ? read.value['tags'] : undefined;
  return Array.isArray(tags) && tags.includes('scope:lib') && tags.includes('runtime:node');
}

function nodeSources(
  root: string,
  discovery: LintDiscovery,
): Readonly<Record<string, readonly string[]>> {
  const { names, workspaceFile, packagesFolders, sourceGlob } = discovery;
  if (names.nodeLibrarySources === undefined) return {};
  const packages = workspacePackages(root, workspaceFile, packagesFolders);
  const sources = packages
    .filter((folder) => isNodeLibrary(root, folder))
    .map((folder) => `${folder}/${sourceGlob}`);
  return { [names.nodeLibrarySources]: sources };
}

export function discoveredScopes(
  root: string,
  discovery: LintDiscovery,
): Readonly<Record<string, readonly string[]>> {
  const { names, sourceGlob } = discovery;
  return Object.freeze({
    ...nodeSources(root, discovery),
    [names.packageSources]: pathFreePackages(root, discovery).map(
      (folder) => `${folder}/${sourceGlob}`,
    ),
    [names.topLevelFolders]: topLevelFolders(root, discovery.workspaceFile),
    [names.rootFiles]: rootFiles(root, discovery.rootLocationFiles),
  });
}
