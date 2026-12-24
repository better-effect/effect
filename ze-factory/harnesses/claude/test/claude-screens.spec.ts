import { describe, expect, it } from '@rstest/core';
import { probeHost } from '@better-effect/zf-harness-contract/testkit';
import { claudeHarness } from '../src/claude.ts';

const SCREENS = claudeHarness(probeHost()).session.dialogs;
const TRUST = 'Welcome\nDo you trust the files in this folder?\n  1. Yes\n  2. No\n';
const BYPASS = 'WARNING: Bypass Permissions mode\n  1. No, exit\n  2. Yes, I accept\n';

function matching(screen: string, phase: 'start' | 'run'): string | undefined {
  return SCREENS.find(
    (each) =>
      (each.when === phase || each.when === 'any') &&
      each.patterns.every((pattern) => new RegExp(pattern.source, pattern.flags).test(screen)),
  )?.name;
}

describe('claude start screens: unit tests generated from this BDD description: Given the start screens that Claude Code shows once on a machine, When a screen is matched, Then the trust screen and the bypass screen are known at the start, each names a step that a person does once, none holds a key, a start screen is not matched during a run, and an empty screen matches nothing (CSS-01 to CSS-05)', () => {
  it('[CSS-01] the trust screen matches trust-folder, has a step and no keys (valid)', () => {
    expect(matching(TRUST, 'start')).toBe('trust-folder');
    const screen = SCREENS.find((each) => each.name === 'trust-folder');
    expect(Object.keys(screen ?? {}).toSorted()).toStrictEqual([
      'name',
      'patterns',
      'step',
      'when',
    ]);
    expect(screen?.step).toBe(
      'Claude Code asks to trust this folder. Do the one-time trust step in ai-sdlc/humans-readme/prerequisites.md.',
    );
  });

  it('[CSS-02] the bypass screen needs both texts (valid)', () => {
    expect(matching(BYPASS, 'start')).toBe('bypass-warning');
    expect(matching('WARNING: Bypass Permissions mode\n', 'start')).toBeUndefined();
    expect(SCREENS.find((each) => each.name === 'bypass-warning')?.step).toBe(
      'Claude Code asks to accept the bypass mode. Do the one-time bypass step in ai-sdlc/humans-readme/prerequisites.md.',
    );
  });

  it('[CSS-09] the one-time notice about autocompact is a known start screen that names its step, and its title alone is not the screen (valid, invalid)', () => {
    const notice =
      '  Autocompact now defaults to 400k tokens\n  ❯ Apply (all models)\n    Keep 1M\n  enter to confirm · esc to close\n';
    expect(matching(notice, 'start')).toBe('autocompact-notice');
    expect(matching('● Autocompact now defaults to 400k tokens\n❯ \n', 'start')).toBeUndefined();
    expect(matching(notice, 'run')).toBeUndefined();
    expect(SCREENS.find((each) => each.name === 'autocompact-notice')?.step).toBe(
      'Claude Code shows its one-time notice about autocompact. Do the one-time notice step in ai-sdlc/humans-readme/prerequisites.md.',
    );
  });

  it('[CSS-03] a start screen is not matched during a run (invalid)', () => {
    expect(matching(TRUST, 'run')).toBeUndefined();
    expect(SCREENS.filter((each) => each.when !== 'start')).toStrictEqual([]);
  });

  it('[CSS-04] an empty screen matches nothing (exceptional)', () => {
    expect(matching('', 'start')).toBeUndefined();
  });

  it('[CSS-05] every screen of the plugin names a step that points to prerequisites.md (valid)', () => {
    expect(SCREENS.length).toBeGreaterThan(0);
    for (const screen of SCREENS) {
      expect(screen.step).toContain('ai-sdlc/humans-readme/prerequisites.md');
    }
  });

  it('[CSS-06] the place key files are the two project settings files of the root, and the kind reads an API key as key (valid, invalid)', () => {
    const claude = claudeHarness(probeHost());
    expect(claude.auth.placeKeyFiles('/r')).toStrictEqual([
      '/r/.claude/settings.json',
      '/r/.claude/settings.local.json',
    ]);
    expect(claude.auth.placeKeyKind('{"hooks":{}}')).toBe('clean');
    expect(claude.auth.placeKeyKind('{"env":{"ANTHROPIC_API_KEY":"x"}}')).toBe('key');
    expect(claude.auth.placeKeyKind('{"apiKeyHelper":"/bin/key"}')).toBe('key');
    expect(claude.auth.placeKeyKind('not json')).toBe('unreadable');
  });

  it('[CSS-07] the Chrome prompt is declared as a deny prompt with the exact texts of the screen and enter as the confirm key for a marker that is on Deny (valid)', () => {
    const prompts = claudeHarness(probeHost()).session.denyPrompts;
    expect(prompts.map((each) => each.name)).toStrictEqual(['claude-in-chrome']);
    const [chrome] = prompts;
    expect(chrome?.patterns.map((each) => each.source)).toStrictEqual([
      'Claude in Chrome wants to use the browser',
    ]);
    expect(chrome?.allow.test('Allow')).toBe(true);
    expect(chrome?.deny.test('Deny')).toBe(true);
    expect(chrome?.footer.test('enter to confirm · esc to cancel')).toBe(true);
    expect(chrome?.after).toStrictEqual(['enter']);
  });

  it('[CSS-08] no start screen is a deny prompt, and a deny prompt names no allow text as its deny text (invalid)', () => {
    const prompts = claudeHarness(probeHost()).session.denyPrompts;
    const names = SCREENS.map((each) => each.name);
    for (const prompt of prompts) {
      expect(names).not.toContain(prompt.name);
      expect(prompt.deny.test('Allow')).toBe(false);
      expect(prompt.allow.test('Deny')).toBe(false);
      expect(prompt.deny.test('Yes, I accept')).toBe(false);
      expect(prompt.footer.test('Enter to confirm · Esc to cancel')).toBe(false);
    }
  });
});
