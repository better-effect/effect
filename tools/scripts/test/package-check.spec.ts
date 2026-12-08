import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { messageOf, valueOf } from './support/api-map-results.ts';
import {
  ADD_EXPORTS,
  ADD_PUBLISH,
  ADD_TYPES,
  BAD_BRANCH,
  BASE_EXPORTS,
  BASE_PUBLISHED,
  BRANCH_SCRIPT,
  BRANCH_TYPES,
  DEV_ORDER,
  ENTRY_WITHOUT_TYPES,
  NO_EXPORTS,
  NO_PUBLISHED_MAP,
  NO_TYPES,
  OWN_FILES,
  OUT_OF_ORDER,
  PACKAGE_NAME,
  PUB_ORDER,
  ROOT_PUBLISHED,
  VALID_BRANCH,
  VALID_ENTRY,
  VALID_EXTRA_WITH_BRANCH,
  badEntry,
  badTarget,
  fallback,
  finding,
  inBothMaps,
  inExports,
  inPublished,
  manifest,
  manifestWith,
  notAllowed,
  outOfOrder,
  refused,
  remove,
  script,
  types,
} from './support/package-check-fixtures.ts';
import { loadPackageCheck } from './support/package-check-module.ts';

const { checkManifest, checkPackages, formatFinding } = await loadPackageCheck();

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const LATER_TARGET = '../outside.d.ts';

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

