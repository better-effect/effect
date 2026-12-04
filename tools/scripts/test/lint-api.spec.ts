/*
Feature: lint:api reader and runner: the public signatures of every published package go through every registered rule (G8 §1, §6 item 9; QS-34)
  The CI API check reads what our published packages really expose and hands it to rules.
  1. Every folder under packages/ whose package.json is not "private": true is a published package.
  2. Its shipped code entries are the keys of "publishConfig.exports", or of "exports" when there is none. A string value ending in ".json" is metadata. Each shipped key takes its source file from the "@better-effect/source" condition of the same key in "exports". A key found only in "exports" is workspace-only and is skipped.
  3. A shipped key without a source condition, a source file that does not exist or that the compiler cannot load, and a repository with no entry at all are errors named ApiCheckError.
  4. The compiler options come from tsconfig.base.json in the root; a missing or invalid file is an ApiCheckError.
  5. One TypeScript program is built over all entry files.
  6. The exports of each entry are read under their public names, with re-exports resolved.
  7. Functions and function-typed values give one signature per call signature, so an overload implementation is left out. A class gives its constructors. A class, interface or type alias gives its own declared methods, without private, protected and "#" members.
     A type-only export gives no function or constructor signature, and keeps the methods of its type.
  8. Each signature has a file relative to the root, a 1-based line and its parameters, shown as the declaration emit would write them.
  9. Signatures are sorted by file, line and name.
  10. Every rule is called once with the same view; the findings of all rules are sorted by file, line and rule.
  11. A finding prints as "<file>:<line>: lint:api/<rule> <name>: <message>".

  In scenarios LA-01 to LA-08 a temporary root holds the repository's tsconfig.base.json, and every package has the export shape of a real package. A package is named "demo" unless a step says otherwise.

  Scenario: [LA-01] functions and function-typed values are public signatures, other values are not (valid)
    Given src/index.ts line 1 is "export interface TimeoutOptions { readonly signal?: AbortSignal }"
    And line 2 is "export function timeout(op: string, ms: number, options?: TimeoutOptions): void {}"
    And line 3 is "export const go: (target: string, ...rest: readonly number[]) => void = () => {};"
    And line 4 is "export const LIMIT = 3;"
    When the check runs with no rule
    Then the only entry is the "." export of "@better-effect/demo"
    And the signatures are exactly "timeout" at line 2 with the parameters op (string), ms (number) and options (TimeoutOptions, optional)
    And "go" at line 3 with the parameters target (string) and rest (readonly number[], rest)
    And both have the kind "function" and the file "packages/demo/src/index.ts"
    And there is no signature for "LIMIT" and no finding

  Scenario: [LA-02] default parameters are shown as the declaration emit writes them (valid)
    Given src/index.ts line 1 is "export function take(source: string, limit = 3): void {}"
    And line 2 is "export function lead(limit = 3, source: string): void {}"
    And line 3 is "export function leadAnn(limit: number = 3, source: string): void {}"
    And line 4 is "export function leadUnion(limit: number | undefined = 3, source: string): void {}"
    And line 5 is "export function tailAnn(source: string, limit: number = 3): void {}"
    When the check runs
    Then take has source (string, required) and limit (number, optional)
    And lead, leadAnn and leadUnion each have limit (number | undefined, required) and source (string, required)
    And tailAnn has source (string, required) and limit (number, optional)
    And the TypeScript declaration emit of the same text, with the repository's compiler options, writes the lines
      """
      export declare function take(source: string, limit?: number): void;
      export declare function lead(limit: number | undefined, source: string): void;
      export declare function leadAnn(limit: number | undefined, source: string): void;
      export declare function leadUnion(limit: number | undefined, source: string): void;
      export declare function tailAnn(source: string, limit?: number): void;
      """

  Scenario: [LA-03] the implementation of an overloaded function is not public (valid)
    Given src/index.ts line 1 is "export function pick(value: string): string;"
    And line 2 is "export function pick(value: string, options: PickOptions): string;"
    And line 3 is "export function pick(value: string, options?: PickOptions): string { return value; }"
    And line 4 is "export interface PickOptions { readonly trim?: boolean }"
    When the check runs
    Then exactly two signatures are named "pick", at line 1 with one parameter and at line 2 with two
    And none is at line 3

  Scenario: [LA-04] own methods and constructors are signatures, other members are not (valid)
    Given src/index.ts line 1 is "export interface Base { start(): void }"
    And line 2 is "export interface Clock extends Base { sleep(ms: number): Promise<void>; readonly onTick?: (at: number) => void; readonly now: number }"
    And line 3 is "export type Timer = { cancel(reason?: unknown): void };"
    And line 4 is "export { Pool } from './pool.ts';"
    And src/pool.ts declares "export class Pool" with, on lines 2 to 6, "constructor(size: number) {}", "acquire(): void {}", "private drain(): void {}", "protected grow(): void {}" and "#reset(): void {}"
    When the check runs
    Then the signatures are exactly the methods Base.start, Clock.sleep and Timer.cancel, the constructor Pool.constructor and the method Pool.acquire
    And Pool.constructor is at line 2 and Pool.acquire at line 3 of "packages/demo/src/pool.ts"

  Scenario: [LA-05] a renamed re-export has its public name and its defining place (valid)
    Given src/index.ts line 1 is "export { run as start } from './run.ts';"
    And line 2 is "function hidden(target: string): void {}"
    And src/run.ts line 1 is "export function run(target: string): void {}"
    When the check runs
    Then the only signature is named "start", with the file "packages/demo/src/run.ts" and line 1

  Scenario: [LA-06] the shipped export map decides what is public (valid)
    Given "demo" whose exports are "." to src/index.ts with "export function one(): void {}", "./extra" to src/extra.ts with "export function two(): void {}", "./internal" to src/internal.ts with "export function inner(): void {}" and "./package.json"
    And the publishConfig.exports of "demo" holds ".", "./extra" and "./package.json" only
    And "other", with "export function three(): void {}" and a package.json without publishConfig
    And "hidden", with "export function four(): void {}" and a package.json with "private": true
    When the check runs
    Then the entries are demo ".", demo "./extra" and other ".", each with the absolute path of its source
    And the signatures are demo "two", demo "one" and other "three", in that order

  Scenario: [LA-07] every rule sees the same view and the findings are sorted and formatted (valid)
    Given src/index.ts line 1 is "export function good(): void {}" and line 2 is "export function bad(): void {}"
    And a rule "flag" that reports "bad" with the message "rename it to good"
    And a rule "early" that reports "good" with the message "first"
    And a rule "spy" that records what it receives and reports nothing
    When the check runs with the rules "flag", "early" and "spy"
    Then the findings are "early" on line 1 for "good" and then "flag" on line 2 for "bad"
    And the second finding prints as "packages/demo/src/index.ts:2: lint:api/flag bad: rename it to good"
    And "spy" was called once with the root, the entries and the signatures of the report
    And its program has the source file of the first entry

  Scenario Outline: [LA-08] a root that cannot be checked throws ApiCheckError (exceptional)
    Given <root>
    When the check runs with no rule
    Then it throws an error named "ApiCheckError" whose message contains <fragments>
    And it returns no report

    Examples:
      | case                                   | root                                                                                     | fragments                                                  |
      | no packages                            | a root without a packages folder                                                          | "no published package", "nothing to check"                 |
      | only private packages                  | a root whose only package "hidden" has "private": true                                    | "no published package", "nothing to check"                 |
      | missing entry file                     | "demo" whose "." export points to src/missing.ts, which is not written                    | "packages/demo/src/missing.ts"                             |
      | export without the source condition    | "demo" with a valid "." and a "./extra" export that has only "types" and "import"         | "packages/demo/package.json", "./extra", "@better-effect/source" |
      | string code export                     | "demo" with a valid "." and "./utils" written as the string "./dist/utils.js"             | "./utils", "@better-effect/source"                         |
      | no compiler options                    | a valid "demo" in a root whose tsconfig.base.json was deleted                             | "tsconfig.base.json"                                       |
      | published key with no source mapping   | "demo" whose publishConfig.exports has "." and "./extra" while its exports has "." only   | "packages/demo/package.json", "./extra", "@better-effect/source" |
      | source that is a directory             | "demo" with a valid "." and a "./missing" export whose "@better-effect/source" is the existing directory "./src" | "packages/demo/package.json", "./missing", "packages/demo/src" |

  Scenario Outline: [LA-10] a type-only export is not callable (invalid)
    Given src/factory.ts line 1 is "export class Factory { constructor(seed: number) {} build(): void {} }"
    And line 2 is "export function make(name: string): void {}"
    And src/index.ts line 1 is <export>
    When the check runs
    Then the only signature is the method "Factory.build", with the file "packages/demo/src/factory.ts" and line 1
    And there is no "Factory.constructor" and no "make"

    Examples:
      | form                       | export                                                |
      | on the whole declaration   | "export type { Factory, make } from './factory.ts';"   |
      | on each specifier          | "export { type Factory, type make } from './factory.ts';" |

  Scenario: [LA-11] [regression] a signature a library gives is placed at our declaration (valid)
    Given a temporary root whose package "demo" has in src/index.ts line 1 "export class Derived extends Error {}"
    And line 2 "export const parse: typeof parseInt = parseInt;"
    When the check runs
    Then the signatures, sorted by name and then by number of parameters, are exactly these three
    And "Derived.constructor", kind "constructor", at line 1 with message (string, optional)
    And "Derived.constructor", kind "constructor", at line 1 with message (string, optional) and options (ErrorOptions, optional)
    And "parse", kind "function", at line 2 with string (string, required) and radix (number, optional)
    And every signature has the file "packages/demo/src/index.ts" and there is no finding

  Scenario: [LA-12] [regression] a private or protected constructor is not public (valid)
    Given a temporary root whose package "demo" has in src/index.ts line 1 "export class Locked { private constructor() {} }"
    And line 2 "export class Guarded { protected constructor(seed: number) {} }"
    And line 3 "export function open(): void {}"
    When the check runs
    Then the only signature is "open", kind "function", at line 3

  Scenario: [LA-13] [regression] a leading default with a function type is written as the declaration emit writes it (valid)
    Given a temporary root whose package "demo" has in src/index.ts line 1 "export function after(callback: () => void = () => {}, label: string): void {}"
    When the check runs
    Then the only signature is "after" with callback ((() => void) | undefined, required) and label (string, required)
    And the TypeScript declaration emit of the same text, with the repository's compiler options, writes exactly the line
      """
      export declare function after(callback: (() => void) | undefined, label: string): void;
      """

  Scenario: [LA-09] the repository passes the check with the default rules (valid)
    Given the repository at the head of the branch
    And the expected entries are read by the scenario itself from the export maps of every published package.json under packages/
    When the check runs on the repository with the default rules
    Then the entries equal the expected ones
    And the formatted findings are an empty list
    And a second run with a recording rule gives at least one signature
    And that rule's program has a source file for every entry

Unit tests are generated from this BDD description.
*/

