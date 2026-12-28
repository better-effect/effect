import { describe, expect, it } from '@rstest/core';
import { reportsOfRule } from '../../../../../tools/scripts/test/support/local-rule-lint.ts';

const COMPUTED = 'for (const row of load()) expect(row).toBe(1);';

const inTest = (...lines: readonly string[]): string =>
  ["it('case', () => {", ...lines, '});'].join('\n');

const loopOver = (list: string, ...setup: readonly string[]): string =>
  [...setup, inTest(`  for (const row of ${list}) expect(row).toBe(1);`)].join('\n');

const countOf = (code: string): number =>
  reportsOfRule('no-loop-only-expect', code, 'packages/sample/test/sample.spec.ts').length;

const misses = (wanted: number, sources: readonly string[]): readonly string[] =>
  sources.filter((code) => countOf(code) !== wanted);

const tables = [
  'const table = { ...(flag ? { rows: [] } : { rows: [1] }) };',
  'const table = { ...(flag ? { rows: [1] } : { rows: [] }) };',
  'const table = { ...(flag ? { rows: load() } : { rows: [1] }) };',
  'const table = { rows: [], ...(flag ? { rows: [1] } : {}) };',
];

const hidden = (setup: string, ...lines: readonly string[]): string =>
  [setup, inTest(...lines, `  ${COMPUTED}`)].join('\n');

describe('scratch review of #4606', () => {
  it('[SCRATCH-1] reports each case of the review that must report', () => {
    const sources = [
      ...tables.flatMap((table) => [
        loopOver('table.rows', table),
        loopOver("table['rows']", table),
        loopOver('items', table, 'const { rows: items } = table;'),
      ]),
      loopOver('table[index]', 'const table = [, [1]];'),
      loopOver('ROWS', "import ROWS from './table';"),
      hidden('', '  expectRows.soft(1);'),
      hidden("import { it as check } from '@rstest/core';").replace("it('case'", "check('case'"),
      [
        "import { it as check } from '@rstest/core';",
        'type check = string;',
        `check('case', () => {\n  ${COMPUTED}\n});`,
      ].join('\n'),
    ];
    expect(misses(1, sources)).toStrictEqual([]);
  });

  it('[SCRATCH-2] is silent on each case of the review that must be silent', () => {
    const builtIns = ['freeze', 'keys', 'entries', 'values'].flatMap((method) => [
      loopOver(`Object!.${method}([1])`),
      loopOver(`Object.${method}!([1])`),
      loopOver(`(Object?.${method})([1])`),
      loopOver(`Object.${method}([1])`, 'type Object = string;'),
    ]);
    const sources = [
      ...builtIns,
      loopOver('new (Set!)([1])'),
      loopOver('new (Map!)([[1, 2]])'),
      loopOver('new Set([1])', 'interface Set {}'),
      loopOver('table[key]', 'const table = { ...{ rows: [] }, rows: [1], more: [2] };'),
      loopOver('table[key]', 'const table = { ...{ rows: load() }, rows: [1], more: [2] };'),
      loopOver('items', 'const { group: { rows: items } } = { group: { rows: [1] } };'),
      loopOver('items', 'const [[items]] = [[[1]]];'),
      [
        'for (const { group: { rows } } of [{ group: { rows: [1] } }]) {',
        loopOver('rows'),
        '}',
      ].join('\n'),
      ['for (const [[rows]] of [[[[1]]]]) {', loopOver('rows'), '}'].join('\n'),
      hidden(
        "import { ok as verify } from 'node:assert';",
        '  type verify = string;',
        '  verify(1);',
      ),
      hidden(
        "import { expect as verify } from '@rstest/core';",
        '  interface verify {}',
        '  verify(1);',
      ),
      hidden('type assert = string;', '  assert(1);'),
    ];
    expect(misses(0, sources)).toStrictEqual([]);
  });
});
