import { describe, expect, it } from '@rstest/core';
import { readInputBox, squashed } from '@better-effect/zf-harness-contract';
import { probeHost } from '@better-effect/zf-harness-contract/testkit';
import { claudeHarness } from '../src/claude.ts';
import { CLAUDE_INPUT_BOX } from '../src/input-box.ts';

const NBSP = ' ';
const TOP = `${'─'.repeat(60)} hd-worker-16 ─`;
const RULE = '─'.repeat(72);
const FOOTER = '  ⏵⏵ accept edits on (shift+tab to cycle)                         223407 tokens';
const LINE =
  'Work order octo/mac/w-16@20261224T013625Z, round 2: the inputs that you asked for are ready. Read the file /work/runs/octo/w-16/work-order-2.md and go on.';

function screen(
  box: readonly string[],
  footer = FOOTER,
  above = '✻ Churned for 4m 21s · done 2:45 AM',
): string {
  return ['⏺ The plan is not handed off yet.', '', above, '', TOP, ...box, RULE, footer, ''].join(
    '\n',
  );
}

describe('claude input box: unit tests generated from this BDD description: Given the screens that Claude Code showed in the live runs of 2026-12-24, with private text replaced, When the director reads the input box with the Claude shape, Then the idle screen with a typed follow-up gives the follow-up text across its wrapped lines (CIB-01), the idle screen with an empty box gives an empty text (CIB-02), the prompt suggestion and the start placeholder are a text in the box that is not the line of the director (CIB-03), the working screen, the screen after one ctrl+c and a permission dialog are other screens (CIB-04), and the plugin carries the shape (CIB-05)', () => {
  it('[CIB-01] the idle screen with a typed, wrapped follow-up gives the whole line (valid)', () => {
    const cut = LINE.indexOf(' ', 100);
    const typed = screen([`❯${NBSP}${LINE.slice(0, cut)}`, `  ${LINE.slice(cut + 1)}`]);
    const read = readInputBox(typed, CLAUDE_INPUT_BOX);
    expect(read.kind).toBe('box');
    expect(read.kind === 'box' && squashed(read.text)).toBe(squashed(LINE));
  });

  it('[CIB-02] the idle screen with an empty box gives an empty text (valid)', () => {
    expect(readInputBox(screen([`❯${NBSP}`]), CLAUDE_INPUT_BOX)).toStrictEqual({
      kind: 'box',
      text: '',
    });
    expect(
      readInputBox(screen(['❯ '], FOOTER, '✻ Baked for 4m 12s · done 2:54 AM'), CLAUDE_INPUT_BOX),
    ).toStrictEqual({ kind: 'box', text: '' });
  });

  it('[CIB-03] the prompt suggestion of Claude Code and the start placeholder read as a text that is not the line of the director (invalid)', () => {
    const suggestion = readInputBox(
      screen([`❯${NBSP}the test reports are in inputs, continue the work order`]),
      CLAUDE_INPUT_BOX,
    );
    expect(suggestion).toStrictEqual({
      kind: 'box',
      text: 'the test reports are in inputs, continue the work order',
    });
    expect(suggestion.kind === 'box' && squashed(suggestion.text) === squashed(LINE)).toBe(false);
    const start = [
      ' ▐▛███▛█   Claude Code v2.1.357',
      '',
      TOP,
      '❯ Try "fix lint errors"',
      RULE,
      '  ? for shortcuts',
    ].join('\n');
    expect(readInputBox(start, CLAUDE_INPUT_BOX)).toStrictEqual({
      kind: 'box',
      text: 'Try "fix lint errors"',
    });
  });

  it('[CIB-04] the working screen, the screen after one ctrl+c and a permission dialog are other screens, so no key goes there (invalid, exceptional)', () => {
    const working = screen(
      [`❯${NBSP}`],
      '  ⏵⏵ accept edits on (shift+tab to cycle) · esc to interrupt             204901 tokens',
      '✶ Reticulating… (4m 12s · ↓ 35.7k tokens · thinking)',
    );
    expect(readInputBox(working, CLAUDE_INPUT_BOX)).toStrictEqual({ kind: 'other', why: 'busy' });
    const exiting = screen(
      [`❯${NBSP}`],
      '  ctrl+c again to exit                         292776 tokens',
    );
    expect(readInputBox(exiting, CLAUDE_INPUT_BOX)).toStrictEqual({ kind: 'other', why: 'busy' });
    const permission = [
      RULE,
      ' Bash command',
      '   rm -rf build',
      ' Do you want to proceed?',
      ' ❯ 1. Yes',
      '   2. No, and tell Claude what to do differently (esc)',
      '',
      ' Esc to cancel · Tab to amend',
    ].join('\n');
    expect(readInputBox(permission, CLAUDE_INPUT_BOX).kind).toBe('other');
    expect(readInputBox('', CLAUDE_INPUT_BOX).kind).toBe('other');
  });

  it('[CIB-05] the Claude plugin carries the shape (valid)', () => {
    expect(claudeHarness(probeHost()).session.inputBox).toBe(CLAUDE_INPUT_BOX);
  });
});
