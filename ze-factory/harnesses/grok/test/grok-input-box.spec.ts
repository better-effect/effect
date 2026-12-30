import { describe, expect, it } from '@rstest/core';
import { readInputBox, squashed } from '@better-effect/zf-harness-contract';
import { probeHost } from '@better-effect/zf-harness-contract/testkit';
import { grokHarness } from '../src/grok.ts';
import { GROK_INPUT_BOX } from '../src/input-box.ts';

const WIDTH = 110;
const TOP = `  ╭${'─'.repeat(WIDTH)}╮`;
const BOTTOM = `  ╰${'─'.repeat(WIDTH - 20)} Grok 4.7 (xhigh) ─╯`;
const IDLE_FOOTER = '  Shift+Tab:mode  │  Ctrl+.:shortcuts';
const BUSY_FOOTER = '  Shift+Tab:mode  │  Ctrl+c:cancel  │  Ctrl+.:shortcuts';
const LINE =
  'Work order octo/mac/w-4@20261224T003610Z, nudge 1: you ended the turn and the result file is missing. Write the result file as the work order says, then end the turn.';

function row(text: string): string {
  return `  │ ${text.padEnd(WIDTH - 1)}│`;
}

function screen(
  rows: readonly string[],
  footer = IDLE_FOOTER,
  above = '     Worked for 8m28s',
): string {
  return [above, '', '', TOP, ...rows, BOTTOM, '', footer, ''].join('\n');
}

describe('grok input box: unit tests generated from this BDD description: Given the screens that Grok showed in the live runs of 2026-12-24, with private text replaced, When the director reads the input box with the Grok shape, Then the idle screen with a typed nudge gives the nudge text across its rows (GIB-01), the idle screen with an empty box gives an empty text (GIB-02), the working screen is other (GIB-03), and the plugin carries the shape (GIB-04)', () => {
  it('[GIB-01] the idle screen with a typed nudge over two rows gives the whole line (valid)', () => {
    const cut = LINE.indexOf(' ', 90);
    const typed = screen([row(`❯ ${LINE.slice(0, cut)}`), row(`  ${LINE.slice(cut + 1)}`)]);
    const read = readInputBox(typed, GROK_INPUT_BOX);
    expect(read.kind).toBe('box');
    expect(read.kind === 'box' && squashed(read.text)).toBe(squashed(LINE));
  });

  it('[GIB-02] the idle screen with an empty box gives an empty text (valid)', () => {
    expect(readInputBox(screen([row('❯')]), GROK_INPUT_BOX)).toStrictEqual({
      kind: 'box',
      text: '',
    });
  });

  it('[GIB-03] the working screen with its spinner and its cancel key is other, so no key goes there (invalid, exceptional)', () => {
    const working = screen(
      [row('❯')],
      BUSY_FOOTER,
      '   ⠸ Thinking… 3.4s                                                   14s ⇣18.6k [stop]',
    );
    expect(readInputBox(working, GROK_INPUT_BOX)).toStrictEqual({ kind: 'other', why: 'busy' });
    expect(readInputBox(screen([row('❯ 1. Yes'), row('  2. No')]), GROK_INPUT_BOX)).toStrictEqual({
      kind: 'other',
      why: 'selector',
    });
  });

  it('[GIB-04] the Grok plugin carries the shape (valid)', () => {
    expect(grokHarness(probeHost()).session.inputBox).toBe(GROK_INPUT_BOX);
  });
});
