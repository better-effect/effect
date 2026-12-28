import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, relativeTargets } from '../support/module-split.ts';

const SRC_DIR = resolve(import.meta.dirname, '../../src');
const KIT_DIR = join(SRC_DIR, 'kit');
const RULES_DIR = join(SRC_DIR, 'rules');
const MODULE_NAME = 'namespace-visibility.ts';
const READER_NAME = 'platform-globals.ts';
const AST_NAME = 'ast.ts';
const MODULE_LINE_LIMIT = 400;
const AST_IMPORT_PATH = '../kit/ast.ts';
const READER_IMPORT_PATH = '../kit/platform-globals.ts';
const NODES_OF = 'nodesOf';

const MODULE_EXPORTS: readonly string[] = [
  'GLOBAL_BLOCK',
  'GLOBAL_PATH',
  'bindsAround',
  'dottedIndex',
  'isTypeOnlyNamespace',
];

const READER_EXPORTS: readonly string[] = [
  'ERASED_WRAPPERS',
  'GLOBAL_HOLDERS',
  'chainResult',
  'globalRoots',
  'isErased',
  'isWriteOnly',
  'memberOn',
  'unwrapped',
];

const KIT_NAMES: readonly string[] = [AST_NAME, MODULE_NAME, READER_NAME];

const KIT_DEPENDS_ON: Readonly<Record<string, readonly string[]>> = {
  [AST_NAME]: [],
  [MODULE_NAME]: [AST_NAME],
  [READER_NAME]: [AST_NAME, MODULE_NAME],
};

const CALLERS: readonly string[] = [
  join(RULES_DIR, 'no-runtime-sniffing.ts'),
  join(RULES_DIR, 'kernel-boundary.ts'),
];

const MIXED_LIST: readonly unknown[] = [{ type: 'A' }, 1, 'x', null, [], { type: 'B' }];
const KEPT_FROM_MIXED_LIST: readonly unknown[] = [{ type: 'A' }, [], { type: 'B' }];

const kitPath = (name: string): string => join(KIT_DIR, name);

const KIT_PATHS: ReadonlyMap<string, string> = new Map(
  KIT_NAMES.map((name) => [kitPath(name), name]),
);

const missingFiles = (): readonly string[] =>
  KIT_NAMES.filter((name) => !existsSync(kitPath(name)));

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

async function load(name: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(kitPath(name)).href);
  assert(isObject(loaded), `${name} did not load as a module`);
  return loaded;
}

function targetsOf(file: string): readonly string[] {
  return existsSync(file) ? relativeTargets(file, readFileSync(file, 'utf8')) : [];
}

function kitTargets(file: string): readonly string[] {
  return targetsOf(file)
    .flatMap((target) => KIT_PATHS.get(target) ?? [])
    .toSorted();
}

function importedNames(file: string, specifier: string): readonly string[] {
  const imports = readFileSync(file, 'utf8').matchAll(
    /^import\s*\{([^}]*)\}\s*from\s*'([^']+)';/gm,
  );
  return [...imports]
    .filter((found) => found[2] === specifier)
    .flatMap((found) => (found[1] ?? '').split(','))
    .map((name) => name.trim())
    .filter((name) => name !== '');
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

describe('lint/namespace-visibility-modules', () => {
  it('[NV-01] the namespace module exists and exports exactly the five names of the visibility analysis (valid)', async () => {
    expect(existsSync(kitPath(MODULE_NAME))).toBe(true);
    const loaded = await load(MODULE_NAME);
    expect(Object.keys(loaded).toSorted()).toStrictEqual([...MODULE_EXPORTS].toSorted());
  });

  it('[NV-02] the reader keeps only the global reading and the member helpers, and nodesOf moves to the AST module (valid)', async () => {
    const reader = await load(READER_NAME);
    expect(Object.keys(reader).toSorted()).toStrictEqual([...READER_EXPORTS].toSorted());
    const ast = await load(AST_NAME);
    expect(typeof ast[NODES_OF]).toBe('function');
  });

  it('[NV-03] the three kit files stay within 400 lines, a last line without a newline counted, and the namespace module is not empty (exceptional)', () => {
    expect(lineCount(`${'line\n'.repeat(MODULE_LINE_LIMIT)}line`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(`${'line\n'.repeat(MODULE_LINE_LIMIT)}line\n`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(missingFiles()).toStrictEqual([]);
    const tooLong = KIT_NAMES.filter(
      (name) => lineCount(readFileSync(kitPath(name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
    expect(lineCount(readFileSync(kitPath(MODULE_NAME), 'utf8'))).toBeGreaterThan(0);
  });

  it('[NV-04] the three kit files depend on each other one way, with no cycle and no way back to a rule (invalid)', () => {
    expect(
      relativeTargets(kitPath('probe.ts'), "import type { NodeRecord } from './ast.js';"),
    ).toStrictEqual([kitPath(AST_NAME)]);
    expect(hasCycle({ a: ['b'], b: ['a'] })).toBe(true);
    expect(hasCycle({ a: ['b'], b: ['c'], c: [] })).toBe(false);
    expect(missingFiles()).toStrictEqual([]);
    const found = Object.fromEntries(KIT_NAMES.map((name) => [name, kitTargets(kitPath(name))]));
    const expected = Object.fromEntries(
      Object.entries(KIT_DEPENDS_ON).map(([name, targets]) => [name, [...targets].toSorted()]),
    );
    expect(found).toStrictEqual(expected);
    expect(hasCycle(found)).toBe(false);
    for (const name of KIT_NAMES) {
      const rules = targetsOf(kitPath(name)).filter((target) => target.startsWith(`${RULES_DIR}/`));
      expect(rules, name).toStrictEqual([]);
    }
  });

  it('[NV-05] both callers read nodesOf from the AST module and the other names from the reader (valid)', () => {
    for (const caller of CALLERS) {
      const targets = targetsOf(caller);
      expect(targets, caller).toContain(kitPath(AST_NAME));
      expect(targets, caller).toContain(kitPath(READER_NAME));
      expect(importedNames(caller, AST_IMPORT_PATH), caller).toContain(NODES_OF);
      expect(importedNames(caller, READER_IMPORT_PATH), caller).not.toContain(NODES_OF);
      expect(importedNames(caller, READER_IMPORT_PATH), caller).not.toStrictEqual([]);
    }
  });

  it('[NV-06] nodesOf keeps the record items of an array in order and gives an empty list for anything else (valid, invalid, exceptional)', async () => {
    const ast = await load(AST_NAME);
    const nodesOf = ast[NODES_OF];
    expect(typeof nodesOf).toBe('function');
    if (typeof nodesOf !== 'function') return;
    const read = (value: unknown): unknown => Reflect.apply(nodesOf, undefined, [value]);
    expect(read(MIXED_LIST)).toStrictEqual(KEPT_FROM_MIXED_LIST);
    expect(read(undefined)).toStrictEqual([]);
    expect(read('abc')).toStrictEqual([]);
    expect(read({})).toStrictEqual([]);
  });
});