import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { checkRepository, formatFinding } from '../lint-api.ts';
import type {
  ApiCheckReport,
  ApiFinding,
  ApiRule,
  PublicApi,
  PublicSignature,
} from '../lint-api.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import type { FixturePackage } from './support/lint-api-root.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
// Each case builds a TypeScript program; the default timeout is too short on a loaded runner.
const CHECK_TIMEOUT_MS = 60_000;
const INDEX_FILE = 'packages/demo/src/index.ts';

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const FACTORY_FILE = 'packages/demo/src/factory.ts';
const FACTORY_LINES = lines(
  'export class Factory { constructor(seed: number) {} build(): void {} }',
  'export function make(name: string): void {}',
);
const TYPE_WILDCARD_ROUTES: readonly (readonly [string, Readonly<Record<string, string>>])[] = [
  ['export type * from the factory', { 'src/index.ts': "export type * from './factory.ts';\n" }],
  [
    'export * from a module that holds export type *',
    {
      'src/index.ts': "export * from './middle.ts';\n",
      'src/middle.ts': "export type * from './factory.ts';\n",
    },
  ],
  [
    'named re-export from a module that holds export type *',
    {
      'src/index.ts': "export { Factory, make } from './middle.ts';\n",
      'src/middle.ts': "export type * from './factory.ts';\n",
    },
  ],
];
const VALUE_WILDCARD_ROUTES: readonly (readonly [string, Readonly<Record<string, string>>])[] = [
  ['export * from the factory', { 'src/index.ts': "export * from './factory.ts';\n" }],
  [
    'export type * and export * from the factory',
    {
      'src/index.ts': lines("export type * from './factory.ts';", "export * from './factory.ts';"),
    },
  ],
];

