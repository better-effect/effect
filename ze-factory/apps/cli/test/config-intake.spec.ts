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

describe('config key intake: unit tests generated from this BDD description: Given the text of a config file with or without the key intake, When the start decodes the config, Then a missing key gives runnerTakes, skipIdlePass and blockersFirst as false, each flag that is present must be a boolean and is kept, a flag with another value names its own key, a section that is no object names intake, an unknown inner key is ignored, and the file of the repository gives all three flags as true (AD-CIN-01 to AD-CIN-03)', () => {
  it('[AD-CIN-01] a config with no intake key gives each flag false, and the file of the repository gives each true (valid)', () => {
    const bare = Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => key !== 'intake'),
    );
    const found = decodeConfig(JSON.stringify(bare));
    expect(found.kind === 'ok' ? found.value.intake : undefined).toStrictEqual(DEFAULT_INTAKE);
    expect(DEFAULT_INTAKE).toStrictEqual({
      runnerTakes: false,
      skipIdlePass: false,
      blockersFirst: false,
    });
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const real = decodeConfig(readFileSync(file, 'utf8'));
    expect(real.kind === 'ok' ? real.value.intake : undefined).toStrictEqual({
      runnerTakes: true,
      skipIdlePass: true,
      blockersFirst: true,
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
    expect(messageOf({ intake: { blockersFirst: 'first' } })).toBe(
      'the config file has no valid intake.blockersFirst',
    );
  });

  it('[AD-CIN-03] an empty section gives each flag false, one flag keeps the others at false, and an unknown inner key is ignored (exceptional)', () => {
    expect(intakeOf({ intake: {} })).toStrictEqual({
      runnerTakes: false,
      skipIdlePass: false,
      blockersFirst: false,
    });
    expect(intakeOf({ intake: { runnerTakes: true } })).toStrictEqual({
      runnerTakes: true,
      skipIdlePass: false,
      blockersFirst: false,
    });
    expect(intakeOf({ intake: { skipIdlePass: true, other: 7 } })).toStrictEqual({
      runnerTakes: false,
      skipIdlePass: true,
      blockersFirst: false,
    });
  });
});
