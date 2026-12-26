import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanRoots, makeTree } from '@better-effect/tools-test-support/no-stubs-fixtures';
import {
  lintRule,
  reportsOfRule,
} from '../../../../../tools/scripts/test/support/local-rule-lint.ts';

const RULE_NAME = 'no-pass-through-module';
const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const CANDIDATES = 'ze-factory/domain/claims/src/candidates.ts';
const RELATIVE_LINE = "export { readSnapshot } from './candidate-snapshot.ts';";
const PACKAGE_LINE = "export type { BoardRead } from '@better-effect/zf-ports';";
const OWN_LINE = 'export const limit = 1;';
const MIXED = [RELATIVE_LINE, OWN_LINE].join('\n');
const ONLY_PASSES =
  'This file only passes names on: delete the file and import each name from the file that declares it';

const passThrough = (module: string): string =>
  `This line only passes names on: delete it and import them from "${module}"`;

const findingsOf = (code: string, file: string, root = ROOT) =>
  lintRule(RULE_NAME, code, path.join(root, file), root).map(
    ({ messageId, line, column, message }) => [messageId, line, column, message],
  );

const reportsIn = (code: string, file: string, root = ROOT) =>
  reportsOfRule(RULE_NAME, code, path.join(root, file), root);

const manifest = (fields: Readonly<Record<string, unknown>>): string => JSON.stringify(fields);

const reportedLine = [['passThrough', 1, 1, passThrough('./candidate-snapshot.ts')]];

afterEach(() => {
  cleanRoots();
});

describe('local/no-pass-through-module', () => {
  it('[PTM-01] each line that passes names on next to own code is reported with the module to import from', () => {
    expect(
      findingsOf([RELATIVE_LINE, PACKAGE_LINE, OWN_LINE].join('\n'), CANDIDATES),
    ).toStrictEqual([
      ['passThrough', 1, 1, passThrough('./candidate-snapshot.ts')],
      ['passThrough', 2, 1, passThrough('@better-effect/zf-ports')],
    ]);
  });

  it('[PTM-02] a file that holds only such lines gets one report that says the file can go', () => {
    const once = [['onlyPassesThrough', 1, 1, ONLY_PASSES]];
    expect(findingsOf(RELATIVE_LINE, CANDIDATES)).toStrictEqual(once);
    expect(findingsOf([RELATIVE_LINE, PACKAGE_LINE].join('\n'), CANDIDATES)).toStrictEqual(once);
  });

  it('[PTM-03] an index file and a file that the package exports are silent', () => {
    for (const file of [
      'packages/core/src/index.ts',
      'packages/kit/src/cache.ts',
      'ze-factory/domain/claims/src/testkit/index.ts',
    ]) {
      expect(reportsIn(MIXED, file), file).toStrictEqual([]);
    }
  });

  it('[PTM-04] a local export list and an own declaration are silent', () => {
    const code = [
      'const readSnapshot = 1;',
      'const DEFAULT_LIMIT = 2;',
      'export { readSnapshot };',
      'export const limit = DEFAULT_LIMIT;',
    ].join('\n');
    expect(reportsIn(code, CANDIDATES)).toStrictEqual([]);
  });

  it('[PTM-05] main, a text target, nested conditions and a list name entries, and a file beside them is reported', () => {
    const root = makeTree({
      'package.json': manifest({
        main: './src/main.ts',
        exports: {
          './text': './src/text.ts',
          './nested': { node: { import: './src/nested.ts', require: null } },
          './list': [null, './src/list.ts'],
        },
      }),
    });
    for (const file of ['src/main.ts', 'src/text.ts', 'src/nested.ts', 'src/list.ts']) {
      expect(reportsIn(MIXED, file, root), file).toStrictEqual([]);
    }
    expect(findingsOf(MIXED, 'src/beside.ts', root)).toStrictEqual(reportedLine);
  });

  it('[PTM-06] the nearest package.json decides which files are entries', () => {
    const root = makeTree({
      'package.json': manifest({
        exports: { './outer': './outer.ts', './inner': './inner/src/outer-named.ts' },
      }),
      'inner/package.json': manifest({ exports: './src/inner-named.ts' }),
    });
    expect(reportsIn(MIXED, 'outer.ts', root)).toStrictEqual([]);
    expect(reportsIn(MIXED, 'inner/src/inner-named.ts', root)).toStrictEqual([]);
    expect(findingsOf(MIXED, 'inner/src/outer-named.ts', root)).toStrictEqual(reportedLine);
  });
});
