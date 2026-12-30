import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, relativeTargets } from './support/module-split.ts';

const RULES_DIR = resolve(import.meta.dirname, '../src/rules');
const MODULE_DIR = join(RULES_DIR, 'migrate-services');
const ENTRY_PATH = join(RULES_DIR, 'migrate-services.ts');
const MODULE_LINE_LIMIT = 400;

const ENTRY_EXPORTS: readonly string[] = ['migrateServicesRule'];

const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'class-rewrite.ts': ['classRewrite'],
  'layer-types.ts': ['layerTypeFixOf'],
};

const MODULE_NAMES: readonly string[] = Object.keys(MODULE_EXPORTS);

const LAYER_FILES: readonly string[] = [
  'layers.ts',
  'layer-maps.ts',
  'runtime-uses.ts',
  'managed-runtime.ts',
];

const MODULE_DEPENDS_ON: Readonly<Record<string, readonly string[]>> = {
  'class-rewrite.ts': [],
  'layer-types.ts': ['layers.ts', 'layer-maps.ts'],
};

const GRAPH_NAMES: readonly string[] = [...MODULE_NAMES, ...LAYER_FILES];

const modulePath = (name: string): string => join(MODULE_DIR, name);

const GRAPH_PATHS: ReadonlyMap<string, string> = new Map(
  GRAPH_NAMES.map((name) => [modulePath(name), name]),
);

const MODULE_PATHS: ReadonlyMap<string, string> = new Map(
  MODULE_NAMES.map((name) => [modulePath(name), name]),
);

const missingFiles = (names: readonly string[]): readonly string[] =>
  names.filter((name) => !existsSync(modulePath(name)));

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

async function load(file: string): Promise<Readonly<Record<string, unknown>>> {
  assert(existsSync(file), `${file} does not exist`);
  const loaded: unknown = await import(pathToFileURL(file).href);
  assert(isObject(loaded), `${file} did not load as a module`);
  return loaded;
}

async function expectExports(name: string): Promise<void> {
  const loaded = await load(modulePath(name));
  const expected = MODULE_EXPORTS[name] ?? [];
  expect(Object.keys(loaded).toSorted(), name).toStrictEqual([...expected].toSorted());
}

function targetsOf(file: string): readonly string[] {
  return existsSync(file) ? relativeTargets(file, readFileSync(file, 'utf8')) : [];
}

function splitTargets(file: string, among: ReadonlyMap<string, string>): readonly string[] {
  return targetsOf(file)
    .flatMap((target) => among.get(target) ?? [])
    .toSorted();
}

function hasCycle(graph: Readonly<Record<string, readonly string[]>>): boolean {
  const done = new Set<string>();
  const active = new Set<string>();
  const visit = (name: string): boolean => {
    if (active.has(name)) return true;
    if (done.has(name)) return false;
    active.add(name);
    const found = (graph[name] ?? []).some(visit);
    active.delete(name);
    done.add(name);
    return found;
  };
  return Object.keys(graph).some(visit);
}

describe('lint/migrate-services-entry-modules', () => {
  it('[SE-01] the class rewrite module exists and exports only classRewrite (valid)', async () => {
    await expectExports('class-rewrite.ts');
  });

  it('[SE-02] the layer type module exists and exports only layerTypeFixOf (valid)', async () => {
    await expectExports('layer-types.ts');
  });

  it('[SE-03] the rule entry and the two modules exist and stay within 400 lines, a last line without a newline counted (exceptional)', () => {
    expect(lineCount(`${'line\n'.repeat(MODULE_LINE_LIMIT)}line`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(existsSync(ENTRY_PATH)).toBe(true);
    expect(missingFiles(MODULE_NAMES)).toStrictEqual([]);
    const files = [ENTRY_PATH, ...MODULE_NAMES.map(modulePath)];
    const tooLong = files.filter(
      (file) => lineCount(readFileSync(file, 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
  });

  it('[SE-04] the two modules and the layer files depend one way, with no cycle and no way back to the rule entry (invalid)', () => {
    expect(hasCycle({ a: ['b'], b: ['a'] })).toBe(true);
    expect(hasCycle({ a: ['b'], b: [] })).toBe(false);
    expect(missingFiles(GRAPH_NAMES)).toStrictEqual([]);
    const graph = Object.fromEntries(
      GRAPH_NAMES.map((name) => [name, splitTargets(modulePath(name), GRAPH_PATHS)]),
    );
    for (const [name, expected] of Object.entries(MODULE_DEPENDS_ON)) {
      expect(graph[name], name).toStrictEqual([...expected].toSorted());
    }
    expect(hasCycle(graph)).toBe(false);
    for (const name of GRAPH_NAMES) {
      expect(targetsOf(modulePath(name)), name).not.toContain(ENTRY_PATH);
    }
  });

  it('[SE-05] the rule entry depends on both new modules (valid)', () => {
    expect(splitTargets(ENTRY_PATH, MODULE_PATHS)).toStrictEqual([...MODULE_NAMES].toSorted());
  });

  it('[SE-06] the rule entry still exports only migrateServicesRule (valid) [regression]', async () => {
    const entry = await load(ENTRY_PATH);
    expect(Object.keys(entry).toSorted()).toStrictEqual([...ENTRY_EXPORTS].toSorted());
  });
});
