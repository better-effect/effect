/*
@tools @DL-126 @QS-39 @CC-15
Feature: llms.txt and the API manifest are generated per version
  Channels are AI-first (DL-126): every release version gets a list of every public export of every published
  package, once as JSON ("api-manifest.json") and once as an llms.txt file for agents (https://llmstxt.org).
  The manifest names every default with its value (CC-15), and a re-run gives the same bytes (PC-049).
  The generator is "tools/scripts/llms.ts". It reads the public surface with the reader of the API check, so
  "public" means one thing, and it takes values from the declared syntax without running package code.
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  "A fixture" means a temporary root with the repository's tsconfig.base.json whose packages have the export
  shape of a real package. The package "alpha" is published as "@better-effect/alpha". Its "version" and
  "description" are the top-level fields the fixture sets; a package without them has no version.

  The main fixture is "alpha" at version "0.1.0" with the description "Alpha tools.". Its src/errors.ts holds
    export class Example extends Error {}
  and its src/index.ts holds, in this order, these declarations:
    export class Late extends Error {}
    export type { Example } from './errors.ts';
    export function retry(): number, whose doc comment is "Runs it. Then more."
    export const RETRY_TIMES = 3, whose doc comment is "Tries."
    export const DEFAULTS = { times: 3, label: 'x' } as const;
    export const handler: () => number = retry;
    export interface Options { readonly times: number }
    export type Mode = 'a' | 'b';

  The value fixture is "alpha" at version "0.1.0" whose src/index.ts holds these declarations:
    const BASE = { start: 2 } as const;
    const WRITES = { set: (): boolean => false };
    export const LIMITS: { readonly size: number } = Object.freeze({ size: 10 });
    export const STEPS = [...[1, 2], BASE.start, -1] satisfies readonly number[];
    export const SEALED = new Proxy(Object.freeze({ size: 1 }), WRITES);
    export const VIEW = new Proxy({ size: 1 }, { get: (): number => 2 });
    export const DEFAULT_HOOKS = { run: (): number => 1 };
    export const STAMP = Date.now();
    export { DOUBLED } from './shadow.ts';
    export { FAKE } from './proxy.ts';
  Its src/shadow.ts holds
    const Object = { freeze: (value: { readonly size: number }) => ({ size: value.size * 2 }) };
    export const DOUBLED = Object.freeze({ size: 3 });
  and its src/proxy.ts holds
    const Proxy = class { readonly size = 4; constructor(_target: object, _handler: object) {} };
    export const FAKE = new Proxy({ size: 1 }, { set: (): boolean => false });

  The example manifest has the format 1 and the release "0.1.0". Its package "@better-effect/alpha", with the
  description "Alpha tools.", has the entry "." with the function "retry" (summary "Runs it.") and the entry
  "./extra" with the class "Extra" (no summary). Its package "@better-effect/beta", with no description, has
  the entry "." with the type "Mode" (no summary). The llms.txt of the example manifest is, line for line:
    """
    # better-effect

    > Typed errors, typed dependencies, structured concurrency and cancellation on native async/await. Release 0.1.0.

    Every package is published under `@better-effect/*` and shares one version. `api-manifest.json` next to this file lists every export as JSON, with the value of each constant.

    **@better-effect/alpha**: Alpha tools.

    - `retry` (function): Runs it.
    - `Extra` (class, from `@better-effect/alpha/extra`)

    **@better-effect/beta**

    - `Mode` (type)

    ## Optional

    - [Migrating from Effect](llms-migration.txt): the upgrade and check commands, their exit codes and the migrate-from-effect rules
    """

  Scenario: [LL-01] the manifest lists every export of a package with its kind, summary and value (valid)
    Given the main fixture
    When the manifest is built
    Then it has the format 1, the release "0.1.0" and one package "@better-effect/alpha" with the version "0.1.0",
    the description "Alpha tools." and one entry "."
    And its exports, sorted by name in code-unit order, are:
      DEFAULTS, a constant with the value {"times":3,"label":"x"} as JSON text
      Example, a type, because its binding is type-only
      Late, a class
      Mode, a type
      Options, an interface
      RETRY_TIMES, a constant with the summary "Tries." and the value 3 as JSON text
      handler, a constant marked computed, with no value
      retry, a function with the summary "Runs it."
    And an export without a doc comment has an empty summary
    And an export that is not a constant has neither a value nor a computed mark

  Scenario: [LL-02] packages are sorted by name, private ones are left out and each entry has its own exports (valid)
    Given packages "beta" and "alpha" at version "0.1.0", where "alpha" ships the keys "." and "./extra", and a
    private package "gamma"
    When the manifest is built
    Then the packages are "@better-effect/alpha" and "@better-effect/beta", without "gamma"
    And the entries of "alpha" are "." and then "./extra", each with its own exports

  Scenario Outline: [LL-03] one release has one valid version (valid and invalid)
    Given <packages>
    When the manifest is built
    Then <outcome>

    Examples:
      | packages                                   | outcome                                          |
      | "alpha" alone at "0.1.0-alpha.3"           | the release is "0.1.0-alpha.3"                   |
      | "alpha" without a version                  | a ManifestError says that it found none          |
      | "alpha" at ""                              | a ManifestError says that it found ""            |
      | "alpha" at "1.0"                           | a ManifestError says that it found "1.0"         |
      | "alpha" at "00.1.0"                        | a ManifestError says that it found "00.1.0"      |
      | "alpha" at "0.1.0-alpha.03"                | a ManifestError says that it found "0.1.0-alpha.03" |
      | "alpha" at "0.1.0" and "beta" at "0.2.0"   | a ManifestError says that the versions differ    |

    And the message for one bad version is "@better-effect/alpha: package.json has no valid release version
    (found <found>); write MAJOR.MINOR.PATCH with an optional -prerelease, for example 0.1.0-alpha.3", where
    <found> is "none" or the version in double quotes
    And the message for two versions is "published packages have different versions: @better-effect/alpha 0.1.0,
    @better-effect/beta 0.2.0; one release has one version (Q93.2)"

  Scenario: [LL-04] llms.txt lists every package and export with no heading in its body (valid)
    Given the example manifest
    When llms.txt is rendered
    Then the text is the llms.txt of the example manifest and ends with one newline

  Scenario: [LL-05] the output is the same for every run and for any order of declarations (valid)
    Given the main fixture, built twice, and once more with the declarations of its src/index.ts in reverse order
    Then the manifest as JSON with two-space indentation is identical all three times
    And the rendered llms.txt is identical all three times

  Scenario: [LL-06] the command writes the three files of a release and prints their paths (valid)
    Given the value fixture, which also holds "docs/agent-guide/llms-migration.txt"
    When the command runs with "--out" and a temporary folder
    Then it exits 0 and the folder "0.1.0" under it holds exactly "api-manifest.json", "llms.txt" and
    "llms-migration.txt"
    And the JSON parses to the built manifest, llms.txt is its rendering and the guide is byte-equal to the source
    And standard output is the three paths, one per line, then
    "note: @better-effect/alpha DEFAULT_HOOKS has no static value; the manifest marks it computed"
    When the command runs with no argument
    Then it exits 0 and the same three files are under "dist/llms/0.1.0" of the root

  Scenario Outline: [LL-07] a wrong argument or version writes nothing (invalid)
    Given <fixture>
    When the command runs <arguments>
    Then it exits 2 and the message <message>
    And nothing is written: neither the "--out" folder nor "dist" of the root exists

    Examples:
      | fixture                              | arguments                    | message                              |
      | a valid fixture                      | with "--out" and no value    | names "--out" and lists "--out <dir>" |
      | a valid fixture                      | with "--fast"                | names "--fast" and lists "--out <dir>" |
      | two packages with different versions | with "--out" and a folder    | is the one of LL-03                  |
      | "alpha" without a version            | with "--out" and a folder    | is the one of LL-03                  |
      | "alpha" at "00.1.0"                  | with "--out" and a folder    | is the one of LL-03                  |
      | "alpha" at "0.1.0-alpha.03"          | with "--out" and a folder    | is the one of LL-03                  |

  Scenario: [LL-08] a missing migration guide writes nothing (exceptional)
    Given a valid fixture without "docs/agent-guide/llms-migration.txt"
    When the command runs with "--out" and a folder
    Then it exits 2 with "docs/agent-guide/llms-migration.txt not found: llms.txt links to it"
    And the folder does not exist

  Scenario: [LL-09] on the repository the manifest lists the whole public surface with the shipped values (valid)
    Given the repository
    When the manifest is built
    Then its packages are the packages of the entries that the reader of the API check finds
    And for each entry the export names are those the TypeScript checker lists for its file, asked independently
    And "@better-effect/core" lists "run" as a function
    And every constant with a value has the value equal to JSON.stringify of the same export loaded at run time
    And CHECK_DEFAULTS of lint, RUNTIME_DEFAULTS and MIGRATION_DEFAULTS of cli, WIRE_DEFAULTS of wire and
    DEFAULT_MEMO_CAPACITY of cache have a value and no computed mark
    And DEFAULT_STAGES of cli is marked computed

  Scenario: [LL-10] the generator is a release step and not a gate (valid)
    Given "tools/project.json" and the root "package.json"
    Then the target "llms" runs "node tools/scripts/llms.ts" with the cache off
    And the "check" script does not run it

  Scenario: [LL-11] values are read from the declaration, and only real built-ins are looked through (valid and invalid)
    Given the value fixture
    When the manifest is built
    Then LIMITS has the value {"size":10}, STEPS has the value [1,2,2,-1] and SEALED has the value {"size":1}
    And VIEW, DEFAULT_HOOKS, STAMP, DOUBLED and FAKE are marked computed, with no value
    Given the value fixture with "size: 11" in LIMITS
    Then LIMITS has the value {"size":11} and nothing else in the manifest differs

  Scenario: [LL-12] the llms.txt summary is the description of the core package (valid)
    Given "packages/core/package.json" and the example manifest
    Then the description of the core package is "Typed errors, typed dependencies, structured concurrency and cancellation on native async/await."
    And the third line of the rendered llms.txt is "> " followed by that description and " Release 0.1.0."

Unit tests are generated from this BDD description.
*/

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import ts from 'typescript';
import { SOURCE_CONDITION, publicEntries } from '../lint-api.ts';
import type { ApiEntry } from '../lint-api.ts';
import { ManifestError, buildManifest, main, renderLlms } from '../llms.ts';
import type { ApiManifest, ManifestExport } from '../llms.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import type { FixturePackage } from './support/lint-api-root.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const GUIDE = 'docs/agent-guide/llms-migration.txt';
const CHILD_TIMEOUT_MS = 30_000;
/** Loads one entry in plain Node and prints `JSON.stringify` of the named exports. */
const LOAD_VALUES = [
  'const [url, names] = [process.argv[1], JSON.parse(process.argv[2])];',
  'const loaded = await import(url);',
  'process.stdout.write(JSON.stringify(names.map((name) => JSON.stringify(loaded[name]) ?? null)));',
].join('\n');
const GUIDE_TEXT = '# Migrating\r\nkeep every byte: é\n';
const RELEASE_FILES = ['api-manifest.json', 'llms-migration.txt', 'llms.txt'];
const DEFAULT_OUT = 'dist/llms';
const SUMMARY =
  'Typed errors, typed dependencies, structured concurrency and cancellation on native async/await.';
