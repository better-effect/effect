import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { err, fakeClock, ok, run } from '@better-effect/kernel';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import { DEFAULT_TUNING, gitExtrasOf } from '@better-effect/zf-model';
import { PricingError } from '@better-effect/zf-pricing';
import { fakeExec, fakeTracker, sampleConfig, samplePlan } from '@better-effect/zf-testkit';
import { gitMakerOf } from '../src/git-wiring.ts';
import { dailyChecksFor, retentionOf } from '../src/main-wiring.ts';

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const SHA = 'a'.repeat(40);

describe('main wiring of the loop: unit tests generated from this BDD description: Given the config of a start, the plan of the go and the base environment, When the entry wires the event files, the git port and the daily checks of the loop, Then the rotate size is the megabytes of the config in bytes and the kept count is the config one (ZFC-19), a retention at its edges converts exactly (ZFC-20), the git port gets the call time of the config and refuses a push to the default branch that the start read, and a port made with no extras keeps the default time and refuses only the protected names (ZFC-21), the git extras hold the config times and leave out an empty or missing default branch (ZFC-22), the port starts the program that the start found only when git.direct is true, and git else (ZFC-24), and the daily checks read the login with the trusted logins of the plan and own login and the versions of the harnesses of the plan (ZFC-23)', () => {
  it('[ZFC-19] the config retention gives the rotate size in bytes and the kept count (valid)', () => {
    expect(retentionOf(DEFAULT_TUNING.retention)).toStrictEqual({
      rotateBytes: 52_428_800,
      keep: 5,
    });
    expect(retentionOf({ eventsRotateMb: 20, eventsKeep: 4 })).toStrictEqual({
      rotateBytes: 20_971_520,
      keep: 4,
    });
  });

  it('[ZFC-20] the smallest and the largest retention convert with no loss (exceptional)', () => {
    expect(retentionOf({ eventsRotateMb: 1, eventsKeep: 1 })).toStrictEqual({
      rotateBytes: 1_048_576,
      keep: 1,
    });
    const most = retentionOf({ eventsRotateMb: 100_000, eventsKeep: 50 });
    expect(most.rotateBytes).toBe(104_857_600_000);
    expect(Number.isSafeInteger(most.rotateBytes)).toBe(true);
  });

  it('[ZFC-21] the git port of the maker uses the call time of the extras, refuses the default branch, and with no extras keeps the defaults (valid, invalid)', async () => {
    const exec = fakeExec([{ match: ['git'], output: { code: 0, stdout: `${SHA}\n` } }]);
    const make = gitMakerOf({ exec, env: { PATH: '/bin' } });
    const port = make('/clone', 'octo/repo', {
      times: { callSeconds: 7, fetchSeconds: 9, pushMinutes: 3 },
      defaultBranch: 'issue-5',
    });
    await run(port.head('/clone'));
    expect(exec.calls.length).toBeGreaterThan(0);
    expect(exec.calls.every((call) => call.timeout === 7000)).toBe(true);
    const before = exec.calls.length;
    const refused = await run(port.pushSha({ sha: SHA, branch: 'issue-5' }));
    expect(refused.kind).toBe('failure');
    expect(exec.calls.length - before).toBe(1);
    const plain = gitMakerOf({ exec, env: { PATH: '/bin' } })('/clone', 'octo/repo');
    const protectedBranch = await run(plain.pushSha({ sha: SHA, branch: 'main' }));
    expect(protectedBranch.kind).toBe('failure');
    const mid = exec.calls.length;
    await run(plain.pushSha({ sha: SHA, branch: 'issue-5' }));
    expect(exec.calls.length - mid).toBeGreaterThan(1);
    const first = exec.calls.length;
    await run(plain.head('/clone'));
    expect(exec.calls.slice(first).every((call) => call.timeout !== 7000)).toBe(true);
  });

  it('[ZFC-22] the git extras hold the config times and leave out a default branch that is empty or missing (valid, invalid)', () => {
    const config = sampleConfig();
    expect(gitExtrasOf(config, 'trunk')).toStrictEqual({
      times: config.git,
      defaultBranch: 'trunk',
    });
    expect(gitExtrasOf(config, undefined)).toStrictEqual({ times: config.git });
    expect(gitExtrasOf(config, '')).toStrictEqual({ times: config.git });
  });

  it('[ZFC-24] the port starts the found program only with git.direct true, and git when the flag is off, is missing or no program was found (valid, invalid, exceptional)', async () => {
    const startedBy = async (program: readonly string[] | undefined, direct?: boolean) => {
      const exec = fakeExec([{ match: [], output: { code: 0, stdout: `${SHA}\n` } }]);
      const make = gitMakerOf({
        exec,
        env: { PATH: '/bin' },
        ...(program === undefined ? {} : { program }),
      });
      const times = { ...DEFAULT_TUNING.git, ...(direct === undefined ? {} : { direct }) };
      await run(make('/clone', 'octo/repo', { times }).head('/clone'));
      return [...new Set(exec.calls.map((call) => call.command))];
    };
    expect(await startedBy(['/real/git'], true)).toStrictEqual(['/real/git']);
    expect(await startedBy(['/real/git'], false)).toStrictEqual(['git']);
    expect(await startedBy(['/real/git'])).toStrictEqual(['git']);
    expect(await startedBy(undefined, true)).toStrictEqual(['git']);
  });

  it('[ZFC-23] the daily checks read the login through the tracker of the plan with its trusted logins, and the versions of the harnesses of the plan (valid)', async () => {
    const made: { repository: string; trusted: readonly string[] }[] = [];
    const tracker = (repository: string, trusted: readonly string[]) => {
      made.push({ repository, trusted });
      return fakeTracker({ repository, login: ' octo \n' }, fakeClock({ now: NOW }));
    };
    const plan = samplePlan({ login: 'octo', repository: 'octo/repo' });
    const checks = dailyChecksFor({
      plan,
      plugins: fakeHarnesses({ claude: { version: '1.2.3' } }),
      prices: { file: '/x/prices.json', read: () => ok({ checked: '2026-10-01', models: {} }) },
      now: () => NOW,
      exec: fakeExec([{ match: ['bash'], output: { code: 0, stdout: '' } }]),
      tracker,
    });
    const result = await run(checks());
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.login).toBe('octo');
    expect(result.value.harnessVersions['claude']).toBe('1.2.3');
    expect(result.value.priceAgeDays).toBe(80);
    expect(made).toHaveLength(1);
    expect(made[0]?.repository).toBe('octo/repo');
    expect(made[0]?.trusted).toContain('octo');
  });

  it('[ZFC-24] daily checks with no harness plugin and an unreadable price table still make a report (exceptional)', async () => {
    const tracker = (repository: string) =>
      fakeTracker({ repository, login: 'octo' }, fakeClock({ now: NOW }));
    const checks = dailyChecksFor({
      plan: samplePlan(),
      plugins: [],
      prices: {
        file: '/x/none.json',
        read: () => err(new PricingError({ message: 'none' })),
      },
      now: () => NOW,
      exec: fakeExec([]),
      tracker,
    });
    const result = await run(checks());
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.harnessVersions).toStrictEqual({});
    expect(result.value.login).toBe('octo');
  });

  it('[ZFC-5282-1] the daily checks look at the telemetry folder that the environment names, and at none without an environment (valid)', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'wiring-telemetry-spec.'));
    try {
      const file = path.join(folder, 'logs-2026-10-01T10-00-00.000-size.jsonl');
      writeFileSync(file, 'x');
      utimesSync(file, new Date(0), new Date(0));
      const filesWith = async (env?: Readonly<Record<string, string>>) => {
        const checks = dailyChecksFor({
          plan: samplePlan(),
          plugins: [],
          prices: { file: '/x/none.json', read: () => err(new PricingError({ message: 'none' })) },
          now: () => NOW,
          exec: fakeExec([]),
          tracker: (repository: string) =>
            fakeTracker({ repository, login: 'octo' }, fakeClock({ now: NOW })),
          ...(env === undefined ? {} : { env }),
        });
        const result = await run(checks());
        return result.kind === 'ok' ? result.value.telemetryFiles : result.kind;
      };
      expect(await filesWith({ BE_OTEL_HOME: folder })).toMatchObject({
        folder,
        files: 1,
        removed: 0,
      });
      expect(await filesWith()).toBeUndefined();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
