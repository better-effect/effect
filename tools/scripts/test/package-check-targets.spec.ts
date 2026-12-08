import { describe, expect, it } from '@rstest/core';
import {
  NOT_A_PATH,
  NO_PUBLISHED_MAP,
  PACKAGE_NAME,
  ROOT_PUBLISHED,
} from './support/package-check-fixtures.ts';
import { loadPackageCheck } from './support/package-check-module.ts';

const { checkManifest } = await loadPackageCheck();

const DATA_SUBPATH = './data';
const LATER_TARGET = '../outside.js';

const ACCEPTED_TARGETS: readonly string[] = [
  './%c3%a9.json',
  './%e2%82%ac/b.json',
  './%f0%9f%98%80.json',
  './%ef%bb%bf.json',
];

const REFUSED_ROWS: readonly { readonly label: string; readonly target: string }[] = [
  { label: 'a sequence cut short', target: './%C3.json' },
  { label: 'an overlong sequence', target: './%c0%af.json' },
  { label: 'a surrogate', target: './%ed%a0%80.json' },
  { label: 'a code point above U+10FFFF', target: './%f4%90%80%80.json' },
  { label: 'a percent sign without digits', target: './100%.json' },
  { label: 'a broken escape before a valid one', target: './a%%41.json' },
  { label: 'a ".." segment once decoded', target: './%2e%2e/a.json' },
  { label: 'a node_modules segment once decoded', target: './%4eode_modules/a.json' },
];

const TARGET_ROWS = [
  ...ACCEPTED_TARGETS.map((target) => ({ label: 'valid UTF-8', target, refused: false })),
  ...REFUSED_ROWS.map((row) => ({ ...row, refused: true })),
];

const refusesTarget = (target: string): boolean =>
  checkManifest({ exports: { [DATA_SUBPATH]: target } }, PACKAGE_NAME).some(
    ({ field, problem }) => field === `exports["${DATA_SUBPATH}"]` && problem === NOT_A_PATH,
  );

describe('package-check targets', () => {
  it('[PKC-23] [regression] a change queued by one condition is not seen by the check', async () => {
    const queued: Promise<void>[] = [];
    const imported = [ROOT_PUBLISHED.import];
    const changeLater = async (): Promise<void> => {
      await Promise.resolve();
      imported.push(LATER_TARGET);
    };
    const entry = Object.defineProperties(
      {},
      {
        types: {
          enumerable: true,
          get: () => {
            queued.push(changeLater());
            return ROOT_PUBLISHED.types;
          },
        },
        import: { enumerable: true, get: () => imported.at(-1) },
        default: { enumerable: true, value: ROOT_PUBLISHED.default },
      },
    );
    const findings = checkManifest({ exports: { '.': entry } }, PACKAGE_NAME);
    await Promise.all(queued);
    expect(findings).toStrictEqual([NO_PUBLISHED_MAP]);
    expect(queued).toHaveLength(1);
  });

  for (const { label, target, refused } of TARGET_ROWS) {
    it(`[PKC-24] [regression] a percent-encoded target is judged by its decoded text: ${label} (${target})`, () => {
      expect(refusesTarget(target)).toBe(refused);
    });
  }
});