/** The documented fields of a signature, so later fields do not break these cases. */
function brief(signature: PublicSignature) {
  const { packageName, name, kind, file, line, parameters } = signature;
  return {
    packageName,
    name,
    kind,
    file,
    line,
    parameters: parameters.map(({ name: parameter, typeText, optional, rest }) => ({
      name: parameter,
      typeText,
      optional,
      rest,
    })),
  };
}

const required = (name: string, typeText: string) => ({
  name,
  typeText,
  optional: false,
  rest: false,
});

function at<T>(list: readonly T[], index: number): T {
  const found = list[index];
  if (found === undefined) throw new Error(`no item at ${String(index)}`);
  return found;
}

function parameterView(signature: PublicSignature): unknown {
  return {
    name: signature.name,
    parameters: signature.parameters.map(({ name, typeText, optional }) => ({
      name,
      typeText,
      optional,
    })),
  };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRecord(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(parsed)) throw new Error(`${file} is not an object`);
  return parsed;
}

/** The declaration lines TypeScript itself emits for a source text under the repository's options. */
function emittedFunctions(source: string): readonly string[] {
  const config: unknown = readRecord(path.join(REPO_ROOT, 'tsconfig.base.json'))['compilerOptions'];
  const { options } = ts.convertCompilerOptionsFromJson(config, REPO_ROOT);
  const emitted = ts.transpileDeclaration(source, { compilerOptions: options, fileName: 'a.ts' });
  return emitted.outputText
    .split('\n')
    .filter((line) => line.startsWith('export declare function'));
}

