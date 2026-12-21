import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '@better-effect/zf-harness-contract/testkit';
import type { KitFixtures } from '@better-effect/zf-harness-contract/testkit';
import { claudeHarness } from '../src/claude.ts';

const NOW = Date.parse('2026-12-20T10:00:00Z');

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
  otel: {
    seed: { '/home/kit/.claude/settings.json': '{\n  "theme": "dark"\n}\n' },
    records: [
      {
        service: 'claude-code',
        time: NOW,
        body: '',
        attributes: {
          'event.name': 'api_request',
          'session.id': 'ses-1',
          model: 'claude-x',
          input_tokens: 10,
          output_tokens: 3,
          cost_usd: 0.25,
        },
      },
      {
        service: 'claude-code',
        time: NOW,
        body: '',
        attributes: { 'event.name': 'user_prompt', 'session.id': 'ses-1', prompt: 'go' },
      },
    ],
    lines: [],
    foreignServices: ['codex_cli_rs', 'codex-app-server', 'grok-cli', 'opencode'],
  },
  clear: {
    marker: 'Work order octo/mbp/mbp-worker-1@20261218T100000Z',
    cleared: ['Claude Code\n\n> ', 'claude ready for input\n> '],
    leftover: [
      '> You are worker mbp-worker-1. Work order octo/mbp/mbp-worker-1@20261218T100000Z: read the file and do exactly what it says.',
    ],
    garbled: ['', '  \n\t\n', '\u001b[2J\u001b[H\r'],
  },
};

const CASES = harnessContractCases(claudeHarness, FIXTURES);

describe('claude contract: unit tests generated from this BDD description: Given the contract kit and the Claude Code plugin, When each kit case runs against the plugin with the words of its command outputs, Then the plugin gets the twenty-three cases and each case passes (HC-claude-01..23)', () => {
  it('[HC-claude-ids] the plugin gets the twenty-three cases, numbered 01 to 23 (valid)', () => {
    expect(CASES.map((each) => each.id)).toStrictEqual(
      Array.from({ length: 23 }, (_, index) => `HC-claude-${String(index + 1).padStart(2, '0')}`),
    );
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
