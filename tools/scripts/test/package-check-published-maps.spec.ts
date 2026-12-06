import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkManifest, checkPackages } from '../package-check.ts';
import type { PackageFinding } from '../package-check.ts';

type Entries = Readonly<Record<string, unknown>>;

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

const DEV_ORDER = '@better-effect/source, development, types, import, default';

const PUB_ORDER = 'development, types, import, default';

const OUT_OF_ORDER = 'lists its conditions out of order';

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

const { types, import: script, default: fallback } = VALID_ENTRY;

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

function inTempRoot(run: (root: string) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'package-check-'));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('package-check', () => {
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

  for (const { label, exports, findings } of MISSING_ROWS) {
    it(`[PKC-11] a subpath that publishConfig.exports lacks is reported (invalid): ${label}`, () => {
      expect(checkManifest(manifest(PACKAGE_NAME, exports, {}), PACKAGE_NAME)).toEqual(findings);
    });
  }

  it('[PKC-12] a subpath that only publishConfig.exports has is reported (invalid)', () => {
    const only = manifest(PACKAGE_NAME, {}, { './extra': VALID_ENTRY });
    expect(checkManifest(only, PACKAGE_NAME)).toEqual([
      publishedAt('./extra', NOT_IN_EXPORTS, ADD_OR_REMOVE),
    ]);
  });

  for (const { label, subpath, exports, published, problem, fix } of DIFFERENT_ROWS) {
    it(`[PKC-13] a subpath whose condition keys differ is reported (invalid): ${label}`, () => {
      const differing = manifest(PACKAGE_NAME, { [subpath]: exports }, { [subpath]: published });
      expect(checkManifest(differing, PACKAGE_NAME)).toEqual([publishedAt(subpath, problem, fix)]);
    });
  }

  it('[PKC-14] [regression] the targets of the two maps are not compared (valid)', () => {
    const source = './src/extra.ts';
    const intoSource = {
      '@better-effect/source': source,
      types: source,
      import: source,
      default: source,
    };
    expect(checkManifest(manifestWith(intoSource, VALID_ENTRY), PACKAGE_NAME)).toEqual([]);
  });

  it('[PKC-15] published subpaths in another order are reported (invalid)', () => {
    const turned = manifest(
      PACKAGE_NAME,
      { './a': VALID_ENTRY, './b': VALID_ENTRY },
      { './b': VALID_ENTRY, './a': VALID_ENTRY },
    );
    expect(checkManifest(turned, PACKAGE_NAME)).toEqual([
      publishedAt('./b', SUBPATH_ORDER, listInOrder('.', './package.json', './a', './b')),
    ]);
  });

  it('[PKC-16] every kind of difference is reported at once (exceptional)', () => {
    const apart = manifest(
      PACKAGE_NAME,
      { './a': VALID_ENTRY, './b': VALID_ENTRY, './c': VALID_ENTRY },
      { './c': VALID_ENTRY, './a': VALID_ENTRY, './d': VALID_ENTRY },
    );
    expect(checkManifest(apart, PACKAGE_NAME)).toEqual([
      publishedAt('./b', MISSING, ADD_CONDITIONS),
      publishedAt('./d', NOT_IN_EXPORTS, ADD_OR_REMOVE),
      publishedAt('./c', SUBPATH_ORDER, listInOrder('.', './package.json', './a', './c')),
    ]);
  });

  for (const { label, exports, published, findings } of ONE_BROKEN_ROWS) {
    it(`[PKC-17] [regression] an entry that breaks its own rule gives no second finding (invalid): ${label}`, () => {
      expect(checkManifest(manifestWith(exports, published), PACKAGE_NAME)).toEqual(findings);
    });
  }
});
