/*
@tools @EA-04
Feature: the API-map generator lives in modules with one reason to change each
  The generator "tools/scripts/api-map.ts" is split so that each module has one reason to change, in two
  steps: first shared types and constants, the set of specs, the reading of the workspace and the loading of
  data move out; then the building of reports and the Markdown output move out. What the command writes,
  prints and returns stays as it was.
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  The eight modules and their runtime exports are:
    | module               | runtime exports                                                                  |
    | api-map-model.ts     | ADOPT_ISSUES, CATALOGUE_SOURCE, GUIDE_PATH, ISSUES_URL, MAPPING_SOURCE,          |
    |                      | NO_MIGRATION, OUT_DIR, SPECS_DIR, byName, isRecord                               |
    | api-map-specs.ts     | SPEC_MAP, checkPartNames, checkParts, discoverEntries                            |
    | api-map-workspace.ts | listExports, readPackages, resolveMainEntry                                      |
    | api-map-data.ts      | loadMigration, parseTracking                                                     |
    | api-map-report.ts    | buildReport, countRows, counts, exportListsOf, unlistedIntroduces                |
    | api-map-markdown.ts  | byKey, cell, link, noPackage, outcomeCounts, target, upgradeTable                |
    | api-map-page.ts      | refsOf, renderPackage                                                            |
    | api-map-index.ts     | renderIndex, renderUpgrade                                                       |

  AMM-01 to AMM-03 already pass before the split. They guard behaviour that moving code could break, so their
  names carry [regression] (owner decision Q86).

  Scenario: [AMM-01] [regression] the generated files keep their bytes (valid)
    Given a fixture workspace that reaches every part of a package page, of the README and of upgrade.md:
    a spec "alpha" of "@better-effect/core" with a function, a type, a constant, a class, an interface, an enum
    and a namespace; a spec "alpha-types" that is a part of "alpha"; a spec "beta" without a package; a spec
    "gamma" of a package that is missing; a recipe draft "adapter-x"; a core entry that passes one type on from
    another file; a package without a spec; a tracking file with issues, a decision with offset and line, a note
    that holds "|", an unknown name and an unknown key; two mapping rows, one adopt rule and one conversion bundle
    When the files are generated with that spec map and the loaded migration data
    Then they equal the files recorded from the generator before the split

  Scenario: [AMM-02] [regression] the command writes the map of a workspace (valid)
    Given a workspace with an empty spec file for every entry of the spec map
    When "node tools/scripts/api-map.ts --root" runs on it
    Then it exits 0 and docs/api-map holds exactly README.md and one "<key>.md" page for every entry of the spec map
    And it prints "api-map: wrote <n> files to docs/api-map", where <n> is the count of those files

  Scenario: [AMM-03] [regression] a tracking file that is not JSON stops the command (invalid)
    Given such a workspace whose docs/api-map/tracking.json is not JSON
    When the command runs on it
    Then it exits 2, prints "invalid tracking.json: not valid JSON" and writes no page

  Scenario: [AMM-04] each module exports its own names and the entry passes the public ones on (valid)
    Given the eight modules of the table
    When they and the entry are loaded
    Then the runtime exports of each module are exactly the names of the table
    And SPEC_MAP, discoverEntries, listExports, resolveMainEntry, parseTracking, loadMigration, buildReport,
    refsOf, renderPackage and renderUpgrade of the entry are the very same values as those of the module that
    owns them

  Scenario: [AMM-05] each file of the generator stays small (valid)
    Given every file "tools/scripts/api-map*.ts", the entry among them
    Then none has more than 400 lines

  Scenario: [AMM-06] no module depends on the entry (invalid)
    Given every file "tools/scripts/api-map*.ts" except the entry "tools/scripts/api-map.ts"
    Then this set holds the eight modules of the table
    And no relative specifier of an import, a type import, a re-export or a dynamic import in any of them
    resolves to the file "tools/scripts/api-map.ts", however the path is spelled
    And a specifier resolves as TypeScript resolves it with the options of tools/tsconfig.lib.json, so "./api-map.js" counts

  Scenario: [AMM-07] [regression] the dependency scan of AMM-06 sees every literal import (valid)
    Given a module that names six files: by an import, a type import, a re-export, a dynamic import, a dynamic
    import whose literal stands in parentheses and one whose literal also carries a type cast
    And it imports one more module through a variable
    When its relative specifiers are resolved
    Then exactly the six files are listed

  Scenario: [AMM-08] the dependency scan of AMM-06 sees a literal behind type syntax that is erased (invalid)
    Given a module that names three files by a dynamic import: a literal in an angle-bracket type assertion, one
    with a non-null mark and one in parentheses that carry a non-null mark
    When its relative specifiers are resolved
    Then exactly the three files are listed

  Scenario: [AMM-09] the dependency scan of AMM-06 sees a namespace re-export (invalid)
    Given a module that names two files by a namespace re-export, a value one and a type one
    When its relative specifiers are resolved
    Then exactly the two files are listed

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { generate, loadMigration, SPEC_MAP } from '../api-map.ts';

const SCRIPTS_DIR = path.resolve(import.meta.dirname, '..');
const ENTRY_NAME = 'api-map.ts';
const ENTRY_PATH = path.join(SCRIPTS_DIR, ENTRY_NAME);
/** The entry and every module beside it. */
const FILE_PREFIX = 'api-map';
const TSCONFIG_PATH = path.resolve(SCRIPTS_DIR, '..', 'tsconfig.lib.json');
const SPECS = 'docs/architecture/specs/api-sources';
const OUT = 'docs/api-map';
const MODULE_LINE_LIMIT = 400;
const COMMAND_TIMEOUT_MS = 60_000;
const USES_OF_ONE_EXPORT = 14;
const BECOMES_ONE_EXPORT = 6;

