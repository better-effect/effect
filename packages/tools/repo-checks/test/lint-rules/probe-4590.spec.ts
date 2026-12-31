import { describe, expect, it } from '@rstest/core';
import { reportsOf } from './support/module-state-lint.ts';

type Row = readonly [code: string, published: readonly string[], ids: readonly string[]];

const ROWS: readonly Row[] = [
  ['class H { static t = Object.freeze({ word: /a+/u }); }', [], []],
  ['class H { static accessor t = Object.freeze({ word: /a+/u }); }', [], []],
  ['export default Object.freeze({ word: /a+/u });', [], []],
  ['export default Object.freeze({ word: /a+/u });', ['default'], ['unfrozenRegex']],
  [
    'const X = { a: 1 } as const; export default X satisfies object;',
    ['default'],
    ['unfrozenLiteral'],
  ],
  ['const X = { a: 1 } as const; export default X as object;', ['default'], ['unfrozenLiteral']],
  [
    'export default (class { static readonly items = [1] as const; });',
    ['default'],
    ['unfrozenLiteral'],
  ],
  [
    'export default Object.freeze({ C: class { static readonly items = [1] as const; } });',
    ['default'],
    ['unfrozenLiteral'],
  ],
  ['const X: Readonly<{ get a(): number[] }> = { a: [1] };', [], ['unfrozenLiteral']],
  ['const X: Readonly<{ get a(): readonly number[] }> = { a: [1] };', [], []],
  ["const X: readonly [string, ...Array<number>] = ['a', 1];", [], []],
  ["const X: readonly [string, ...Array<number[]>] = ['a', [1]];", [], ['unfrozenLiteral']],
];

describe('throwaway probe of the review findings', () => {
  it('reports each row', () => {
    const actual = ROWS.map(([code, published]) => [
      code,
      reportsOf(code, 'sample.ts', published).map(([id]) => id),
    ]);
    expect(actual).toStrictEqual(ROWS.map(([code, , ids]) => [code, [...ids]]));
  });
});
