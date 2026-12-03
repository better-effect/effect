/*
Feature: Package export maps follow the publishing policy (PC-113, DL-37, C-06)
  The check reads packages/<name>/package.json of every published workspace package; a package
  marked "private": true is listed as skipped. Both export maps are read: exports and
  publishConfig.exports.

  Every entry is either a conditions object or a string that ends in ".json" and is a package path.
  A conditions object needs a "types" condition. The allowed conditions, always in this order, are
  <dev> = "@better-effect/source, development, types, import, default" in exports, and
  <pub> = "development, types, import, default" in publishConfig.exports.
  A "development" value is an object with exactly "types", "import" and "default", in this order,
  each a package path.

  A package path is a string that starts with "./". After that prefix it holds no encoded "/" or "\"
  (%2f or %5c in any case), its percent escapes decode without an error, and none of the segments of
  the decoded text, split on "/" and on "\", is empty, ".", ".." or "node_modules" in any case.
  Node 26.4.0 refuses such targets: an invalid package target or module specifier, a URIError for a
  stray "%", and a deprecation warning for an empty segment in the middle.

  A finding has the package name, the field, the problem and the fix, and prints as one line:
  "<package> <field>: <problem> | fix: <fix>". Targets in the scenarios are the literal strings.

  The base manifest of package "demo" has a valid "." entry ("@better-effect/source", "types",
  "import", "default" in exports; "types", "import", "default" in publishConfig.exports) and
  "./package.json": "./package.json" in both maps. A scenario adds its entry at "./extra", in both
  maps unless it says otherwise, so one defect gives one finding per map: first exports["./extra"],
  then publishConfig.exports["./extra"].

  Scenario: [PKC-01] a manifest that follows the policy has no finding (PC-113)
    Given "./extra" has a valid "development" branch before "types", "import" and "default"
    And both maps hold "./presets/*.json": "./presets/*.json"
    When the manifest is checked
    Then there is no finding

  Scenario Outline: [PKC-02] an entry without a types condition is reported in both maps (DL-37)
    Given "./extra" is <entry>
    When the manifest is checked
    Then there are two findings, "has no "types" condition" with the fix "add a "types" condition before "import" and "default""
    And the first one prints as "demo exports["./extra"]: has no "types" condition | fix: add a "types" condition before "import" and "default""
    Examples:
      | entry                                                              |
      | an object with "import" and "default", both "./dist/extra.js"      |
      | the string "./dist/extra.js"                                       |
      | a list holding "./dist/extra.js"                                   |

  Scenario Outline: [PKC-03] each defect of a conditions entry gives exactly its findings (PC-113)
    Given "./extra" with <entry>
    When the manifest is checked
    Then the findings are exactly <findings>
    # "out of order": "lists its conditions out of order" with the fix "order them as <dev>" or "<pub>".
    # "not allowed X": "uses the condition "X", which is not allowed here" with the fix
    #   "remove "X"; allowed here, in this order: <dev>" or "<pub>".
    # "bad target .key": field <map>["./extra"].key, "is not a package path" with the fix
    #   "point "key" at a file in the package, as a "./..." string".
    # "bad entry": field <map>["./extra"], "is not a package path" with the fix
    #   "point the entry at a file in the package, as a "./..." string".
    Examples:
      | entry                                                                              | findings               |
      | conditions import, types, default                                                  | out of order, per map  |
      | conditions types, default, import                                                  | out of order, per map  |
      | conditions types, import, default, development (a valid branch)                    | out of order, per map  |
      | exports conditions types, @better-effect/source, import, default; the other valid  | out of order, exports  |
      | conditions types, import, default, require                                         | not allowed require    |
      | conditions types, import, default, node                                            | not allowed node       |
      | conditions @better-effect/source, types, import, default                           | not allowed source, publishConfig.exports only |
      | "types": null                                                                      | bad target .types      |
      | "import": a list holding "./dist/extra.js"                                         | bad target .import     |
      | "types": "dist/extra.d.ts" (no "./")                                               | bad target .types      |
      | "import": "./dist/../../shared/extra.js"                                           | bad target .import     |
      | "default": "./"                                                                    | bad target .default    |
      | "default": "./node_modules/x/index.js"                                             | bad target .default    |
      | "import": "./dist\..\dist\extra.js"                                                | bad target .import     |
      | "import": "./dist/%2e%2e/dist/extra.js"                                            | bad target .import     |
      | "default": "./%6eode_modules/x/index.js"                                           | bad target .default    |
      | "import": "./dist%2fextra.js"                                                      | bad target .import     |
      | "import": "./dist/100%.js"                                                         | bad target .import     |
      | the string "presets/extra.json"                                                    | bad entry              |
      | the string "./../shared/extra.json"                                                | bad entry              |
      | the string "./presets\..\extra.json"                                               | bad entry              |
      | the string "./presets/%2E%2E/extra.json"                                           | bad entry              |

  Scenario Outline: [PKC-04] a development branch without its own three files is reported (Q33)
    Given "./extra" has "development": <branch> before valid "types", "import" and "default"
    When the manifest is checked
    Then there is one finding per map, field <map>["./extra"].development
    And its problem is "must map "types", "import" and "default" to package paths, in this order"
    And its fix is "give the development branch its own "types", "import" and "default" files, "types" first"
    Examples:
      | branch                                                          |
      | the string "./dist/extra.development.js"                        |
      | only "import" and "default"                                     |
      | the keys in the order "import", "types", "default"              |
      | "types": null                                                   |
      | "import": a list holding "./dist/extra.development.js"          |
      | "types": "dist/extra.development.d.ts" (no "./")                |
      | "import": "./../extra.development.js"                           |
      | "import": "./dist\..\extra.development.js"                      |
      | "import": "./dist/%2e%2e/extra.development.js"                  |

  Scenario Outline: [PKC-05] a manifest without both export maps is reported once (PC-050)
    Given the manifest is <manifest>
    When it is checked
    Then nothing is thrown and there is one finding: field <field>, <problem>
    # For field exports the fix is "add an exports map whose entries put "types" first".
    # For field publishConfig.exports it is
    #   "add publishConfig.exports with the entries of exports, without "@better-effect/source"".
    Examples:
      | manifest                                     | field                  | problem                       |
      | null                                         | exports                | is missing or is not an object |
      | an empty list                                | exports                | is missing or is not an object |
      | an object with only a name                   | exports                | is missing or is not an object |
      | exports set to the string "./dist/index.js"  | exports                | is missing or is not an object |
      | the base exports and no publishConfig        | publishConfig.exports  | is missing                    |

  Scenario: [PKC-06] the folder scan reads published packages and skips private ones (PC-113)
    Given a packages folder with "a" (@demo/a, "./extra" with only "import" and "default"), "b" (@demo/b, private, the same entry), "c" (@demo/c, the base manifest) and "notes" without a manifest
    When the folder is checked
    Then checked is "@demo/a", "@demo/c" and skipped is "@demo/b"
    And the findings are the two PKC-02 findings of "@demo/a"

  Scenario: [PKC-07] a manifest that cannot be parsed fails the run (EA-14)
    Given a packages folder whose "bad/package.json" holds half an object
    When the folder is checked
    Then a SyntaxError is thrown

  Scenario: [PKC-08] the export maps of this repository follow the policy (DL-37)
    Given the packages folder of this repository
    When it is checked
    Then checked and skipped together are as many as the folders whose listing names a package.json, counted without opening or following that entry
    And checked contains "@better-effect/core"
    And there is no finding

  Scenario: [PKC-09] a manifest that parses but is not an object is a finding (EA-14)
    Given a packages folder with "c" (@demo/c, the base manifest), "nul" holding null and "arr" holding an empty list
    When the folder is checked
    Then checked is "@demo/c" and nothing is skipped
    And the findings are, for "arr" and then "nul": field "package.json", "is not a JSON object" with the fix "replace the file with a manifest object that has "name" and "exports""

  Scenario: [PKC-10] [regression] a manifest entry that cannot be read fails the run (EA-14)
    Given a packages folder with "c" (@demo/c, the base manifest) and "dangling", whose package.json is a symbolic link to a file that does not exist
    When the folder is checked
    Then an error is thrown that names the dangling package.json

Unit tests are generated from this BDD description.
*/