const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'api-map-model.ts': [
    'ADOPT_ISSUES',
    'CATALOGUE_SOURCE',
    'GUIDE_PATH',
    'ISSUES_URL',
    'MAPPING_SOURCE',
    'NO_MIGRATION',
    'OUT_DIR',
    'SPECS_DIR',
    'byName',
    'isRecord',
  ],
  'api-map-specs.ts': ['SPEC_MAP', 'checkPartNames', 'checkParts', 'discoverEntries'],
  'api-map-workspace.ts': ['listExports', 'readPackages', 'resolveMainEntry'],
  'api-map-data.ts': ['loadMigration', 'parseTracking'],
  'api-map-report.ts': [
    'buildReport',
    'countRows',
    'counts',
    'exportListsOf',
    'unlistedIntroduces',
  ],
  'api-map-markdown.ts': [
    'byKey',
    'cell',
    'link',
    'noPackage',
    'outcomeCounts',
    'target',
    'upgradeTable',
  ],
  'api-map-page.ts': ['refsOf', 'renderPackage'],
  'api-map-index.ts': ['renderIndex', 'renderUpgrade'],
};

/** The names the entry passes on, by the module that owns them. */
const PASSED_ON: ReadonlyArray<readonly [string, string]> = [
  ['SPEC_MAP', 'api-map-specs.ts'],
  ['discoverEntries', 'api-map-specs.ts'],
  ['listExports', 'api-map-workspace.ts'],
  ['resolveMainEntry', 'api-map-workspace.ts'],
  ['parseTracking', 'api-map-data.ts'],
  ['loadMigration', 'api-map-data.ts'],
  ['buildReport', 'api-map-report.ts'],
  ['refsOf', 'api-map-page.ts'],
  ['renderPackage', 'api-map-page.ts'],
  ['renderUpgrade', 'api-map-index.ts'],
];

const MODULE_NAMES = Object.keys(MODULE_EXPORTS);

let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'api-map-modules-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const write = (file: string, content: string): void => {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
};

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const manifest = (name: string, exports: Readonly<Record<string, string>>): string =>
  JSON.stringify({ name, exports });

