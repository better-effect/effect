import { op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '../src/testkit/cases.ts';
import type { KitCase, KitFixtures } from '../src/testkit/cases.ts';
import { fakeHarness, FAKE_VERSION } from '../src/testkit/fake.ts';
import type { HarnessFactory } from '../src/contract.ts';
import type { SetupError } from '../src/otel/index.ts';

const SEED_FILE = '/home/kit/.pi/settings.json';

const FAKE_FIXTURES: KitFixtures = {
  version: { outputs: {}, expected: FAKE_VERSION },
  logins: [{ outputs: {}, expected: 'subscription' }],
  otel: { seed: { [SEED_FILE]: '{\n  "theme": "dark"\n}\n' } },
};

const WRONG_NAME: HarnessFactory = () => {
  const plain = fakeHarness('pi');
  return { ...plain, telemetry: { ...plain.telemetry, id: 'po' } };
};

const ALWAYS_PASSES: HarnessFactory = () => {
  const plain = fakeHarness('pi');
  return {
    ...plain,
    telemetry: {
      ...plain.telemetry,
      check: (setup) =>
        op<{ errors: SetupError }>('always-passes')(async () => {
          setup.report.pass('Pi telemetry');
          return Promise.resolve();
        }),
    },
  };
};

const NEVER_RESTORES: HarnessFactory = () => {
  const plain = fakeHarness('pi');
  return {
    ...plain,
    telemetry: {
      ...plain.telemetry,
      disable: () => op<{ errors: SetupError }>('never-restores')(async () => Promise.resolve()),
    },
  };
};

const READS_OUTSIDE: HarnessFactory = () => {
  const plain = fakeHarness('pi');
  return {
    ...plain,
    usage: {
      ...plain.usage,
      sources: (env, files) =>
        env['HOME'] === undefined
          ? []
          : [
              () =>
                op<{ errors: never }>('reads-outside')(async () => {
                  files.readLines('/etc/passwd', () => undefined);
                  return Promise.resolve([]);
                }),
            ],
    },
  };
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

describe('fake kit: unit tests generated from this BDD description: Given the contract kit and the fake plugin, When each kit case runs against the fake with the words of its command outputs, Then every case passes for the fake and the fake gets the sixteen cases (HCK-01), a start command with a shell character fails case 07 with its reason (HCK-02), and a plugin that runs a command while it is built fails case 10 with its reason (HCK-03), a telemetry target or a usage entry that breaks case 12 to 16 fails that case with its reason (HCK-04, HCK-05, HCK-06, HCK-07)', () => {
  it('[HCK-01] every case of the kit passes for the fake pi, and the fake gets the sixteen cases (valid)', async () => {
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
      '12',
      '13',
      '14',
      '15',
      '16',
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

  it('[HCK-04] a telemetry target with another id fails case 12 with the reason that names both ids (invalid)', async () => {
    expect(await reasonsOf(harnessContractCases(WRONG_NAME, FAKE_FIXTURES))).toStrictEqual({
      'HC-pi-12': 'the telemetry id po is not pi',
    });
  });

  it('[HCK-05] a check that passes on a blank home fails case 13 and case 14 with their reasons (invalid)', async () => {
    const reasons = await reasonsOf(harnessContractCases(ALWAYS_PASSES, FAKE_FIXTURES));
    expect(Object.keys(reasons)).toStrictEqual(['HC-pi-13', 'HC-pi-14']);
    expect(reasons['HC-pi-13']).toBe(
      'the check on a blank home printed ["OK   Pi telemetry"], not a FAIL line that names pi',
    );
  });

  it('[HCK-06] a disable that gives nothing back fails case 15 with the file that stays changed (invalid)', async () => {
    expect(await reasonsOf(harnessContractCases(NEVER_RESTORES, FAKE_FIXTURES))).toStrictEqual({
      'HC-pi-15': `disable did not give back ${SEED_FILE}`,
    });
  });

  it('[HCK-07] a usage source that reads a path outside the home fails case 16 with the path (exceptional)', async () => {
    expect(await reasonsOf(harnessContractCases(READS_OUTSIDE, FAKE_FIXTURES))).toStrictEqual({
      'HC-pi-16': 'a usage source touched /etc/passwd, outside the home',
    });
  });
});
