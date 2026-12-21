import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '@better-effect/zf-harness-contract/testkit';
import type { KitFixtures } from '@better-effect/zf-harness-contract/testkit';
import { codexHarness } from '../src/codex.ts';

const NOW = Date.parse('2026-12-20T10:00:00Z');

const FIXTURES: KitFixtures = {
  version: {
    outputs: { 'codex --version': { stdout: 'codex-cli 0.178.0\n' } },
    expected: '0.178.0',
  },
  logins: [
    {
      outputs: { 'codex login status': { stderr: 'Logged in using ChatGPT\n' } },
      expected: 'subscription',
    },
    { outputs: { 'codex login status': { stdout: 'Not logged in\n' } }, expected: 'none' },
  ],
  otel: {
    seed: { '/home/kit/.codex/config.toml': 'model = "gpt-x"\n' },
    records: [
      {
        service: 'codex_cli_rs',
        time: NOW,
        body: '',
        attributes: {
          'event.name': 'codex.sse_event',
          'event.kind': 'response.completed',
          'conversation.id': 'conv-1',
          model: 'gpt-x',
          input_token_count: 100,
          cached_token_count: 40,
          output_token_count: 9,
        },
      },
      {
        service: 'codex-app-server',
        time: NOW,
        body: '',
        attributes: {
          'event.name': 'codex.user_prompt',
          'conversation.id': 'conv-1',
          prompt: 'go',
        },
      },
    ],
    lines: [],
    foreignServices: ['claude-code', 'grok-cli', 'opencode', 'codexia', 'codex!'],
  },
  clear: {
    marker: 'Work order octo/mbp/mbp-worker-1@20261218T100000Z',
    cleared: ['Codex\n\n> ', 'codex ready for input\n> '],
    leftover: [
      '> You are worker mbp-worker-1. Work order octo/mbp/mbp-worker-1@20261218T100000Z: read the file and do exactly what it says.',
    ],
    garbled: ['', '  \n\t\n', '\u001b[2J\u001b[H\r'],
  },
};

const CASES = harnessContractCases(codexHarness, FIXTURES);

describe('codex contract: unit tests generated from this BDD description: Given the contract kit and the Codex plugin, When each kit case runs against the plugin with the words of its command outputs, Then the plugin gets the twenty-three cases and each case passes (HC-codex-01..23)', () => {
  it('[HC-codex-ids] the plugin gets the twenty-three cases, numbered 01 to 23 (valid)', () => {
    expect(CASES.map((each) => each.id)).toStrictEqual(
      Array.from({ length: 23 }, (_, index) => `HC-codex-${String(index + 1).padStart(2, '0')}`),
    );
  });

  it('[HC-codex-05-wrong] a login fixture with the wrong expected kind fails case 05 with a named reason and no other case (invalid)', async () => {
    const wrong: KitFixtures = {
      ...FIXTURES,
      logins: FIXTURES.logins.slice(-1).map((each) => ({ ...each, expected: 'api-key' })),
    };
    const reasons: Record<string, string> = {};
    for (const each of harnessContractCases(codexHarness, wrong)) {
      const reason = await each.run();
      if (reason !== undefined) reasons[each.id] = reason;
    }
    expect(reasons).toStrictEqual({ 'HC-codex-05': 'the login kind is none, not api-key' });
  });

  for (const each of CASES) {
    it(`[${each.id}] ${each.name} (valid)`, async () => {
      expect(await each.run()).toBeUndefined();
    });
  }
});