function writeSpecs(): void {
  write(
    `${SPECS}/alpha.d.ts`,
    lines(
      'export declare function run(): void;',
      "export type Mode = 'a';",
      'export declare const gone: number;',
      'export declare class Box {}',
      'export interface Shape {}',
      'export declare enum Color { Red }',
      'export declare namespace Space { const unit: number; }',
    ),
  );
  write(`${SPECS}/alpha-types.d.ts`, lines("export type Mode = 'a';", 'export interface Shape {}'));
  write(`${SPECS}/beta.d.ts`, lines('export interface Cfg {}'));
  write(`${SPECS}/gamma.d.ts`, lines('export declare function lost(): void;'));
  write(`${SPECS}/adapter-x.d.ts`, lines('export declare function adapt(): void;'));
}

function writePackages(): void {
  write('packages/core/package.json', manifest('@better-effect/core', { '.': './src/index.ts' }));
  write(
    'packages/core/src/index.ts',
    lines(
      'export function run(): void {}',
      'export const Mode = 1;',
      'export class Box {}',
      "export type { Shape } from './shape.ts';",
      'export const added = 2;',
    ),
  );
  write('packages/core/src/shape.ts', lines('export interface Shape { readonly size: number }'));
  write('packages/other/package.json', manifest('@better-effect/other', {}));
}

function writeTracking(): void {
  const decision = { id: 'DL-01', url: 'https://example.test/decision', offset: 10, line: 3 };
  write(
    `${OUT}/tracking.json`,
    JSON.stringify({
      alpha: { run: { issues: [1, 2], decisions: [decision], notes: 'a | b' }, unknownName: {} },
      nothing: { absent: {} },
    }),
  );
}

const mappingRow = (
  key: string,
  target: string,
  introduces: readonly string[],
  outcome: string,
) => ({
  key,
  target,
  replacement: introduces.length === 0 ? 'native code' : `uses ${introduces.join(' and ')}`,
  introduces,
  outcome,
  confidence: 'high',
  fix: 'auto',
  group: 'MG-01',
  anchor: 'retry',
  deviations: ['DV-01'],
  decisions: ['D-01'],
});

function writeMigrationSources(): void {
  const mapping = [
    mappingRow('Effect.run', '@better-effect/core', ['run', 'ghost'], 'exact'),
    mappingRow('Duration.millis', 'platform', [], 'fallback'),
  ];
  const catalogue = [{ id: 'be/no-new-promise', status: 'built', presets: ['adopt'] }];
  write(
    'packages/lint/src/mapping.ts',
    lines(`export const MAPPING = ${JSON.stringify(mapping)};`),
  );
  write(
    'packages/lint/src/catalogue.ts',
    lines(`export const CATALOGUE = ${JSON.stringify(catalogue)};`),
  );
}

/** One conversion bundle: several Effect exports become `run`, and many more only use `added`. */
function writeBundle(): void {
  const row = (name: string, instead: string): string =>
    `| \`${name}\` | const | \`core\` | ${instead} | |`;
  const rows = [
    ...Array.from({ length: BECOMES_ONE_EXPORT }, (_, index) =>
      row(`start${String(index)}`, '`await run(op)`'),
    ),
    ...Array.from({ length: USES_OF_ONE_EXPORT }, (_, index) =>
      row(`wrap${String(index)}`, '`Box(added)`'),
    ),
  ];
  write(
    'docs/architecture/conversion/C01-x.md',
    lines(
      '<!-- file: api/packages/effect/Effect.md -->',
      '# packages/effect/Effect → better-effect',
      'Upstream purpose: Runs things.',
      'Module disposition: core → `@better-effect/core`',
      '',
      `## Exports (${String(rows.length)})`,
      '| Export | Kind | Disposition | better-effect equivalent | Note |',
      '|---|---|---|---|---|',
      ...rows,
      '',
      '## Notes and gaps',
      '- none',
    ),
  );
}

