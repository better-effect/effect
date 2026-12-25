import { describe, expect, it } from '@rstest/core';
import { countsOf, groupOf } from '../src/model/order.ts';

const BIG = 30_000;

describe('factory board grouping: unit tests generated from this BDD description: Given a list of items and a function that gives the key of an item, When the items are grouped, Then each group holds its items in the order of the list, the keys come in the order of their first item, the key function runs once for each item and the list is not changed (FBO-01); an empty list gives no group and a large list is grouped completely (FBO-02); the counts of names are sorted by count and then by name (FBO-03)', () => {
  it('[FBO-01] each group keeps the order of its items, the keys come in the order of their first item, the key function runs once for each item and the input list is not changed (valid)', () => {
    const items = ['b1', 'a1', 'b2', 'c1', 'a2', 'b3'] as const;
    const seen: string[] = [];
    const groups = groupOf(items, (item) => {
      seen.push(item);
      return item.slice(0, 1);
    });
    expect([...groups.keys()]).toStrictEqual(['b', 'a', 'c']);
    expect(groups.get('b')).toStrictEqual(['b1', 'b2', 'b3']);
    expect(groups.get('a')).toStrictEqual(['a1', 'a2']);
    expect(groups.get('c')).toStrictEqual(['c1']);
    expect(seen).toStrictEqual([...items]);
    expect(items).toStrictEqual(['b1', 'a1', 'b2', 'c1', 'a2', 'b3']);
  });

  it('[FBO-02] an empty list gives no group, one key gives one group and a list of 30000 items is grouped completely (invalid and exceptional)', () => {
    expect(groupOf([], (item: string) => item).size).toBe(0);
    expect([...groupOf(['x', 'x'], (item) => item)]).toStrictEqual([['x', ['x', 'x']]]);
    const numbers = Array.from({ length: BIG }, (_, index) => index);
    const groups = groupOf(numbers, (value) => (value % 2 === 0 ? 'even' : 'odd'));
    expect(groups.get('even')).toHaveLength(BIG / 2);
    expect(groups.get('odd')).toHaveLength(BIG / 2);
    expect(groups.get('even')?.at(1)).toBe(2);
    expect(groups.get('odd')?.at(-1)).toBe(BIG - 1);
  });

  it('[FBO-03] the counts of names are sorted by count and then by name, and an empty list gives no count (valid and exceptional)', () => {
    expect(countsOf(['m2', 'm1', 'm2', 'm3', 'm1', 'm2'])).toStrictEqual([
      ['m2', 3],
      ['m1', 2],
      ['m3', 1],
    ]);
    expect(countsOf(['b', 'a'])).toStrictEqual([
      ['a', 1],
      ['b', 1],
    ]);
    expect(countsOf([])).toStrictEqual([]);
  });
});