import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkManifest, checkPackages, formatFinding } from '../package-check.ts';
import type { PackageFinding } from '../package-check.ts';

type Entries = Readonly<Record<string, unknown>>;

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE_NAME = 'demo';

const VALID_ENTRY = {
  types: './dist/extra.d.ts',
  import: './dist/extra.js',
  default: './dist/extra.js',
};
const BRANCH_TYPES = './dist/extra.development.d.ts';
const BRANCH_SCRIPT = './dist/extra.development.js';
const VALID_BRANCH = { types: BRANCH_TYPES, import: BRANCH_SCRIPT, default: BRANCH_SCRIPT };
const VALID_EXTRA_WITH_BRANCH = { development: VALID_BRANCH, ...VALID_ENTRY };
const ENTRY_WITHOUT_TYPES = { import: './dist/extra.js', default: './dist/extra.js' };

const DEV_ORDER = '@better-effect/source, development, types, import, default';
const PUB_ORDER = 'development, types, import, default';

const NO_TYPES = 'has no "types" condition';
const ADD_TYPES = 'add a "types" condition before "import" and "default"';
const NOT_A_PATH = 'is not a package path';
const OUT_OF_ORDER = 'lists its conditions out of order';
const BAD_BRANCH = 'must map "types", "import" and "default" to package paths, in this order';
const OWN_FILES =
  'give the development branch its own "types", "import" and "default" files, "types" first';
