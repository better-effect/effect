import { describe, expect, it } from '@rstest/core';
import {
  editingProbe,
  outcome,
  probe,
  replacing,
  replacingProbe,
  untouched,
} from './keep-comments-support.ts';

const PURE = '/* @__PURE__ */';
const MARKS: readonly string[] = [
  PURE,
  '/* #__PURE__ */',
  '/* @__INLINE__ */',
  '/* #__INLINE__ */',
  '/* @__NOINLINE__ */',
  '/* #__NOINLINE__ */',
  '// @__PURE__\n',
];
const LOOKALIKES: readonly string[] = [
  '/* PURE */',
  '/* __PURE__ */',
  '/* @__PURE */',
  '/* @__pure__ */',
];

const applied = (output: string): ReturnType<typeof untouched> => ({ output, reports: [] });

describe('keepingComments and a bundler annotation before a call', () => {
  it('[KM-79] withholds fix and suggestion when the replacement drops a marked call', () => {
    const write = replacing('next(b)');
    const rule = probe({ fix: write, offers: [write] });
    for (const mark of MARKS) {
      const code = `export const value = old(${mark} make(a), b);`;
      expect(outcome(rule, code)).toStrictEqual(untouched(code));
    }
  });

  it('[KM-80] withholds a replacement that separates a mark from its call', () => {
    const code = `old(${PURE} make(a), b);`;
    for (const write of [`next(${PURE} b, make(a))`, `next(${PURE} other(a), b)`]) {
      expect(outcome(replacingProbe(write), code)).toStrictEqual(untouched(code));
    }
  });

  it('[KM-81] withholds a replacement that holds one of two equal marks', () => {
    const code = `old(${PURE} make(a), ${PURE} make(a));`;
    const rule = replacingProbe(`next(${PURE} make(a))`);
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-82] withholds a mark before a call in parentheses', () => {
    const code = `old(${PURE} (make(a)));`;
    const rule = replacingProbe(`next(${PURE} (make(a)))`);
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-83] withholds a replacement that holds the marked call unchanged', () => {
    for (const call of ['make(a)', 'new Box(a)', 'make(a).pipe(b)']) {
      const code = `old(${PURE} ${call});`;
      const rule = replacingProbe(`next(${PURE} ${call})`);
      expect(outcome(rule, code)).toStrictEqual(untouched(code));
    }
  });

  it('[KM-84] [regression] keeps a mark before the replaced call', () => {
    const code = `export const value = ${PURE} old(a /* why */);`;
    const output = `/* why */ export const value = ${PURE} next(a);`;
    expect(outcome(replacingProbe('next(a)'), code)).toStrictEqual(applied(output));
  });

  it('[KM-85] [regression] moves an ordinary comment before a call', () => {
    const rule = replacingProbe('next(a)');
    const code = 'old(/* pure */ make(a));';
    expect(outcome(rule, code)).toStrictEqual(applied('/* pure */ next(a);'));
  });

  it('[KM-86] withholds a replacement that extends the marked call to a chain', () => {
    const code = `old(${PURE} make(a), b);`;
    const rule = replacingProbe(`next(${PURE} make(a).pipe(b))`);
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-87] withholds a replacement that puts the second of two equal marks on another call', () => {
    const code = `old(${PURE} make(a), ${PURE} make(a), b);`;
    const rule = replacingProbe(`next(${PURE} make(a), ${PURE} other(b))`);
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-88] withholds a replacement where the marked text starts a longer name', () => {
    const code = `old(${PURE} new Box, b);`;
    const rule = replacingProbe(`next(${PURE} new Boxed(b))`);
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-89] withholds a replacement that holds the marked text in a string', () => {
    const code = `old(${PURE} make(a), b);`;
    const rule = replacingProbe(`next('${PURE} make(a)', ${PURE} b)`);
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-90] [regression] moves a comment that only looks like a mark', () => {
    const rule = replacingProbe('next(a)');
    for (const comment of LOOKALIKES) {
      const moved = applied(`${comment} next(a);`);
      expect(outcome(rule, `old(${comment} make(a));`)).toStrictEqual(moved);
    }
  });

  it('[KM-91] withholds a mark in a file with Windows line breaks', () => {
    const code = ['old(', '  // @__PURE__', '  make(a),', '  b,', ');', ''].join('\r\n');
    expect(outcome(replacingProbe('next(b)'), code)).toStrictEqual(untouched(code));
  });

  it('[KM-92] withholds a comment that names a mark in a sentence', () => {
    const code = 'old(/* see @__PURE__ in the guide */ make(a));';
    expect(outcome(replacingProbe('next(a)'), code)).toStrictEqual(untouched(code));
  });

  it('[KM-93] [regression] applies an edit that leaves the mark and its call outside its range', () => {
    const rule = editingProbe({ target: 'old', write: 'next' });
    const output = `next(${PURE} make(a));`;
    expect(outcome(rule, `old(${PURE} make(a));`)).toStrictEqual(applied(output));
  });

  it('[KM-94] withholds the whole fix when one of its edits holds a mark', () => {
    const code = `old(${PURE} make(a));`;
    const held = { target: `${PURE} make(a)`, write: 'make(a)' };
    const rule = editingProbe({ target: 'old', write: 'next' }, held);
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-95] withholds a mark that stands before no code', () => {
    const code = `old(a, b ${PURE});`;
    expect(outcome(replacingProbe('next(a, b)'), code)).toStrictEqual(untouched(code));
  });
});
