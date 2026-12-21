import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '@better-effect/zf-harness-contract/testkit';
import type { KitFixtures } from '@better-effect/zf-harness-contract/testkit';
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
  otel: {
    seed: { '/home/kit/.config/opencode/opencode.json': '{\n  "theme": "dark"\n}\n' },
    records: [],
    lines: [
      {
        resourceSpans: [
          {
            resource: { attributes: [{ key: 'service.name', value: { stringValue: 'opencode' } }] },
            scopeSpans: [
              {
                spans: [
                  {
                    endTimeUnixNano: '1766224800000000000',
                    attributes: [
                      { key: 'session.id', value: { stringValue: 'ses-o' } },
                      { key: 'gen_ai.request.model', value: { stringValue: 'model-x' } },
                      { key: 'gen_ai.usage.input_tokens', value: { doubleValue: 100 } },
                      { key: 'gen_ai.usage.output_tokens', value: { doubleValue: 20 } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    foreignServices: ['claude-code', 'codex_cli_rs', 'codex-app-server', 'grok-cli'],
  },
  clear: {
    marker: 'Work order octo/mbp/mbp-worker-1@20261218T100000Z',
    cleared: ['OpenCode\n\n> ', 'opencode ready for input\n> '],
    leftover: [
      '> You are worker mbp-worker-1. Work order octo/mbp/mbp-worker-1@20261218T100000Z: read the file and do exactly what it says.',
    ],
    garbled: ['', '  \n\t\n', '\u001b[2J\u001b[H\r'],
  },
};

const CASES = harnessContractCases(opencodeHarness, FIXTURES);

describe('opencode contract: unit tests generated from this BDD description: Given the contract kit and the OpenCode plugin, When each kit case runs against the plugin with the words of its command outputs, Then the plugin gets the twenty-three cases and each case passes (HC-opencode-01..23)', () => {
  it('[HC-opencode-ids] the plugin gets the twenty-three cases, numbered 01 to 23 (valid)', () => {
    expect(CASES.map((each) => each.id)).toStrictEqual(
      Array.from({ length: 23 }, (_, index) => `HC-opencode-${String(index + 1).padStart(2, '0')}`),
    );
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
