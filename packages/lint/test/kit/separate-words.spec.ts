import { describe, expect, it } from '@rstest/core';
import { separateWords } from '../../src/kit/separate-words.ts';

type Change = readonly [from: number, to: number, text: string];

const editsOf = (changes: readonly Change[]) =>
  changes.map(([from, to, text]) => ({ range: [from, to] as const, text }));

const textsOf = (source: string, ...changes: readonly Change[]): readonly string[] =>
  separateWords(source, editsOf(changes)).map(({ text }) => text);

describe('separateWords', () => {
  it('[WJ-01] a word written over a parenthesis after a keyword gets a space in front', () => {
    expect(textsOf('return(a)', [6, 9, 'b'])).toStrictEqual([' b']);
  });

  it('[WJ-02] no space is added after a bracket, an equals sign, a space or a line break', () => {
    for (const before of ['(', '[', '=', ' ', '\n']) {
      expect(textsOf(`x${before}(a)`, [2, 5, 'b'])).toStrictEqual(['b']);
    }
  });

  it('[WJ-03] an edit in the middle of a name is unchanged', () => {
    expect(textsOf('renamed', [2, 4, 'xy'])).toStrictEqual(['xy']);
  });

  it('[WJ-04] a text that starts with punctuation or a space is unchanged', () => {
    expect(textsOf('return(a)', [6, 9, '(b)'])).toStrictEqual(['(b)']);
    expect(textsOf('return(a)', [6, 9, ' b'])).toStrictEqual([' b']);
  });

  it('[WJ-05] a removal that would join its two neighbours leaves one space', () => {
    expect(textsOf('return(a)b', [6, 9, ''])).toStrictEqual([' ']);
  });

  it('[WJ-06] an insertion at a parenthesis after a keyword gets a space in front', () => {
    expect(textsOf('return(f)(e)', [6, 6, 'await use('])).toStrictEqual([' await use(']);
  });

  it('[WJ-07] a word written before a word gets a space behind it', () => {
    expect(textsOf('f(job)in t', [0, 6, 'job'])).toStrictEqual(['job ']);
  });

  it('[WJ-08] a word written between two words gets a space at both ends', () => {
    expect(textsOf('return(a)in b', [6, 9, 'c'])).toStrictEqual([' c ']);
  });

  it('[WJ-09] an insertion and a replacement that touch get one space, before the first', () => {
    expect(textsOf('return(a)', [6, 6, 'await '], [6, 9, 'b'])).toStrictEqual([' await ', 'b']);
  });

  it('[WJ-10] a removal followed by a touching replacement gets the space', () => {
    expect(textsOf('return(a)(b)', [6, 9, ''], [9, 12, 'c'])).toStrictEqual([' ', 'c']);
  });

  it('[WJ-11] a letter outside ASCII and one outside the basic plane are word characters', () => {
    expect(textsOf('é(a)', [1, 4, 'b'])).toStrictEqual([' b']);
    expect(textsOf('𝒳(a)', [2, 5, 'b'])).toStrictEqual([' b']);
    expect(textsOf('return(a)', [6, 9, '𝒳'])).toStrictEqual([' 𝒳']);
  });

  it('[WJ-12] a slash written after a slash gets no space', () => {
    expect(textsOf('a /(b)', [3, 6, '/c/'])).toStrictEqual(['/c/']);
  });

  it('[WJ-13] the edits come back in the given order and the input list is unchanged', () => {
    const source = 'return(a) + typeof(b)';
    const edits = editsOf([
      [18, 21, 'd'],
      [6, 9, 'c'],
    ]);
    const before = structuredClone(edits);
    expect(separateWords(source, edits)).toStrictEqual([
      { range: [18, 21], text: ' d' },
      { range: [6, 9], text: ' c' },
    ]);
    expect(edits).toStrictEqual(before);
  });
});
