import path from 'node:path';
import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { entryKind, pathExists, readJsonFile, realPath, removePath } from '@better-effect/tools-io';
import type { ToolIoError } from '@better-effect/tools-io';

const BUILD_FLAG = '--build';
const CONFIG_FILE = 'tsconfig.json';
const SOURCE_FILE: Readonly<RegExp> = Object.freeze(/\.(?:[cm]?ts|tsx)$/);
const DECLARATION_FILE: Readonly<RegExp> = Object.freeze(/\.d\.(?:[cm]ts|(?:[^/\\]*\.)?ts)$/);
const SOURCE_EXTENSION: Readonly<RegExp> = Object.freeze(/\.([cm]?)tsx?$/);
const BUILD_INFO_SUFFIX = '.tsbuildinfo';
const EXTERNAL_FOLDER = 'node_modules';

interface Output {
  readonly info: string;
  readonly rootDir: string;
  readonly outDir: string;
}

interface Project {
  readonly references: readonly string[];
  readonly output: Output | undefined;
}

interface FileList {
  readonly files: ReadonlySet<string>;
  readonly declarationDir: string | undefined;
}

type Listing = FileList | 'absent' | 'unreadable';

interface Owner {
  readonly rootDir: string;
  readonly listing: Listing;
}

interface Finding {
  readonly info: string;
  readonly note: string;
}

function configFileOf(target: string): string {
  return target.endsWith('.json') ? target : path.join(target, CONFIG_FILE);
}

function outputOf(options: unknown, folder: string): Output | undefined {
  if (!isRecord(options)) return undefined;
  const { tsBuildInfoFile, rootDir, outDir } = options;
  if (!isString(tsBuildInfoFile) || !isString(rootDir) || !isString(outDir)) return undefined;
  return {
    info: path.resolve(folder, tsBuildInfoFile),
    rootDir: path.resolve(folder, rootDir),
    outDir: path.resolve(folder, outDir),
  };
}

function referenceOf(entry: unknown, folder: string): readonly string[] {
  if (!isRecord(entry)) return [];
  const { path: target } = entry;
  return isString(target) ? [configFileOf(path.resolve(folder, target))] : [];
}

function readProjects(config: string, found: Map<string, Project>): void {
  if (found.has(config)) return;
  const read = readJsonFile(config);
  if (read.kind !== 'ok' || !isRecord(read.value)) return;
  const { references, compilerOptions } = read.value;
  const folder = path.dirname(config);
  const next = isArray(references) ? references.flatMap((entry) => referenceOf(entry, folder)) : [];
  found.set(config, { references: next, output: outputOf(compilerOptions, folder) });
  for (const reference of next) readProjects(reference, found);
}

function projectsOf(args: readonly string[], cwd: string): ReadonlyMap<string, Project> {
  const found = new Map<string, Project>();
  const flag = args.indexOf(BUILD_FLAG);
  const target = flag === -1 ? undefined : args[flag + 1];
  if (target !== undefined) readProjects(configFileOf(path.resolve(cwd, target)), found);
  return found;
}

function isThere(file: string): boolean {
  const there = pathExists(file);
  return there.kind === 'ok' && there.value;
}

function isUnlinked(cwd: string, file: string): boolean {
  const root = realPath(cwd);
  const real = realPath(file);
  if (root.kind !== 'ok' || real.kind !== 'ok') return false;
  return real.value === path.join(root.value, path.relative(cwd, file));
}

function isBuildInfo(cwd: string, info: string): boolean {
  if (!info.endsWith(BUILD_INFO_SUFFIX) || !isUnder(cwd, info)) return false;
  const entry = entryKind(info);
  return entry.kind === 'ok' && entry.value === 'file' && isUnlinked(cwd, info);
}

function declarationDirOf(options: unknown, folder: string): string | undefined {
  if (!isRecord(options)) return undefined;
  const { declarationDir } = options;
  return isString(declarationDir) ? path.resolve(folder, declarationDir) : undefined;
}