function recorder(seen: PublicApi[]): ApiRule {
  return {
    id: 'spy',
    check: (api) => {
      seen.push(api);
      return [];
    },
  };
}

function reporting(rule: string, name: string, message: string): ApiRule {
  return {
    id: rule,
    check: (api): readonly ApiFinding[] =>
      api.signatures
        .filter((signature) => signature.name === name)
        .map((signature) => ({
          rule,
          packageName: signature.packageName,
          subpath: '.',
          exportName: name,
          file: signature.file,
          line: signature.line,
          name,
          message,
        })),
  };
}

function thrownBy(act: () => unknown): Error {
  try {
    act();
  } catch (error) {
    if (error instanceof Error) return error;
    throw new Error('something that is not an Error was thrown');
  }
  throw new Error('expected a throw, but a value came back');
}

const sourceShape = (file: string): Readonly<Record<string, string>> => ({
  '@better-effect/source': `./src/${file}.ts`,
  types: `./dist/${file}.d.ts`,
  import: `./dist/${file}.js`,
  default: `./dist/${file}.js`,
});

const publishedShape = (file: string): Readonly<Record<string, string>> => ({
  types: `./dist/${file}.d.ts`,
  import: `./dist/${file}.js`,
  default: `./dist/${file}.js`,
});

/** A package with one source file and a hand-written manifest. */
function rawPackage(
  name: string,
  manifest: Readonly<Record<string, unknown>>,
  source: string,
): FixturePackage {
  return {
    files: { 'src/index.ts': source },
    packageJson: { name: `@better-effect/${name}`, type: 'module', ...manifest },
  };
}

const ONE = 'export function one(): void {}\n';

const privatePackage = rawPackage(
  'hidden',
  { private: true, exports: { '.': sourceShape('index') } },
  'export function four(): void {}\n',
);

function withoutCompilerOptions(): string {
  const root = createFixtureRoot({ demo: ONE });
  rmSync(path.join(root, 'tsconfig.base.json'));
  return root;
}

