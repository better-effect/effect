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

const NEVER_ENABLES: HarnessFactory = () => {
  const plain = fakeHarness('pi');
  return {
    ...plain,
    telemetry: {
      ...plain.telemetry,
      enable: () => op<{ errors: SetupError }>('never-enables')(async () => Promise.resolve()),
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

describe('fake kit: unit tests generated from this BDD description: Given the contract kit and the fake plugin, When each kit case runs against the fake with the words of its command outputs, Then every case passes for the fake and the fake gets the seventeen cases (HCK-01), a start command with a shell character fails case 07 with its reason (HCK-02), and a plugin that runs a command while it is built fails case 10 with its reason (HCK-03), a telemetry target or a usage entry that breaks case 12 to 17 fails that case with its reason (HCK-04, HCK-05, HCK-06, HCK-07, HCK-08)', () => {
  it('[HCK-01] every case of the kit passes for the fake pi, and the fake gets the seventeen cases (valid)', async () => {
    const cases = harnessContractCases(() => fakeHarness('pi'), FAKE_FIXTURES);
    expect(cases.map((each) => each.id.slice(-2))).toStrictEqual(
      Array.from({ length: 17 }, (_, index) => String(index + 1).padStart(2, '0')),
    );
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

  it('[HCK-05] a check that passes on a blank home fails case 13 and case 14 with their whole reasons (invalid)', async () => {
    expect(await reasonsOf(harnessContractCases(ALWAYS_PASSES, FAKE_FIXTURES))).toStrictEqual({
      'HC-pi-13':
        'the check on a blank home printed ["OK   Pi telemetry"], not a FAIL line that names pi',
      'HC-pi-14': 'the check after enable printed ["OK   Pi telemetry"]',
    });
  });

  it('[HCK-06] a disable that gives nothing back fails case 15 with the file that stays changed and case 17 with the file that stays on a blank home (invalid)', async () => {
    expect(await reasonsOf(harnessContractCases(NEVER_RESTORES, FAKE_FIXTURES))).toStrictEqual({
      'HC-pi-15': `disable did not give back ${SEED_FILE}`,
      'HC-pi-17': `disable left the file ${SEED_FILE} on a blank home`,
    });
  });

  it('[HCK-08] an enable that writes no file fails case 14 and case 17 with their reasons, and a fixture seed at another path does not hide a disable that gives nothing back (invalid, exceptional)', async () => {
    expect(await reasonsOf(harnessContractCases(NEVER_ENABLES, FAKE_FIXTURES))).toStrictEqual({
      'HC-pi-14': 'the enable changed no file outside the engine folder',
      'HC-pi-17': 'the enable on a blank home wrote no file',
    });
    const elsewhere: KitFixtures = {
      ...FAKE_FIXTURES,
      otel: { seed: { '/home/kit/.other/x.json': '{}\n' } },
    };
    expect(await reasonsOf(harnessContractCases(NEVER_RESTORES, elsewhere))).toStrictEqual({
      'HC-pi-15': `disable left the new file ${SEED_FILE}`,
      'HC-pi-17': `disable left the file ${SEED_FILE} on a blank home`,
    });
  });

  it('[HCK-07] a usage source that reads a path outside the home fails case 16 with the path (exceptional)', async () => {
    expect(await reasonsOf(harnessContractCases(READS_OUTSIDE, FAKE_FIXTURES))).toStrictEqual({
      'HC-pi-16': 'a usage source touched /etc/passwd, outside the home',
    });
  });
});
