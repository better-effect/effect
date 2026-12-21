import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { panic } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { claudeHarness } from '@better-effect/zf-harness-claude';
import { codexHarness } from '@better-effect/zf-harness-codex';
import { grokHarness } from '@better-effect/zf-harness-grok';
import { opencodeHarness } from '@better-effect/zf-harness-opencode';
import { fakeHarness, harnessContractCases } from '@better-effect/zf-harness-contract/testkit';
import type { KitCase, KitFixtures } from '@better-effect/zf-harness-contract/testkit';
import { HARNESSES, probeHost } from '@better-effect/zf-registry';
import { harnessRegistry, registeredIDs } from '../src/harnesses.ts';
import { contractGaps } from './support/contract-packages.ts';
import type { PackageEntry } from './support/contract-packages.ts';

const HARNESS_PACKAGES = path.resolve(import.meta.dirname, '../../../harnesses');
const REGISTERED: readonly PackageEntry[] = [
  { name: 'zf-harness-claude', factory: claudeHarness },
  { name: 'zf-harness-codex', factory: codexHarness },
  { name: 'zf-harness-opencode', factory: opencodeHarness },
  { name: 'zf-harness-grok', factory: grokHarness },
];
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
  clear: {
    marker: 'Work order octo/mbp/mbp-worker-1@20261218T100000Z',
    cleared: ['Codex\n\n> '],
    leftover: ['> Work order octo/mbp/mbp-worker-1@20261218T100000Z: read the file'],
    garbled: ['', ' \n'],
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

function packageIn(root: string, id: string, spec: string | undefined): void {
  mkdirSync(path.join(root, id, 'test'), { recursive: true });
  if (spec !== undefined)
    writeFileSync(path.join(root, id, 'test', `${id}-contract.spec.ts`), spec);
}

describe('registry kit: unit tests generated from this BDD description: Given the registry of the four harness plugins and the folders under ze-factory/harnesses, When the registry is built, a wrong login fixture runs against the codex plugin and each package is checked for its contract spec, Then the registry holds the four ids once each in the documented order while a wrong login fixture fails case 05 (HCK-08), each registered package has a spec that calls harnessContractCases and each id of the registry has a package (ZFC-04), a package folder without the spec is reported (ZFC-04) and a factory that throws when it is built is reported with its package name (ZFC-04)', () => {
  let root = '';

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'zf-kit-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[HCK-08] the registry holds claude, codex, opencode and grok once each, in that order, and a wrong login fixture fails case 05 (valid)', async () => {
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

  it('[ZFC-04] the registered factories are the four of the registry, and each harness package has a contract spec that calls the kit (valid)', () => {
    expect(REGISTERED.map((entry) => entry.factory)).toStrictEqual([...HARNESSES]);
    expect(contractGaps(HARNESS_PACKAGES, REGISTERED)).toStrictEqual([]);
  });

  it('[ZFC-04] a package folder without a contract spec and a spec that does not call the kit are reported, and an id without a package is too (invalid)', () => {
    packageIn(root, 'pi', undefined);
    packageIn(root, 'owl', "import { it } from '@rstest/core';\nit('x', () => undefined);\n");
    const entries: readonly PackageEntry[] = [
      { name: 'zf-harness-pi', factory: () => fakeHarness('pi') },
      { name: 'zf-harness-owl', factory: () => fakeHarness('owl') },
      { name: 'zf-harness-elk', factory: () => fakeHarness('elk') },
    ];
    expect(contractGaps(root, entries)).toStrictEqual([
      'zf-harness-elk: no package folder harnesses/elk',
      'harnesses/owl/test/owl-contract.spec.ts: does not call harnessContractCases',
      'harnesses/pi: no test/*-contract.spec.ts',
    ]);
  });

  it('[ZFC-04] a folder that no factory of the registry builds is reported (invalid)', () => {
    packageIn(root, 'pi', 'harnessContractCases(factory, fixtures);\n');
    packageIn(root, 'stray', 'harnessContractCases(factory, fixtures);\n');
    expect(
      contractGaps(root, [{ name: 'zf-harness-pi', factory: () => fakeHarness('pi') }]),
    ).toStrictEqual(['harnesses/stray: no factory of the registry builds this id']);
  });

  it('[ZFC-04] a factory that throws when it is built is reported with its package name and the others are still checked (exceptional)', () => {
    packageIn(root, 'pi', 'harnessContractCases(factory, fixtures);\n');
    const entries: readonly PackageEntry[] = [
      {
        name: 'zf-harness-broken',
        factory: () => panic(new Error('no home')),
      },
      { name: 'zf-harness-pi', factory: () => fakeHarness('pi') },
    ];
    expect(contractGaps(root, entries)).toStrictEqual([
      'zf-harness-broken: the factory throws when it is built: no home',
    ]);
    expect(contractGaps(path.join(root, 'absent'), [])).toStrictEqual([]);
  });
});