interface BrokenRoot {
  readonly name: string;
  readonly build: () => string;
  readonly fragments: readonly string[];
}

const BROKEN_ROOTS: readonly BrokenRoot[] = [
  {
    name: 'no packages',
    build: () => createFixtureRoot({}),
    fragments: ['no published package', 'nothing to check'],
  },
  {
    name: 'only private packages',
    build: () => createFixtureRoot({ hidden: privatePackage }),
    fragments: ['no published package', 'nothing to check'],
  },
  {
    name: 'missing entry file',
    build: () => createFixtureRoot({ demo: { files: {}, exports: { '.': './src/missing.ts' } } }),
    fragments: ['packages/demo/src/missing.ts'],
  },
  {
    name: 'export without the source condition',
    build: () =>
      createFixtureRoot({
        demo: rawPackage(
          'demo',
          { exports: { '.': sourceShape('index'), './extra': publishedShape('extra') } },
          ONE,
        ),
      }),
    fragments: ['packages/demo/package.json', './extra', '@better-effect/source'],
  },
  {
    name: 'string code export',
    build: () =>
      createFixtureRoot({
        demo: rawPackage(
          'demo',
          { exports: { '.': sourceShape('index'), './utils': './dist/utils.js' } },
          ONE,
        ),
      }),
    fragments: ['./utils', '@better-effect/source'],
  },
  {
    name: 'no compiler options',
    build: withoutCompilerOptions,
    fragments: ['tsconfig.base.json'],
  },
  {
    name: 'published key with no source mapping',
    build: () =>
      createFixtureRoot({
        demo: rawPackage(
          'demo',
          {
            exports: { '.': sourceShape('index') },
            publishConfig: {
              exports: { '.': publishedShape('index'), './extra': publishedShape('extra') },
            },
          },
          ONE,
        ),
      }),
    fragments: ['packages/demo/package.json', './extra', '@better-effect/source'],
  },
  {
    name: 'source that is a directory',
    build: () =>
      createFixtureRoot({
        demo: rawPackage(
          'demo',
          {
            exports: {
              '.': sourceShape('index'),
              './missing': { ...publishedShape('index'), '@better-effect/source': './src' },
            },
          },
          ONE,
        ),
      }),
    fragments: ['packages/demo/package.json', './missing', 'packages/demo/src'],
  },
];

const TYPE_ONLY_EXPORTS: readonly (readonly [string, string])[] = [
  ['on the whole declaration', "export type { Factory, make } from './factory.ts';"],
  ['on each specifier', "export { type Factory, type make } from './factory.ts';"],
];

const byEntry = (
  left: { readonly packageName: string; readonly subpath: string },
  right: { readonly packageName: string; readonly subpath: string },
): number =>
  `${left.packageName} ${left.subpath}`.localeCompare(`${right.packageName} ${right.subpath}`);

const entryNames = (
  report: ApiCheckReport,
): ReadonlyArray<{ readonly packageName: string; readonly subpath: string }> =>
  report.entries.map(({ packageName, subpath }) => ({ packageName, subpath }));

/** The shipped code entries of the repository, read from the manifests without the module under test. */
function shippedEntries(): ReadonlyArray<{
  readonly packageName: string;
  readonly subpath: string;
}> {
  const packages = path.join(REPO_ROOT, 'packages');
  return readdirSync(packages)
    .map((folder) => path.join(packages, folder, 'package.json'))
    .filter((file) => existsSync(file))
    .map((file) => readRecord(file))
    .filter((manifest) => manifest['private'] !== true)
    .flatMap((manifest) => {
      const publish = manifest['publishConfig'];
      const map = (isRecord(publish) ? publish['exports'] : undefined) ?? manifest['exports'];
      if (!isRecord(map)) throw new Error('a published package without an export map');
      return Object.entries(map)
        .filter(([, value]) => !(typeof value === 'string' && value.endsWith('.json')))
        .map(([subpath]) => ({ packageName: String(manifest['name']), subpath }));
    });
}

