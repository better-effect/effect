import { describe, expect, it } from '@rstest/core';
import { claudeHarness } from '@better-effect/zf-harness-claude';
import { probeHost } from '@better-effect/zf-harness-contract/testkit';
import { denialFor } from '@better-effect/zf-sessions';

const PROMPTS = claudeHarness(probeHost()).session.denyPrompts;
const REAL = [
  '⏺ Claude in Chrome[browser_batch]',
  '',
  '─'.repeat(100),
  ' Claude in Chrome wants to use the browser                                                             ctrl+x r to report unwanted prompt',
  '',
  ' ❯ 1. Allow',
  '   2. Deny',
  '',
  ' enter to confirm · esc to cancel',
].join('\n');
const TRUST = [
  'Do you trust the files in this folder?',
  ' ❯ 1. Yes, proceed',
  '   2. No, exit',
  ' Enter to confirm · Esc to cancel',
].join('\n');

describe('claude deny screen: unit tests generated from this BDD description: Given the screen of the Chrome prompt as Claude Code 2.1 showed it in a run and the deny prompts of the Claude Code plugin, When the screen is matched, Then the keys are only 2 while the marker is on Allow, enter only when the marker is on Deny, and the trust screen gives nothing (CDS-01 to CDS-04)', () => {
  it('[CDS-01] the real Chrome prompt, with the marker on Allow, gives only the key 2 (valid)', () => {
    const found = denialFor(REAL, PROMPTS);
    expect(found?.keys).toStrictEqual(['2']);
    expect(found?.prompt.name).toBe('claude-in-chrome');
  });

  it('[CDS-02] the trust screen gives no keys (invalid)', () => {
    expect(denialFor(TRUST, PROMPTS)).toBeUndefined();
  });

  it('[CDS-03] the prompt with the Allow line first in a list of three gives the number of Deny (exceptional)', () => {
    const three = REAL.replace('   2. Deny', '   2. Allow for this session\n   3. Deny');
    expect(denialFor(three, PROMPTS)?.keys).toStrictEqual(['3']);
  });

  it('[CDS-04] the same prompt with the marker on Deny gives only enter (valid)', () => {
    const marked = REAL.replace(' ❯ 1. Allow', '   1. Allow').replace('   2. Deny', ' ❯ 2. Deny');
    const found = denialFor(marked, PROMPTS);
    expect(found?.keys).toStrictEqual(['enter']);
    expect(found?.step).toBe('confirm');
  });
});
