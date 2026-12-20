import { describe, expect, it } from '@rstest/core';
import { fakeHarness, FAKE_VERSION } from '../agent-director/src/harness/fake.ts';
import { claudeHarness } from '../agent-director/src/harness/claude.ts';
import { codexHarness } from '../agent-director/src/harness/codex.ts';
import type { HarnessFactory } from '../agent-director/src/harness/contract.ts';
import { grokHarness } from '../agent-director/src/harness/grok.ts';
import { HARNESSES, harnessRegistry, registeredIDs } from '../agent-director/src/harness/index.ts';
import { opencodeHarness } from '../agent-director/src/harness/opencode.ts';
import { harnessContractCases } from '../agent-director/src/harness/testkit.ts';
import type { KitCase, KitFixtures } from '../agent-director/src/harness/testkit.ts';
import { probeHost } from './support/agent-director/probe-host.ts';

const CLAUDE_STATUS = JSON.stringify({
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
});
const OPENCODE_AUTH = JSON.stringify([
  { id: 'opencode', connections: [{ type: 'credential', method: 'oauth' }] },
]);
const GROK_MODELS = [
  'You are logged in with grok.com.',
  '',
  'Available models:',
  '  * grok-4.7 (default)',
].join('\n');

const CLAUDE_FIXTURES: KitFixtures = {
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
};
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
};
const OPENCODE_FIXTURES: KitFixtures = {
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
};
const GROK_FIXTURES: KitFixtures = {
  version: {
    outputs: { 'grok --version': { stdout: 'grok 1.0.112 (87734434fd21) [stable]\n' } },
    expected: '1.0.112',
  },
  logins: [{ outputs: { 'grok models': { stdout: GROK_MODELS } }, expected: 'subscription' }],
};
const FAKE_FIXTURES: KitFixtures = {
  version: { outputs: {}, expected: FAKE_VERSION },
  logins: [{ outputs: {}, expected: 'subscription' }],
};

const KITS: readonly (readonly [string, HarnessFactory, KitFixtures])[] = Object.freeze([
  ['claude', claudeHarness, CLAUDE_FIXTURES],
  ['codex', codexHarness, CODEX_FIXTURES],
  ['opencode', opencodeHarness, OPENCODE_FIXTURES],
  ['grok', grokHarness, GROK_FIXTURES],
  ['fake pi', () => fakeHarness('pi'), FAKE_FIXTURES],
]);

async function reasonsOf(cases: readonly KitCase[]): Promise<Readonly<Record<string, string>>> {
  const reasons: Record<string, string> = {};
  for (const each of cases) {
    const reason = await each.run();
    if (reason !== undefined) reasons[each.id] = reason;
  }
  return reasons;
}

const SHELLY: HarnessFactory = () => {
  const plain = fakeHarness('pi');
  return {
    ...plain,
    session: {
      ...plain.session,
      startCommand: ({ model }) => ['pi', '-m', model, ';', 'rm', '-rf'],
    },
  };
};

const RUNNING: HarnessFactory = (host) => {
  host.exec({ command: 'pi', args: ['--version'], timeout: 1 });
  return fakeHarness('pi');
};

describe('harness kit: unit tests generated from this BDD description: Given the contract kit and the four harness plugins and the fake, When each kit case runs against each plugin with the words of its command outputs, Then every case passes for the four harnesses and the fake (HCK-01), a start command with a shell character fails case 07 with its reason (HCK-02), a plugin that runs a command while it is built fails case 10 with its reason (HCK-03), and the registry holds the four ids once each in the documented order (HCK-04)', () => {
  it('[HCK-01] every case of the kit passes for claude, codex, opencode, grok and the fake pi, and each plugin gets the eleven cases (valid)', async () => {
    for (const [name, factory, fixtures] of KITS) {
      const cases = harnessContractCases(factory, fixtures);
      expect({ name, ids: cases.map((each) => each.id.slice(-2)) }).toStrictEqual({
        name,
        ids: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11'],
      });
      expect({ name, reasons: await reasonsOf(cases) }).toStrictEqual({ name, reasons: {} });
    }
  });

  it('[HCK-02] a start command with a shell character fails case 07 with the reason that names the character (invalid)', async () => {
    const cases = harnessContractCases(SHELLY, FAKE_FIXTURES);
    expect(await reasonsOf(cases)).toStrictEqual({
      'HC-pi-07': 'the start command holds the shell character ";"',
    });
  });

  it('[HCK-03] a plugin that runs a command while it is built fails case 10 with the count (exceptional)', async () => {
    const cases = harnessContractCases(RUNNING, FAKE_FIXTURES);
    expect(await reasonsOf(cases)).toStrictEqual({
      'HC-pi-10': 'building ran 1 commands and read 0 files',
    });
  });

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
