import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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

const manifest = (name: string, extras: Entries = {}, published: Entries = extras): unknown => ({
  name,
  exports: { ...BASE_EXPORTS, ...extras },
  publishConfig: { exports: { ...BASE_PUBLISHED, ...published } },
});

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

function inTempRoot(run: (root: string) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'package-check-'));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const ENTRY_ROWS = [
  { label: 'an object without types', entry: ENTRY_WITHOUT_TYPES },
  { label: 'a string', entry: './dist/extra.js' },
  { label: 'a list', entry: ['./dist/extra.js'] },
];

const MISSING_EXPORT_ROWS = [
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
];

describe('package-check', () => {
  it('[PKC-01] a manifest that follows the policy has no finding (PC-113)', () => {
    const presets = { './presets/*.json': './presets/*.json' };
    const extras = { './extra': VALID_EXTRA_WITH_BRANCH, ...presets };
    expect(checkManifest(manifest(PACKAGE_NAME, extras), PACKAGE_NAME)).toEqual([]);
  });

  for (const { label, entry } of ENTRY_ROWS) {
    it(`[PKC-02] an entry without a types condition is reported in both maps (DL-37): ${label}`, () => {
      const findings = checkManifest(manifestWith(entry), PACKAGE_NAME);
      expect(findings).toEqual(inBothMaps(NO_TYPES, ADD_TYPES));
      expect(findings.slice(0, 1).map(formatFinding)).toEqual([
        'demo exports["./extra"]: has no "types" condition | fix: add a "types" condition before "import" and "default"',
      ]);
    });
  }

  for (const { label, entry, published = entry, findings } of CONDITION_ROWS) {
    it(`[PKC-03] each defect of a conditions entry gives exactly its findings (PC-113): ${label}`, () => {
      expect(checkManifest(manifestWith(entry, published), PACKAGE_NAME)).toEqual(findings);
    });
  }

  for (const { label, branch } of BRANCH_ROWS) {
    it(`[PKC-04] a development branch without its own three files is reported (Q33): ${label}`, () => {
      const entry = { development: branch, ...VALID_ENTRY };
      expect(checkManifest(manifestWith(entry), PACKAGE_NAME)).toEqual(
        inBothMaps(BAD_BRANCH, OWN_FILES, '.development'),
      );
    });
  }

  for (const { label, input, field, problem, fix } of MISSING_EXPORT_ROWS) {
    it(`[PKC-05] a manifest without both export maps is reported once (PC-050): ${label}`, () => {
      expect(checkManifest(input, PACKAGE_NAME)).toEqual([finding(field, problem, fix)]);
    });
  }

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
});
