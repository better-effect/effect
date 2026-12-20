import { describe, expect, it } from '@rstest/core';
import { codexHarness } from '../agent-director/src/harness/codex.ts';
import { HARNESSES, harnessRegistry, registeredIDs } from '../agent-director/src/harness/index.ts';
import { harnessContractCases } from '../agent-director/src/harness/testkit.ts';
import type { KitCase, KitFixtures } from '../agent-director/src/harness/testkit.ts';
import { probeHost } from './support/agent-director/probe-host.ts';

const CODEX_FIXTURES: KitFixtures = {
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
        time: 0,
        body: '',
        attributes: {
          'event.name': 'codex.user_prompt',
          'conversation.id': 'conv-1',
          prompt: 'go',
        },
      },
    ],
    lines: [],
    foreignServices: ['claude-code', 'grok-cli', 'opencode', 'codexia'],
  },
};
async function reasonsOf(cases: readonly KitCase[]): Promise<Readonly<Record<string, string>>> {
  const reasons: Record<string, string> = {};
  for (const each of cases) {
    const reason = await each.run();
    if (reason !== undefined) reasons[each.id] = reason;
  }
  return reasons;
}

describe('harness kit: unit tests generated from this BDD description: Given the contract kit and the registry of the four harness plugins, When the registry is built and a wrong login fixture runs against the codex plugin, Then the registry holds the four ids once each in the documented order while a wrong login fixture fails case 05 (HCK-04)', () => {
  it('[HCK-04] the registry holds claude, codex, opencode and grok once each, in that order, and a wrong login fixture fails case 05 (valid)', async () => {
    expect(registeredIDs(harnessRegistry(probeHost()))).toStrictEqual([
      'claude',
      'codex',
      'opencode',
      'grok',
    ]);
    expect(HARNESSES).toHaveLength(4);
    const wrong: KitFixtures = {
      ...CODEX_FIXTURES,
      logins: [
        { outputs: { 'codex login status': { stdout: 'Not logged in\n' } }, expected: 'api-key' },
      ],
    };
    expect(await reasonsOf(harnessContractCases(codexHarness, wrong))).toStrictEqual({
      'HC-codex-05': 'the login kind is none, not api-key',
    });
  });
});
