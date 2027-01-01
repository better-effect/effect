import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { causeOf, err, NamedError, ok, op, panic, run } from '@better-effect/core';
import type { Err, Op, Result } from '@better-effect/core';
import { parseJson, readBytes, runCommand } from '@better-effect/tools-io/script-io';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { isUnknownList } from '@better-effect/tools-io/unknown-list';
import { isRecord, outcomeMessage } from '@better-effect/kernel/guards';
import { DOCS_FOLDER } from './doc-pages-model.ts';
import type { Page } from './doc-pages-model.ts';
import { pagesOfEntry } from './doc-pages.ts';

export const DEFAULT_OUT_DIR = 'artifacts';

export const DEFAULT_PACKAGES_ROOT = 'packages';

export const SUMS_FILE_NAME = 'SHA256SUMS';

export const SOURCE_CONDITION = '@better-effect/source';

export interface PackageDir {
  readonly dir: string;
  readonly name: string;
}

export function listPublishable(packagesRoot: string): readonly PackageDir[] {
  if (!existsSync(packagesRoot)) {
    return [];
  }
  const found: PackageDir[] = [];
  for (const entry of readdirSync(packagesRoot, { withFileTypes: true })) {
    const manifestFile = path.join(packagesRoot, entry.name, 'package.json');
    if (!entry.isDirectory() || !existsSync(manifestFile)) {
      continue;
    }
    const manifest: unknown = JSON.parse(readFileSync(manifestFile, 'utf8'));
    if (isRecord(manifest) && manifest['private'] !== true) {
      const name = manifest['name'];
      found.push({
        dir: path.join(packagesRoot, entry.name),
        name: typeof name === 'string' ? name : entry.name,
      });
    }
  }
  return found.toSorted((a, b) => a.name.localeCompare(b.name));
}

function exportTargets(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    out.push(value);
  } else if (isUnknownList(value)) {
    for (const item of value) {
      exportTargets(item, out);
    }
  } else if (isRecord(value)) {
    for (const item of Object.values(value)) {
      exportTargets(item, out);
    }
  }
}

function hasSourceCondition(value: unknown): boolean {
  if (isUnknownList(value)) {
    return value.some(hasSourceCondition);
  }
  if (!isRecord(value)) {
    return false;
  }
  return SOURCE_CONDITION in value || Object.values(value).some((item) => hasSourceCondition(item));
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.+');
  return new RegExp(`^${escaped}$`);
}

function missingExports(
  record: Readonly<Record<string, unknown>>,
  files: readonly string[],
): readonly string[] {
  const known = new Set([...files, 'package.json']);
  const targets: string[] = [];
  exportTargets(record['exports'], targets);
  const problems: string[] = [];
  for (const target of targets) {
    const relativePath = target.replace(/^\.\//, '');
    const present = relativePath.includes('*')
      ? files.some((file) => globToRegExp(relativePath).test(file))
      : known.has(relativePath);
    if (!present) {
      problems.push(`exported file ${target} is not in the tarball`);
    }
  }
  return problems;
}

function workspaceRanges(record: Readonly<Record<string, unknown>>): readonly string[] {
  const problems: string[] = [];
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const section = record[field];
    for (const [name, range] of isRecord(section) ? Object.entries(section) : []) {
      if (typeof range === 'string' && range.startsWith('workspace:')) {
        problems.push(`${field}.${name} still has a workspace: range (${range})`);
      }
    }
  }
  return problems;
}

function isUnpackable(file: string): boolean {
  return file.startsWith('src/') || file.startsWith('test/') || file.endsWith('.spec.ts');
}

export function validatePacked(manifest: unknown, files: readonly string[]): readonly string[] {
  const record = isRecord(manifest) ? manifest : {};
  const problems = [...missingExports(record, files), ...workspaceRanges(record)];
  if (hasSourceCondition(record['exports'])) {
    problems.push(`exports still contain the ${SOURCE_CONDITION} condition`);
  }
  for (const file of files.filter(isUnpackable)) {
    problems.push(`${file} must not be packed`);
  }
  return problems;
}

