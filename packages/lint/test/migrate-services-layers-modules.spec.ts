import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, relativeTargets } from './support/module-split.ts';

const RULES_DIR = resolve(import.meta.dirname, '../src/rules');
const MODULE_DIR = join(RULES_DIR, 'migrate-services');
const ENTRY_NAME = 'layers.ts';
const ENTRY_PATH = join(MODULE_DIR, ENTRY_NAME);
const MODULE_LINE_LIMIT = 400;

const ENTRY_EXPORTS: readonly string[] = [
  'LAYER_ENTRY_MEMBERS',
  'LAYER_MERGE_MEMBERS',
  'NO_PLAIN_DEPS',
  'WIRE_NAME',
  'copiedParts',
  'entryFor',
  'entryText',
  'layerCallMember',
  'plainDepsEntry',
  'plainDepsOf',
  'typedEntry',
];

const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'layer-maps.ts': [
    'isCurriedHead',
    'isInsideLayerMerge',
    'isManagedRuntimeLayer',
    'layerValueText',
    'mergeItems',
    'pipeCopiedParts',
    'pipeItems',
    'pipeRole',
  ],
  'runtime-uses.ts': ['programOf', 'runtimeUseEdits'],
  'managed-runtime.ts': ['importedRuntimeFix', 'managedRuntimeFix'],
};

const SPLIT_NAMES: readonly string[] = [ENTRY_NAME, ...Object.keys(MODULE_EXPORTS)];

const MODULE_DEPENDS_ON: Readonly<Record<string, readonly string[]>> = {
  [ENTRY_NAME]: [],
  'layer-maps.ts': [ENTRY_NAME],
  'runtime-uses.ts': [ENTRY_NAME],
  'managed-runtime.ts': [ENTRY_NAME, 'layer-maps.ts', 'runtime-uses.ts'],
};

const CALLERS_DEPEND_ON: Readonly<Record<string, readonly string[]>> = {
  [join(RULES_DIR, 'migrate-services.ts')]: [ENTRY_NAME, 'layer-maps.ts', 'managed-runtime.ts'],
  [join(RULES_DIR, 'migrate-logging.ts')]: [ENTRY_NAME],
  [join(MODULE_DIR, 'factory.ts')]: [ENTRY_NAME],
};

const modulePath = (name: string): string => join(MODULE_DIR, name);

const SPLIT_PATHS: ReadonlyMap<string, string> = new Map(
  SPLIT_NAMES.map((name) => [modulePath(name), name]),
);

const missingFiles = (): readonly string[] =>
  SPLIT_NAMES.filter((name) => !existsSync(modulePath(name)));

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

async function load(name: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(modulePath(name)).href);
  assert(isObject(loaded), `${name} did not load as a module`);
  return loaded;
}

function targetsOf(file: string): readonly string[] {
  return existsSync(file) ? relativeTargets(file, readFileSync(file, 'utf8')) : [];
}

function splitTargets(file: string): readonly string[] {
  return targetsOf(file)
    .flatMap((target) => SPLIT_PATHS.get(target) ?? [])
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

describe('lint/migrate-services-layers-modules', () => {
  it('[SL-01] the entry exports exactly the eleven names of the layer entry code (valid)', async () => {
    const entry = await load(ENTRY_NAME);
    expect(Object.keys(entry).toSorted()).toStrictEqual([...ENTRY_EXPORTS].toSorted());
  });

  it('[SL-02] each of the three modules exists and exports exactly its own names (valid)', async () => {
    expect(missingFiles()).toStrictEqual([]);
    for (const [name, exported] of Object.entries(MODULE_EXPORTS)) {
      const loaded = await load(name);
      expect(Object.keys(loaded).toSorted(), name).toStrictEqual([...exported].toSorted());
    }
  });

  it('[SL-03] the entry and the three modules stay within 400 lines, a last line without a newline counted (exceptional)', () => {
    expect(lineCount(`${'line\n'.repeat(MODULE_LINE_LIMIT)}line`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(`${'line\n'.repeat(MODULE_LINE_LIMIT)}line\n`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(missingFiles()).toStrictEqual([]);
    const tooLong = SPLIT_NAMES.filter(
      (name) => lineCount(readFileSync(modulePath(name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
  });

  it('[SL-04] the four files depend on each other one way, with no cycle and no way back to the rule (invalid)', () => {
    expect(
      relativeTargets(modulePath('probe.ts'), "import type { Bindings } from './layers.js';"),
    ).toStrictEqual([ENTRY_PATH]);
    expect(hasCycle({ a: ['b'], b: ['a'] })).toBe(true);
    expect(hasCycle({ a: ['b'], b: ['c'], c: [] })).toBe(false);
    expect(missingFiles()).toStrictEqual([]);
    const found = Object.fromEntries(
      SPLIT_NAMES.map((name) => [name, splitTargets(modulePath(name))]),
    );
    const expected = Object.fromEntries(
      Object.entries(MODULE_DEPENDS_ON).map(([name, targets]) => [name, [...targets].toSorted()]),
    );
    expect(found).toStrictEqual(expected);
    expect(hasCycle(found)).toBe(false);
    for (const name of SPLIT_NAMES) {
      expect(targetsOf(modulePath(name)), name).not.toContain(
        join(RULES_DIR, 'migrate-services.ts'),
      );
    }
  });

  it('[SL-05] the callers depend on exactly the split files they use (valid)', () => {
    expect(missingFiles()).toStrictEqual([]);
    for (const [caller, expected] of Object.entries(CALLERS_DEPEND_ON)) {
      expect(splitTargets(caller), caller).toStrictEqual([...expected].toSorted());
    }
  });
});
