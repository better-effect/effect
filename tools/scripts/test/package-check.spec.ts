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

const MISSING = 'is missing: exports has this subpath';
const ADD_CONDITIONS =
  'add the subpath here with the allowed conditions of exports in their allowed order, without "@better-effect/source"';
const ADD_DATA =
  'add the subpath here as a "./..." string that points at a JSON file in the package';
const NOT_IN_EXPORTS = 'has no entry in exports';
const ADD_OR_REMOVE = 'add the subpath to exports, or remove it here';
const SAME_CONDITIONS =
  'give it the conditions of exports, in the same order, without "@better-effect/source"';
const SINGLE_DATA = 'replace it with a "./..." string that points at a JSON file in the package';
const SUBPATH_ORDER = 'is out of the order of exports';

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

/** A finding on one subpath of `publishConfig.exports`. */
const publishedAt = (subpath: string, problem: string, fix: string): PackageFinding =>
  finding(`publishConfig.exports["${subpath}"]`, problem, fix);

const listInOrder = (...subpaths: readonly string[]): string =>
  `list the subpaths in this order: ${subpaths.map((subpath) => `"${subpath}"`).join(', ')}`;

const DEV_ENTRY = { '@better-effect/source': './src/extra.ts', ...VALID_ENTRY };
const MISORDERED_DEV_ENTRY = {
  '@better-effect/source': './src/extra.ts',
  types,
  default: fallback,
  import: script,
};
const DATA_FILE = './data.json';

const MISSING_ROWS = [
  {
    label: 'a conditions entry',
    exports: { './extra': DEV_ENTRY },
    findings: [publishedAt('./extra', MISSING, ADD_CONDITIONS)],
  },
  {
    label: 'a conditions entry that is out of order itself',
    exports: { './extra': MISORDERED_DEV_ENTRY },
    findings: [
      inExports(OUT_OF_ORDER, `order them as ${DEV_ORDER}`),
      publishedAt('./extra', MISSING, ADD_CONDITIONS),
    ],
  },
  {
    label: 'a data entry',
    exports: { [DATA_FILE]: DATA_FILE },
    findings: [publishedAt(DATA_FILE, MISSING, ADD_DATA)],
  },
];

const DIFFERENT_ROWS = [
  {
    label: 'a condition less in publishConfig.exports',
    subpath: './extra',
    exports: VALID_ENTRY,
    published: { types, default: fallback },
    problem: 'lists "types, default" where exports has "types, import, default"',
    fix: SAME_CONDITIONS,
  },
  {
    label: 'a development branch in exports only',
    subpath: './extra',
    exports: VALID_EXTRA_WITH_BRANCH,
    published: VALID_ENTRY,
    problem:
      'lists "types, import, default" where exports has "development, types, import, default"',
    fix: SAME_CONDITIONS,
  },
  {
    label: 'conditions published for a data entry',
    subpath: DATA_FILE,
    exports: DATA_FILE,
    published: VALID_ENTRY,
    problem: 'lists "types, import, default" where exports has a single file',
    fix: SINGLE_DATA,
  },
  {
    label: 'a data file published for a conditions entry',
    subpath: './extra',
    exports: VALID_ENTRY,
    published: './dist/extra.json',
    problem: 'lists a single file where exports has "types, import, default"',
    fix: SAME_CONDITIONS,
  },
];