function shipsPages(packageDir: string, manifest: unknown): boolean {
  if (existsSync(path.join(packageDir, DOCS_FOLDER))) {
    return true;
  }
  const files = isRecord(manifest) ? manifest['files'] : undefined;
  return isUnknownList(files) && files.includes(DOCS_FOLDER);
}

function missingPages(
  folder: string,
  pages: readonly Page[],
  packed: readonly string[],
): readonly string[] {
  const fix = `write it with pnpm nx run tools:doc-pages -- --package ${folder} and list "${DOCS_FOLDER}" in "files"`;
  return pages.flatMap((page) => {
    const file = `${DOCS_FOLDER}/${page.fileName}`;
    return packed.includes(file)
      ? []
      : page.specs.map((spec) => `export ${spec.name} has no page ${file} in the tarball; ${fix}`);
  });
}

function strayPages(pages: readonly Page[], packed: readonly string[]): readonly string[] {
  const known = new Set(pages.map((page) => `${DOCS_FOLDER}/${page.fileName}`));
  return packed
    .filter((file) => file.startsWith(`${DOCS_FOLDER}/`) && !known.has(file))
    .map((file) => `${file} is no page of a public export; delete it or export its name again`);
}

export function packedDocsProblems(
  packageDir: string,
  manifest: unknown,
  packed: readonly string[],
): readonly string[] {
  if (!shipsPages(packageDir, manifest)) {
    return [];
  }
  const folder = path.basename(packageDir);
  const pages = pagesOfEntry(folder, packageDir);
  if (pages.kind !== 'ok') {
    return pages.error.map((problem) => problem.message);
  }
  return [...missingPages(folder, pages.value, packed), ...strayPages(pages.value, packed)];
}

export interface SumEntry {
  readonly file: string;
  readonly sha256: string;
}

function byName(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

export function formatSums(entries: readonly SumEntry[]): string {
  return [...entries]
    .toSorted((a, b) => byName(a.file, b.file))
    .map((entry) => `${entry.sha256}  ${entry.file}\n`)
    .join('');
}

export class PackOfflineError extends NamedError('PackOfflineError')<{
  readonly message: string;
}> {}

type PackFailure = PackOfflineError | ScriptIoError;

export const EXIT_PACKED = 0;
export const EXIT_PROBLEMS = 1;
export const EXIT_FAILED = 2;
export const EXIT_DEFECT = 1;

const packError = (message: string): Err<PackOfflineError> =>
  err(new PackOfflineError({ message }));

interface Options {
  readonly out: string;
  readonly packagesRoot: string;
}

function parseArgs(args: readonly string[]): Result<Options, PackOfflineError> {
  let out = DEFAULT_OUT_DIR;
  let packagesRoot = DEFAULT_PACKAGES_ROOT;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    const value = args[index + 1];
    if ((arg === '--out' || arg === '--packages-root') && value !== undefined) {
      if (arg === '--out') {
        out = value;
      } else {
        packagesRoot = value;
      }
      index++;
    } else {
      return packError(`invalid argument: ${arg ?? ''}`);
    }
  }
  return ok({ out, packagesRoot });
}

interface PackResult {
  readonly filename: string;
  readonly files: readonly string[];
}

async function parsePackResult(output: string): Promise<Result<PackResult, PackFailure>> {
  const parsed = await parseJson(output, 'pnpm pack output');
  if (parsed.kind !== 'ok') return parsed;
  const filename = isRecord(parsed.value) ? parsed.value['filename'] : undefined;
  const list = isRecord(parsed.value) ? parsed.value['files'] : undefined;
  if (typeof filename !== 'string' || !isUnknownList(list)) {
    return packError('unexpected pnpm pack output');
  }
  const files: string[] = [];
  for (const item of list) {
    const file = isRecord(item) ? item['path'] : undefined;
    if (typeof file !== 'string') return packError('unexpected pnpm pack file entry');
    files.push(file);
  }
  return ok({ filename, files });
}

