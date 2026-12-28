import { describe, expect, it } from '@rstest/core';
import { reportsOfRule } from '../../../../../tools/scripts/test/support/local-rule-lint.ts';

const SPEC = 'packages/sample/test/sample.spec.ts';
const BODY = '  for (const row of rows) expect(row).toBe(1);';

const inTest = (...lines: readonly string[]): string =>
  ["it('case', () => {", ...lines, '});'].join('\n');

const loopOver = (list: string, ...setup: readonly string[]): string =>
  [...setup, inTest(`  for (const row of ${list}) expect(row).toBe(1);`)].join('\n');

const casesOf = (pattern: string, list: string): string =>
  [`for (const ${pattern} of ${list}) {`, inTest(BODY), '}'].join('\n');

const countOf = (code: string): number => reportsOfRule('no-loop-only-expect', code, SPEC).length;

const SILENT: readonly string[] = [
  loopOver('Object.values({ a: 1 })'),
  loopOver('rows', 'const rows = Object.values({ a: 1 });'),
  loopOver('new Set([1, 2])'),
  loopOver('[1, 2].values()'),
  loopOver('[1, 2].entries()'),
  loopOver('TABLE.rows', "const TABLE = { 'rows': [1], other: [] };"),
  loopOver('table["rows" as const]', 'const table = { rows: [1], other: [] };'),
  casesOf('[name, rows]', 'Object.entries({ a: [1] })'),
  casesOf('rows', 'Object.values({ a: [1] })'),
  casesOf('rows', '[[1]].values()'),
  casesOf('[at, rows]', '[[1]].entries()'),
  casesOf('rows', 'new Set([[1]])'),
  casesOf('{ rows: rows = [] }', '[{ rows: [1] }]'),
  casesOf('[name, rows]', '[[...[1, [1]]]]'),
  [
    'import * as test from "./test";',
    'test.it("case", () => {',
    '  for (const row of load()) expect(row);',
    '});',
  ].join('\n'),
];

const REPORTED: readonly string[] = [
  loopOver('Object.values({})'),
  loopOver('new Set([])'),
  loopOver('[].values()'),
  inTest('  load()["forEach" as const]((row) => expect(row));'),
  loopOver('`\\\n`'),
  casesOf('rows', 'Object.values({})'),
  casesOf('[name, rows]', 'Object.entries({ a: [] })'),
  casesOf('rows', 'new Set([[]])'),
];

describe('review cases of no-loop-only-expect', () => {
  it('[REVIEW-4606-3] written lists are silent and empty or computed lists are reported', () => {
    expect({
      noisy: SILENT.filter((code) => countOf(code) !== 0),
      missed: REPORTED.filter((code) => countOf(code) !== 1),
    }).toStrictEqual({ noisy: [], missed: [] });
  });
});