const NOTE =
  'note: @better-effect/alpha DEFAULT_HOOKS has no static value; the manifest marks it computed';
const GUIDE_MISSING = `${GUIDE} not found: llms.txt links to it`;
const VERSION_CLASH =
  'published packages have different versions: @better-effect/alpha 0.1.0, @better-effect/beta 0.2.0; one release has one version (Q93.2)';
const BAD_VERSIONS: readonly (readonly [string, string | undefined, string])[] = [
  ['without a version', undefined, 'none'],
  ['at ""', '', '""'],
  ['at "1.0"', '1.0', '"1.0"'],
  ['at "00.1.0"', '00.1.0', '"00.1.0"'],
  ['at "0.1.0-alpha.03"', '0.1.0-alpha.03', '"0.1.0-alpha.03"'],
];

const MAIN_DECLARATIONS: readonly string[] = [
  'export class Late extends Error {}',
  "export type { Example } from './errors.ts';",
  '/** Runs it. Then more. */\nexport function retry(): number {\n  return 1;\n}',
  '/** Tries. */\nexport const RETRY_TIMES = 3;',
  "export const DEFAULTS = { times: 3, label: 'x' } as const;",
  'export const handler: () => number = retry;',
  'export interface Options {\n  readonly times: number;\n}',
  "export type Mode = 'a' | 'b';",
];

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

