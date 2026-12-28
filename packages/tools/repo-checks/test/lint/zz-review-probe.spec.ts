import { describe, expect, it } from '@rstest/core';
import { reportsOfRule } from '../../../../../tools/scripts/test/support/local-rule-lint.ts';

const SPEC = 'packages/sample/test/sample.spec.ts';

const countOf = (code: string): number => reportsOfRule('no-loop-only-expect', code, SPEC).length;

const around = (head: string, setup = ''): string =>
  [
    setup,
    `for (const ${head}) {`,
    "  it('case', () => {",
    '    for (const row of items) expect(row).toBe(1);',
    '  });',
    '}',
  ].join('\n');

const listings = (object: string): readonly string[] => [
  around('items of Object.values(T)', `const T = ${object};`),
  around('[key, items] of Object.entries(T)', `const T = ${object};`),
];

const member = (object: string): string =>
  [
    `const T = ${object};`,
    "it('case', () => {",
    '  for (const row of T[key]) expect(row).toBe(1);',
    '});',
  ].join('\n');

const OBJECTS: readonly (readonly [string, number])[] = [
  ['{ ...{ ...load() }, a: [1] }', 1],
  ['{ ...{ [name]: [] }, a: [1] }', 1],
  ['{ [first]: [1], [second]: [2] }', 0],
  ['{ ...(flag ? { a: [1] } : { b: [2] }) }', 0],
  ['{ ...load(), a: [1] }', 1],
  ['{ [first]: [1], [second]: [] }', 1],
  ['{ ...(flag ? { a: [1] } : { a: [2] }) }', 0],
  ['{ ...(flag ? { a: [1] } : { b: [] }) }', 1],
];

const ROWS: readonly (readonly [string, number])[] = [
  [around("[name, items] of new Map([['a', [1]]])"), 0],
  [around('items of [[1]].toReversed()'), 0],
  [around('items of [[1]].toSorted()'), 0],
  [around('[key, items] of [...Object.entries({ a: [1] })]'), 0],
  [around('items of new Set([[1]]).values()'), 0],
  [around("items of new Map([['a', [1]]]).values()"), 0],
  [around('items of await Promise.all([[1]])'), 0],
  [around('items of [...[], [1]]'), 0],
  [around("[name, items] of new Map([['a', []]])"), 1],
  [around('items of [[1], []].toReversed()'), 1],
  [around('items of new Set([[]]).values()'), 1],
  [
    "const T = { rows: [1], 404: [] };\nit('case', () => {\n  for (const row of T.rows) expect(row).toBe(1);\n});",
    0,
  ],
];

describe('review probe of no-loop-only-expect', () => {
  it('[PROBE-4606-1] listings and member reads of written objects', () => {
    const wrong = OBJECTS.flatMap(([object, want]) =>
      [...listings(object), member(object)].filter((code) => countOf(code) !== want),
    );
    expect(wrong).toStrictEqual([]);
  });

  it('[PROBE-4606-2] rows of written list forms', () => {
    const wrong = ROWS.filter(([code, want]) => countOf(code) !== want);
    expect(wrong).toStrictEqual([]);
  });
});
