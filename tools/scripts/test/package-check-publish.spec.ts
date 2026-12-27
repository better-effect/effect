import { describe, expect, it } from '@rstest/core';
import {
  ADD_CONDITIONS,
  ADD_DATA,
  ADD_OR_REMOVE,
  DATA_FILE,
  DEV_ENTRY,
  DEV_ORDER,
  MISORDERED_DEV_ENTRY,
  MISSING,
  NOT_IN_EXPORTS,
  OUT_OF_ORDER,
  PACKAGE_NAME,
  PUB_ORDER,
  SAME_CONDITIONS,
  SINGLE_DATA,
  SUBPATH_ORDER,
  VALID_ENTRY,
  VALID_EXTRA_WITH_BRANCH,
  fallback,
  inExports,
  inPublished,
  listInOrder,
  manifest,
  manifestWith,
  publishedAt,
  script,
  types,
} from './support/package-check-fixtures.ts';
import { loadPackageCheck } from './support/package-check-module.ts';

const { checkManifest } = await loadPackageCheck();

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

describe('package-check publishConfig.exports', () => {
  for (const { label, exports, findings } of MISSING_ROWS) {
    it(`[PKC-11] a subpath that publishConfig.exports lacks is reported (invalid): ${label}`, () => {
      expect(checkManifest(manifest(PACKAGE_NAME, exports, {}), PACKAGE_NAME)).toStrictEqual(
        findings,
      );
    });
  }

  it('[PKC-12] a subpath that only publishConfig.exports has is reported (invalid)', () => {
    const only = manifest(PACKAGE_NAME, {}, { './extra': VALID_ENTRY });
    expect(checkManifest(only, PACKAGE_NAME)).toStrictEqual([
      publishedAt('./extra', NOT_IN_EXPORTS, ADD_OR_REMOVE),
    ]);
  });

  for (const { label, subpath, exports, published, problem, fix } of DIFFERENT_ROWS) {
    it(`[PKC-13] a subpath whose condition keys differ is reported (invalid): ${label}`, () => {
      const differing = manifest(PACKAGE_NAME, { [subpath]: exports }, { [subpath]: published });
      expect(checkManifest(differing, PACKAGE_NAME)).toStrictEqual([
        publishedAt(subpath, problem, fix),
      ]);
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

  for (const { label, exports, published, findings } of ONE_BROKEN_ROWS) {
    it(`[PKC-17] [regression] an entry that breaks its own rule gives no second finding (invalid): ${label}`, () => {
      expect(checkManifest(manifestWith(exports, published), PACKAGE_NAME)).toStrictEqual(findings);
    });
  }
});