const NO_EXPORTS = 'is missing or is not an object';
const ADD_EXPORTS = 'add an exports map whose entries put "types" first';
const ADD_PUBLISH =
  'add publishConfig.exports with the entries of exports, without "@better-effect/source"';

const ROOT_PUBLISHED = {
  types: './dist/index.d.ts',
  import: './dist/index.js',
  default: './dist/index.js',
};
const BASE_EXPORTS = {
  '.': { '@better-effect/source': './src/index.ts', ...ROOT_PUBLISHED },
  './package.json': './package.json',
};
const BASE_PUBLISHED = { '.': ROOT_PUBLISHED, './package.json': './package.json' };

/** The base manifest with more entries in `exports` and in `publishConfig.exports`. */
const manifest = (name: string, extras: Entries = {}, published: Entries = extras): unknown => ({
  name,
  exports: { ...BASE_EXPORTS, ...extras },
  publishConfig: { exports: { ...BASE_PUBLISHED, ...published } },
});

/** The base manifest of `demo` with one value at `./extra` of each map. */
const manifestWith = (devExtra: unknown, publishExtra: unknown = devExtra): unknown =>
  manifest(PACKAGE_NAME, { './extra': devExtra }, { './extra': publishExtra });

const finding = (field: string, problem: string, fix: string): PackageFinding => ({
  packageName: PACKAGE_NAME,
  field,
  problem,
  fix,
});

const inExports = (problem: string, fix: string, suffix: string = ''): PackageFinding =>
  finding(`exports["./extra"]${suffix}`, problem, fix);

const inPublished = (problem: string, fix: string, suffix: string = ''): PackageFinding =>
  finding(`publishConfig.exports["./extra"]${suffix}`, problem, fix);

/** The same problem and fix in both maps. */
const inBothMaps = (
  problem: string,
  fix: string,
  suffix: string = '',
): readonly PackageFinding[] => [
  inExports(problem, fix, suffix),
  inPublished(problem, fix, suffix),
];

const outOfOrder = (): readonly PackageFinding[] => [
  inExports(OUT_OF_ORDER, `order them as ${DEV_ORDER}`),
  inPublished(OUT_OF_ORDER, `order them as ${PUB_ORDER}`),
];

const notAllowed = (condition: string): string =>
  `uses the condition "${condition}", which is not allowed here`;

const remove = (condition: string, order: string): string =>
  `remove "${condition}"; allowed here, in this order: ${order}`;

const refused = (condition: string): readonly PackageFinding[] => [
  inExports(notAllowed(condition), remove(condition, DEV_ORDER)),
  inPublished(notAllowed(condition), remove(condition, PUB_ORDER)),
];

/** Both maps get a valid entry in which one condition has a target that is not a package path. */
const badTarget = (
  key: 'types' | 'import' | 'default',
  target: unknown,
): { readonly entry: unknown; readonly findings: readonly PackageFinding[] } => ({
  entry: { ...VALID_ENTRY, [key]: target },
  findings: inBothMaps(
    NOT_A_PATH,
    `point "${key}" at a file in the package, as a "./..." string`,
    `.${key}`,
  ),
});

/** Both maps get a string entry that is not a package path. */
const badEntry = (
  target: string,
): { readonly entry: unknown; readonly findings: readonly PackageFinding[] } => ({
  entry: target,
  findings: inBothMaps(NOT_A_PATH, 'point the entry at a file in the package, as a "./..." string'),
});

const { types, import: script, default: fallback } = VALID_ENTRY;

