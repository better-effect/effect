import { describe, expect, it } from '@rstest/core';
import { inputBoxPart, readInputBox, squashed } from '../src/index.ts';
import type { InputBoxShape } from '../src/index.ts';
import { fakeHarness } from '../src/testkit/fake.ts';

const RULED: InputBoxShape = {
  open: /^─{3,}$/u,
  first: /^>(?:\s(.*))?$/u,
  more: /^\s{2}(.*)$/u,
  close: /^─{3,}$/u,
  footerMax: 2,
  busy: [/esc to interrupt/u],
};
const OPEN: InputBoxShape = {
  first: /^›(?:\s(.*))?$/u,
  more: /^\s{2}(\S.*)$/u,
  close: /^$/u,
  footerMax: 2,
  busy: [],
};
const RULE = '─'.repeat(20);

function ruled(box: readonly string[], footer = '  ? for shortcuts', above = 'done'): string {
  return [above, '', RULE, ...box, RULE, footer, ''].join('\n');
}

describe('input box: unit tests generated from this BDD description: Given the plain text of a harness screen and the shape of the input box of that harness, When the director reads the box, Then a box between its open and close lines with a short footer gives its text with the wrapped lines joined (HIB-01), an empty box gives an empty text (HIB-02), a box with no open line, a long footer or a broken line is no box (HIB-03), a busy sign or a numbered choice near the box makes the screen other (HIB-04), a shape with no open line reads the last block above a blank line (HIB-05), the squashed text ignores the line breaks and spaces of a wrapped box (HIB-06), a plugin seed and the fake harness carry the shape (HIB-07), and the part of a session gets the shape only when there is one (HIB-08)', () => {
  it('[HIB-01] a box with a wrapped text gives the text with its lines joined (valid)', () => {
    const screen = ruled([
      '> Work order octo/w-1@1, round 2: the inputs are',
      '  ready. Read the file',
    ]);
    expect(readInputBox(screen, RULED)).toStrictEqual({
      kind: 'box',
      text: 'Work order octo/w-1@1, round 2: the inputs are ready. Read the file',
    });
  });

  it('[HIB-02] an empty box and a box with only the prompt sign give an empty text (valid)', () => {
    expect(readInputBox(ruled(['>']), RULED)).toStrictEqual({ kind: 'box', text: '' });
    expect(readInputBox(ruled(['>   ']), RULED)).toStrictEqual({ kind: 'box', text: '' });
  });

  it('[HIB-03] a box with no open line, a footer that is too long or a line that is not part of a box is no box (invalid)', () => {
    const noOpen = ['done', '>', RULE, '  ? for shortcuts'].join('\n');
    expect(readInputBox(noOpen, RULED)).toStrictEqual({ kind: 'other', why: 'no-input-box' });
    expect(readInputBox(ruled(['>'], 'a\nb\nc'), RULED)).toStrictEqual({
      kind: 'other',
      why: 'no-input-box',
    });
    expect(readInputBox(ruled(['> text', 'broken']), RULED)).toStrictEqual({
      kind: 'other',
      why: 'no-input-box',
    });
    expect(readInputBox('', RULED)).toStrictEqual({ kind: 'other', why: 'no-input-box' });
  });

  it('[HIB-04] a busy sign in the footer or above the box and a numbered choice make the screen other, so no key may go there (invalid, exceptional)', () => {
    expect(readInputBox(ruled(['> text'], '  esc to interrupt'), RULED)).toStrictEqual({
      kind: 'other',
      why: 'busy',
    });
    expect(readInputBox(ruled(['>'], '  ok', 'Working (esc to interrupt)'), RULED)).toStrictEqual({
      kind: 'other',
      why: 'busy',
    });
    expect(readInputBox(ruled(['> 1. Yes', '  2. No']), RULED)).toStrictEqual({
      kind: 'other',
      why: 'selector',
    });
  });

  it('[HIB-05] a shape with no open line reads the last block above the blank line before the footer (valid)', () => {
    const screen = [
      '› old prompt',
      '',
      '• output',
      '',
      '› Ask me',
      '',
      '  model · folder',
      '  ? for shortcuts',
    ].join('\n');
    expect(readInputBox(screen, OPEN)).toStrictEqual({ kind: 'box', text: 'Ask me' });
    const tail = ['› old prompt', '', '• output', '', 'a', 'b', 'c'].join('\n');
    expect(readInputBox(tail, OPEN)).toStrictEqual({ kind: 'other', why: 'no-input-box' });
  });

  it('[HIB-06] the squashed text drops the spaces and breaks of a wrapped line, so a wrap is no difference (valid)', () => {
    expect(squashed('Work order a,\n  round 2: go')).toBe(squashed('Work order a, round 2: go'));
    expect(squashed('a b')).not.toBe(squashed('a c'));
  });

  it('[HIB-07] the fake harness carries a given shape and has none by default (valid)', () => {
    expect(fakeHarness('claude', { inputBox: RULED }).session.inputBox).toBe(RULED);
    expect(fakeHarness('claude').session.inputBox).toBeUndefined();
  });

  it('[HIB-08] the session part holds the given shape, and no shape gives no key at all (valid, invalid)', () => {
    expect(inputBoxPart(RULED)).toStrictEqual({ inputBox: RULED });
    expect(Object.keys(inputBoxPart(undefined))).toStrictEqual([]);
  });
});
