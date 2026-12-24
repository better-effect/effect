import { describe, expect, it } from '@rstest/core';
import { readInputBox, squashed } from '@better-effect/zf-harness-contract';
import { probeHost } from '@better-effect/zf-harness-contract/testkit';
import { codexHarness } from '../src/codex.ts';
import { CODEX_INPUT_BOX } from '../src/input-box.ts';

const FOOTER = [
  '  GPT-6-Luna high fast · ~/work/runs/octo/w-1 ·',
  '  Read work order',
  '  ← for agents · ? for shortcuts',
];
const LINE =
  'Work order octo/mac/w-1@20261224T013625Z, round 2: the inputs that you asked for are ready. Read the file /work/runs/octo/w-1/work-order-2.md and go on.';
const HISTORY = [
  '› You are worker octo/mac/w-1, model gpt-6-luna. Work order octo/mac/w-1@20261224T013625Z:',
  '  read the file /work/runs/octo/w-1/work-order.md and do exactly what it says.',
  '',
  '',
  '▸ Worked for 4m 42s • 02:44',
  '',
  '• Implemented the GREEN changes in the planned files and wrote the handoff result to result.json.',
  '',
];

function screen(box: readonly string[], above: readonly string[] = []): string {
  return [...HISTORY, ...above, '', '', ...box, '', ...FOOTER, ''].join('\n');
}

describe('codex input box: unit tests generated from this BDD description: Given the screens that Codex showed in the live runs of 2026-12-24, with private text replaced, When the director reads the input box with the Codex shape, Then the idle screen with a typed follow-up gives the follow-up text across its wrapped lines (XIB-01), the idle screen shows its placeholder as a text that is not the line of the director (XIB-02), an earlier prompt in the history is never read as the box (XIB-03), the working screen is other (XIB-04), and the plugin carries the shape (XIB-05)', () => {
  it('[XIB-01] the idle screen with a typed follow-up that wraps in the middle of a word gives the whole line (valid)', () => {
    const cut = LINE.indexOf('w-1@');
    const typed = screen([`› ${LINE.slice(0, cut + 2)}`, `  ${LINE.slice(cut + 2)}`]);
    const read = readInputBox(typed, CODEX_INPUT_BOX);
    expect(read.kind).toBe('box');
    expect(read.kind === 'box' && squashed(read.text)).toBe(squashed(LINE));
  });

  it('[XIB-02] the idle screen with the placeholder reads the placeholder, which is not the line of the director (invalid)', () => {
    expect(readInputBox(screen(['› Ask Codex to do anything']), CODEX_INPUT_BOX)).toStrictEqual({
      kind: 'box',
      text: 'Ask Codex to do anything',
    });
  });

  it('[XIB-03] an earlier prompt in the history with no footer below it is never read as the box (invalid)', () => {
    const history = [
      ...HISTORY.slice(0, 2),
      '',
      '▸ Worked for 4m 42s • 02:44',
      'more output',
      'and more',
      'still more',
      'last',
    ].join('\n');
    expect(readInputBox(history, CODEX_INPUT_BOX).kind).toBe('other');
  });

  it('[XIB-04] the working screen is other, so no key goes there (exceptional)', () => {
    const working = screen(['› Ask Codex to do anything'], ['• Working (12s • esc to interrupt)']);
    expect(readInputBox(working, CODEX_INPUT_BOX)).toStrictEqual({ kind: 'other', why: 'busy' });
  });

  it('[XIB-05] the Codex plugin carries the shape (valid)', () => {
    expect(codexHarness(probeHost()).session.inputBox).toBe(CODEX_INPUT_BOX);
  });
});
