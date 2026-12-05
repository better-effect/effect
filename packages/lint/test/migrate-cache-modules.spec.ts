import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { lineCount, relativeTargets } from './support/module-split.ts';

const RULES_DIR = resolve(import.meta.dirname, '../src/rules');
const MODULE_DIR = join(RULES_DIR, 'migrate-cache');
const ENTRY_NAME = 'migrate-cache.ts';
const ENTRY_PATH = join(RULES_DIR, ENTRY_NAME);
const KEY_NAME = 'DEFAULT_KEY_PARAM';
const KEY_VALUE = 'k';
const KEY_MODULE = 'migrate-cache/memo-call.ts';
const MODULE_LINE_LIMIT = 400;

const ENTRY_EXPORTS: readonly string[] = [KEY_NAME, 'migrateCacheRule'];

/** The four modules beside the entry and their runtime exports, by path inside the rules folder. */
const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'migrate-cache/cache-file.ts': [
    'isFunctionExpression',
    'propertyName',
    'receiverText',
    'replaceFix',
    'textOf',
  ],
  [KEY_MODULE]: [KEY_NAME, 'SHAPE_PROBLEM', 'memoCallOf', 'memoText'],
  'migrate-cache/construction.ts': ['migrateMake'],
  'migrate-cache/cache-use.ts': ['checkAwait', 'checkYield', 'migrateCall'],
};
const MODULE_NAMES = Object.keys(MODULE_EXPORTS);

/** Modules of the folder `migrate-cache` that depend on the entry and on nothing else, one spelling each. */
const ENTRY_SPELLINGS: ReadonlyArray<readonly [string, string]> = [
  ['a type import', "import type { Options } from '../migrate-cache.js';"],
  ['a value import', "import { migrateCacheRule } from '../migrate-cache.ts';"],
  ['a re-export', "export { migrateCacheRule } from '../migrate-cache.js';"],
  ['a type re-export', "export type { Options } from '../migrate-cache.js';"],
  ['a namespace re-export', "export * as rule from '../migrate-cache.js';"],
  ['a type namespace re-export', "export type * as rule from '../migrate-cache.ts';"],
  ['a dynamic import', "export const load = () => import('../migrate-cache.js');"],
  [
    'a dynamic import of a template literal',
    'export const load = () => import(`../migrate-cache.js`);',
  ],
  [
    'a dynamic import with an angle-bracket assertion',
    "export const load = () => import(<string>'../migrate-cache.js');",
  ],
  [
    'a dynamic import with a non-null mark',
    "export const load = () => import('../migrate-cache.js'!);",
  ],
  [
    'a dynamic import with parentheses and casts',
    "export const load = () => import(('../migrate-cache.js' satisfies string) as string);",
  ],
  ['an import type', "export type Options = import('../migrate-cache.ts').Options;"],
];

const rulePath = (name: string): string => join(RULES_DIR, name);

const missingModules = (): readonly string[] =>
  MODULE_NAMES.filter((name) => !existsSync(rulePath(name)));

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/** Loads one module by a computed path, so the spec compiles before the module exists. */
async function load(name: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(rulePath(name)).href);
  if (!isObject(loaded)) throw new Error(`${name} did not load as a module`);
  return loaded;
}

/** The names that the top-level variable statements of a module declare. */
function declaredVariables(file: string, text: string): readonly string[] {
  return ts
    .createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    .statements.filter((statement) => ts.isVariableStatement(statement))
    .flatMap((statement) =>
      statement.declarationList.declarations.map((declaration) => declaration.name.getText()),
    );
}

describe('lint/migrate-cache-modules', () => {
  it('[MC-01] [regression] the entry keeps its two runtime exports (valid)', async () => {
    const entry = await load(ENTRY_NAME);
    expect(Object.keys(entry).sort()).toStrictEqual([...ENTRY_EXPORTS].sort());
    expect(entry[KEY_NAME]).toBe(KEY_VALUE);
  });

  it('[MC-02] each module exports its own names and the entry passes the key name on (valid)', async () => {
    expect(missingModules()).toStrictEqual([]);
    const entry = await load(ENTRY_NAME);
    expect(Object.keys(entry).sort()).toStrictEqual([...ENTRY_EXPORTS].sort());
    for (const [name, exported] of Object.entries(MODULE_EXPORTS)) {
      expect(Object.keys(await load(name)).sort(), name).toStrictEqual([...exported].sort());
    }
    const keyModule = await load(KEY_MODULE);
    expect(entry[KEY_NAME]).toBe(keyModule[KEY_NAME]);
    const text = readFileSync(ENTRY_PATH, 'utf8');
    expect(relativeTargets(ENTRY_PATH, text)).toContain(rulePath(KEY_MODULE));
    expect(declaredVariables(ENTRY_PATH, text)).not.toContain(KEY_NAME);
  });

  it('[MC-03] the entry and its four modules stay within 400 lines (valid)', () => {
    const full = 'line\n'.repeat(MODULE_LINE_LIMIT);
    expect(lineCount(`${full}line\n`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(`${full}line`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(full)).toBe(MODULE_LINE_LIMIT);
    expect(lineCount('')).toBe(0);

    expect(missingModules()).toStrictEqual([]);
    const tooLong = [ENTRY_NAME, ...MODULE_NAMES].filter(
      (name) => lineCount(readFileSync(rulePath(name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
  });

  it('[MC-04] no extracted module depends on the entry (invalid)', () => {
    for (const [spelling, text] of ENTRY_SPELLINGS) {
      expect(relativeTargets(join(MODULE_DIR, 'spelling.ts'), text), spelling).toStrictEqual([
        ENTRY_PATH,
      ]);
    }
    expect(missingModules()).toStrictEqual([]);
    for (const name of MODULE_NAMES) {
      const file = rulePath(name);
      expect(relativeTargets(file, readFileSync(file, 'utf8')), name).not.toContain(ENTRY_PATH);
    }
  });
});
