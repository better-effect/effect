import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '@better-effect/zf-harness-contract/internal/testkit/cases.ts';
import type { KitFixtures } from '@better-effect/zf-harness-contract/internal/testkit/cases.ts';
import { claudeHarness } from '../src/claude.ts';

const CLAUDE_STATUS = JSON.stringify({
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
});

const FIXTURES: KitFixtures = {
  version: {
    outputs: { 'claude --version': { stdout: '2.1.352 (Claude Code)\n' } },
    expected: '2.1.352',
  },
  logins: [
    {
      outputs: { 'claude auth status --json': { code: 1, stdout: CLAUDE_STATUS } },
      expected: 'subscription',
    },
    {
      outputs: { 'claude auth status --json': { stdout: JSON.stringify({ loggedIn: false }) } },
      expected: 'none',
    },
  ],
  otel: { seed: { '/home/kit/.claude/settings.json': '{\n  "theme": "dark"\n}\n' } },
};

const CASES = harnessContractCases(claudeHarness, FIXTURES);

describe('claude contract: unit tests generated from this BDD description: Given the contract kit and the Claude Code plugin, When each kit case runs against the plugin with the words of its command outputs, Then the plugin gets the sixteen cases and each case passes (HC-claude-01..16)', () => {
  it('[HC-claude-ids] the plugin gets the sixteen cases, numbered 01 to 16 (valid)', () => {
    expect(CASES.map((each) => each.id)).toStrictEqual([
      'HC-claude-01',
      'HC-claude-02',
      'HC-claude-03',
      'HC-claude-04',
      'HC-claude-05',
      'HC-claude-06',
      'HC-claude-07',
      'HC-claude-08',
      'HC-claude-09',
      'HC-claude-10',
      'HC-claude-11',
      'HC-claude-12',
      'HC-claude-13',
      'HC-claude-14',
      'HC-claude-15',
      'HC-claude-16',
    ]);
  });

  it('[HC-claude-05-wrong] a login fixture with the wrong expected kind fails case 05 with a named reason and no other case (invalid)', async () => {
    const wrong: KitFixtures = {
      ...FIXTURES,
      logins: FIXTURES.logins.slice(-1).map((each) => ({ ...each, expected: 'api-key' })),
    };
    const reasons: Record<string, string> = {};
    for (const each of harnessContractCases(claudeHarness, wrong)) {
      const reason = await each.run();
      if (reason !== undefined) reasons[each.id] = reason;
    }
    expect(reasons).toStrictEqual({ 'HC-claude-05': 'the login kind is none, not api-key' });
  });

  for (const each of CASES) {
    it(`[${each.id}] ${each.name} (valid)`, async () => {
      expect(await each.run()).toBeUndefined();
    });
  }
});
