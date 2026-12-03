/*
# Feature: the cache migration in modules by concern (packages/lint, src/rules/migrate-cache)

@lint @EA-04
Feature: lint/migrate-cache-modules
  As a maintainer of the lint package
  I want the shared readers, the memo call, constructions and uses of the cache migration in modules of their own
  So that each file has one reason to change and stays small.

  Source: #963. The modules and their runtime exports:
    | module                         | runtime exports                                                |
    | migrate-cache/cache-file.ts    | isFunctionExpression, propertyName, receiverText, replaceFix,  |
    |                                | textOf                                                         |
    | migrate-cache/memo-call.ts     | DEFAULT_KEY_PARAM, SHAPE_PROBLEM, memoCallOf, memoText         |
    | migrate-cache/construction.ts  | migrateMake                                                    |
    | migrate-cache/cache-use.ts     | checkAwait, checkYield, migrateCall                            |
    | migrate-cache.ts               | DEFAULT_KEY_PARAM, migrateCacheRule                            |
  "The entry" is migrate-cache.ts. "The four modules" are the other rows of the table.
  What the cache migration reports and rewrites is guarded by the existing specs of the lint and cli packages.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [MC-01] [regression] the entry keeps its two runtime exports (valid)
    Given the entry
    When it is loaded
    Then its runtime exports are exactly DEFAULT_KEY_PARAM and migrateCacheRule
    And DEFAULT_KEY_PARAM is "k"

  Scenario: [MC-02] each module exports its own names and the entry passes the key name on (valid)
    Given the entry and the four modules
    When they are loaded
    Then each of the four modules exists and each file exports exactly the runtime names of its row
    And the entry's DEFAULT_KEY_PARAM has the value of the one of memo-call.ts
    And the entry depends on memo-call.ts and declares no DEFAULT_KEY_PARAM of its own

  Scenario: [MC-03] the entry and its four modules stay within 400 lines (valid)
    Given a line count that includes a last line without a newline
    Then a text of 401 lines counts 401 with and without the final newline, one of 400 lines counts 400 and an empty text 0
    And each of the four modules exists
    And neither the entry nor any of the four modules has more than 400 lines

  Scenario: [MC-04] no extracted module depends on the entry (invalid)
    Given the files a module depends on, resolved as TypeScript resolves them with the options of packages/lint/tsconfig.lib.json
    Then a module of the folder migrate-cache that holds only one of the following depends on exactly the entry:
      a type import of "../migrate-cache.js", a value import of "../migrate-cache.ts", a re-export, a type re-export,
      a namespace re-export, a type namespace re-export, a dynamic import, a dynamic import written as a template
      literal, one whose literal has an angle-bracket type assertion, one with a non-null mark, one whose literal
      stands in parentheses with "satisfies" and "as", and the type of an "import()"
    And each of the four modules exists
    And none of them depends on the entry

Unit tests are generated from this BDD description.
*/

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
    expect(Object.keys(entry).sort()).toEqual([...ENTRY_EXPORTS].sort());
    expect(entry[KEY_NAME]).toBe(KEY_VALUE);
  });

  it('[MC-02] each module exports its own names and the entry passes the key name on (valid)', async () => {
    expect(missingModules()).toEqual([]);
    const entry = await load(ENTRY_NAME);
    expect(Object.keys(entry).sort()).toEqual([...ENTRY_EXPORTS].sort());
    for (const [name, exported] of Object.entries(MODULE_EXPORTS)) {
      expect(Object.keys(await load(name)).sort(), name).toEqual([...exported].sort());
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

    expect(missingModules()).toEqual([]);
    const tooLong = [ENTRY_NAME, ...MODULE_NAMES].filter(
      (name) => lineCount(readFileSync(rulePath(name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toEqual([]);
  });

  it('[MC-04] no extracted module depends on the entry (invalid)', () => {
    for (const [spelling, text] of ENTRY_SPELLINGS) {
      expect(relativeTargets(join(MODULE_DIR, 'spelling.ts'), text), spelling).toEqual([
        ENTRY_PATH,
      ]);
    }
    expect(missingModules()).toEqual([]);
    for (const name of MODULE_NAMES) {
      const file = rulePath(name);
      expect(relativeTargets(file, readFileSync(file, 'utf8')), name).not.toContain(ENTRY_PATH);
    }
  });
});
