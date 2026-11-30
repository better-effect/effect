import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';

/** Default output folder, relative to the working directory. */
export const DEFAULT_OUT_DIR = 'artifacts';

/** Default folder holding the workspace packages, relative to the working directory. */
export const DEFAULT_PACKAGES_ROOT = 'packages';

/** Name of the checksum file written next to the tarballs. */
export const SUMS_FILE_NAME = 'SHA256SUMS';

/** Development-only export condition that must not reach a tarball. */
export const SOURCE_CONDITION = '@better-effect/source';

export interface PackageDir {
  readonly dir: string;
  readonly name: string;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Packages under `packagesRoot` whose manifest is not `"private": true`. */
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
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

function exportTargets(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value as readonly unknown[]) {
      exportTargets(item, out);
    }
  } else if (isRecord(value)) {
    for (const item of Object.values(value)) {
      exportTargets(item, out);
    }
  }
}

function hasSourceCondition(value: unknown): boolean {
  if (Array.isArray(value)) {
    return (value as readonly unknown[]).some(hasSourceCondition);
  }
  if (!isRecord(value)) {
    return false;
  }
  return SOURCE_CONDITION in value || Object.values(value).some((item) => hasSourceCondition(item));
}

/** Export-target pattern to RegExp: each star spans any characters, including slashes. */
function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.+');
  return new RegExp(`^${escaped}$`);
}

/** Problems found in a packed manifest; `files` are tarball-relative, without the `package/` prefix. */
export function validatePacked(manifest: unknown, files: readonly string[]): readonly string[] {
  const problems: string[] = [];
  const known = new Set([...files, 'package.json']);
  const record = isRecord(manifest) ? manifest : {};
  const targets: string[] = [];
  exportTargets(record['exports'], targets);
  for (const target of targets) {
    const path = target.replace(/^\.\//, '');
    const present = path.includes('*')
      ? files.some((file) => globToRegExp(path).test(file))
      : known.has(path);
    if (!present) {
      problems.push(`exported file ${target} is not in the tarball`);
    }
  }
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const section = record[field];
    for (const [name, range] of isRecord(section) ? Object.entries(section) : []) {
      if (typeof range === 'string' && range.startsWith('workspace:')) {
        problems.push(`${field}.${name} still has a workspace: range (${range})`);
      }
    }
  }
  if (hasSourceCondition(record['exports'])) {
    problems.push(`exports still contain the ${SOURCE_CONDITION} condition`);
  }
  for (const file of files) {
    if (file.startsWith('src/') || file.startsWith('test/') || file.endsWith('.spec.ts')) {
      problems.push(`${file} must not be packed`);
    }
  }
  return problems;
}

export interface SumEntry {
  readonly file: string;
  readonly sha256: string;
}

export function formatSums(entries: readonly SumEntry[]): string {
  return [...entries]
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    .map((entry) => `${entry.sha256}  ${entry.file}\n`)
    .join('');
}

interface Options {
  readonly out: string;
  readonly packagesRoot: string;
}

function parseArgs(args: readonly string[]): Options | string {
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
      return `invalid argument: ${arg ?? ''}`;
    }
  }
  return { out, packagesRoot };
}

interface PackResult {
  readonly filename: string;
  readonly files: readonly string[];
}

function parsePackResult(output: string): PackResult {
  const parsed: unknown = JSON.parse(output);
  const filename = isRecord(parsed) ? parsed['filename'] : undefined;
  const list = isRecord(parsed) ? parsed['files'] : undefined;
  if (typeof filename !== 'string' || !Array.isArray(list)) {
    throw new Error('unexpected pnpm pack output');
  }
  const files = (list as readonly unknown[]).map((item) => {
    const file = isRecord(item) ? item['path'] : undefined;
    if (typeof file !== 'string') {
      throw new Error('unexpected pnpm pack file entry');
    }
    return file;
  });
  return { filename, files };
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  const options = parseArgs(args);
  if (typeof options === 'string') {
    console.error(options);
    return Promise.resolve(2);
  }
  const out = path.resolve(cwd, options.out);
  const packages = listPublishable(path.resolve(cwd, options.packagesRoot));
  for (const pkg of packages) {
    if (!existsSync(path.join(pkg.dir, 'dist'))) {
      console.error(`${pkg.name}: dist missing; run the build first`);
      return Promise.resolve(2);
    }
  }
  mkdirSync(out, { recursive: true });
  for (const name of readdirSync(out)) {
    if (name.endsWith('.tgz') || name === SUMS_FILE_NAME) {
      rmSync(path.join(out, name), { force: true });
    }
  }
  const sums: SumEntry[] = [];
  let failed = false;
  try {
    for (const pkg of packages) {
      const packed = parsePackResult(
        execFileSync('pnpm', ['pack', '--pack-destination', out, '--json'], {
          cwd: pkg.dir,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'inherit'],
        }),
      );
      const tarball = path.isAbsolute(packed.filename)
        ? packed.filename
        : path.join(out, packed.filename);
      const manifest: unknown = JSON.parse(
        execFileSync('tar', ['-xzOf', tarball, 'package/package.json'], { encoding: 'utf8' }),
      );
      for (const problem of validatePacked(manifest, packed.files)) {
        failed = true;
        console.error(`${pkg.name}: ${problem}`);
      }
      sums.push({
        file: path.basename(tarball),
        sha256: createHash('sha256').update(readFileSync(tarball)).digest('hex'),
      });
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return Promise.resolve(2);
  }
  writeFileSync(path.join(out, SUMS_FILE_NAME), formatSums(sums));
  if (failed) {
    return Promise.resolve(1);
  }
  console.log(`packed ${String(packages.length)} packages into ${options.out}`);
  return Promise.resolve(0);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