const NO_EXPORT_MAPS_ROWS = [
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

const ABSENT_ROOT_ROWS = [
  { label: 'a missing root', rootIn: (root: string): string => path.join(root, 'nowhere') },
  {
    label: 'a root below a file',
    rootIn: (root: string): string => {
      writeFileSync(path.join(root, 'file'), '');
      return path.join(root, 'file', 'packages');
    },
  },
  {
    label: 'a dangling link as the root',
    rootIn: (root: string): string => {
      symlinkSync(path.join(root, 'nowhere'), path.join(root, 'link'));
      return path.join(root, 'link');
    },
  },
];

function writeManifestText(root: string, dir: string, text: string): void {
  mkdirSync(path.join(root, dir), { recursive: true });
  writeFileSync(path.join(root, dir, 'package.json'), text);
}

function writePackage(root: string, dir: string, content: unknown): void {
  writeManifestText(root, dir, JSON.stringify(content));
}

async function inTempRoot(run: (root: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(path.join(tmpdir(), 'package-check-'));
  try {
    await run(root);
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

  for (const { label, entry } of [
    { label: 'an object without types', entry: ENTRY_WITHOUT_TYPES },
    { label: 'a string', entry: './dist/extra.js' },
    { label: 'a list', entry: ['./dist/extra.js'] },
  ]) {
    it(`[PKC-02] an entry without a types condition is reported in both maps (DL-37): ${label}`, () => {
      const findings = checkManifest(manifestWith(entry), PACKAGE_NAME);
      expect(findings).toStrictEqual(inBothMaps(NO_TYPES, ADD_TYPES));
      expect(findings.slice(0, 1).map(formatFinding)).toStrictEqual([
        'demo exports["./extra"]: has no "types" condition | fix: add a "types" condition before "import" and "default"',
      ]);
    });
  }

  for (const { label, entry, published = entry, findings } of CONDITION_ROWS) {
    it(`[PKC-03] each defect of a conditions entry gives exactly its findings (PC-113): ${label}`, () => {
      expect(checkManifest(manifestWith(entry, published), PACKAGE_NAME)).toStrictEqual(findings);
    });
  }

  for (const { label, branch } of BRANCH_ROWS) {
    it(`[PKC-04] a development branch without its own three files is reported (Q33): ${label}`, () => {
      const entry = { development: branch, ...VALID_ENTRY };
      expect(checkManifest(manifestWith(entry), PACKAGE_NAME)).toStrictEqual(
        inBothMaps(BAD_BRANCH, OWN_FILES, '.development'),
      );
    });
  }

  for (const { label, input, field, problem, fix } of NO_EXPORT_MAPS_ROWS) {
    it(`[PKC-05] a manifest without both export maps is reported once (PC-050): ${label}`, () => {
      expect(checkManifest(input, PACKAGE_NAME)).toStrictEqual([finding(field, problem, fix)]);
    });
  }

  it('[PKC-06] the folder scan reads published packages and skips private ones (PC-113)', async () => {
    await inTempRoot(async (root) => {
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
      expect(valueOf(await checkPackages(root))).toStrictEqual({
        checked: ['@demo/a', '@demo/c'],
        skipped: ['@demo/b'],
        findings: inBothMaps(NO_TYPES, ADD_TYPES).map((found) => ({
          ...found,
          packageName: '@demo/a',
        })),
      });
    });
  });

  it('[PKC-07] a manifest that cannot be parsed fails the run (EA-14)', async () => {
    await inTempRoot(async (root) => {
      writeManifestText(root, 'bad', '{ "name": ');
      expect(messageOf(await checkPackages(root))).toContain('JSON');
    });
  });

  it('[PKC-08] the export maps of this repository follow the policy (DL-37)', async () => {
    const root = path.join(REPO_ROOT, 'packages');
    const result = valueOf(await checkPackages(root));
    const manifestFolders = readdirSync(root, { withFileTypes: true }).filter(
      (entry) =>
        entry.isDirectory() && readdirSync(path.join(root, entry.name)).includes('package.json'),
    ).length;
    expect(result.checked.length + result.skipped.length).toBe(manifestFolders);
    expect(result.checked).toContain('@better-effect/core');
    expect(result.findings.map(formatFinding)).toStrictEqual([]);
  });

  it('[PKC-09] a manifest that parses but is not an object is a finding (EA-14)', async () => {
    await inTempRoot(async (root) => {
      writePackage(root, 'c', manifest('@demo/c'));
      writePackage(root, 'nul', null);
      writePackage(root, 'arr', []);
      expect(valueOf(await checkPackages(root))).toStrictEqual({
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

  it('[PKC-10] [regression] a manifest entry that cannot be read fails the run (EA-14)', async () => {
    await inTempRoot(async (root) => {
      writePackage(root, 'c', manifest('@demo/c'));
      const dangling = path.join(root, 'dangling', 'package.json');
      mkdirSync(path.dirname(dangling));
      symlinkSync(path.join(root, 'nowhere.json'), dangling);
      expect(messageOf(await checkPackages(root))).toContain(dangling);
    });
  });

  it('[PKC-18] a packages root that is a file fails the run (EA-14)', async () => {
    await inTempRoot(async (root) => {
      const file = path.join(root, 'file');
      writeFileSync(file, '');
      expect(messageOf(await checkPackages(file))).toContain('ENOTDIR');
    });
  });

  for (const { label, rootIn } of ABSENT_ROOT_ROWS) {
    it(`[PKC-19] a packages root that does not exist gives the empty result: ${label}`, async () => {
      await inTempRoot(async (root) => {
        expect(valueOf(await checkPackages(rootIn(root)))).toStrictEqual({
          checked: [],
          skipped: [],
          findings: [],
        });
      });
    });
  }

  it('[PKC-20] [regression] a refused condition that points back to its entry is only refused', () => {
    const entry: Record<string, unknown> = { ...VALID_ENTRY };
    entry['extra'] = { back: entry };
    expect(checkManifest({ exports: { './extra': entry } }, PACKAGE_NAME)).toStrictEqual([
      inExports(notAllowed('extra'), remove('extra', DEV_ORDER)),
      NO_PUBLISHED_MAP,
    ]);
  });

  it('[PKC-21] [regression] a refused condition is never read in either map', () => {
    const unread = (key: string): unknown =>
      Object.defineProperty({ ...ROOT_PUBLISHED }, key, {
        enumerable: true,
        get: () => unreachable(`the refused condition "${key}" was read`),
      });
    const guarded = {
      exports: { '.': unread('extra') },
      publishConfig: { exports: { '.': unread('@better-effect/source') } },
    };
    expect(checkManifest(guarded, PACKAGE_NAME)).toStrictEqual([
      finding('exports["."]', notAllowed('extra'), remove('extra', DEV_ORDER)),
      finding(
        'publishConfig.exports["."]',
        notAllowed('@better-effect/source'),
        remove('@better-effect/source', PUB_ORDER),
      ),
    ]);
  });

  it('[PKC-22] [regression] an allowed condition is read once, so a later value is not seen', () => {
    const reads: string[] = [];
    const entry = Object.defineProperties(
      {},
      {
        types: {
          enumerable: true,
          get: () => (reads.push('types') === 1 ? ROOT_PUBLISHED.types : LATER_TARGET),
        },
        import: { enumerable: true, value: ROOT_PUBLISHED.import },
        default: { enumerable: true, value: ROOT_PUBLISHED.default },
      },
    );
    expect(checkManifest({ exports: { '.': entry } }, PACKAGE_NAME)).toStrictEqual([
      NO_PUBLISHED_MAP,
    ]);
    expect(reads).toHaveLength(1);
  });
});
