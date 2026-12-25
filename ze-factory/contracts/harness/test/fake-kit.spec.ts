import { op, panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '../src/testkit/cases.ts';
import type { KitCase, KitFixtures } from '../src/testkit/cases.ts';
import { fakeHarness, FAKE_VERSION } from '../src/testkit/fake.ts';
import type { HarnessFactory, HarnessPlugin } from '../src/contract.ts';
import { baseEvent } from '../src/otel/index.ts';
import type {
  HarnessTelemetry,
  LogReader,
  LogRecord,
  SetupError,
  UsageEvent,
} from '../src/otel/index.ts';
import type { HarnessID } from '@better-effect/zf-model';

const SEED_FILE = '/home/kit/.pi/settings.json';

const FAKE_FIXTURES: KitFixtures = {
  unusable: ['no-model-proof'],
  version: { outputs: {}, expected: FAKE_VERSION },
  logins: [{ outputs: {}, expected: 'subscription' }],
  otel: {
    seed: { [SEED_FILE]: '{\n  "theme": "dark"\n}\n' },
    records: [],
    lines: [],
    foreignServices: ['claude-code'],
  },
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

const SAMPLE: LogRecord = {
  service: 'pi-cli',
  time: 0,
  body: '',
  attributes: { 'event.name': 'request', 'session.id': 's' },
};

const PI_USAGE: UsageEvent = {
  harness: 'pi',
  sessionID: 's',
  time: 0,
  model: 'm',
  tokensIn: 1,
  tokensCached: 0,
  tokensOut: 0,
  cost: 0,
};

function readersPlugin(harness: HarnessID, overrides: Partial<LogReader> = {}): HarnessPlugin {
  const plain = fakeHarness('pi');
  return {
    ...plain,
    usage: {
      ...plain.usage,
      services: ['pi-cli'],
      logs: {
        ownsService: (service) => service === 'pi-cli',
        sessionKey: 'session.id',
        marks: ['request'],
        event: (record, sessionID) => baseEvent(harness, sessionID, record.time),
        usage: (record) =>
          record.attributes['event.name'] === 'request' ? { ...PI_USAGE, harness } : undefined,
        ...overrides,
      },
    },
  };
}

function readersOf(harness: HarnessID, overrides: Partial<LogReader> = {}): HarnessFactory {
  return () => readersPlugin(harness, overrides);
}

const READER_FIXTURES: KitFixtures = {
  ...FAKE_FIXTURES,
  otel: { ...FAKE_FIXTURES.otel, records: [SAMPLE], foreignServices: ['claude-code', 'codexia'] },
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

describe('fake kit: unit tests generated from this BDD description: Given the contract kit and the fake plugin, When each kit case runs against the fake with the words of its command outputs, Then every case passes for the fake and the fake gets the twenty-eight cases (HCK-01), a start command with a shell character fails case 07 with its reason (HCK-02), and a plugin that runs a command while it is built fails case 10 with its reason (HCK-03), a telemetry target or a usage entry that breaks case 12 to 21 fails that case with its reason (HCK-04, HCK-05, HCK-06, HCK-07, HCK-08), and a log reader or a trace reader that gives rows of another harness, owns the services of another harness or throws on a malformed record fails case 18, 19 or 20 with its whole reason (HCK-09, HCK-10, HCK-11), and a process name that is not a plain command name, a session lookup that finds a folder in an absent store, one that touches a path outside the home and one that sends the session text to a query fail case 21 with their reasons (HCK-12)', () => {
  it('[HCK-01] every case of the kit passes for the fake pi, and the fake gets the twenty-eight cases (valid)', async () => {
    const cases = harnessContractCases(() => fakeHarness('pi'), FAKE_FIXTURES);
    expect(cases.map((each) => each.id.slice(-2))).toStrictEqual(
      Array.from({ length: 28 }, (_, index) => String(index + 1).padStart(2, '0')),
    );
    expect(await reasonsOf(cases)).toStrictEqual({});
  });

  it('[HCK-02] a start command with a shell character fails case 07 with the reason that names the character (invalid)', async () => {
    const cases = harnessContractCases(SHELLY, FAKE_FIXTURES);
    expect(await reasonsOf(cases)).toStrictEqual({
      'HC-pi-07': 'the start command holds the shell character ";"',
    });
  });

  it('[HCK-28] a fixture that names the wrong unusable reasons fails case 27 with both lists (invalid)', async () => {
    const wrong: KitFixtures = { ...FAKE_FIXTURES, unusable: ['no-token-report'] };
    expect(await reasonsOf(harnessContractCases(() => fakeHarness('pi'), wrong))).toStrictEqual({
      'HC-pi-27': 'the unusable reasons are [no-model-proof], not [no-token-report]',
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
      'HC-pi-17': `disable left settings in the file ${SEED_FILE} on a blank home`,
    });
  });

  it('[HCK-08] an enable that writes no file fails case 14 and case 17 with their reasons, and a fixture seed at another path does not hide a disable that gives nothing back (invalid, exceptional)', async () => {
    expect(await reasonsOf(harnessContractCases(NEVER_ENABLES, FAKE_FIXTURES))).toStrictEqual({
      'HC-pi-14': 'the enable changed no file outside the engine folder',
      'HC-pi-17': 'the enable on a blank home wrote no file',
    });
    const elsewhere: KitFixtures = {
      ...FAKE_FIXTURES,
      otel: { ...FAKE_FIXTURES.otel, seed: { '/home/kit/.other/x.json': '{}\n' } },
    };
    expect(await reasonsOf(harnessContractCases(NEVER_RESTORES, elsewhere))).toStrictEqual({
      'HC-pi-15': `disable left the new file ${SEED_FILE}`,
      'HC-pi-17': `disable left settings in the file ${SEED_FILE} on a blank home`,
    });
  });

  it('[HCK-07] a usage source that reads a path outside the home fails case 16 with the path (exceptional)', async () => {
    expect(await reasonsOf(harnessContractCases(READS_OUTSIDE, FAKE_FIXTURES))).toStrictEqual({
      'HC-pi-16': 'a usage source touched /etc/passwd, outside the home',
    });
  });

  it('[HCK-09] a reader that gives events or usage rows of another harness fails case 18 with the harness it names, and a plugin with a reader and no sample fails with its reason (invalid)', async () => {
    expect(await reasonsOf(harnessContractCases(readersOf('pi'), READER_FIXTURES))).toStrictEqual(
      {},
    );
    expect(
      await reasonsOf(harnessContractCases(readersOf('claude'), READER_FIXTURES)),
    ).toStrictEqual({
      'HC-pi-18': 'a log event carries the harness claude, not pi',
      'HC-pi-20': 'a log event of a malformed record carries the harness claude, not pi',
    });
    const rows = readersOf('pi', {
      usage: () => ({ ...PI_USAGE, harness: 'claude' }),
    });
    expect(await reasonsOf(harnessContractCases(rows, READER_FIXTURES))).toStrictEqual({
      'HC-pi-18': 'a log usage row carries the harness claude, not pi',
      'HC-pi-20': 'the log usage reader gives a row for a malformed record',
    });
    expect(await reasonsOf(harnessContractCases(readersOf('pi'), FAKE_FIXTURES))).toStrictEqual({
      'HC-pi-18': 'the plugin has a log reader and the fixture has no log record',
    });
    const loose: KitFixtures = {
      ...FAKE_FIXTURES,
      otel: { ...FAKE_FIXTURES.otel, lines: [{ resourceSpans: [] }] },
    };
    expect(await reasonsOf(harnessContractCases(() => fakeHarness('pi'), loose))).toStrictEqual({
      'HC-pi-18': 'the fixture has trace lines and the plugin has no trace reader',
    });
  });

  it('[HCK-10] a log reader that owns a service of another harness, does not own its own, or lists no service fails case 19 with the service it names (invalid)', async () => {
    const greedy = readersOf('pi', { ownsService: () => true });
    expect(await reasonsOf(harnessContractCases(greedy, READER_FIXTURES))).toStrictEqual({
      'HC-pi-19': 'the log reader owns the service claude-code of another harness',
    });
    const deaf = readersOf('pi', { ownsService: () => false });
    expect(await reasonsOf(harnessContractCases(deaf, READER_FIXTURES))).toStrictEqual({
      'HC-pi-19': 'the log reader does not own its own service pi-cli',
    });
    const prefix = readersOf('pi', {
      ownsService: (service) => service.startsWith('pi') || service.startsWith('codex'),
    });
    expect(await reasonsOf(harnessContractCases(prefix, READER_FIXTURES))).toStrictEqual({
      'HC-pi-19': 'the log reader owns the service codexia of another harness',
    });
    const silent: HarnessFactory = () => {
      const plain = readersPlugin('pi');
      return { ...plain, usage: { ...plain.usage, services: [] } };
    };
    expect(await reasonsOf(harnessContractCases(silent, READER_FIXTURES))).toStrictEqual({
      'HC-pi-19': 'the usage entry has a reader and lists no service',
    });
  });

  it('[HCK-11] a reader that throws on a malformed record fails case 20 with its reason, also when the sample records pass (exceptional)', async () => {
    const throwing = readersOf('pi', {
      event: (record, sessionID) => {
        if (record.service === '') return panic('boom');
        return baseEvent('pi', sessionID, record.time);
      },
    });
    expect(await reasonsOf(harnessContractCases(throwing, READER_FIXTURES))).toStrictEqual({
      'HC-pi-20': 'the log event reader threw on a malformed record',
    });
    const always = readersOf('pi', { event: () => panic('boom') });
    expect(await reasonsOf(harnessContractCases(always, READER_FIXTURES))).toStrictEqual({
      'HC-pi-18': 'the log event reader threw on a sample record',
      'HC-pi-20': 'the log event reader threw on a malformed record',
    });
    const usageThrows = readersOf('pi', { usage: () => panic('boom') });
    expect(await reasonsOf(harnessContractCases(usageThrows, READER_FIXTURES))).toStrictEqual({
      'HC-pi-18': 'the log usage reader threw on a sample record',
      'HC-pi-20': 'the log usage reader threw on a malformed record',
    });
  });

  it('[HCK-12] a usage entry with a bad process name or a session lookup that finds a folder in an absent store, leaves the home or passes the session text to a query fails case 21 with its reason (invalid, exceptional)', async () => {
    const withEntry =
      (more: Partial<HarnessTelemetry>): HarnessFactory =>
      () => {
        const plain = fakeHarness('pi');
        return { ...plain, usage: { ...plain.usage, ...more } };
      };
    const cases: readonly (readonly [Partial<HarnessTelemetry>, string])[] = [
      [{ processNames: [] }, 'the usage entry lists no process name'],
      [{ processNames: ['pi agent'] }, 'the process name "pi agent" is not a plain command name'],
      [
        { sessionDirectory: () => '/work/x' },
        'a session directory /work/x is found in an absent store',
      ],
      [
        {
          sessionDirectory: (files, _home, session) =>
            files.exists('/etc/passwd') && session === 'kit-session' ? undefined : undefined,
        },
        'a session lookup touched /etc/passwd, outside the home',
      ],
      [
        {
          sessionDirectory: (files, home, session) =>
            files.queryDirectory(`${home}/db`, `select ${session}`),
        },
        'a session lookup sent the session text to a query: select ../../../etc/passwd',
      ],
    ];
    for (const [more, reason] of cases)
      expect(await reasonsOf(harnessContractCases(withEntry(more), FAKE_FIXTURES))).toStrictEqual({
        'HC-pi-21': reason,
      });
    expect(
      await reasonsOf(harnessContractCases(() => fakeHarness('pi'), FAKE_FIXTURES)),
    ).toStrictEqual({});
  });
});
