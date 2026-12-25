import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { execPath } from 'node:process';
import { pathToFileURL } from 'node:url';
import { panic } from '@better-effect/kernel';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';
import { baseCompilerOptions, programOf } from '@better-effect/tools-io/typescript-source';
import { afterEach, describe, expect, it } from '@rstest/core';
import { SOURCE_CONDITION } from '../lint-api.ts';
import type { ApiEntry } from '../lint-api.ts';
import { buildManifest, renderLlms } from '../llms.ts';
import type { ApiManifest, ManifestExport } from '../llms.ts';
import { entriesOk } from './support/lint-api-entries.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const KERNEL = '@better-effect/kernel';
const CHILD_TIMEOUT_MS = 30_000;
const LOAD_VALUES = [
  'const [url, names] = [process.argv[1], JSON.parse(process.argv[2])];',
  'const loaded = await import(url);',
  'process.stdout.write(JSON.stringify(names.map((name) => JSON.stringify(loaded[name]) ?? null)));',
].join('\n');
const SUMMARY =
  'Typed errors, typed dependencies, structured concurrency and cancellation on native async/await.';

const SHADOW = [
  'const Object = { freeze: (value: { readonly size: number }) => ({ size: value.size * 2 }) };',
  'export const DOUBLED = Object.freeze({ size: 3 });',
  '',
].join('\n');

const LOCAL_PROXY = [
  'const Proxy = class {',
  '  readonly size = 4;',
  '  constructor(_target: object, _handler: object) {}',
  '};',
  'export const FAKE = new Proxy({ size: 1 }, { set: (): boolean => false });',
  '',
].join('\n');

const valueIndex = (limit: number): string =>
  [
    'const BASE = { start: 2 } as const;',
    'const WRITES = { set: (): boolean => false };',
    `export const LIMITS: { readonly size: number } = Object.freeze({ size: ${String(limit)} });`,
    'export const STEPS = [...[1, 2], BASE.start, -1] satisfies readonly number[];',
    'export const SEALED = new Proxy(Object.freeze({ size: 1 }), WRITES);',
    'export const VIEW = new Proxy({ size: 1 }, { get: (): number => 2 });',
    'export const DEFAULT_HOOKS = { run: (): number => 1 };',
    'export const STAMP = Date.now();',
    "export { DOUBLED } from './shadow.ts';",
    "export { FAKE } from './proxy.ts';",
    '',
  ].join('\n');

const EXAMPLE: ApiManifest = {
  format: 1,
  release: '0.1.0',
  packages: [
    {
      name: '@better-effect/alpha',
      version: '0.1.0',
      description: 'Alpha tools.',
      entries: [
        { subpath: '.', exports: [{ name: 'retry', kind: 'function', summary: 'Runs it.' }] },
        { subpath: './extra', exports: [{ name: 'Extra', kind: 'class', summary: '' }] },
      ],
    },
    {
      name: '@better-effect/beta',
      version: '0.1.0',
      description: '',
      entries: [{ subpath: '.', exports: [{ name: 'Mode', kind: 'type', summary: '' }] }],
    },
  ],
};

afterEach(removeFixtureRoots);

function readRecord(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(parsed)) return panic(new TypeError(`${file} is not a JSON object`));
  return parsed;
}

function valueRoot(limit = 10): string {
  return createFixtureRoot({
    alpha: {
      files: {
        'src/index.ts': valueIndex(limit),
        'src/shadow.ts': SHADOW,
        'src/proxy.ts': LOCAL_PROXY,
      },
      fields: { version: '0.1.0' },
    },
  });
}

function exportsOf(manifest: ApiManifest, name: string): ReadonlyMap<string, ManifestExport> {
  const entry = manifest.packages
    .find((found) => found.name === name)
    ?.entries.find((found) => found.subpath === '.');
  return new Map((entry?.exports ?? []).map((found) => [found.name, found]));
}

function valuesOf(manifest: ApiManifest): Readonly<Record<string, unknown>> {
  const found = exportsOf(manifest, '@better-effect/alpha');
  return Object.fromEntries(
    [...found.values()].map((item) => [item.name, item.computed ?? item.value]),
  );
}

function checkerNames(entries: readonly ApiEntry[]): ReadonlyMap<string, readonly string[]> {
  const program = programOf(
    entries.map((entry) => entry.file),
    baseCompilerOptions(REPO_ROOT) ?? {},
  );
  const checker = program.getTypeChecker();
  return new Map(
    entries.map((entry) => {
      const source = program.getSourceFile(entry.file);
      const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
      const exported = symbol === undefined ? [] : checker.getExportsOfModule(symbol);
      return [entry.file, exported.map((found) => found.name).toSorted()];
    }),
  );
}

function manifestEntry(
  manifest: ApiManifest,
  entry: ApiEntry,
): readonly ManifestExport[] | undefined {
  return manifest.packages
    .find((found) => found.name === entry.packageName)
    ?.entries.find((found) => found.subpath === entry.subpath)?.exports;
}

