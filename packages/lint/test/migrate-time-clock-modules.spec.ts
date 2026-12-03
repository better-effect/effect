/*
# Feature: the clock migration in modules by concern (packages/lint, src/rules/migrate-time)

@lint @EA-04
Feature: lint/migrate-time-clock-modules
  As a maintainer of the lint package
  I want clock-layer planning and clock-use rewriting in modules of their own
  So that each file has one reason to change and stays small.

  Source: #939. The modules and their runtime exports:
    | module           | runtime exports                                                                      |
    | clock-context.ts | argumentsOf, textOf                                                                   |
    | clock-layer.ts   | FAKE_CLOCK_NAME, clockEffectLayerPlan, clockLayerPlan, isClockEffectLayerCall,        |
    |                  | isClockEffectLayerPart, isClockLayerCall, isTestClockLayerCall, singleFakeClockName,  |
    |                  | testClockLayerPlan                                                                    |
    | clock-use.ts     | isMoverCall, planMovers, provideClockPlan                                             |
    | clock.ts         | the twelve names of clock-layer.ts and clock-use.ts                                   |
  "The entry" is clock.ts. A "clock file" is a file "clock*.ts" of the folder.
  What the clock migration reports and rewrites is guarded by the existing specs of the lint and cli packages.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [CK-01] [regression] the entry keeps its twelve runtime exports (valid)
    Given the entry
    When it is loaded
    Then its runtime exports are exactly the nine names of clock-layer.ts and the three names of clock-use.ts of the table

  Scenario: [CK-02] each module exports its own names and the entry passes them on (valid)
    Given the three modules behind the entry
    When they and the entry are loaded
    Then each module exists and its runtime exports are exactly its row of the table
    And every name of clock-layer.ts and of clock-use.ts is the very same value on the entry

  Scenario: [CK-03] each clock file stays within 400 lines, a last line without a newline counted (exceptional)
    Given a line count that includes a last line without a newline
    Then a text of 401 lines counts 401 with and without the final newline, one of 400 lines counts 400 and an empty text 0
    And no clock file has more than 400 lines

  Scenario: [CK-04] no module behind the entry depends on it, however the specifier is spelled (invalid)
    Given the files a module depends on, resolved as TypeScript resolves them with the options of packages/lint/tsconfig.lib.json
    Then a module of the folder that holds only one of the following depends on exactly the entry:
      a type import of "./clock.js", a type import of "./clock.ts", a value import of "./clock.js",
      a re-export of "./clock.js", a type re-export of "./clock.js", a dynamic import of "./clock.js",
      a dynamic import of "./clock.js" written as a template literal, a dynamic import whose literal stands in
      parentheses with "satisfies" and "as", one with an angle-bracket type assertion, one with a non-null mark,
      one whose literal stands in parentheses that carry a non-null mark, a namespace re-export of "./clock.js",
      a type namespace re-export of "./clock.js", and the type "import('./clock.js').ClockContext"
    And each of the three modules behind the entry exists
    And none of them depends on the entry

Unit tests are generated from this BDD description.
*/

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';

const PACKAGE_DIR = resolve(import.meta.dirname, '..');
const MODULE_DIR = join(PACKAGE_DIR, 'src/rules/migrate-time');
const TSCONFIG_PATH = join(PACKAGE_DIR, 'tsconfig.lib.json');
const ENTRY_NAME = 'clock.ts';
const ENTRY_PATH = join(MODULE_DIR, ENTRY_NAME);
/** The entry and every module beside it that belongs to the clock. */
const FILE_PREFIX = 'clock';
const MODULE_LINE_LIMIT = 400;

const LAYER_EXPORTS: readonly string[] = [
  'FAKE_CLOCK_NAME',
  'clockEffectLayerPlan',
  'clockLayerPlan',
  'isClockEffectLayerCall',
  'isClockEffectLayerPart',
  'isClockLayerCall',
  'isTestClockLayerCall',
  'singleFakeClockName',
  'testClockLayerPlan',
];
const USE_EXPORTS: readonly string[] = ['isMoverCall', 'planMovers', 'provideClockPlan'];
const ENTRY_EXPORTS: readonly string[] = [...LAYER_EXPORTS, ...USE_EXPORTS];

/** The modules behind the entry and their runtime exports. */
const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'clock-context.ts': ['argumentsOf', 'textOf'],
  'clock-layer.ts': LAYER_EXPORTS,
  'clock-use.ts': USE_EXPORTS,
};
const MODULE_NAMES = Object.keys(MODULE_EXPORTS);
/** The modules whose names the entry passes on. */
const PASSED_ON: readonly string[] = ['clock-layer.ts', 'clock-use.ts'];

