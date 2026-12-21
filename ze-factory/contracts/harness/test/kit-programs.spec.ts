import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { harnessContractCases, registryContractCases } from '../src/testkit/cases.ts';
import type { KitCase, KitFixtures } from '../src/testkit/cases.ts';
import { FAKE_VERSION, fakeHarness } from '../src/testkit/fake.ts';
import type { HarnessFactory } from '../src/contract.ts';
import type { ClearVerdict } from '../src/index.ts';

const MARKER = 'Work order octo/pi/pi-1@20261218T100000Z';

const FIXTURES: KitFixtures = {
  version: { outputs: {}, expected: FAKE_VERSION },
  logins: [{ outputs: {}, expected: 'subscription' }],
  otel: {
    seed: { '/home/kit/.pi/settings.json': '{\n  "theme": "dark"\n}\n' },
    records: [],
    lines: [],
    foreignServices: ['claude-code'],
  },
  clear: {
    marker: MARKER,
    cleared: ['Pi 1.0.0\n> '],
    leftover: [`> You are worker pi-1. ${MARKER}: read the file`],
    garbled: ['', ' \n\t\n'],
  },
};

function plugin(id: string, binary: string, names: readonly string[]): HarnessFactory {
  return () => fakeHarness(id, { binary, processNames: names });
}

function withProof(proof: () => ClearVerdict): HarnessFactory {
  return () => {
    const plain = fakeHarness('pi');
    return { ...plain, clear: { ...plain.clear, proof } };
  };
}

async function reasonsOf(cases: readonly KitCase[]): Promise<Readonly<Record<string, string>>> {
  const reasons: Record<string, string> = {};
  for (const each of cases) {
    const reason = await each.run();
    if (reason !== undefined) reasons[each.id] = reason;
  }
  return reasons;
}

describe('kit programs and clear proof: unit tests generated from this BDD description: Given the contract kit, a plugin that names its binary and its process names, and a registry of plugins, When the kit cases 22 and 23 and the registry cases run, Then a plugin whose binary differs from its id passes (HCK-13), a blank or non-plain binary and a process name listed twice fail case 22 (HCK-14), a clear proof that judges a leftover screen as cleared, a cleared screen as not cleared, a garbled screen with a verdict or that throws fails case 23 and a fixture without a kind of screen fails it too (HCK-15), and two plugins that list the same binary or process name fail the registry case with both ids while distinct names and an empty registry pass (HCK-16)', () => {
  it('[HCK-13] a plugin with a binary and a process name that differ from its id passes every case (valid)', async () => {
    const odd = plugin('pi', 'pi-cli', ['pi-cli', 'pi-agent']);
    expect(fakeHarness('pi', { binary: 'pi-cli' }).install.binary).toBe('pi-cli');
    expect(await reasonsOf(harnessContractCases(odd, FIXTURES))).toStrictEqual({});
  });

  it('[HCK-14] a blank binary, a binary with a space and a process name that is listed twice fail case 22 with their reasons (invalid)', async () => {
    const cases: readonly (readonly [HarnessFactory, string])[] = [
      [plugin('pi', '', ['pi']), 'the binary is blank'],
      [plugin('pi', 'pi cli', ['pi']), 'the binary "pi cli" is not a plain command name'],
      [
        plugin('pi', 'pi', ['pi', 'pi']),
        'the process name "pi" is listed twice in the usage entry',
      ],
    ];
    for (const [factory, reason] of cases) {
      const found = await reasonsOf(harnessContractCases(factory, FIXTURES));
      expect(found['HC-pi-22']).toBe(reason);
    }
  });

  it('[HCK-15] a clear proof that gets a screen wrong, throws, or a fixture that lacks a kind of screen fails case 23 with its reason (invalid, exceptional)', async () => {
    const cases: readonly (readonly [HarnessFactory, KitFixtures, string])[] = [
      [
        withProof(() => 'cleared'),
        FIXTURES,
        `the leftover screen ${JSON.stringify(FIXTURES.clear.leftover[0])} is judged cleared, not not-cleared`,
      ],
      [
        withProof(() => 'not-cleared'),
        FIXTURES,
        `the cleared screen ${JSON.stringify(FIXTURES.clear.cleared[0])} is judged not-cleared, not cleared`,
      ],
      [
        withProof((): ClearVerdict => 'cleared'),
        { ...FIXTURES, clear: { ...FIXTURES.clear, cleared: [], leftover: [] } },
        'the clear fixture lacks a cleared, a leftover or a garbled screen',
      ],
      [withProof(() => panic(new Error('boom'))), FIXTURES, 'the clear proof threw: boom'],
    ];
    for (const [factory, fixtures, reason] of cases) {
      const found = await reasonsOf(harnessContractCases(factory, fixtures));
      expect(found['HC-pi-23']).toBe(reason);
    }
    expect(
      (await reasonsOf(harnessContractCases(() => fakeHarness('pi'), FIXTURES)))['HC-pi-23'],
    ).toBeUndefined();
  });

  it('[HCK-16] two plugins that list the same binary or process name fail the registry case with both ids, and distinct names and no plugin pass (valid, invalid, exceptional)', async () => {
    const pi = plugin('pi', 'pi-cli', ['pi-cli', 'agent']);
    const owl = plugin('owl', 'owl-bin', ['owl-bin', 'agent']);
    const elk = plugin('elk', 'agent', ['elk']);
    expect(await reasonsOf(registryContractCases([pi, owl]))).toStrictEqual({
      'HC-registry-01': 'the name "agent" is listed by pi and owl',
    });
    expect(await reasonsOf(registryContractCases([pi, elk]))).toStrictEqual({
      'HC-registry-01': 'the name "agent" is listed by pi and elk',
    });
    expect(
      await reasonsOf(registryContractCases([plugin('pi', 'pi-cli', ['pi-cli']), owl])),
    ).toStrictEqual({});
    expect(await reasonsOf(registryContractCases([]))).toStrictEqual({});
  });
});
