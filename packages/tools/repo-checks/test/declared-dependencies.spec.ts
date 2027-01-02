import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';

const PACKAGES_DIR = path.join(path.resolve(import.meta.dirname, '../../../..'), 'packages');
const SOURCE_CONDITION = '@better-effect/source';
const LINKED_SECTIONS: readonly string[] = ['dependencies', 'peerDependencies'];
const LOADS = 'loads';
const NOT_FOUND = 'Cannot find package';
const CATALOG = 'catalog:';
const LINT_TYPESCRIPT_PEER = '^5.9.3';
const LOAD_TIMEOUT_MS = 30_000;

type Manifest = Readonly<Record<string, unknown>>;

interface Package {
  readonly folder: string;
  readonly name: string;
}

const tempDirs: string[] = [];

const record = (value: unknown): Manifest => (isRecord(value) ? value : {});

function manifestOf(folder: string): Manifest {
  const text = readFileSync(path.join(PACKAGES_DIR, folder, 'package.json'), 'utf8');
  const parsed: unknown = JSON.parse(text);
  return record(parsed);
}

function publishablePackages(): readonly Package[] {
  return readdirSync(PACKAGES_DIR)
    .filter((folder) => existsSync(path.join(PACKAGES_DIR, folder, 'package.json')))
    .map((folder) => ({ folder, manifest: manifestOf(folder) }))
    .filter(({ manifest }) => manifest['private'] !== true)
    .map(({ folder, manifest }) => ({ folder, name: String(manifest['name']) }));
}

const CASE_TIMEOUT_MS = LOAD_TIMEOUT_MS * (publishablePackages().length + 1);

const declaredNames = (manifest: Manifest): readonly string[] =>
  LINKED_SECTIONS.flatMap((section) => Object.keys(record(manifest[section])));

function declaredOnlyCopy(folder: string, omit?: string): string {
  const source = path.join(PACKAGES_DIR, folder);
  const root = mkdtempSync(path.join(tmpdir(), `declared-${folder}-`));
  tempDirs.push(root);
  cpSync(path.join(source, 'package.json'), path.join(root, 'package.json'));
  cpSync(path.join(source, 'src'), path.join(root, 'src'), { recursive: true });
  for (const name of declaredNames(manifestOf(folder))) {
    if (name === omit) continue;
    const link = path.join(root, 'node_modules', name);
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(path.join(source, 'node_modules', name), link, 'dir');
  }
  return root;
}

function sourceFiles(root: string, exportsMap: Manifest): readonly string[] {
  const rootSource = record(exportsMap['.'])[SOURCE_CONDITION];
  if (typeof rootSource === 'string') return [path.join(root, rootSource)];
  const keys = Object.keys(exportsMap).filter((key) => key !== './package.json');
  if (keys.length === 0 || keys.includes('.')) {
    const fallback = path.join(root, 'src', 'index.ts');
    assert(existsSync(fallback), `${root}: no "${SOURCE_CONDITION}" entry and no src/index.ts`);
    return [fallback];
  }
  return keys.map((key) => {
    const source = record(exportsMap[key])[SOURCE_CONDITION];
    assert(
      typeof source === 'string' && source !== '',
      `${root}: ${key} has no "${SOURCE_CONDITION}" source`,
    );
    return path.join(root, source);
  });
}

const textOf = (output: unknown): string => (typeof output === 'string' ? output : '');

function loadCopy(root: string): string {
  const parsed: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const script = sourceFiles(root, record(record(parsed)['exports']))
    .map((file) => `await import(${JSON.stringify(pathToFileURL(file).href)});`)
    .join('\n');
  const run = spawnSync(
    process.execPath,
    [`--conditions=${SOURCE_CONDITION}`, '--input-type=module', '--eval', script],
    { cwd: root, encoding: 'utf8', timeout: LOAD_TIMEOUT_MS, killSignal: 'SIGKILL' },
  );
  if (run.status === 0) return LOADS;
  const stderr = textOf(run.stderr);
  const missing = stderr.split('\n').find((line) => line.includes(NOT_FOUND));
  return missing ?? [run.error?.message ?? `exit ${String(run.status)}`, stderr].join('\n');
}

