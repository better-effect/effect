import { describe, expect, it } from '@rstest/core';
import { pathMatcherOf } from '../src/path-patterns.ts';

describe('the path patterns: unit tests generated from this BDD description: Given a list of pattern texts, When a path is matched, Then a path that one pattern matches is found and another is not (PPT-01), an empty list matches nothing (PPT-02), and a text that is no pattern is left out and the others still match (PPT-03)', () => {
  it('[PPT-01] a path matches when one of the patterns matches it (valid)', () => {
    const matches = pathMatcherOf(['/test/', '\\.snap$']);
    expect(matches('a/test/b.ts')).toBe(true);
    expect(matches('a/b.snap')).toBe(true);
    expect(matches('a/src/b.ts')).toBe(false);
  });

  it('[PPT-02] an empty list matches nothing (invalid)', () => {
    expect(pathMatcherOf([])('a.ts')).toBe(false);
  });

  it('[PPT-03] a text that is no pattern is left out (exceptional)', () => {
    const matches = pathMatcherOf(['(', '^a']);
    expect(matches('a.ts')).toBe(true);
    expect(matches('(')).toBe(false);
  });
});