const CONDITION_ROWS = [
  {
    label: 'import, types, default',
    entry: { import: script, types, default: fallback },
    findings: outOfOrder(),
  },
  {
    label: 'types, default, import',
    entry: { types, default: fallback, import: script },
    findings: outOfOrder(),
  },
  {
    label: 'a development branch after default',
    entry: { ...VALID_ENTRY, development: VALID_BRANCH },
    findings: outOfOrder(),
  },
  {
    label: 'the source condition after types, in exports only',
    entry: { types, '@better-effect/source': './src/extra.ts', import: script, default: fallback },
    published: VALID_ENTRY,
    findings: [inExports(OUT_OF_ORDER, `order them as ${DEV_ORDER}`)],
  },
  {
    label: 'require',
    entry: { ...VALID_ENTRY, require: './dist/extra.cjs' },
    findings: refused('require'),
  },
  { label: 'node', entry: { ...VALID_ENTRY, node: script }, findings: refused('node') },
  {
    label: 'the source condition in publishConfig.exports',
    entry: { '@better-effect/source': './src/extra.ts', ...VALID_ENTRY },
    findings: [
      inPublished(notAllowed('@better-effect/source'), remove('@better-effect/source', PUB_ORDER)),
    ],
  },
  { label: 'types is null', ...badTarget('types', null) },
  { label: 'import is a list', ...badTarget('import', [script]) },
  { label: 'types without "./"', ...badTarget('types', 'dist/extra.d.ts') },
  { label: 'a ".." segment', ...badTarget('import', './dist/../../shared/extra.js') },
  { label: 'an empty segment', ...badTarget('default', './') },
  { label: 'a node_modules segment', ...badTarget('default', './node_modules/x/index.js') },
  { label: 'a ".." between backslashes', ...badTarget('import', './dist\\..\\dist\\extra.js') },
  { label: 'an encoded ".."', ...badTarget('import', './dist/%2e%2e/dist/extra.js') },
  { label: 'an encoded node_modules', ...badTarget('default', './%6eode_modules/x/index.js') },
  { label: 'an encoded "/"', ...badTarget('import', './dist%2fextra.js') },
  { label: 'a malformed percent escape', ...badTarget('import', './dist/100%.js') },
  { label: 'a string entry without "./"', ...badEntry('presets/extra.json') },
  { label: 'a string entry with ".."', ...badEntry('./../shared/extra.json') },
  {
    label: 'a string entry with ".." between backslashes',
    ...badEntry('./presets\\..\\extra.json'),
  },
  { label: 'a string entry with an encoded ".."', ...badEntry('./presets/%2E%2E/extra.json') },
];

const BRANCH_ROWS: readonly { readonly label: string; readonly branch: unknown }[] = [
  { label: 'a string', branch: BRANCH_SCRIPT },
  { label: 'no types', branch: { import: BRANCH_SCRIPT, default: BRANCH_SCRIPT } },
  {
    label: 'import before types',
    branch: { import: BRANCH_SCRIPT, types: BRANCH_TYPES, default: BRANCH_SCRIPT },
  },
  { label: 'types is null', branch: { ...VALID_BRANCH, types: null } },
  { label: 'import is a list', branch: { ...VALID_BRANCH, import: [BRANCH_SCRIPT] } },
  {
    label: 'types without "./"',
    branch: { ...VALID_BRANCH, types: 'dist/extra.development.d.ts' },
  },
  { label: 'a ".." segment', branch: { ...VALID_BRANCH, import: './../extra.development.js' } },
  {
    label: 'a ".." between backslashes',
    branch: { ...VALID_BRANCH, import: './dist\\..\\extra.development.js' },
  },
  {
    label: 'an encoded ".."',
    branch: { ...VALID_BRANCH, import: './dist/%2e%2e/extra.development.js' },
  },
];

const missingExports = {
  field: 'exports',
  problem: NO_EXPORTS,
  fix: ADD_EXPORTS,
};

function writeManifestText(root: string, dir: string, text: string): void {
  mkdirSync(path.join(root, dir), { recursive: true });
  writeFileSync(path.join(root, dir, 'package.json'), text);
}

function writePackage(root: string, dir: string, content: unknown): void {
  writeManifestText(root, dir, JSON.stringify(content));
}

