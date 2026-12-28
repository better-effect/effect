import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_INTAKE } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function intakeOf(patch: Record<string, unknown>) {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.intake : undefined;
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key intake', () => {
  it('[AD-CIN-01] a config with no intake key gives both flags false, and the file of the repository gives both true (valid)', () => {
    const bare = Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => key !== 'intake'),
    );
    const found = decodeConfig(JSON.stringify(bare));
    expect(found.kind === 'ok' ? found.value.intake : undefined).toStrictEqual(DEFAULT_INTAKE);
    expect(DEFAULT_INTAKE).toStrictEqual({ runnerTakes: false, skipIdlePass: false });
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const real = decodeConfig(readFileSync(file, 'utf8'));
    expect(real.kind === 'ok' ? real.value.intake : undefined).toStrictEqual({
      runnerTakes: true,
      skipIdlePass: true,
      batch: 10,
      setsKinds: true,
      readsOnce: true,
      clearsEvents: false,
    });
  });

  it('[AD-CIN-02] a section that is no object names intake, and a flag that is no boolean names its own key (invalid)', () => {
    for (const value of [3, 'yes', null, [], true]) {
      expect(messageOf({ intake: value })).toBe('the config file has no valid intake');
    }
    expect(messageOf({ intake: { runnerTakes: 'yes' } })).toBe(
      'the config file has no valid intake.runnerTakes',
    );
    expect(messageOf({ intake: { skipIdlePass: 1, runnerTakes: null } })).toBe(
      'the config file has no valid intake.runnerTakes, intake.skipIdlePass',
    );
  });

  it('[AD-CIN-03] an empty section gives both false, one flag keeps the other at false, and an unknown inner key is refused and named (exceptional)', () => {
    expect(intakeOf({ intake: {} })).toStrictEqual({ runnerTakes: false, skipIdlePass: false });
    expect(intakeOf({ intake: { runnerTakes: true } })).toStrictEqual({
      runnerTakes: true,
      skipIdlePass: false,
    });
    expect(intakeOf({ intake: { skipIdlePass: true } })).toStrictEqual({
      runnerTakes: false,
      skipIdlePass: true,
    });
    expect(messageOf({ intake: { skipIdlePass: true, other: 7 } })).toBe(
      'the config file has no valid intake.other (an unknown key)',
    );
  });

  it('[AD-CIN-04] batch is a whole number from 0, and any other value is refused by name (valid, invalid)', () => {
    for (const batch of [0, 10]) {
      expect(intakeOf({ intake: { batch } })).toStrictEqual({ ...DEFAULT_INTAKE, batch });
    }
    for (const batch of [-1, 1.5, '10', null]) {
      expect(messageOf({ intake: { batch } })).toBe('the config file has no valid intake.batch');
    }
  });

  it('[AD-CIN-5261-1] setsKinds, readsOnce and clearsEvents are kept as booleans, stay absent, and another value is refused by name (valid, invalid)', () => {
    expect(intakeOf({ intake: {} })).toStrictEqual(DEFAULT_INTAKE);
    for (const key of ['setsKinds', 'readsOnce', 'clearsEvents']) {
      for (const flag of [true, false]) {
        expect(intakeOf({ intake: { [key]: flag } })).toStrictEqual({
          ...DEFAULT_INTAKE,
          [key]: flag,
        });
      }
      for (const wrong of ['yes', 1, null]) {
        expect(messageOf({ intake: { [key]: wrong } })).toBe(
          `the config file has no valid intake.${key}`,
        );
      }
    }
  });
});