const EXAMPLE_TEXT = `# better-effect

> ${SUMMARY} Release 0.1.0.

Every package is published under \`@better-effect/*\` and shares one version. \`api-manifest.json\` next to this file lists every export as JSON, with the value of each constant.

**@better-effect/alpha**: Alpha tools.

- \`retry\` (function): Runs it.
- \`Extra\` (class, from \`@better-effect/alpha/extra\`)

**@better-effect/beta**

- \`Mode\` (type)

## Optional

- [Migrating from Effect](llms-migration.txt): the upgrade and check commands, their exit codes and the migrate-from-effect rules
`;

const tempDirs: string[] = [];

afterEach(() => {
  removeFixtureRoots();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  rs.restoreAllMocks();
});

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function readRecord(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(parsed)) throw new Error(`${file} is not a JSON object`);
  return parsed;
}

function outFolder(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'llms-out-'));
  tempDirs.push(dir);
  return path.join(dir, 'out');
}

function versioned(source: string, version: string | undefined): FixturePackage {
  return { files: { 'src/index.ts': source }, fields: version === undefined ? {} : { version } };
}

const ONE = 'export function one(): number {\n  return 1;\n}\n';

function alphaAt(version: string | undefined): string {
  return createFixtureRoot({ alpha: versioned(ONE, version) });
}