function cleanOutDir(out: string): void {
  mkdirSync(out, { recursive: true });
  for (const name of readdirSync(out)) {
    if (name.endsWith('.tgz') || name === SUMS_FILE_NAME) {
      rmSync(path.join(out, name), { force: true });
    }
  }
}

async function packTarball(dir: string, out: string): Promise<Result<PackResult, PackFailure>> {
  const output = await runCommand('pnpm', ['pack', '--pack-destination', out, '--json'], {
    cwd: dir,
  });
  return output.kind === 'ok' ? parsePackResult(output.value) : output;
}

async function packedManifest(tarball: string): Promise<Result<unknown, ScriptIoError>> {
  const text = await runCommand('tar', ['-xzOf', tarball, 'package/package.json'], {});
  return text.kind === 'ok' ? parseJson(text.value, 'packed package.json') : text;
}

interface PackedOne {
  readonly sum: SumEntry;
  readonly clean: boolean;
}

async function packOne(pkg: PackageDir, out: string): Promise<Result<PackedOne, PackFailure>> {
  const packed = await packTarball(pkg.dir, out);
  if (packed.kind !== 'ok') return packed;
  const { filename, files } = packed.value;
  const tarball = path.isAbsolute(filename) ? filename : path.join(out, filename);
  const manifest = await packedManifest(tarball);
  if (manifest.kind !== 'ok') return manifest;
  const problems = [
    ...validatePacked(manifest.value, files),
    ...packedDocsProblems(pkg.dir, manifest.value, files),
  ];
  for (const problem of problems) {
    console.error(`${pkg.name}: ${problem}`);
  }
  const bytes = await readBytes(tarball, 'tarball');
  if (bytes.kind !== 'ok') return bytes;
  const sha256 = createHash('sha256').update(bytes.value).digest('hex');
  return ok({ sum: { file: path.basename(tarball), sha256 }, clean: problems.length === 0 });
}

interface PackedAll {
  readonly sums: readonly SumEntry[];
  readonly clean: boolean;
}

async function packAll(
  packages: readonly PackageDir[],
  out: string,
): Promise<Result<PackedAll, PackFailure>> {
  const sums: SumEntry[] = [];
  let clean = true;
  for (const pkg of packages) {
    const result = await packOne(pkg, out);
    if (result.kind !== 'ok') return result;
    clean &&= result.value.clean;
    sums.push(result.value.sum);
  }
  return ok({ sums, clean });
}

async function execute(args: readonly string[], cwd: string): Promise<Result<number, PackFailure>> {
  const options = parseArgs(args);
  if (options.kind !== 'ok') return options;
  const out = path.resolve(cwd, options.value.out);
  const packages = listPublishable(path.resolve(cwd, options.value.packagesRoot));
  const undone = packages.find((pkg) => !existsSync(path.join(pkg.dir, 'dist')));
  if (undone !== undefined) return packError(`${undone.name}: dist missing; run the build first`);
  cleanOutDir(out);
  const packed = await packAll(packages, out);
  if (packed.kind !== 'ok') return packed;
  writeFileSync(path.join(out, SUMS_FILE_NAME), formatSums(packed.value.sums));
  if (!packed.value.clean) return ok(EXIT_PROBLEMS);
  console.log(`packed ${String(packages.length)} packages into ${options.value.out}`);
  return ok(EXIT_PACKED);
}

const program = (args: readonly string[], cwd: string): Op<number, PackFailure> =>
  op<{ errors: PackFailure }>('pack-offline')(async (ctx) => {
    const result = await execute(args, cwd);
    if (result.kind === 'ok') return result.value;
    return result.kind === 'failure' ? ctx.fail(result.error) : panic(causeOf(result));
  });

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const outcome = await run(program(args, cwd));
  if (outcome.kind === 'ok') return outcome.value;
  console.error(outcomeMessage(outcome));
  return outcome.kind === 'failure' ? EXIT_FAILED : EXIT_DEFECT;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