const FIXTURE_MAP = [
  { key: 'alpha', spec: 'alpha.d.ts', pkg: '@better-effect/core', subpath: '.' },
  {
    key: 'alpha-types',
    spec: 'alpha-types.d.ts',
    pkg: '@better-effect/core',
    subpath: '.',
    partOf: 'alpha',
  },
  { key: 'beta', spec: 'beta.d.ts' },
  { key: 'gamma', spec: 'gamma.d.ts', pkg: '@better-effect/gamma', subpath: '.' },
];

/** A workspace with an empty spec file for every entry of the spec map. */
function writeEverySpec(): void {
  for (const entry of SPEC_MAP) write(`${SPECS}/${entry.spec}`, lines('export {};'));
}

const runCommand = () =>
  spawnSync(process.execPath, [ENTRY_PATH, '--root', root], {
    encoding: 'utf8',
    timeout: COMMAND_TIMEOUT_MS,
  });

const modulePath = (name: string): string => path.join(SCRIPTS_DIR, name);

/** The file names of the generator: the entry and every module beside it. */
const generatorFiles = (): readonly string[] =>
  readdirSync(SCRIPTS_DIR)
    .filter((name) => name.startsWith(FILE_PREFIX) && name.endsWith('.ts'))
    .sort();

const lineCount = (name: string): number =>
  readFileSync(modulePath(name), 'utf8').split('\n').length - 1;

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/** Loads one script by a computed path, so the spec compiles before the module exists. */
async function load(file: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  if (!isObject(loaded)) throw new Error(`${file} did not load as a module`);
  return loaded;
}

/** The module resolution options that the repository type-checks these scripts with. */
function compilerOptions(): ts.CompilerOptions {
  const config = ts.readConfigFile(TSCONFIG_PATH, (file) => ts.sys.readFile(file));
  return ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(TSCONFIG_PATH)).options;
}

/** The file a relative specifier names for TypeScript, or the spelled path when it names none. */
function targetOf(specifier: string, file: string, options: ts.CompilerOptions): string {
  const resolved = ts.resolveModuleName(specifier, file, options, ts.sys).resolvedModule;
  return path.resolve(path.dirname(file), resolved?.resolvedFileName ?? specifier);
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

/** The expression that names the module of an `export ... from` declaration or of a dynamic import. */
function namedModule(node: ts.Node): ts.Expression | undefined {
  if (ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (!ts.isCallExpression(node) || node.expression.kind !== ts.SyntaxKind.ImportKeyword) {
    return undefined;
  }
  const [argument] = node.arguments;
  return argument === undefined ? undefined : unwrapped(argument);
}

/** The specifiers that the pre-processing of TypeScript misses (a namespace re-export) or cannot read (a wrapped literal). */
function treeSpecifiers(file: string, text: string): readonly string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const named = namedModule(node);
    if (named !== undefined && ts.isStringLiteralLike(named)) found.push(named.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));
  return found;
}

/** The files that the relative specifiers of a module resolve to, each once. */
function relativeTargets(file: string): readonly string[] {
  const options = compilerOptions();
  const text = readFileSync(file, 'utf8');
  const scanned = ts.preProcessFile(text, true, true).importedFiles.map((found) => found.fileName);
  const targets = [...scanned, ...treeSpecifiers(file, text)]
    .filter((specifier) => specifier.startsWith('.'))
    .map((specifier) => targetOf(specifier, file, options));
  return [...new Set(targets)];
}

