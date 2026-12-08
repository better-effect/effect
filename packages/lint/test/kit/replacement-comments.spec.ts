import { describe, expect, it } from '@rstest/core';
import { commentsIn } from '../../src/kit/replacement-comments.ts';

describe('commentsIn', () => {
  it('[RC-01] reads a line comment and the block comment after it', () => {
    expect(commentsIn('a // x\n/* y */')).toStrictEqual({
      comments: ['// x', '/* y */'],
      complete: true,
    });
  });

  it('[RC-02] reads no comment where every spelling is inside a quoted string', () => {
    expect(commentsIn(`'/* a */' "\\" /* b */"`)).toStrictEqual({ comments: [], complete: true });
  });

  it('[RC-03] reads comments in a template substitution and after it, never in template text', () => {
    expect(commentsIn('`/* t */ ${ {k: 1} /* in */} /* t2 */` /* after */ ')).toStrictEqual({
      comments: ['/* in */', '/* after */'],
      complete: true,
    });
  });

  for (const text of [
    '/* one */ a / b /* two */',
    '/* one */ "open /* two */',
    '/* one */ /* open',
    '/* one */ `open ${a} /* two */',
  ]) {
    it(`[RC-04] stops where it cannot read on and keeps what it proved: ${text}`, () => {
      expect(commentsIn(text)).toStrictEqual({ comments: ['/* one */'], complete: false });
    });
  }

  for (const text of [
    '<p>/* t */</ p>',
    '<br / > /* t */',
    '<>// t</>',
    '<é>/* t */</é>',
    '<br / /*c*/>',
    '< /*a*/ /é>',
  ]) {
    it(`[RC-05] does not read a text that may hold JSX: ${text}`, () => {
      expect(commentsIn(text)).toStrictEqual({ comments: [], complete: false });
    });
  }

  it('[RC-06] reads a comment beside an angle bracket of a type argument', () => {
    expect(['x as Foo<A /* c */>', 'f</* g */ A>()'].map(commentsIn)).toStrictEqual([
      { comments: ['/* c */'], complete: true },
      { comments: ['/* g */'], complete: true },
    ]);
  });

  it('[RC-07] ends a line comment at a line separator character', () => {
    expect(commentsIn('// a\u2028/* c */').comments).toStrictEqual(['// a', '/* c */']);
  });

  it('[RC-08] finds a comment after one hundred thousand opening braces', () => {
    expect(commentsIn(`${'{'.repeat(100_000)}/* z */`).comments).toStrictEqual(['/* z */']);
  });
});