const sectionOf = (folder: string, field: string): Manifest => record(manifestOf(folder)[field]);

const dependenciesOf = (folder: string): Manifest => sectionOf(folder, 'dependencies');

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('each published package loads with only its declared dependencies', () => {
  it(
    '[DD-01] loads every publishable package from a declared-only copy',
    () => {
      const found = publishablePackages();
      expect(found.map(({ name }) => name)).toEqual(
        expect.arrayContaining([
          '@better-effect/lint',
          '@better-effect/cli',
          '@better-effect/wire',
          '@better-effect/kit',
        ]),
      );
      const results = Object.fromEntries(
        found.map(({ name, folder }) => [name, loadCopy(declaredOnlyCopy(folder))]),
      );
      expect(results).toEqual(Object.fromEntries(found.map(({ name }) => [name, LOADS])));
    },
    CASE_TIMEOUT_MS,
  );

  it('[DD-02] declares the plugin helper of the lint package', () => {
    expect(dependenciesOf('lint')).toMatchObject({ '@oxlint/plugins': CATALOG });
  });

  it('[DD-03] declares the lint engine of the cli package', () => {
    expect(dependenciesOf('cli')).toMatchObject({ eslint: CATALOG, 'typescript-eslint': CATALOG });
  });

  it(
    '[DD-04] [regression] does not load a copy without one declared link',
    () => {
      const result = loadCopy(declaredOnlyCopy('wire', '@better-effect/core'));
      expect(result).not.toBe(LOADS);
      expect(result).toContain(`${NOT_FOUND} '@better-effect/core'`);
    },
    CASE_TIMEOUT_MS,
  );

  it('[DD-05] declares typescript as a peer and a dev dependency, never as a runtime dependency, of the lint package', () => {
    expect(sectionOf('lint', 'peerDependencies')).toMatchObject({
      typescript: LINT_TYPESCRIPT_PEER,
    });
    expect(sectionOf('lint', 'devDependencies')).toMatchObject({ typescript: CATALOG });
    expect(dependenciesOf('lint')).not.toHaveProperty('typescript');
  });

  it(
    '[DD-06] [regression] an entry without the root source condition falls back to src/index.ts and a copy without both fails',
    () => {
      const copy = declaredOnlyCopy('wire');
      const manifestPath = path.join(copy, 'package.json');
      const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
      writeFileSync(
        manifestPath,
        JSON.stringify({ ...record(manifest), exports: { './package.json': './package.json' } }),
      );
      expect(loadCopy(copy)).toBe(LOADS);

      const bare = mkdtempSync(path.join(tmpdir(), 'declared-entry-'));
      tempDirs.push(bare);
      writeFileSync(
        path.join(bare, 'package.json'),
        JSON.stringify({
          name: '@better-effect/bare',
          exports: { './package.json': './package.json' },
        }),
      );
      expect(() => loadCopy(bare)).toThrow('src/index.ts');
    },
    LOAD_TIMEOUT_MS,
  );

  it(
    '[DD-2142-1] [regression] does not load the kit without the link of its last subpath',
    () => {
      const result = loadCopy(declaredOnlyCopy('kit', '@better-effect/wire'));
      expect(result).not.toBe(LOADS);
      expect(result).toContain(`${NOT_FOUND} '@better-effect/wire'`);
    },
    CASE_TIMEOUT_MS,
  );

  it.each([
    ['missing', {}],
    ['empty', { [SOURCE_CONDITION]: '' }],
    ['null', { [SOURCE_CONDITION]: null }],
    ['false', { [SOURCE_CONDITION]: false }],
  ])('[DD-2142-2] [regression] refuses a later subpath whose source is %s', (_what, second) => {
    const bare = mkdtempSync(path.join(tmpdir(), 'declared-subpath-'));
    tempDirs.push(bare);
    writeFileSync(path.join(bare, 'first.ts'), 'export {};\n');
    writeFileSync(
      path.join(bare, 'package.json'),
      JSON.stringify({
        name: '@better-effect/bare',
        exports: { './first': { [SOURCE_CONDITION]: './first.ts' }, './second': second },
      }),
    );
    expect(() => loadCopy(bare)).toThrow(`${bare}: ./second has no "${SOURCE_CONDITION}" source`);
  });
});
