import { describe, expect, it } from '@rstest/core';
import { sectionListIn, sectionRecordIn } from '../src/cli-config-section.ts';

describe('sectionRecordIn and sectionListIn: unit tests generated from this BDD description: Given the root of a config file and the key of one section, When a config reader asks for the section, Then a root with the key and an object under it gives that object, a root with no key or a root that is no object gives nothing and names no problem, and a value under the key that is no object gives nothing and adds the key to the problems once, and a reader of a list gets the list in the same way', () => {
  it('[AD-CSEC-01] an object under the key is given back as it is and no problem is added (valid)', () => {
    const problems: string[] = [];
    const section = { count: 3 };
    expect(sectionRecordIn({ ghBudget: section }, 'ghBudget', problems)).toBe(section);
    expect(problems).toStrictEqual([]);
  });

  it('[AD-CSEC-02] an empty object under the key is given back and no problem is added (valid)', () => {
    const problems: string[] = [];
    expect(sectionRecordIn({ ghBudget: {} }, 'ghBudget', problems)).toStrictEqual({});
    expect(problems).toStrictEqual([]);
  });

  it('[AD-CSEC-03] a root with no such key gives nothing and no problem (valid)', () => {
    const problems: string[] = [];
    expect(sectionRecordIn({ other: {} }, 'ghBudget', problems)).toBeUndefined();
    expect(problems).toStrictEqual([]);
  });

  it('[AD-CSEC-04] a value that is no object gives nothing and names the key once (invalid)', () => {
    const values: readonly unknown[] = [null, 7, 'text', true, [1, 2]];
    for (const value of values) {
      const problems: string[] = [];
      expect(sectionRecordIn({ ghBudget: value }, 'ghBudget', problems)).toBeUndefined();
      expect(problems).toStrictEqual(['ghBudget']);
    }
  });

  it('[AD-CSEC-05] a root that is no object gives nothing and no problem (exceptional)', () => {
    const roots: readonly unknown[] = [undefined, null, 'text', 4, [{ ghBudget: {} }]];
    for (const root of roots) {
      const problems: string[] = [];
      expect(sectionRecordIn(root, 'ghBudget', problems)).toBeUndefined();
      expect(problems).toStrictEqual([]);
    }
  });

  it('[AD-CSEC-06] a key set to undefined counts as present and not an object (exceptional)', () => {
    const problems: string[] = [];
    expect(sectionRecordIn({ ghBudget: undefined }, 'ghBudget', problems)).toBeUndefined();
    expect(problems).toStrictEqual(['ghBudget']);
  });

  it('[AD-CSEC-07] a list under the key is given back, no key and no object give nothing, and a value that is no list names the key once (valid, invalid, exceptional)', () => {
    const list = [1];
    const problems: string[] = [];
    expect(sectionListIn({ generators: list }, 'generators', problems)).toBe(list);
    expect(sectionListIn({}, 'generators', problems)).toBeUndefined();
    expect(sectionListIn(null, 'generators', problems)).toBeUndefined();
    expect(problems).toStrictEqual([]);
    expect(sectionListIn({ generators: {} }, 'generators', problems)).toBeUndefined();
    expect(problems).toStrictEqual(['generators']);
  });
});