function clashRoot(): string {
  return createFixtureRoot({ alpha: versioned(ONE, '0.1.0'), beta: versioned(ONE, '0.2.0') });
}

function mainRoot(declarations: readonly string[] = MAIN_DECLARATIONS): string {
  return createFixtureRoot({
    alpha: {
      files: {
        'src/index.ts': `${declarations.join('\n')}\n`,
        'src/errors.ts': 'export class Example extends Error {}\n',
      },
      fields: { version: '0.1.0', description: 'Alpha tools.' },
    },
  });
}

function writeGuide(root: string): string {
  mkdirSync(path.join(root, path.dirname(GUIDE)), { recursive: true });
  writeFileSync(path.join(root, GUIDE), GUIDE_TEXT);
  return root;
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

function errorOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

/** Every line the command printed, by stream. */
function captureConsole(): { readonly out: () => string[]; readonly all: () => string } {
  const out: string[] = [];
  const all: string[] = [];
  rs.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => {
    out.push(parts.join(' '));
    all.push(parts.join(' '));
  });
  rs.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
    all.push(parts.join(' '));
  });
  return { out: () => out.join('\n').split('\n'), all: () => all.join('\n') };
}

/** The exports of the `.` entry of a package, keyed by name. */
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

/** Export names of each entry file, listed by the TypeScript checker without the module under test. */
function checkerNames(entries: readonly ApiEntry[]): ReadonlyMap<string, readonly string[]> {
  const read = ts.readConfigFile(path.join(REPO_ROOT, 'tsconfig.base.json'), (file) =>
    ts.sys.readFile(file),
  );
  const config: unknown = read.config;
  const raw = isRecord(config) ? config['compilerOptions'] : undefined;
  const { options } = ts.convertCompilerOptionsFromJson(raw, REPO_ROOT);
  const program = ts.createProgram(
    entries.map((entry) => entry.file),
    options,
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

/**
 * The shipped values, read by a plain Node process that resolves every workspace import to its source,
 * so no build is needed.
 */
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

/** Names whose static value differs from `JSON.stringify` of the loaded export. */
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

describe('llms manifest', () => {
  // @DL-126 @CC-15
  it('[LL-01] the manifest lists every export of a package with its kind, summary and value (valid)', () => {
    expect(buildManifest(mainRoot())).toStrictEqual({
      format: 1,
      release: '0.1.0',
      packages: [
        {
          name: '@better-effect/alpha',
          version: '0.1.0',
          description: 'Alpha tools.',
          entries: [
            {
              subpath: '.',
              exports: [
                {
                  name: 'DEFAULTS',
                  kind: 'constant',
                  summary: '',
                  value: '{"times":3,"label":"x"}',
                },
                { name: 'Example', kind: 'type', summary: '' },
                { name: 'Late', kind: 'class', summary: '' },
                { name: 'Mode', kind: 'type', summary: '' },
                { name: 'Options', kind: 'interface', summary: '' },
                { name: 'RETRY_TIMES', kind: 'constant', summary: 'Tries.', value: '3' },
                { name: 'handler', kind: 'constant', summary: '', computed: true },
                { name: 'retry', kind: 'function', summary: 'Runs it.' },
              ],
            },
          ],
        },
      ],
    });
  });

  it('[LL-02] packages are sorted by name, private ones are left out and each entry has its own exports (valid)', () => {
    const root = createFixtureRoot({
      gamma: {
        files: { 'src/index.ts': ONE },
        packageJson: {
          name: '@better-effect/gamma',
          private: true,
          exports: { '.': './src/index.ts' },
        },
      },
      beta: versioned(ONE, '0.1.0'),
      alpha: {
        files: { 'src/index.ts': ONE, 'src/extra.ts': 'export const TWO = 2;\n' },
        exports: {
          '.': './src/index.ts',
          './extra': './src/extra.ts',
          './package.json': './package.json',
        },
        fields: { version: '0.1.0' },
      },
    });
    const listed = buildManifest(root).packages;
    expect(listed.map((found) => found.name)).toEqual([
      '@better-effect/alpha',
      '@better-effect/beta',
    ]);
    expect(
      listed[0]?.entries.map((entry) => [entry.subpath, entry.exports.map((item) => item.name)]),
    ).toEqual([
      ['.', ['one']],
      ['./extra', ['TWO']],
    ]);
  });

  it('[LL-03] one release has one valid version (valid and invalid): a prerelease', () => {
    expect(buildManifest(alphaAt('0.1.0-alpha.3')).release).toBe('0.1.0-alpha.3');
  });

  it.each(BAD_VERSIONS)(
    '[LL-03] one release has one valid version (valid and invalid): alpha %s',
    (_label, version, found) => {
      const root = alphaAt(version);
      const thrown = errorOf(() => buildManifest(root));
      expect(thrown).toBeInstanceOf(ManifestError);
      expect(thrown).toMatchObject({
        name: 'ManifestError',
        message: `@better-effect/alpha: package.json has no valid release version (found ${found}); write MAJOR.MINOR.PATCH with an optional -prerelease, for example 0.1.0-alpha.3`,
      });
    },
  );

  it('[LL-03] one release has one valid version (valid and invalid): two versions', () => {
    const root = clashRoot();
    const thrown = errorOf(() => buildManifest(root));
    expect(thrown).toBeInstanceOf(ManifestError);
    expect(thrown).toMatchObject({ message: VERSION_CLASH });
  });

  it('[LL-04] llms.txt lists every package and export with no heading in its body (valid)', () => {
    expect(renderLlms(EXAMPLE)).toBe(EXAMPLE_TEXT);
  });

  // PC-049
  it('[LL-05] the output is the same for every run and for any order of declarations (valid)', () => {
    const root = mainRoot();
    const manifests = [
      buildManifest(root),
      buildManifest(root),
      buildManifest(mainRoot(MAIN_DECLARATIONS.toReversed())),
    ];
    const [first] = manifests.map((manifest) => JSON.stringify(manifest, null, 2));
    const [text] = manifests.map((manifest) => renderLlms(manifest));
    for (const manifest of manifests) {
      expect(JSON.stringify(manifest, null, 2)).toBe(first);
      expect(renderLlms(manifest)).toBe(text);
    }
  });
});

describe('llms command', () => {
  it('[LL-06] the command writes the three files of a release and prints their paths (valid)', () => {
    const root = writeGuide(valueRoot());
    const out = outFolder();
    const printed = captureConsole();
    expect(main(['--out', out], { root })).toBe(0);
    const folder = path.join(out, '0.1.0');
    expect(readdirSync(folder).toSorted()).toEqual(RELEASE_FILES);
    const manifest = buildManifest(root);
    expect(readRecord(path.join(folder, 'api-manifest.json'))).toEqual(manifest);
    expect(readFileSync(path.join(folder, 'llms.txt'), 'utf8')).toBe(renderLlms(manifest));
    expect(readFileSync(path.join(folder, 'llms-migration.txt'), 'utf8')).toBe(GUIDE_TEXT);
    const lines = printed.out();
    expect(lines.slice(0, 3).toSorted()).toEqual(
      RELEASE_FILES.map((file) => path.join(folder, file)),
    );
    expect(lines.slice(3)).toEqual([NOTE]);
    expect(main([], { root })).toBe(0);
    expect(readdirSync(path.join(root, DEFAULT_OUT, '0.1.0')).toSorted()).toEqual(RELEASE_FILES);
  });

  const usable = (): string => writeGuide(alphaAt('0.1.0'));
  const usage = '--out <dir>';
  const bad = (label: string): string =>
    `@better-effect/alpha: package.json has no valid release version (found ${label})`;
  const refused: readonly (readonly [
    string,
    () => string,
    (out: string) => readonly string[],
    readonly string[],
  ])[] = [
    ['--out with no value', usable, () => ['--out'], [usage]],
    ['an unknown flag', usable, () => ['--fast'], ['--fast', usage]],
    ['two versions', () => writeGuide(clashRoot()), (out) => ['--out', out], [VERSION_CLASH]],
    ['no version', () => writeGuide(alphaAt(undefined)), (out) => ['--out', out], [bad('none')]],
    [
      'version 00.1.0',
      () => writeGuide(alphaAt('00.1.0')),
      (out) => ['--out', out],
      [bad('"00.1.0"')],
    ],
    [
      'version 0.1.0-alpha.03',
      () => writeGuide(alphaAt('0.1.0-alpha.03')),
      (out) => ['--out', out],
      [bad('"0.1.0-alpha.03"')],
    ],
  ];

  it.each(refused)(
    '[LL-07] a wrong argument or version writes nothing (invalid): %s',
    (_label, build, args, fragments) => {
      const root = build();
      const out = outFolder();
      const printed = captureConsole();
      expect(main(args(out), { root })).toBe(2);
      for (const fragment of fragments) expect(printed.all()).toContain(fragment);
      expect(existsSync(out)).toBe(false);
      expect(existsSync(path.join(root, 'dist'))).toBe(false);
    },
  );

  it('[LL-08] a missing migration guide writes nothing (exceptional)', () => {
    const root = alphaAt('0.1.0');
    const out = outFolder();
    const printed = captureConsole();
    expect(main(['--out', out], { root })).toBe(2);
    expect(printed.all()).toContain(GUIDE_MISSING);
    expect(existsSync(out)).toBe(false);
  });
});

describe('llms on the repository', () => {
  // @CC-15
  it('[LL-09] on the repository the manifest lists the whole public surface with the shipped values (valid)', () => {
    const manifest = buildManifest(REPO_ROOT);
    const entries = publicEntries(REPO_ROOT);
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
