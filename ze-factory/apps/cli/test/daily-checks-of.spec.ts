import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { err, ok, op, run, unreachable } from '@better-effect/kernel';
import { PRICE_OLD_DAYS } from '@better-effect/zf-director';
import { codexHarness } from '@better-effect/zf-harness-codex';
import { inProfile } from '@better-effect/zf-harness-contract';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import { DEFAULT_OTEL, TrackerError } from '@better-effect/zf-model';
import type { OtelConfig } from '@better-effect/zf-model';
import { writeProfile } from '@better-effect/zf-otel-setup';
import { PRICE_AGE_DAYS, PricingError } from '@better-effect/zf-pricing';
import { fakeExec, sampleConfig } from '@better-effect/zf-testkit';
import { dailyChecksOf } from '../src/daily-checks-of.ts';
import type { DailyChecksInput } from '../src/daily-checks-of.ts';

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const DAY = 86_400_000;
const PLUGINS = fakeHarnesses({ claude: { version: '1.2.3' }, codex: { version: null } });

function inputOf(over: Partial<DailyChecksInput> = {}, telemetryStdout = ''): DailyChecksInput {
  return {
    plugins: PLUGINS,
    prices: {
      file: '/x/prices.json',
      read: () => ok({ checked: '2026-10-01', models: {} }),
    },
    now: () => NOW,
    exec: fakeExec([{ match: ['bash'], output: { code: 0, stdout: telemetryStdout } }]),
    config: sampleConfig(),
    mainClone: '/clone',
    tracker: { login: () => async () => Promise.resolve(ok(' octo\n')) },
    ...over,
  };
}

async function reportOf(input: DailyChecksInput) {
  const result = await run(dailyChecksOf(input)());
  return result.kind === 'ok' ? result.value : undefined;
}

describe('daily checks of the command line: unit tests generated from this BDD description: Given the harness plugins, the price table, the telemetry check command and the tracker, When the daily report is made, Then it holds the price age in days, the installed version of each harness that is found, the telemetry state and the login, a missing piece is left out or unknown and never fails the report, the price age limit of the loop is the limit of the price table, and a profile whose telemetry block is removed or damaged makes the telemetry down', () => {
  it('[ADDO-01] the report holds the price age, the versions that are found, telemetry ok and the trimmed login (valid)', async () => {
    const report = await reportOf(inputOf());
    expect(report?.priceAgeDays).toBe(Math.floor((NOW - Date.UTC(2026, 9, 1)) / DAY));
    expect(report?.harnessVersions['claude']).toBe('1.2.3');
    expect(Object.hasOwn(report?.harnessVersions ?? {}, 'codex')).toBe(false);
    expect(report?.telemetry).toBe('ok');
    expect(report?.login).toBe('octo');
  });

  it('[ADDO-02] a telemetry check that reports a failure for a harness of the roster is down (valid)', async () => {
    const name = PLUGINS[0]?.displayName ?? '';
    const report = await reportOf(inputOf({}, `FAIL ${name}: no collector\n`));
    expect(report?.telemetry).toBe('down');
  });

  it('[ADDO-03] a price table that cannot be read gives no age and a login that fails gives none (invalid)', async () => {
    const report = await reportOf(
      inputOf({
        prices: {
          file: '/x/prices.json',
          read: () => err(new PricingError({ message: 'no file' })),
        },
        tracker: {
          login: () => async () =>
            Promise.resolve(
              err(
                new TrackerError({
                  message: 'gh down',
                  class: 'outage',
                  status: undefined,
                  write: false,
                }),
              ),
            ),
        },
      }),
    );
    expect(report?.priceAgeDays).toBeUndefined();
    expect(report?.login).toBeUndefined();
  });

  it('[ADDO-04] a harness that cannot say its version and an exec that cannot run leave the report whole (exceptional)', async () => {
    const broken = fakeHarnesses({ claude: { version: '1.0.0' } }).map((plugin) => ({
      ...plugin,
      install: {
        ...plugin.install,
        installed: () => op('boom')(async () => Promise.reject(new Error('no binary'))),
      },
    }));
    const report = await reportOf(inputOf({ plugins: broken, exec: fakeExec([]) }));
    expect(report?.harnessVersions).toStrictEqual({});
    expect(report?.telemetry).toBe('down');
  });

  it('[ADDO-05] the price age limit of the loop is the limit of the price table (valid)', () => {
    expect(PRICE_OLD_DAYS).toBe(PRICE_AGE_DAYS);
  });

  it('[ADDO-06] the telemetry block of an active profile is checked in its folder (valid, invalid, exceptional)', async () => {
    const base = mkdtempSync(path.join(tmpdir(), 'daily-checks-spec.'));
    try {
      const folder = path.join(base, 'profiles', 'codex');
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const config = path.join(folder, 'config.toml');
      const plugin = inProfile(
        codexHarness,
        folder,
      )({
        exec: fakeExec([{ match: ['codex', 'debug', 'prompt-input'], output: { stdout: '[]' } }]),
        env: {},
        userHome: base,
        readText: () => async () => Promise.resolve(ok(undefined)),
        listedModels: () => [],
      });
      const state = async () => (await reportOf(inputOf({ plugins: [plugin] })))?.telemetry;
      const { profile } = plugin.session;
      if (profile === undefined) return unreachable('codex has no profile');
      const target = plugin.telemetry;
      const input = { folder, profile, target, env: {}, userHome: base, now: 0, cwd: base };
      expect(await run(writeProfile(input))).toStrictEqual(ok(undefined));
      expect(await state()).toBe('ok');
      const good = readFileSync(config, 'utf8');
      writeFileSync(config, good.replace('# <<< better-effect otel', ''));
      expect(await state()).toBe('down');
      writeFileSync(config, good.replace('4318', '9999'));
      expect(await state()).toBe('down');
      writeFileSync(config, 'model = "a"\n');
      expect(await state()).toBe('down');
      rmSync(folder, { recursive: true });
      expect(await state()).toBe('down');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('[ADDO-5282-1] the report holds the old telemetry files of the folder, and removes one only with a limit in the config (valid, invalid)', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'daily-telemetry-spec.'));
    try {
      const name = 'traces-2026-12-01T10-00-00.000-size.jsonl';
      writeFileSync(path.join(folder, name), 'x');
      utimesSync(path.join(folder, name), new Date(NOW - 19 * DAY), new Date(NOW - 19 * DAY));
      const filesWith = async (otel: Partial<OtelConfig>) =>
        (
          await reportOf(
            inputOf({
              telemetryFolder: folder,
              config: sampleConfig({ otel: { ...DEFAULT_OTEL, ...otel } }),
            }),
          )
        )?.telemetryFiles;
      expect((await reportOf(inputOf()))?.telemetryFiles).toBeUndefined();
      expect(await filesWith({})).toMatchObject({ files: 1, removed: 0 });
      expect(await filesWith({ removeFilesAfterDays: 7 })).toMatchObject({ files: 1, removed: 1 });
      expect(await filesWith({ removeFilesAfterDays: 7 })).toBeUndefined();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
