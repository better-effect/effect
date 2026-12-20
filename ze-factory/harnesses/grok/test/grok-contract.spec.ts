import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '@better-effect/zf-harness-contract/internal/testkit/cases.ts';
import type { KitFixtures } from '@better-effect/zf-harness-contract/internal/testkit/cases.ts';
import { grokHarness } from '../src/grok.ts';

const NOW = Date.parse('2026-12-20T10:00:00Z');

const GROK_MODELS = [
  'You are logged in with grok.com.',
  '',
  'Available models:',
  '  * grok-4.7 (default)',
].join('\n');

const FIXTURES: KitFixtures = {
  version: {
    outputs: { 'grok --version': { stdout: 'grok 1.0.112 (87734434fd21) [stable]\n' } },
    expected: '1.0.112',
  },
  logins: [{ outputs: { 'grok models': { stdout: GROK_MODELS } }, expected: 'subscription' }],
  otel: {
    seed: { '/home/kit/.grok/config.toml': 'model = "grok-x"\n\n[ui]\ntheme = "dark"\n' },
    records: [
      {
        service: 'grok-cli',
        time: NOW,
        body: '',
        attributes: { 'session.id': 'ses-g', tool_name: 'read', duration_ms: 12 },
      },
    ],
    lines: [],
    foreignServices: ['claude-code', 'codex_cli_rs', 'codex-app-server', 'opencode'],
  },
};

const CASES = harnessContractCases(grokHarness, FIXTURES);

describe('grok contract: unit tests generated from this BDD description: Given the contract kit and the Grok plugin, When each kit case runs against the plugin with the words of its command outputs, Then the plugin gets the twenty-one cases and each case passes (HC-grok-01..21)', () => {
  it('[HC-grok-ids] the plugin gets the twenty-one cases, numbered 01 to 21 (valid)', () => {
    expect(CASES.map((each) => each.id)).toStrictEqual(
      Array.from({ length: 21 }, (_, index) => `HC-grok-${String(index + 1).padStart(2, '0')}`),
    );
  });

  it('[HC-grok-05-wrong] a login fixture with the wrong expected kind fails case 05 with a named reason and no other case (invalid)', async () => {
    const wrong: KitFixtures = {
      ...FIXTURES,
      logins: FIXTURES.logins.slice(-1).map((each) => ({ ...each, expected: 'api-key' })),
    };
    const reasons: Record<string, string> = {};
    for (const each of harnessContractCases(grokHarness, wrong)) {
      const reason = await each.run();
      if (reason !== undefined) reasons[each.id] = reason;
    }
    expect(reasons).toStrictEqual({ 'HC-grok-05': 'the login kind is subscription, not api-key' });
  });

  for (const each of CASES) {
    it(`[${each.id}] ${each.name} (valid)`, async () => {
      expect(await each.run()).toBeUndefined();
    });
  }
});