function listingOf(cwd: string, info: string): Listing {
  if (!isBuildInfo(cwd, info)) return 'absent';
  const read = readJsonFile(info);
  if (read.kind !== 'ok' || !isRecord(read.value)) return 'unreadable';
  const { fileNames, options } = read.value;
  if (!isArray(fileNames) || !fileNames.every(isString)) return 'unreadable';
  const folder = path.dirname(info);
  return {
    files: new Set(fileNames.map((name) => path.resolve(folder, name))),
    declarationDir: declarationDirOf(options, folder),
  };
}

function isUnder(folder: string, file: string): boolean {
  const below = path.relative(folder, file);
  return below !== '..' && !below.startsWith(`..${path.sep}`) && !path.isAbsolute(below);
}

function isOwnSource(rootDir: string, file: string): boolean {
  if (!SOURCE_FILE.test(file) || DECLARATION_FILE.test(file) || !isUnder(rootDir, file)) {
    return false;
  }
  return !path.relative(rootDir, file).split(path.sep).includes(EXTERNAL_FOLDER);
}

function isOwnedBy(file: string, owner: Owner): boolean {
  const { rootDir, listing } = owner;
  return isUnder(rootDir, file) && (typeof listing === 'string' || listing.files.has(file));
}

function referencedBy(config: string, projects: ReadonlyMap<string, Project>): readonly string[] {
  const reached = new Set([config]);
  for (const file of reached) {
    for (const reference of projects.get(file)?.references ?? []) reached.add(reference);
  }
  reached.delete(config);
  return [...reached];
}

function declarationsOf(
  output: Output,
  list: FileList,
  owners: readonly Owner[],
): readonly string[] {
  const folder = list.declarationDir ?? output.outDir;
  return [...list.files]
    .filter((file) => isOwnSource(output.rootDir, file))
    .filter((file) => !owners.some((owner) => isOwnedBy(file, owner)))
    .map((file) =>
      path.join(folder, path.relative(output.rootDir, file).replace(SOURCE_EXTENSION, '.d.$1ts')),
    );
}

function noteOf(cwd: string, info: string, reason: string): Finding {
  const note = `build-info-check: ${path.relative(cwd, info)} ${reason}, so the compiler writes the project again`;
  return { info, note };
}

function ownersOf(cwd: string, projects: ReadonlyMap<string, Project>): ReadonlyMap<string, Owner> {
  const owners = new Map<string, Owner>();
  for (const [config, { output }] of projects) {
    if (output !== undefined) {
      owners.set(config, { rootDir: output.rootDir, listing: listingOf(cwd, output.info) });
    }
  }
  return owners;
}

function lossOf(
  cwd: string,
  output: Output,
  list: FileList,
  owners: readonly Owner[],
): readonly Finding[] {
  const missing = declarationsOf(output, list, owners).filter((file) => !isThere(file));
  const [first] = missing;
  if (first === undefined) return [];
  const count = String(missing.length);
  const reason = `is incomplete (missing declaration files: ${count}, first: ${path.relative(cwd, first)}); removed it`;
  return [noteOf(cwd, output.info, reason)];
}

function findingsOf(cwd: string, projects: ReadonlyMap<string, Project>): readonly Finding[] {
  const owners = ownersOf(cwd, projects);
  return [...projects].flatMap(([config, { output }]) => {
    const listing = owners.get(config)?.listing;
    if (output === undefined || listing === undefined || listing === 'absent') return [];
    if (listing === 'unreadable') {
      return [noteOf(cwd, output.info, 'has no readable list of files; removed it')];
    }
    const referenced = referencedBy(config, projects).flatMap((file) => owners.get(file) ?? []);
    return lossOf(cwd, output, listing, referenced);
  });
}

export function dropIncompleteBuildInfo(
  args: readonly string[],
  cwd: string,
): SyncResult<readonly string[], ToolIoError> {
  const findings = findingsOf(cwd, projectsOf(args, cwd));
  for (const { info } of findings) {
    const removed = removePath(info);
    if (removed.kind !== 'ok') return removed;
  }
  return ok(findings.map(({ note }) => note));
}
