import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '@better-effect/zf-harness-contract/internal/testkit/cases.ts';
import type { KitFixtures } from '@better-effect/zf-harness-contract/internal/testkit/cases.ts';
import { opencodeHarness } from '../src/opencode.ts';

const OPENCODE_AUTH = JSON.stringify([
  { id: 'opencode', connections: [{ type: 'credential', method: 'oauth' }] },
]);

const FIXTURES: KitFixtures = {
  version: {
    outputs: { 'opencode --version': { stdout: 'opencode v2.5.1\n' } },
    expected: '2.5.1',
  },
  logins: [
    {
      outputs: { 'opencode auth list --format json': { stdout: OPENCODE_AUTH } },
      expected: 'subscription',
    },
  ],
  otel: { seed: { '/home/kit/.config/opencode/opencode.json': '{\n  "theme": "dark"\n}\n' } },
};

const CASES = harnessContractCases(opencodeHarness, FIXTURES);

describe('opencode contract: unit tests generated from this BDD description: Given the contract kit and the OpenCode plugin, When each kit case runs against the plugin with the words of its command outputs, Then the plugin gets the sixteen cases and each case passes (HC-opencode-01..16)', () => {
  it('[HC-opencode-ids] the plugin gets the sixteen cases, numbered 01 to 16 (valid)', () => {
    expect(CASES.map((each) => each.id)).toStrictEqual([
      'HC-opencode-01',
      'HC-opencode-02',
      'HC-opencode-03',
      'HC-opencode-04',
      'HC-opencode-05',
      'HC-opencode-06',
      'HC-opencode-07',
      'HC-opencode-08',
      'HC-opencode-09',
      'HC-opencode-10',
      'HC-opencode-11',
      'HC-opencode-12',
      'HC-opencode-13',
      'HC-opencode-14',
      'HC-opencode-15',
      'HC-opencode-16',
    ]);
  });

  it('[HC-opencode-05-wrong] a login fixture with the wrong expected kind fails case 05 with a named reason and no other case (invalid)', async () => {
    const wrong: KitFixtures = {
      ...FIXTURES,
      logins: FIXTURES.logins.slice(-1).map((each) => ({ ...each, expected: 'api-key' })),
    };
    const reasons: Record<string, string> = {};
    for (const each of harnessContractCases(opencodeHarness, wrong)) {
      const reason = await each.run();
      if (reason !== undefined) reasons[each.id] = reason;
    }
    expect(reasons).toStrictEqual({
      'HC-opencode-05': 'the login kind is subscription, not api-key',
    });
  });

  for (const each of CASES) {
    it(`[${each.id}] ${each.name} (valid)`, async () => {
      expect(await each.run()).toBeUndefined();
    });
  }
});