describe('api-map input modules', () => {
  it('[AMM-01] [regression] the generated files keep their bytes (valid)', async () => {
    writeSpecs();
    writePackages();
    writeTracking();
    writeMigrationSources();
    writeBundle();
    const files = generate(root, FIXTURE_MAP, await loadMigration(root));
    expect(Object.fromEntries(files)).toMatchSnapshot();
  });

  it(
    '[AMM-02] [regression] the command writes the map of a workspace (valid)',
    () => {
      writeEverySpec();
      const result = runCommand();
      expect(result.status).toBe(0);
      const expected = ['README.md', ...SPEC_MAP.map((entry) => `${entry.key}.md`)].sort();
      expect(readdirSync(path.join(root, OUT)).sort()).toEqual(expected);
      expect(result.stdout).toBe(`api-map: wrote ${String(expected.length)} files to ${OUT}\n`);
    },
    COMMAND_TIMEOUT_MS,
  );

  it(
    '[AMM-03] [regression] a tracking file that is not JSON stops the command (invalid)',
    () => {
      writeEverySpec();
      write(`${OUT}/tracking.json`, '{ not json');
      const result = runCommand();
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('invalid tracking.json: not valid JSON');
      expect(readdirSync(path.join(root, OUT))).toEqual(['tracking.json']);
    },
    COMMAND_TIMEOUT_MS,
  );

  it('[AMM-04] each module exports its own names and the entry passes the public ones on (valid)', async () => {
    expect(MODULE_NAMES.filter((name) => !existsSync(modulePath(name)))).toEqual([]);
    const entry = await load(ENTRY_PATH);
    const modules = new Map<string, Readonly<Record<string, unknown>>>();
    for (const name of MODULE_NAMES) modules.set(name, await load(modulePath(name)));
    for (const [name, exported] of Object.entries(MODULE_EXPORTS)) {
      expect(Object.keys(modules.get(name) ?? {}).sort()).toEqual([...exported].sort());
    }
    for (const [exported, owner] of PASSED_ON) {
      expect(entry[exported]).toBeDefined();
      expect(entry[exported]).toBe(modules.get(owner)?.[exported]);
    }
  });

  it('[AMM-05] each file of the generator stays small (valid)', () => {
    const files = generatorFiles();
    expect(files).toContain(ENTRY_NAME);
    expect(files.filter((name) => lineCount(name) > MODULE_LINE_LIMIT)).toEqual([]);
  });

  it('[AMM-06] no module depends on the entry (invalid)', () => {
    const modules = generatorFiles().filter((name) => name !== ENTRY_NAME);
    expect(modules).toEqual(expect.arrayContaining([...MODULE_NAMES]));
    for (const name of modules) {
      expect(relativeTargets(modulePath(name)), name).not.toContain(ENTRY_PATH);
    }
  });

  it('[AMM-07] [regression] the dependency scan of AMM-06 sees every literal import (valid)', () => {
    write(
      'scan/module.ts',
      lines(
        "import { a } from './plain.ts';",
        "import type { B } from './typed.ts';",
        "export { c } from './passed.ts';",
        "const d = import('./dynamic.ts');",
        "const e = import(('./parenthesized.ts'));",
        "const f = import(('./cast.ts' as string));",
        'const g = (name: string) => import(name);',
      ),
    );
    const expected = ['cast', 'dynamic', 'parenthesized', 'passed', 'plain', 'typed'].map((name) =>
      path.join(root, 'scan', `${name}.ts`),
    );
    expect([...relativeTargets(path.join(root, 'scan', 'module.ts'))].sort()).toEqual(expected);
  });

  it('[AMM-08] the dependency scan of AMM-06 sees a literal behind type syntax that is erased (invalid)', () => {
    write(
      'scan/module.ts',
      lines(
        "const a = import(<string>'./asserted.ts');",
        "const b = import('./marked.ts'!);",
        "const c = import(('./wrapped.ts')!);",
      ),
    );
    const expected = ['asserted', 'marked', 'wrapped'].map((name) =>
      path.join(root, 'scan', `${name}.ts`),
    );
    expect([...relativeTargets(path.join(root, 'scan', 'module.ts'))].sort()).toEqual(expected);
  });

  it('[AMM-09] the dependency scan of AMM-06 sees a namespace re-export (invalid)', () => {
    write(
      'scan/module.ts',
      lines("export * as whole from './value.ts';", "export type * as shapes from './types.ts';"),
    );
    const expected = ['types', 'value'].map((name) => path.join(root, 'scan', `${name}.ts`));
    expect([...relativeTargets(path.join(root, 'scan', 'module.ts'))].sort()).toEqual(expected);
  });
});