/** Modules that depend on the entry and on nothing else, one spelling each. */
const ENTRY_SPELLINGS: ReadonlyArray<readonly [string, string]> = [
  ['a type import of ./clock.js', "import type { ClockContext } from './clock.js';"],
  ['a type import of ./clock.ts', "import type { ClockContext } from './clock.ts';"],
  ['a value import', "import { planMovers } from './clock.js';"],
  ['a re-export', "export { planMovers } from './clock.js';"],
  ['a type re-export', "export type { ClockContext } from './clock.js';"],
  ['a dynamic import', "export const load = () => import('./clock.js');"],
  ['a dynamic import of a template literal', 'export const load = () => import(`./clock.js`);'],
  [
    'a dynamic import with an angle-bracket assertion',
    "export const load = () => import(<string>'./clock.js');",
  ],
  ['a dynamic import with a non-null mark', "export const load = () => import('./clock.js'!);"],
  [
    'a dynamic import with parentheses and casts',
    "export const load = () => import(('./clock.js' satisfies string) as string);",
  ],
  [
    'a dynamic import with a non-null mark on parentheses',
    "export const load = () => import(('./clock.js')!);",
  ],
  ['a namespace re-export', "export * as clock from './clock.js';"],
  ['a type namespace re-export', "export type * as clock from './clock.js';"],
  ['an import type', "export type Context = import('./clock.js').ClockContext;"],
];

const modulePath = (name: string): string => join(MODULE_DIR, name);

const missingModules = (): readonly string[] =>
  MODULE_NAMES.filter((name) => !existsSync(modulePath(name)));

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/** Loads one module by a computed path, so the spec compiles before the module exists. */
async function load(name: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(modulePath(name)).href);
  if (!isObject(loaded)) throw new Error(`${name} did not load as a module`);
  return loaded;
}

/** The lines of a text; a last line without a newline counts too. */
function lineCount(text: string): number {
  const parts = text.split('\n');
  return parts.at(-1) === '' ? parts.length - 1 : parts.length;
}

/** The module resolution options that the package builds its sources with. */
function compilerOptions(): ts.CompilerOptions {
  const config = ts.readConfigFile(TSCONFIG_PATH, (file) => ts.sys.readFile(file));
  return ts.parseJsonConfigFileContent(config.config, ts.sys, dirname(TSCONFIG_PATH)).options;
}

/** The expression inside parentheses and the type syntax that is erased, which change nothing about what is loaded. */
function unwrapped(expression: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(expression) ||
    ts.isAssertionExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isNonNullExpression(expression)
    ? unwrapped(expression.expression)
    : expression;
}

/** The literal specifiers of the dynamic imports of a module, however the literal is wrapped. */
function dynamicSpecifiers(file: string, text: string): readonly string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [argument] = node.arguments;
      const literal = argument === undefined ? undefined : unwrapped(argument);
      if (literal !== undefined && ts.isStringLiteralLike(literal)) found.push(literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));
  return found;
}

/** The files that the relative specifiers of a module resolve to for TypeScript, each once. */
function relativeTargets(file: string, text: string): readonly string[] {
  const options = compilerOptions();
  const scanned = ts.preProcessFile(text, true, true).importedFiles.map((found) => found.fileName);
  const targets = [...scanned, ...dynamicSpecifiers(file, text)]
    .filter((specifier) => specifier.startsWith('.'))
    .map((specifier) => {
      const resolved = ts.resolveModuleName(specifier, file, options, ts.sys).resolvedModule;
      return resolve(dirname(file), resolved?.resolvedFileName ?? specifier);
    });
  return [...new Set(targets)];
}

describe('lint/migrate-time-clock-modules', () => {
  it('[CK-01] [regression] the entry keeps its twelve runtime exports (valid)', async () => {
    const entry = await load(ENTRY_NAME);
    expect(Object.keys(entry).sort()).toEqual([...ENTRY_EXPORTS].sort());
  });

  it('[CK-02] each module exports its own names and the entry passes them on (valid)', async () => {
    expect(missingModules()).toEqual([]);
    const entry = await load(ENTRY_NAME);
    for (const [name, exported] of Object.entries(MODULE_EXPORTS)) {
      const loaded = await load(name);
      expect(Object.keys(loaded).sort(), name).toEqual([...exported].sort());
      if (!PASSED_ON.includes(name)) continue;
      for (const passed of exported) {
        expect(entry[passed], passed).toBeDefined();
        expect(entry[passed], passed).toBe(loaded[passed]);
      }
    }
  });

  it('[CK-03] each clock file stays within 400 lines, a last line without a newline counted (exceptional)', () => {
    const full = 'line\n'.repeat(MODULE_LINE_LIMIT);
    expect(lineCount(`${full}line\n`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(`${full}line`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(full)).toBe(MODULE_LINE_LIMIT);
    expect(lineCount('')).toBe(0);

    const files = readdirSync(MODULE_DIR).filter(
      (name) => name.startsWith(FILE_PREFIX) && name.endsWith('.ts'),
    );
    expect(files).toContain(ENTRY_NAME);
    const tooLong = files.filter(
      (name) => lineCount(readFileSync(modulePath(name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toEqual([]);
  });

  it('[CK-04] no module behind the entry depends on it, however the specifier is spelled (invalid)', () => {
    for (const [spelling, text] of ENTRY_SPELLINGS) {
      expect(relativeTargets(modulePath('spelling.ts'), text), spelling).toEqual([ENTRY_PATH]);
    }
    expect(missingModules()).toEqual([]);
    for (const name of MODULE_NAMES) {
      const file = modulePath(name);
      expect(relativeTargets(file, readFileSync(file, 'utf8')), name).not.toContain(ENTRY_PATH);
    }
  });
});
