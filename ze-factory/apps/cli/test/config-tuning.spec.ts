import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_TUNING } from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const TUNING_KEYS = Object.keys(DEFAULT_TUNING);

function invalidText(keys: string): string {
  return `the config file has no valid ${keys}`;
}

function tuningOf(config: DirectorConfig): Record<string, unknown> {
  return Object.fromEntries(TUNING_KEYS.map((key) => [key, Reflect.get(config, key)]));
}

function problemOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

function withoutTuning(): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => !TUNING_KEYS.includes(key)),
    ),
  );
}

describe('config tuning keys: unit tests generated from this BDD description: Given the text of a config file with none of the tuning keys, When the start decodes the config, Then every tuning field holds the default of today, and the two keys of the submit check of a send take a whole number from 1 up with no ceiling (AD-CFT-15)', () => {
  it('[AD-CFT-01] a config with no tuning key decodes to the default tuning and the other fields stay as written (valid)', () => {
    expect(TUNING_KEYS).toContain('breakers');
    const found = decodeConfig(withoutTuning());
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    const tuning = Object.fromEntries(
      TUNING_KEYS.map((key) => [key, Reflect.get(found.value, key)]),
    );
    expect(tuning).toStrictEqual(DEFAULT_TUNING);
    expect(found.value).toStrictEqual(sampleConfig());
  });

  it('[AD-CFT-02] a config with every tuning key given decodes each value as written (valid)', () => {
    const given = {
      breakers: {
        environmentFailures: { count: 7, windowMinutes: 40, scaleWithWorkers: true },
        gateFaultsInRow: 3,
        coreDownSeconds: 90,
        holdBaseSeconds: 30,
        holdMaxMinutes: 20,
        vendorBaseMinutes: 10,
        vendorMaxMinutes: 100,
        vendorAgentErrorSlots: 1,
        vendorAgentErrorWindowMinutes: 25,
        slotParkBaseMinutes: 5,
        slotParkMaxHours: 3,
        jobParkBaseMinutes: 45,
        holdEscalateHours: 6,
        probeQuietMinutes: 20,
      },
      retention: {
        runFolderDays: 10,
        failedRunFolderDays: 20,
        scratchKeepDays: 3,
        eventsRotateMb: 20,
        eventsKeep: 4,
      },
      disk: { minFreeGb: 30 },
      git: {
        callSeconds: 30,
        fetchSeconds: 90,
        listSeconds: 25,
        listTries: 2,
        pushMinutes: 20,
        direct: true,
      },
      gates: { preflight: { limitMinutes: 100, hangMinutes: 10 }, lint: { limitMinutes: 15 } },
      sessions: {
        notReadySeconds: 200,
        startSeconds: 100,
        startTries: 3,
        endRounds: 4,
        submitTries: 9,
        submitWaitSeconds: 600,
      },
      tracker: { callSeconds: 45, rereadLeftBlockers: true },
      measureMinutes: 7,
      base: {
        follow: false,
        maxLagHours: 6,
        installOnMove: false,
        selfUpdateStop: 'drain',
        selfUpdateWaitMinutes: 5,
      },
    };
    const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...given }));
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    expect(tuningOf(found.value)).toStrictEqual({
      ...given,
      gates: {
        preflight: { limitMinutes: 100, hangMinutes: 10 },
        lint: { limitMinutes: 15, hangMinutes: 5 },
      },
    });
  });

  it('[AD-CFT-03] the real config file decodes with no problem and differs from the defaults only in the count of the environment failures, which is off, the preflight hang time, the limit of the gate lint-types, the bound of the self update drain, the reload of the team without a restart, the direct start of git and the second read of a blocker list (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    expect(tuningOf(found.value)).toStrictEqual({
      ...DEFAULT_TUNING,
      breakers: {
        ...DEFAULT_TUNING.breakers,
        environmentFailures: { ...DEFAULT_TUNING.breakers.environmentFailures, count: 0 },
      },
      gates: {
        preflight: { limitMinutes: 120, hangMinutes: 15 },
        'lint-types': { limitMinutes: 10, hangMinutes: 5 },
      },
      base: {
        ...DEFAULT_TUNING.base,
        selfUpdateDrainMinutes: 30,
        hotReloadTeam: true,
        selfUpdateQuietMinutes: 10,
        selfUpdateMaxWaitMinutes: 30,
        hotReloadConfig: true,
      },
      git: { ...DEFAULT_TUNING.git, direct: true },
      tracker: { ...DEFAULT_TUNING.tracker, rereadLeftBlockers: true },
    });
  });

  it('[AD-CFT-04] maxWorkers is no tuning key: a config that still holds it decodes, whatever its value, and the config has no such field (valid)', () => {
    expect(TUNING_KEYS).not.toContain('maxWorkers');
    expect(problemOf({ maxWorkers: 0 })).toBeUndefined();
    expect(problemOf({ maxWorkers: 500 })).toBeUndefined();
    expect(problemOf({ maxWorkers: '9' })).toBeUndefined();
    const found = decodeConfig(JSON.stringify({ ...sampleConfig(), maxWorkers: 9 }));
    expect(found.kind === 'ok' ? Object.keys(found.value) : []).not.toContain('maxWorkers');
  });

  it('[AD-CFT-05] breakers that is not a record is refused by name (invalid)', () => {
    expect(problemOf({ breakers: 5 })).toBe(invalidText('breakers'));
    expect(problemOf({ breakers: [1] })).toBe(invalidText('breakers'));
    expect(problemOf({ retention: null })).toBe(invalidText('retention'));
  });

  it('[AD-CFT-06] a wrong breaker value names its dotted key, also in the nested record (invalid)', () => {
    expect(problemOf({ breakers: { holdBaseSeconds: 'x' } })).toBe(
      invalidText('breakers.holdBaseSeconds'),
    );
    expect(problemOf({ breakers: { environmentFailures: { count: -1 } } })).toBe(
      invalidText('breakers.environmentFailures.count'),
    );
    expect(problemOf({ breakers: { vendorAgentErrorSlots: 0 } })).toBe(
      invalidText('breakers.vendorAgentErrorSlots'),
    );
    expect(problemOf({ breakers: { vendorAgentErrorWindowMinutes: 'x' } })).toBe(
      invalidText('breakers.vendorAgentErrorWindowMinutes'),
    );
    expect(problemOf({ breakers: { environmentFailures: 3 } })).toBe(
      invalidText('breakers.environmentFailures'),
    );
    expect(problemOf({ breakers: { environmentFailures: { scaleWithWorkers: 'yes' } } })).toBe(
      invalidText('breakers.environmentFailures.scaleWithWorkers'),
    );
  });

  it('[AD-CFT-07] a gate time that is not a number is refused by the gate name (invalid)', () => {
    expect(problemOf({ gates: { preflight: { limitMinutes: 'x' } } })).toBe(
      invalidText('gates.preflight.limitMinutes'),
    );
    expect(problemOf({ gates: { preflight: 5 } })).toBe(invalidText('gates.preflight'));
    expect(problemOf({ gates: 'x' })).toBe(invalidText('gates'));
  });

  it('[AD-CFT-08] a gate with a name that no code knows is accepted and gets the default times for a missing key (valid)', () => {
    const found = decodeConfig(
      JSON.stringify({ ...sampleConfig(), gates: { 'my gate': { hangMinutes: 2 } } }),
    );
    expect(found.kind === 'ok' ? found.value.gates : undefined).toStrictEqual({
      'my gate': { limitMinutes: 120, hangMinutes: 2 },
    });
  });

  it('[AD-CFT-09] negative and fractional values are refused, and a value above the old ceilings passes (exceptional)', () => {
    expect(problemOf({ disk: { minFreeGb: -1 } })).toBe(invalidText('disk.minFreeGb'));
    expect(problemOf({ git: { callSeconds: 1.5 } })).toBe(invalidText('git.callSeconds'));
    expect(problemOf({ git: { direct: 'yes' } })).toBe(invalidText('git.direct'));
    expect(problemOf({ measureMinutes: 10_081 })).toBeUndefined();
    expect(problemOf({ retention: { runFolderDays: 3651 } })).toBeUndefined();
    expect(problemOf({ base: { maxLagHours: 721 } })).toBeUndefined();
    expect(problemOf({ disk: { minFreeGb: 10_001 }, measureMinutes: 99_999_999 })).toBeUndefined();
  });

  it('[AD-CFT-4976-1] git.listSeconds is 20 and git.listTries is 3 by default, and each takes a whole number from 1 up only (valid, invalid)', () => {
    const plain = decodeConfig(withoutTuning());
    expect(plain.kind === 'ok' ? plain.value.git : undefined).toMatchObject({
      listSeconds: 20,
      listTries: 3,
    });
    for (const key of ['listSeconds', 'listTries']) {
      expect(problemOf({ git: { [key]: 1 } })).toBeUndefined();
      for (const bad of [0, 1.5, '3', null]) {
        expect(problemOf({ git: { [key]: bad } })).toBe(invalidText(`git.${key}`));
      }
    }
  });

  it('[AD-CFT-10] eventsKeep 51 and 5000 pass and 0 is refused (invalid)', () => {
    expect(problemOf({ retention: { eventsKeep: 51 } })).toBeUndefined();
    expect(problemOf({ retention: { eventsKeep: 5000 } })).toBeUndefined();
    expect(problemOf({ retention: { eventsKeep: 0 } })).toBe(invalidText('retention.eventsKeep'));
  });

  it('[AD-CFT-11] base.follow and base.installOnMove take a boolean only (invalid)', () => {
    expect(problemOf({ base: { follow: 'yes' } })).toBe(invalidText('base.follow'));
    expect(problemOf({ base: { installOnMove: 1 } })).toBe(invalidText('base.installOnMove'));
    expect(problemOf({ base: { follow: false } })).toBeUndefined();
  });

  it('[AD-CFT-14] base.selfUpdateDrainMinutes is absent by default, takes any whole number from 1 up with no ceiling, and refuses 0, a fraction and a text (valid, invalid, exceptional)', () => {
    const baseOf = (value: unknown): unknown => {
      const found = decodeConfig(
        JSON.stringify({ ...sampleConfig(), base: { selfUpdateDrainMinutes: value } }),
      );
      return found.kind === 'ok' ? found.value.base.selfUpdateDrainMinutes : 'refused';
    };
    const plain = decodeConfig(JSON.stringify(sampleConfig()));
    expect(plain.kind === 'ok' && plain.value.base.selfUpdateDrainMinutes).toBeUndefined();
    expect(baseOf(30)).toBe(30);
    expect(baseOf(10_000_000)).toBe(10_000_000);
    expect(baseOf(0)).toBe('refused');
    expect(baseOf(1.5)).toBe('refused');
    expect(baseOf('30')).toBe('refused');
    expect(problemOf({ base: { selfUpdateDrainMinutes: 0 } })).toBe(
      invalidText('base.selfUpdateDrainMinutes'),
    );
  });

  it('[AD-CFT-16] base.selfUpdateStop is resume by default, takes resume or drain only, and base.selfUpdateWaitMinutes is 10 by default and takes a whole number from 1 up (valid, invalid, exceptional)', () => {
    const plain = decodeConfig(JSON.stringify(sampleConfig()));
    expect(plain.kind === 'ok' && plain.value.base.selfUpdateStop).toBe('resume');
    expect(plain.kind === 'ok' && plain.value.base.selfUpdateWaitMinutes).toBe(10);
    const given = decodeConfig(
      JSON.stringify({
        ...sampleConfig(),
        base: { selfUpdateStop: 'drain', selfUpdateWaitMinutes: 3 },
      }),
    );
    expect(given.kind === 'ok' && given.value.base.selfUpdateStop).toBe('drain');
    expect(given.kind === 'ok' && given.value.base.selfUpdateWaitMinutes).toBe(3);
    for (const bad of ['now', '', 1, null]) {
      expect(problemOf({ base: { selfUpdateStop: bad } })).toBe(invalidText('base.selfUpdateStop'));
    }
    for (const bad of [0, 1.5, '10']) {
      expect(problemOf({ base: { selfUpdateWaitMinutes: bad } })).toBe(
        invalidText('base.selfUpdateWaitMinutes'),
      );
    }
  });

  it('[AD-CFT-17] base.hotReload is absent by default, and with it on base.hotReloadWaitMinutes is 10 by default; base.hotReloadTeam follows base.hotReload when it is absent; a text for the one and a 0 for the other are refused (valid, invalid)', () => {
    const baseOf = (base: Record<string, unknown>): unknown => {
      const found = decodeConfig(JSON.stringify({ ...sampleConfig(), base }));
      return found.kind === 'ok' ? found.value.base : undefined;
    };
    expect(baseOf({})).toStrictEqual(DEFAULT_TUNING.base);
    expect(baseOf({ hotReload: false })).toStrictEqual(DEFAULT_TUNING.base);
    expect(baseOf({ hotReload: true })).toMatchObject({
      hotReload: true,
      hotReloadWaitMinutes: 10,
    });
    expect(baseOf({ hotReload: true, hotReloadWaitMinutes: 2 })).toMatchObject({
      hotReloadWaitMinutes: 2,
    });
    expect(baseOf({ hotReload: false, hotReloadTeam: true })).toStrictEqual({
      ...DEFAULT_TUNING.base,
      hotReloadTeam: true,
    });
    expect(baseOf({ hotReload: true, hotReloadTeam: false })).toMatchObject({
      hotReloadTeam: false,
    });
    expect(problemOf({ base: { hotReloadTeam: 1 } })).toBe(invalidText('base.hotReloadTeam'));
    expect(problemOf({ base: { hotReload: 'yes' } })).toBe(invalidText('base.hotReload'));
    expect(problemOf({ base: { hotReloadWaitMinutes: 0 } })).toBe(
      invalidText('base.hotReloadWaitMinutes'),
    );
  });

  it('[AD-CFT-15] sessions.submitTries and sessions.submitWaitSeconds default to 2 and 10, take any whole number from 1 up with no ceiling, and refuse 0, a fraction and a text (valid, invalid, exceptional)', () => {
    const plain = decodeConfig(JSON.stringify(sampleConfig()));
    expect(plain.kind === 'ok' && plain.value.sessions.submitTries).toBe(2);
    expect(plain.kind === 'ok' && plain.value.sessions.submitWaitSeconds).toBe(10);
    expect(
      problemOf({ sessions: { submitTries: 50_000, submitWaitSeconds: 86_400 } }),
    ).toBeUndefined();
    expect(problemOf({ sessions: { submitTries: 0 } })).toBe(invalidText('sessions.submitTries'));
    expect(problemOf({ sessions: { submitWaitSeconds: 2.5 } })).toBe(
      invalidText('sessions.submitWaitSeconds'),
    );
    expect(problemOf({ sessions: { submitTries: '2' } })).toBe(invalidText('sessions.submitTries'));
  });

  it('[AD-CFT-12] several wrong keys are all named in the order of the file (exceptional)', () => {
    expect(
      problemOf({
        measureMinutes: 0,
        tracker: { callSeconds: 0, rereadLeftBlockers: 1 },
        disk: [],
      }),
    ).toBe(invalidText('disk, tracker.callSeconds, tracker.rereadLeftBlockers, measureMinutes'));
  });

  it('[AD-CFT-13] a section with only some keys keeps the default for each missing key (valid)', () => {
    const found = decodeConfig(
      JSON.stringify({ ...sampleConfig(), sessions: { startTries: 5 }, git: {} }),
    );
    const config = found.kind === 'ok' ? found.value : undefined;
    expect(config?.sessions).toStrictEqual({ ...DEFAULT_TUNING.sessions, startTries: 5 });
    expect(config?.git).toStrictEqual(DEFAULT_TUNING.git);
  });

  it('[AD-CFT-30] base.selfUpdateQuietMinutes and base.hotReloadConfig are absent by default and with their off values; the longest wait is 60 by default and comes only with a quiet time; wrong values are refused (valid, invalid, exceptional)', () => {
    const baseOf = (base: Record<string, unknown>): unknown => {
      const found = decodeConfig(JSON.stringify({ ...sampleConfig(), base }));
      return found.kind === 'ok' ? found.value.base : undefined;
    };
    expect(
      baseOf({ selfUpdateQuietMinutes: 0, selfUpdateMaxWaitMinutes: 9, hotReloadConfig: false }),
    ).toStrictEqual(DEFAULT_TUNING.base);
    expect(baseOf({ selfUpdateQuietMinutes: 25, hotReloadConfig: true })).toStrictEqual({
      ...DEFAULT_TUNING.base,
      selfUpdateQuietMinutes: 25,
      selfUpdateMaxWaitMinutes: 60,
      hotReloadConfig: true,
    });
    for (const [key, bad] of [
      ['selfUpdateQuietMinutes', -1],
      ['selfUpdateMaxWaitMinutes', 0],
      ['hotReloadConfig', 'yes'],
    ] as const) {
      expect(problemOf({ base: { [key]: bad } })).toBe(invalidText(`base.${key}`));
    }
  });
});
