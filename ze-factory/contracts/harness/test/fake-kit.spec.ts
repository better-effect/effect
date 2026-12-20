import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '../src/testkit/cases.ts';
import type { KitCase, KitFixtures } from '../src/testkit/cases.ts';
import { fakeHarness, FAKE_VERSION } from '../src/testkit/fake.ts';
import type { HarnessFactory } from '../src/contract.ts';

const FAKE_FIXTURES: KitFixtures = {
  version: { outputs: {}, expected: FAKE_VERSION },
  logins: [{ outputs: {}, expected: 'subscription' }],
};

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

describe('fake kit: unit tests generated from this BDD description: Given the contract kit and the fake plugin, When each kit case runs against the fake with the words of its command outputs, Then every case passes for the fake and the fake gets the eleven cases (HCK-01), a start command with a shell character fails case 07 with its reason (HCK-02), and a plugin that runs a command while it is built fails case 10 with its reason (HCK-03)', () => {
  it('[HCK-01] every case of the kit passes for the fake pi, and the fake gets the eleven cases (valid)', async () => {
    const cases = harnessContractCases(() => fakeHarness('pi'), FAKE_FIXTURES);
    expect(cases.map((each) => each.id.slice(-2))).toStrictEqual([
      '01',
      '02',
      '03',
      '04',
      '05',
      '06',
      '07',
      '08',
      '09',
      '10',
      '11',
    ]);
    expect(await reasonsOf(cases)).toStrictEqual({});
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
});
