import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '@better-effect/zf-harness-contract/internal/testkit/cases.ts';
import type { KitFixtures } from '@better-effect/zf-harness-contract/internal/testkit/cases.ts';
import { codexHarness } from '../src/codex.ts';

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
  otel: { seed: { '/home/kit/.codex/config.toml': 'model = "gpt-x"\n' } },
};

const CASES = harnessContractCases(codexHarness, FIXTURES);

describe('codex contract: unit tests generated from this BDD description: Given the contract kit and the Codex plugin, When each kit case runs against the plugin with the words of its command outputs, Then the plugin gets the seventeen cases and each case passes (HC-codex-01..17)', () => {
  it('[HC-codex-ids] the plugin gets the seventeen cases, numbered 01 to 17 (valid)', () => {
    expect(CASES.map((each) => each.id)).toStrictEqual(
      Array.from({ length: 17 }, (_, index) => `HC-codex-${String(index + 1).padStart(2, '0')}`),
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
