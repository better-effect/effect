import { describe, expect, it } from '@rstest/core';
import { namesIn } from '../src/cli-config-names.ts';

describe('list of names of a config: unit tests generated from this BDD description: Given a section of a config and a key, When its list of names is read, Then a list of texts is kept (CFNM-01), a value that is no list or holds an item that is no text or is empty gives nothing (CFNM-02), and a missing key or a section that is no object gives the fallback (CFNM-03)', () => {
  it('[CFNM-01] a list of texts is kept in its order (valid)', () => {
    expect(namesIn({ names: ['b', 'a'] }, 'names', ['x'])).toStrictEqual(['b', 'a']);
    expect(namesIn({ names: [] }, 'names', ['x'])).toStrictEqual([]);
  });

  it('[CFNM-02] a value that is no list of texts gives nothing (invalid)', () => {
    for (const names of ['a', null, [1], ['a', '']]) {
      expect(namesIn({ names }, 'names', ['x'])).toBeUndefined();
    }
  });

  it('[CFNM-03] a missing key and a section that is no object give the fallback (exceptional)', () => {
    for (const source of [{}, null, 'text']) {
      expect(namesIn(source, 'names', ['x'])).toStrictEqual(['x']);
    }
  });
});
