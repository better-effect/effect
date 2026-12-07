import { describe, expect, it } from '@rstest/core';
import { lookup } from '../src/mapping.ts';
import { CONSTRUCT_ROWS } from '../src/mapping/entries-effect/construct-rows.ts';

const OBJECT_FORM = '(({ signal }) =>';
const POSITIONAL_FORM = '((signal) =>';
const LIFTERS = ['tryPromise', 'try', 'promise', 'callback'] as const;

describe('mapping texts that show the airlock call', () => {
  it('[AS-16] the lifter rows show the object form of the callback', () => {
    for (const member of LIFTERS) {
      const text = lookup('Effect', member)?.replacement ?? '';
      expect(text, member).toContain(OBJECT_FORM);
      expect(text, member).not.toContain(POSITIONAL_FORM);
    }
  });

  it('[AS-16] the tryPromise construct row shows the object form of the callback', () => {
    const row = CONSTRUCT_ROWS.find((candidate) => candidate.member === 'tryPromise');
    expect(row?.replacement).toContain(OBJECT_FORM);
    expect(row?.replacement).not.toContain(POSITIONAL_FORM);
  });

  it('[AS-16] [regression] an unknown member has no row to show a form (exceptional)', () => {
    expect(lookup('Effect', 'noSuchLifter')).toBeUndefined();
    expect(CONSTRUCT_ROWS.some((row) => row.member === 'noSuchLifter')).toBe(false);
  });
});
