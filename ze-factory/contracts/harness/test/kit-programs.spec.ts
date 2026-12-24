import { describe, expect, it } from '@rstest/core';
import { harnessContractCases, registryContractCases } from '../src/testkit/cases.ts';
import type { KitCase, KitFixtures } from '../src/testkit/cases.ts';
import { FAKE_VERSION, fakeHarness } from '../src/testkit/fake.ts';
import type { HarnessFactory } from '../src/contract.ts';

const FIXTURES: KitFixtures = {
  unusable: ['no-model-proof'],
  version: { outputs: {}, expected: FAKE_VERSION },
  logins: [{ outputs: {}, expected: 'subscription' }],
  otel: {
    seed: { '/home/kit/.pi/settings.json': '{\n  "theme": "dark"\n}\n' },
    records: [],
    lines: [],
    foreignServices: ['claude-code'],
  },
};

function plugin(id: string, binary: string, names: readonly string[]): HarnessFactory {
  return () => fakeHarness(id, { binary, processNames: names });
}

async function reasonsOf(cases: readonly KitCase[]): Promise<Readonly<Record<string, string>>> {
  const reasons: Record<string, string> = {};
  for (const each of cases) {
    const reason = await each.run();
    if (reason !== undefined) reasons[each.id] = reason;
  }
  return reasons;
}

describe('kit programs: unit tests generated from this BDD description: Given the contract kit, a plugin that names its binary and its process names, and a registry of plugins, When the kit case 22 and the registry cases run, Then a plugin whose binary differs from its id passes (HCK-13), a blank or non-plain binary and a process name listed twice fail case 22 (HCK-14), and two plugins that list the same binary or process name fail the registry case with both ids while distinct names and an empty registry pass (HCK-16)', () => {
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
