import { describe, expect, it } from '@rstest/core';
import type { DenyPrompt } from '@better-effect/zf-harness-contract';
import { denialFor, FOOTER_WINDOW } from '../src/deny-prompts.ts';

const CHROME: DenyPrompt = Object.freeze({
  name: 'claude-in-chrome',
  patterns: Object.freeze([/Claude in Chrome wants to use the browser/u]),
  allow: Object.freeze(/^Allow$/u),
  deny: Object.freeze(/^Deny$/u),
  footer: Object.freeze(/^enter to confirm · esc to cancel$/u),
  after: Object.freeze(['enter']),
});
const TITLE =
  ' Claude in Chrome wants to use the browser        ctrl+x r to report unwanted prompt';
const FOOTER = ' enter to confirm · esc to cancel';
const PROMPTS = [CHROME];

function screenOf(...lines: readonly string[]): string {
  return lines.join('\n');
}

describe('deny prompts: unit tests generated from this BDD description: Given the screen of a running session and the deny prompts that its harness declares, When the screen is matched, Then only the option list at the very bottom, with its title line, an exactly one allow line, an exactly one deny line, one marked option and the confirm footer, gives the keys, and the key is the number that the screen shows before the deny option, with no enter while the marker is not on the deny option, and only the keys of the plugin when the marker is on the deny option (DNP-01 to DNP-14)', () => {
  it('[DNP-01] the Chrome prompt with the marker on Allow gives only the number before Deny, and the title as the first line (valid)', () => {
    const found = denialFor(
      screenOf('output', TITLE, '', ' ❯ 1. Allow', '   2. Deny', '', FOOTER),
      PROMPTS,
    );
    expect(found?.keys).toStrictEqual(['2']);
    expect(found?.step).toBe('select');
    expect(found?.what).toBe(
      'Claude in Chrome wants to use the browser ctrl+x r to report unwanted prompt',
    );
    expect(found?.prompt.name).toBe('claude-in-chrome');
  });

  it('[DNP-02] a changed order, changed numbers and the marker on another option are read from the screen (valid)', () => {
    expect(
      denialFor(screenOf(TITLE, '   1. Deny', ' ❯ 2. Allow', FOOTER), PROMPTS)?.keys,
    ).toStrictEqual(['1']);
    expect(
      denialFor(screenOf(TITLE, ' › 4. Allow', '   7. Deny', FOOTER), PROMPTS)?.keys,
    ).toStrictEqual(['7']);
  });

  it('[DNP-13] the marker on the Deny option gives only the keys of the plugin, which is enter, and never the number (valid)', () => {
    const found = denialFor(screenOf(TITLE, '   1. Allow', ' ❯ 2. Deny', FOOTER), PROMPTS);
    expect(found?.keys).toStrictEqual(['enter']);
    expect(found?.step).toBe('confirm');
    const swapped = denialFor(screenOf(TITLE, ' ❯ 1. Deny', '   2. Allow', FOOTER), PROMPTS);
    expect(swapped?.keys).toStrictEqual(['enter']);
  });

  it('[DNP-14] enter is in no result whose marker is not on Deny, for any order of the options (invalid)', () => {
    const screens = [
      screenOf(TITLE, ' ❯ 1. Allow', '   2. Deny', FOOTER),
      screenOf(TITLE, '   1. Deny', ' ❯ 2. Allow', FOOTER),
      screenOf(TITLE, ' ❯ 1. Allow', '   2. Allow always', '   3. Deny', FOOTER),
      screenOf(TITLE, '   1. Allow', ' ❯ 2. Allow always', '   3. Deny', FOOTER),
    ];
    for (const screen of screens) {
      const found = denialFor(screen, PROMPTS);
      expect(found?.step).toBe('select');
      expect(found?.keys).toHaveLength(1);
      expect(found?.keys).not.toContain('enter');
    }
  });

  it('[DNP-03] a footer a few lines above the bottom is still read, a footer higher up is not (valid, invalid)', () => {
    const below = Array.from({ length: FOOTER_WINDOW - 1 }, (_, at) => `below ${String(at)}`);
    expect(
      denialFor(screenOf(TITLE, ' ❯ 1. Allow', '   2. Deny', FOOTER, ...below), PROMPTS),
    ).toBeDefined();
    expect(
      denialFor(screenOf(TITLE, ' ❯ 1. Allow', '   2. Deny', FOOTER, ...below, 'more'), PROMPTS),
    ).toBeUndefined();
  });

  it('[DNP-04] a screen with no footer, an empty screen and a harness with no prompt give nothing (invalid, exceptional)', () => {
    expect(denialFor(screenOf(TITLE, ' ❯ 1. Allow', '   2. Deny'), PROMPTS)).toBeUndefined();
    expect(denialFor('', PROMPTS)).toBeUndefined();
    expect(denialFor(screenOf(TITLE, ' ❯ 1. Allow', '   2. Deny', FOOTER), [])).toBeUndefined();
  });

  it('[DNP-05] a block with no marked option, or with two marked options, gives nothing (invalid)', () => {
    expect(
      denialFor(screenOf(TITLE, '   1. Allow', '   2. Deny', FOOTER), PROMPTS),
    ).toBeUndefined();
    expect(
      denialFor(screenOf(TITLE, ' ❯ 1. Allow', ' ❯ 2. Deny', FOOTER), PROMPTS),
    ).toBeUndefined();
  });

  it('[DNP-06] a deny option that is missing or found twice, or an allow option that is found twice, gives nothing (exceptional)', () => {
    expect(
      denialFor(screenOf(TITLE, ' ❯ 1. Allow', '   2. Allow', FOOTER), PROMPTS),
    ).toBeUndefined();
    expect(
      denialFor(screenOf(TITLE, ' ❯ 1. Allow', '   2. Deny', '   3. Deny', FOOTER), PROMPTS),
    ).toBeUndefined();
    expect(denialFor(screenOf(TITLE, ' ❯ 1. Deny', '   2. Deny', FOOTER), PROMPTS)).toBeUndefined();
  });

  it('[DNP-07] the option text must match the whole line, so a longer Allow or Deny text is another option (invalid)', () => {
    expect(
      denialFor(screenOf(TITLE, ' ❯ 1. Allow', '   2. Deny and tell Claude why', FOOTER), PROMPTS),
    ).toBeUndefined();
  });

  it('[DNP-08] the title text must be in the lines of the prompt itself, not higher up (invalid)', () => {
    expect(
      denialFor(screenOf(TITLE, 'other text', ' ❯ 1. Allow', '   2. Deny', FOOTER), PROMPTS),
    ).toBeUndefined();
  });

  it('[DNP-09] an option list with one option, or a line between the options, gives nothing (invalid)', () => {
    expect(denialFor(screenOf(TITLE, ' ❯ 1. Deny', FOOTER), PROMPTS)).toBeUndefined();
    expect(
      denialFor(screenOf(TITLE, ' ❯ 1. Allow', 'note', '   2. Deny', FOOTER), PROMPTS),
    ).toBeUndefined();
  });

  it('[DNP-10] a deny number with two digits or a zero gives nothing, because one key stands for one number (exceptional)', () => {
    expect(
      denialFor(screenOf(TITLE, ' ❯ 1. Allow', '  10. Deny', FOOTER), PROMPTS),
    ).toBeUndefined();
    expect(
      denialFor(screenOf(TITLE, ' ❯ 1. Allow', '   0. Deny', FOOTER), PROMPTS),
    ).toBeUndefined();
  });

  it('[DNP-11] a start screen of the same chrome gives nothing, whatever its options (invalid)', () => {
    const trust = screenOf(
      'Do you trust the files in this folder?',
      ' ❯ 1. Yes, proceed',
      '   2. No, exit',
      'Enter to confirm · Esc to cancel',
    );
    expect(denialFor(trust, PROMPTS)).toBeUndefined();
    const bypass = screenOf(
      'WARNING: Bypass Permissions mode',
      ' ❯ 1. No, exit',
      '   2. Yes, I accept',
    );
    expect(denialFor(bypass, PROMPTS)).toBeUndefined();
  });

  it('[DNP-12] windows line ends are read, and a long title is cut to 200 characters (valid, exceptional)', () => {
    const long = ` Claude in Chrome wants to use the browser ${'x'.repeat(300)}`;
    const found = denialFor(
      screenOf(long, ' ❯ 1. Allow', '   2. Deny', FOOTER).replaceAll('\n', '\r\n'),
      PROMPTS,
    );
    expect(found?.keys).toStrictEqual(['2']);
    expect(found?.what).toHaveLength(200);
  });
});