function shippedValues(file: string, names: readonly string[]): readonly unknown[] {
  const args = [`--conditions=${SOURCE_CONDITION}`, '--input-type=module', '-e', LOAD_VALUES];
  const child = spawnSync(execPath, [...args, pathToFileURL(file).href, JSON.stringify(names)], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
  });
  expect(child.status, child.stderr).toBe(0);
  const parsed: unknown = JSON.parse(child.stdout);
  return Array.isArray(parsed) ? parsed : [];
}

function differingValues(entry: ApiEntry, listed: readonly ManifestExport[]): readonly string[] {
  const valued = listed.filter((item) => item.value !== undefined);
  const shipped = shippedValues(
    entry.file,
    valued.map((item) => item.name),
  );
  return valued
    .filter((item, index) => item.value !== shipped[index])
    .map((item) => `${entry.packageName}${entry.subpath} ${item.name}`);
}

describe('llms on the repository', () => {
  it('[LL-09] on the repository the manifest lists the whole public surface except the internal kernel, with the shipped values (valid) [CC-15]', () => {
    const manifest = buildManifest(REPO_ROOT);
    const published = entriesOk(REPO_ROOT);
    expect(published.some((entry) => entry.packageName === KERNEL)).toBe(true);
    expect(manifest.packages.map((found) => found.name)).not.toContain(KERNEL);
    const entries = published.filter((entry) => entry.packageName !== KERNEL);
    expect(manifest.packages.map((found) => found.name)).toEqual(
      [...new Set(entries.map((entry) => entry.packageName))].toSorted(),
    );
    const expected = checkerNames(entries);
    const differing: string[] = [];
    let compared = 0;
    for (const entry of entries) {
      const listed = manifestEntry(manifest, entry) ?? [];
      expect(
        listed.map((item) => item.name),
        entry.file,
      ).toEqual(expected.get(entry.file));
      compared += listed.filter((item) => item.value !== undefined).length;
      differing.push(...differingValues(entry, listed));
    }
    expect(differing).toEqual([]);
    expect(compared).toBeGreaterThan(0);
    expect(exportsOf(manifest, '@better-effect/core').get('run')?.kind).toBe('function');
    for (const [pkg, name] of [
      ['lint', 'CHECK_DEFAULTS'],
      ['cli', 'RUNTIME_DEFAULTS'],
      ['cli', 'MIGRATION_DEFAULTS'],
      ['wire', 'WIRE_DEFAULTS'],
      ['cache', 'DEFAULT_MEMO_CAPACITY'],
    ] as const) {
      const found = exportsOf(manifest, `@better-effect/${pkg}`).get(name);
      expect(found?.value, name).toBeDefined();
      expect(found?.computed, name).toBeUndefined();
    }
    const stages = exportsOf(manifest, '@better-effect/cli').get('DEFAULT_STAGES');
    expect(stages?.computed).toBe(true);
    expect(stages?.value).toBeUndefined();
  });

  it('[LL-10] the generator is a release step and not a gate (valid)', () => {
    const targets = readRecord(path.join(REPO_ROOT, 'tools/project.json'))['targets'];
    const target = isRecord(targets) ? targets['llms'] : undefined;
    expect(target).toMatchObject({
      cache: false,
      options: { command: 'node tools/scripts/llms.ts' },
    });
    const scripts = readRecord(path.join(REPO_ROOT, 'package.json'))['scripts'];
    const check = isRecord(scripts) ? scripts['check'] : undefined;
    expect(typeof check).toBe('string');
    expect(check).not.toContain('llms');
  });
});

describe('llms values', () => {
  it('[LL-11] values are read from the declaration, and only real built-ins are looked through (valid and invalid)', () => {
    const manifest = buildManifest(valueRoot());
    expect(valuesOf(manifest)).toStrictEqual({
      DEFAULT_HOOKS: true,
      DOUBLED: true,
      FAKE: true,
      LIMITS: '{"size":10}',
      SEALED: '{"size":1}',
      STAMP: true,
      STEPS: '[1,2,2,-1]',
      VIEW: true,
    });
    for (const item of exportsOf(manifest, '@better-effect/alpha').values()) {
      expect(item.value === undefined, item.name).toBe(item.computed === true);
    }
    const changed = buildManifest(valueRoot(11));
    expect(JSON.stringify(changed)).toBe(
      JSON.stringify(manifest).replace(
        JSON.stringify('{"size":10}'),
        JSON.stringify('{"size":11}'),
      ),
    );
  });

  it('[LL-12] the llms.txt summary is the description of the core package (valid)', () => {
    const core = readRecord(path.join(REPO_ROOT, 'packages/core/package.json'));
    expect(core['description']).toBe(SUMMARY);
    expect(renderLlms(EXAMPLE).split('\n')[2]).toBe(
      `> ${String(core['description'])} Release 0.1.0.`,
    );
  });
});
