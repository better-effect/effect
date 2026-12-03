/*
Feature: each published package loads with only its declared dependencies
  As a user of a published package
  I want its manifest to declare every package its built files import
  So that it loads in a project outside our workspace

  A package is publishable when it is a folder under `packages` whose `package.json` is not marked "private": true.
  A declared-only copy of a package is a new temporary folder outside the workspace holding that package's `package.json` and `src` folder, whose `node_modules` holds a link to each name in its `dependencies` and `peerDependencies` (taken from the package's own `node_modules`) and nothing else.
  A copy "loads" when a child Node process imports the file that the `@better-effect/source` condition of the root export names, with that condition set.
  The copy runs from the sources, so no build and no network are needed. A copy that does not load reports the line of the error output that names the package it cannot find.

  @tools @PC-113
  Scenario: [DD-01] every publishable package loads from a declared-only copy (valid)
    Given every publishable package, found at run time, among them `@better-effect/lint`, `@better-effect/cli` and `@better-effect/wire`
    When a declared-only copy of each one is loaded
    Then every package that was found loads, and a package added later is checked without a change of the test

  @tools @PC-113
  Scenario: [DD-02] the lint package declares its plugin helper (valid)
    Given the manifest of `@better-effect/lint`
    Then its `dependencies` hold `@oxlint/plugins` at `catalog:`

  @tools @PC-113
  Scenario: [DD-03] the cli package declares its lint engine (valid)
    Given the manifest of `@better-effect/cli`
    Then its `dependencies` hold `eslint` and `typescript-eslint` at `catalog:`

  @tools @PC-113 @Q86
  Scenario: [DD-04] [regression] a copy without one declared link does not load (invalid, exceptional)
    Given a declared-only copy of `@better-effect/wire` with the link to its declared `@better-effect/core` left out
    When it is loaded
    Then it does not load, and the reported error says that the package `@better-effect/core` cannot be found

Unit tests are generated from this BDD description.
*/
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
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';

const PACKAGES_DIR = path.join(path.resolve(import.meta.dirname, '../../..'), 'packages');
const SOURCE_CONDITION = '@better-effect/source';
const LINKED_SECTIONS: readonly string[] = ['dependencies', 'peerDependencies'];
const LOADS = 'loads';
const NOT_FOUND = 'Cannot find package';
const CATALOG = 'catalog:';
/** A child that has not exited by then is stopped and reported for its package. */
const LOAD_TIMEOUT_MS = 30_000;

type Manifest = Readonly<Record<string, unknown>>;

interface Package {
  readonly folder: string;
  readonly name: string;
}

const tempDirs: string[] = [];

const isRecord = (value: unknown): value is Manifest =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The value as an object; anything else counts as an empty one. */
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

/** The child calls block the worker, so a case allows every one of them its full time. */
const CASE_TIMEOUT_MS = LOAD_TIMEOUT_MS * (publishablePackages().length + 1);

const declaredNames = (manifest: Manifest): readonly string[] =>
  LINKED_SECTIONS.flatMap((section) => Object.keys(record(manifest[section])));

/** A new folder with the manifest and the sources of the package, and links to its declared dependencies only. */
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

/** The file that the source condition of the root export names. */
function entryOf(root: string): string {
  const parsed: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const entry = record(record(record(parsed)['exports'])['.'])[SOURCE_CONDITION];
  if (typeof entry !== 'string') {
    throw new Error(`${root}: the root export has no "${SOURCE_CONDITION}" file`);
  }
  return path.join(root, entry);
}

/** Output of a child process; one that never started has none, whatever the declared type says. */
const textOf = (output: unknown): string => (typeof output === 'string' ? output : '');

/** `loads`, or the line of the error output that names the package that cannot be found. */
function loadCopy(root: string): string {
  const script = `await import(${JSON.stringify(pathToFileURL(entryOf(root)).href)});`;
  const run = spawnSync(
    process.execPath,
    [`--conditions=${SOURCE_CONDITION}`, '--input-type=module', '--eval', script],
    { cwd: root, encoding: 'utf8', timeout: LOAD_TIMEOUT_MS, killSignal: 'SIGKILL' },
  );
  if (run.status === 0) return LOADS;
  const stderr = textOf(run.stderr);
  const missing = stderr.split('\n').find((line) => line.includes(NOT_FOUND));
  // a child that was stopped or never started may have written nothing, so its process error is kept
  return missing ?? [run.error?.message ?? `exit ${String(run.status)}`, stderr].join('\n');
}

const dependenciesOf = (folder: string): Manifest => record(manifestOf(folder)['dependencies']);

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
});