/** Runs the case in a fresh packages folder that is removed afterwards. */
function inTempRoot(run: (root: string) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'package-check-'));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('package-check', () => {
  it('[PKC-01] a manifest that follows the policy has no finding (PC-113)', () => {
    const presets = { './presets/*.json': './presets/*.json' };
    const extras = { './extra': VALID_EXTRA_WITH_BRANCH, ...presets };
    expect(checkManifest(manifest(PACKAGE_NAME, extras), PACKAGE_NAME)).toEqual([]);
  });

  it.each([
    { label: 'an object without types', entry: ENTRY_WITHOUT_TYPES },
    { label: 'a string', entry: './dist/extra.js' },
    { label: 'a list', entry: ['./dist/extra.js'] },
  ])(
    '[PKC-02] an entry without a types condition is reported in both maps (DL-37): $label',
    ({ entry }) => {
      const findings = checkManifest(manifestWith(entry), PACKAGE_NAME);
      expect(findings).toEqual(inBothMaps(NO_TYPES, ADD_TYPES));
      expect(findings.slice(0, 1).map(formatFinding)).toEqual([
        'demo exports["./extra"]: has no "types" condition | fix: add a "types" condition before "import" and "default"',
      ]);
    },
  );

  it.each(CONDITION_ROWS)(
    '[PKC-03] each defect of a conditions entry gives exactly its findings (PC-113): $label',
    ({ entry, published = entry, findings }) => {
      expect(checkManifest(manifestWith(entry, published), PACKAGE_NAME)).toEqual(findings);
    },
  );

  it.each(BRANCH_ROWS)(
    '[PKC-04] a development branch without its own three files is reported (Q33): $label',
    ({ branch }) => {
      const entry = { development: branch, ...VALID_ENTRY };
      expect(checkManifest(manifestWith(entry), PACKAGE_NAME)).toEqual(
        inBothMaps(BAD_BRANCH, OWN_FILES, '.development'),
      );
    },
  );

  it.each([
    { label: 'null', input: null, ...missingExports },
    { label: 'an empty list', input: [], ...missingExports },
    { label: 'only a name', input: { name: PACKAGE_NAME }, ...missingExports },
    { label: 'exports as a string', input: { exports: './dist/index.js' }, ...missingExports },
    {
      label: 'no publishConfig',
      input: { exports: BASE_EXPORTS },
      field: 'publishConfig.exports',
      problem: 'is missing',
      fix: ADD_PUBLISH,
    },
  ])(
    '[PKC-05] a manifest without both export maps is reported once (PC-050): $label',
    ({ input, field, problem, fix }) => {
      expect(checkManifest(input, PACKAGE_NAME)).toEqual([finding(field, problem, fix)]);
    },
  );

  it('[PKC-06] the folder scan reads published packages and skips private ones (PC-113)', () => {
    inTempRoot((root) => {
      const broken = { './extra': ENTRY_WITHOUT_TYPES };
      writePackage(root, 'a', manifest('@demo/a', broken));
      writePackage(root, 'b', {
        name: '@demo/b',
        private: true,
        exports: { ...BASE_EXPORTS, ...broken },
        publishConfig: { exports: { ...BASE_PUBLISHED, ...broken } },
      });
      writePackage(root, 'c', manifest('@demo/c'));
      mkdirSync(path.join(root, 'notes'));
      expect(checkPackages(root)).toEqual({
        checked: ['@demo/a', '@demo/c'],
        skipped: ['@demo/b'],
        findings: inBothMaps(NO_TYPES, ADD_TYPES).map((found) => ({
          ...found,
          packageName: '@demo/a',
        })),
      });
    });
  });

  it('[PKC-07] a manifest that cannot be parsed fails the run (EA-14)', () => {
    inTempRoot((root) => {
      writeManifestText(root, 'bad', '{ "name": ');
      expect(() => checkPackages(root)).toThrow(SyntaxError);
    });
  });

  it('[PKC-08] the export maps of this repository follow the policy (DL-37)', () => {
    const root = path.join(REPO_ROOT, 'packages');
    const result = checkPackages(root);
    const manifestFolders = readdirSync(root, { withFileTypes: true }).filter(
      (entry) =>
        entry.isDirectory() && readdirSync(path.join(root, entry.name)).includes('package.json'),
    ).length;
    expect(result.checked.length + result.skipped.length).toBe(manifestFolders);
    expect(result.checked).toContain('@better-effect/core');
    expect(result.findings.map(formatFinding)).toEqual([]);
  });

  it('[PKC-09] a manifest that parses but is not an object is a finding (EA-14)', () => {
    inTempRoot((root) => {
      writePackage(root, 'c', manifest('@demo/c'));
      writePackage(root, 'nul', null);
      writePackage(root, 'arr', []);
      expect(checkPackages(root)).toEqual({
        checked: ['@demo/c'],
        skipped: [],
        findings: ['arr', 'nul'].map((packageName) => ({
          packageName,
          field: 'package.json',
          problem: 'is not a JSON object',
          fix: 'replace the file with a manifest object that has "name" and "exports"',
        })),
      });
    });
  });

  it('[PKC-10] [regression] a manifest entry that cannot be read fails the run (EA-14)', () => {
    inTempRoot((root) => {
      writePackage(root, 'c', manifest('@demo/c'));
      const dangling = path.join(root, 'dangling', 'package.json');
      mkdirSync(path.dirname(dangling));
      symlinkSync(path.join(root, 'nowhere.json'), dangling);
      expect(() => checkPackages(root)).toThrow(dangling);
    });
  });
});