const ONE_BROKEN_ROWS = [
  {
    label: 'in exports',
    exports: MISORDERED_DEV_ENTRY,
    published: VALID_ENTRY,
    findings: [inExports(OUT_OF_ORDER, `order them as ${DEV_ORDER}`)],
  },
  {
    label: 'in publishConfig.exports',
    exports: VALID_ENTRY,
    published: { types, default: fallback, import: script },
    findings: [inPublished(OUT_OF_ORDER, `order them as ${PUB_ORDER}`)],
  },
];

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
    expect(checkManifest(manifest(PACKAGE_NAME, extras), PACKAGE_NAME)).toStrictEqual([]);
  });

  it.each([
    { label: 'an object without types', entry: ENTRY_WITHOUT_TYPES },
    { label: 'a string', entry: './dist/extra.js' },
    { label: 'a list', entry: ['./dist/extra.js'] },
  ])(
    '[PKC-02] an entry without a types condition is reported in both maps (DL-37): $label',
    ({ entry }) => {
      const findings = checkManifest(manifestWith(entry), PACKAGE_NAME);
      expect(findings).toStrictEqual(inBothMaps(NO_TYPES, ADD_TYPES));
      expect(findings.slice(0, 1).map(formatFinding)).toStrictEqual([
        'demo exports["./extra"]: has no "types" condition | fix: add a "types" condition before "import" and "default"',
      ]);
    },
  );

  it.each(CONDITION_ROWS)(
    '[PKC-03] each defect of a conditions entry gives exactly its findings (PC-113): $label',
    ({ entry, published = entry, findings }) => {
      expect(checkManifest(manifestWith(entry, published), PACKAGE_NAME)).toStrictEqual(findings);
    },
  );

  it.each(BRANCH_ROWS)(
    '[PKC-04] a development branch without its own three files is reported (Q33): $label',
    ({ branch }) => {
      const entry = { development: branch, ...VALID_ENTRY };
      expect(checkManifest(manifestWith(entry), PACKAGE_NAME)).toStrictEqual(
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
      expect(checkManifest(input, PACKAGE_NAME)).toStrictEqual([finding(field, problem, fix)]);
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
      expect(checkPackages(root)).toStrictEqual({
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
    expect(result.findings.map(formatFinding)).toStrictEqual([]);
  });

  it('[PKC-09] a manifest that parses but is not an object is a finding (EA-14)', () => {
    inTempRoot((root) => {
      writePackage(root, 'c', manifest('@demo/c'));
      writePackage(root, 'nul', null);
      writePackage(root, 'arr', []);
      expect(checkPackages(root)).toStrictEqual({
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

  it.each(MISSING_ROWS)(
    '[PKC-11] a subpath that publishConfig.exports lacks is reported (invalid): $label',
    ({ exports, findings }) => {
      expect(checkManifest(manifest(PACKAGE_NAME, exports, {}), PACKAGE_NAME)).toStrictEqual(
        findings,
      );
    },
  );

  it('[PKC-12] a subpath that only publishConfig.exports has is reported (invalid)', () => {
    const only = manifest(PACKAGE_NAME, {}, { './extra': VALID_ENTRY });
    expect(checkManifest(only, PACKAGE_NAME)).toStrictEqual([
      publishedAt('./extra', NOT_IN_EXPORTS, ADD_OR_REMOVE),
    ]);
  });

  it.each(DIFFERENT_ROWS)(
    '[PKC-13] a subpath whose condition keys differ is reported (invalid): $label',
    ({ subpath, exports, published, problem, fix }) => {
      const differing = manifest(PACKAGE_NAME, { [subpath]: exports }, { [subpath]: published });
      expect(checkManifest(differing, PACKAGE_NAME)).toStrictEqual([
        publishedAt(subpath, problem, fix),
      ]);
    },
  );

  it('[PKC-14] [regression] the targets of the two maps are not compared (valid)', () => {
    const source = './src/extra.ts';
    const intoSource = {
      '@better-effect/source': source,
      types: source,
      import: source,
      default: source,
    };
    expect(checkManifest(manifestWith(intoSource, VALID_ENTRY), PACKAGE_NAME)).toStrictEqual([]);
  });

  it('[PKC-15] published subpaths in another order are reported (invalid)', () => {
    const turned = manifest(
      PACKAGE_NAME,
      { './a': VALID_ENTRY, './b': VALID_ENTRY },
      { './b': VALID_ENTRY, './a': VALID_ENTRY },
    );
    expect(checkManifest(turned, PACKAGE_NAME)).toStrictEqual([
      publishedAt('./b', SUBPATH_ORDER, listInOrder('.', './package.json', './a', './b')),
    ]);
  });

  it('[PKC-16] every kind of difference is reported at once (exceptional)', () => {
    const apart = manifest(
      PACKAGE_NAME,
      { './a': VALID_ENTRY, './b': VALID_ENTRY, './c': VALID_ENTRY },
      { './c': VALID_ENTRY, './a': VALID_ENTRY, './d': VALID_ENTRY },
    );
    expect(checkManifest(apart, PACKAGE_NAME)).toStrictEqual([
      publishedAt('./b', MISSING, ADD_CONDITIONS),
      publishedAt('./d', NOT_IN_EXPORTS, ADD_OR_REMOVE),
      publishedAt('./c', SUBPATH_ORDER, listInOrder('.', './package.json', './a', './c')),
    ]);
  });

  it.each(ONE_BROKEN_ROWS)(
    '[PKC-17] [regression] an entry that breaks its own rule gives no second finding (invalid): $label',
    ({ exports, published, findings }) => {
      expect(checkManifest(manifestWith(exports, published), PACKAGE_NAME)).toStrictEqual(findings);
    },
  );
});
