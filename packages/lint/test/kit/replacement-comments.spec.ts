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
    '/* one */ a++ / b /* two */',
    '/* one */ "open /* two */',
    '/* one */ /* open',
    '/* one */ `open ${a} /* two */',
  ]) {
    it(`[RC-04] [regression] stops where it cannot read on and keeps what it proved: ${text}`, () => {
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

  it('[SLM-01] reads on past a division or a regular expression', () => {
    const texts = [
      'a / b /* c */',
      'f(x)[0] / 2 /* c */',
      '`${a / b}` / 2 /* c */',
      'f(/[/* no */]/u) /* c */',
      'x = /[`*/"]/ /* c */',
      'a ? /x/ : b /* c */',
      'if_(a) / b /* c */',
      '; if (a) /x/.test(b) /* c */',
      'a.return / b /* c */',
      '() => { return /x/; /* c */ }',
    ];
    expect(texts.map(commentsIn)).toStrictEqual(
      texts.map(() => ({ comments: ['/* c */'], complete: true })),
    );
  });

  it('[SLM-02] [regression] stops at a slash whose meaning is open', () => {
    const texts = [
      '/ b /* c */',
      '(a) / b /* c */',
      'return / b /* c */',
      'a++ / b /* c */',
      '} / b /* c */',
      'x! / b /* c */',
      'await /x/ /* c */',
      'a\n/b/ /* c */',
      'f<A> / b /* c */',
    ];
    expect(texts.map(commentsIn)).toStrictEqual(
      texts.map(() => ({ comments: [], complete: false })),
    );
  });

  it('[SLM-03] [regression] never reads an unclosed block comment as a division or a regular expression', () => {
    expect(['a /* open', 'x = /* open /b'].map(commentsIn)).toStrictEqual([
      { comments: [], complete: false },
      { comments: [], complete: false },
    ]);
  });

  it('[SLM-04] [regression] stops at the slash after the head of a leading if', () => {
    expect(['if (a) / b /* c */', 'if (a) /x/ /* c */'].map(commentsIn)).toStrictEqual([
      { comments: [], complete: false },
      { comments: [], complete: false },
    ]);
  });
});