describe('lint-api', () => {
  afterEach(removeFixtureRoots);

  it(
    '[LA-01] functions and function-typed values are public signatures, other values are not (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export interface TimeoutOptions { readonly signal?: AbortSignal }',
          'export function timeout(op: string, ms: number, options?: TimeoutOptions): void {}',
          'export const go: (target: string, ...rest: readonly number[]) => void = () => {};',
          'export const LIMIT = 3;',
        ),
      });
      const report = checkRepository(root, []);
      expect(entryNames(report)).toEqual([{ packageName: '@better-effect/demo', subpath: '.' }]);
      const shared = { packageName: '@better-effect/demo', kind: 'function', file: INDEX_FILE };
      expect(report.signatures.map(brief)).toEqual([
        {
          ...shared,
          name: 'timeout',
          line: 2,
          parameters: [
            required('op', 'string'),
            required('ms', 'number'),
            { name: 'options', typeText: 'TimeoutOptions', optional: true, rest: false },
          ],
        },
        {
          ...shared,
          name: 'go',
          line: 3,
          parameters: [
            required('target', 'string'),
            { name: 'rest', typeText: 'readonly number[]', optional: false, rest: true },
          ],
        },
      ]);
      expect(report.findings).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-02] default parameters are shown as the declaration emit writes them (valid)',
    () => {
      const source = lines(
        'export function take(source: string, limit = 3): void {}',
        'export function lead(limit = 3, source: string): void {}',
        'export function leadAnn(limit: number = 3, source: string): void {}',
        'export function leadUnion(limit: number | undefined = 3, source: string): void {}',
        'export function tailAnn(source: string, limit: number = 3): void {}',
      );
      const report = checkRepository(createFixtureRoot({ demo: source }), []);
      const sourceParameter = { name: 'source', typeText: 'string', optional: false };
      const leading = [
        { name: 'limit', typeText: 'number | undefined', optional: false },
        sourceParameter,
      ];
      const trailing = [sourceParameter, { name: 'limit', typeText: 'number', optional: true }];
      expect(report.signatures.map(parameterView)).toEqual([
        { name: 'take', parameters: trailing },
        { name: 'lead', parameters: leading },
        { name: 'leadAnn', parameters: leading },
        { name: 'leadUnion', parameters: leading },
        { name: 'tailAnn', parameters: trailing },
      ]);
      expect(emittedFunctions(source)).toEqual([
        'export declare function take(source: string, limit?: number): void;',
        'export declare function lead(limit: number | undefined, source: string): void;',
        'export declare function leadAnn(limit: number | undefined, source: string): void;',
        'export declare function leadUnion(limit: number | undefined, source: string): void;',
        'export declare function tailAnn(source: string, limit?: number): void;',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-03] the implementation of an overloaded function is not public (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export function pick(value: string): string;',
          'export function pick(value: string, options: PickOptions): string;',
          'export function pick(value: string, options?: PickOptions): string { return value; }',
          'export interface PickOptions { readonly trim?: boolean }',
        ),
      });
      const report = checkRepository(root, []);
      expect(
        report.signatures.map(({ name, line, parameters }) => [name, line, parameters.length]),
      ).toEqual([
        ['pick', 1, 1],
        ['pick', 2, 2],
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-04] own methods and constructors are signatures, other members are not (valid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': lines(
              'export interface Base { start(): void }',
              'export interface Clock extends Base { sleep(ms: number): Promise<void>; readonly onTick?: (at: number) => void; readonly now: number }',
              'export type Timer = { cancel(reason?: unknown): void };',
              "export { Pool } from './pool.ts';",
            ),
            'src/pool.ts': lines(
              'export class Pool {',
              '  constructor(size: number) {}',
              '  acquire(): void {}',
              '  private drain(): void {}',
              '  protected grow(): void {}',
              '  #reset(): void {}',
              '}',
            ),
          },
        },
      });
      const report = checkRepository(root, []);
      expect(report.signatures.map(({ name, kind }) => ({ name, kind }))).toEqual([
        { name: 'Base.start', kind: 'method' },
        { name: 'Clock.sleep', kind: 'method' },
        { name: 'Timer.cancel', kind: 'method' },
        { name: 'Pool.constructor', kind: 'constructor' },
        { name: 'Pool.acquire', kind: 'method' },
      ]);
      expect(report.signatures.slice(3).map(({ file, line }) => ({ file, line }))).toEqual([
        { file: 'packages/demo/src/pool.ts', line: 2 },
        { file: 'packages/demo/src/pool.ts', line: 3 },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-05] a renamed re-export has its public name and its defining place (valid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': lines(
              "export { run as start } from './run.ts';",
              'function hidden(target: string): void {}',
            ),
            'src/run.ts': lines('export function run(target: string): void {}'),
          },
        },
      });
      const report = checkRepository(root, []);
      expect(report.signatures.map(({ name, file, line }) => ({ name, file, line }))).toEqual([
        { name: 'start', file: 'packages/demo/src/run.ts', line: 1 },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-06] the shipped export map decides what is public (valid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': ONE,
            'src/extra.ts': 'export function two(): void {}\n',
            'src/internal.ts': 'export function inner(): void {}\n',
          },
          exports: {
            '.': './src/index.ts',
            './extra': './src/extra.ts',
            './internal': './src/internal.ts',
            './package.json': './package.json',
          },
          publishExports: ['.', './extra', './package.json'],
        },
        other: rawPackage(
          'other',
          { exports: { '.': sourceShape('index'), './package.json': './package.json' } },
          'export function three(): void {}\n',
        ),
        hidden: privatePackage,
      });
      const report = checkRepository(root, []);
      const entry = (name: string, subpath: string, file: string): unknown => ({
        packageName: `@better-effect/${name}`,
        subpath,
        file: path.join(root, 'packages', name, 'src', file),
      });
      expect(
        report.entries.map(({ packageName, subpath, file }) => ({ packageName, subpath, file })),
      ).toEqual([
        entry('demo', '.', 'index.ts'),
        entry('demo', './extra', 'extra.ts'),
        entry('other', '.', 'index.ts'),
      ]);
      expect(report.signatures.map(({ packageName, name }) => ({ packageName, name }))).toEqual([
        { packageName: '@better-effect/demo', name: 'two' },
        { packageName: '@better-effect/demo', name: 'one' },
        { packageName: '@better-effect/other', name: 'three' },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-07] every rule sees the same view and the findings are sorted and formatted (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines('export function good(): void {}', 'export function bad(): void {}'),
      });
      const seen: PublicApi[] = [];
      const report = checkRepository(root, [
        reporting('flag', 'bad', 'rename it to good'),
        reporting('early', 'good', 'first'),
        recorder(seen),
      ]);
      expect(report.findings.map(({ rule, line, name }) => ({ rule, line, name }))).toEqual([
        { rule: 'early', line: 1, name: 'good' },
        { rule: 'flag', line: 2, name: 'bad' },
      ]);
      expect(formatFinding(at(report.findings, 1))).toBe(
        'packages/demo/src/index.ts:2: lint:api/flag bad: rename it to good',
      );
      expect(seen).toHaveLength(1);
      const api = at(seen, 0);
      expect(api.root).toBe(root);
      expect(api.entries).toEqual(report.entries);
      expect(api.signatures).toEqual(report.signatures);
      expect(api.program.getSourceFile(at(report.entries, 0).file)).toBeDefined();
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(BROKEN_ROOTS)(
    '[LA-08] a root that cannot be checked throws ApiCheckError: $name (exceptional)',
    ({ build, fragments }) => {
      const root = build();
      const error = thrownBy(() => checkRepository(root, []));
      expect(error.name).toBe('ApiCheckError');
      for (const fragment of fragments) expect(error.message).toContain(fragment);
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(TYPE_ONLY_EXPORTS)(
    '[LA-10] a type-only export is not callable: %s (invalid)',
    (_form, exportLine) => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': lines(exportLine),
            'src/factory.ts': lines(
              'export class Factory { constructor(seed: number) {} build(): void {} }',
              'export function make(name: string): void {}',
            ),
          },
        },
      });
      const report = checkRepository(root, []);
      expect(
        report.signatures.map(({ name, kind, file, line }) => ({ name, kind, file, line })),
      ).toEqual([
        { name: 'Factory.build', kind: 'method', file: 'packages/demo/src/factory.ts', line: 1 },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-11] [regression] a signature a library gives is placed at our declaration (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export class Derived extends Error {}',
          'export const parse: typeof parseInt = parseInt;',
        ),
      });
      const report = checkRepository(root, []);
      const shared = { packageName: '@better-effect/demo', file: INDEX_FILE };
      const inherited = { ...shared, name: 'Derived.constructor', kind: 'constructor', line: 1 };
      const message = { name: 'message', typeText: 'string', optional: true, rest: false };
      const sorted = report.signatures.toSorted(
        (left, right) =>
          left.name.localeCompare(right.name) || left.parameters.length - right.parameters.length,
      );
      expect(sorted.map(brief)).toEqual([
        { ...inherited, parameters: [message] },
        {
          ...inherited,
          parameters: [
            message,
            { name: 'options', typeText: 'ErrorOptions', optional: true, rest: false },
          ],
        },
        {
          ...shared,
          name: 'parse',
          kind: 'function',
          line: 2,
          parameters: [
            required('string', 'string'),
            { name: 'radix', typeText: 'number', optional: true, rest: false },
          ],
        },
      ]);
      expect(report.findings).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-12] [regression] a private or protected constructor is not public (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export class Locked { private constructor() {} }',
          'export class Guarded { protected constructor(seed: number) {} }',
          'export function open(): void {}',
        ),
      });
      const report = checkRepository(root, []);
      expect(report.signatures.map(({ name, kind, line }) => ({ name, kind, line }))).toEqual([
        { name: 'open', kind: 'function', line: 3 },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-13] [regression] a leading default with a function type is written as the declaration emit writes it (valid)',
    () => {
      const source = lines(
        'export function after(callback: () => void = () => {}, label: string): void {}',
      );
      const report = checkRepository(createFixtureRoot({ demo: source }), []);
      expect(report.signatures.map(parameterView)).toEqual([
        {
          name: 'after',
          parameters: [
            { name: 'callback', typeText: '(() => void) | undefined', optional: false },
            { name: 'label', typeText: 'string', optional: false },
          ],
        },
      ]);
      expect(emittedFunctions(source)).toEqual([
        'export declare function after(callback: (() => void) | undefined, label: string): void;',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(TYPE_WILDCARD_ROUTES)(
    '[LA-14] a name that only a type-only wildcard carries is not callable: %s (invalid)',
    (_route, files) => {
      const root = createFixtureRoot({
        demo: { files: { ...files, 'src/factory.ts': FACTORY_LINES } },
      });
      const report = checkRepository(root, []);
      expect(report.signatures.map(({ name, file, line }) => ({ name, file, line }))).toEqual([
        { name: 'Factory.build', file: FACTORY_FILE, line: 1 },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(VALUE_WILDCARD_ROUTES)(
    '[LA-15] [regression] a name that a value wildcard carries is callable: %s (valid)',
    (_route, files) => {
      const root = createFixtureRoot({
        demo: { files: { ...files, 'src/factory.ts': FACTORY_LINES } },
      });
      const report = checkRepository(root, []);
      expect(report.signatures.map(({ name, file, line }) => ({ name, file, line }))).toEqual([
        { name: 'Factory.build', file: FACTORY_FILE, line: 1 },
        { name: 'Factory.constructor', file: FACTORY_FILE, line: 1 },
        { name: 'make', file: FACTORY_FILE, line: 2 },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-09] the repository passes the check with the default rules (valid)',
    () => {
      const expected = shippedEntries();
      expect(expected.length).toBeGreaterThan(0);
      const report = checkRepository(REPO_ROOT);
      expect([...entryNames(report)].sort(byEntry)).toEqual([...expected].sort(byEntry));
      expect(report.findings.map(formatFinding)).toEqual([]);
      const seen: PublicApi[] = [];
      const read = checkRepository(REPO_ROOT, [recorder(seen)]);
      expect(read.signatures.length).toBeGreaterThan(0);
      const { program } = at(seen, 0);
      const unread = read.entries.filter(
        (entry) => program.getSourceFile(entry.file) === undefined,
      );
      expect(unread).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );
});
