import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CLONE_CARE } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function careOf(cloneCare: unknown) {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), cloneCare }));
  return found.kind === 'ok' ? found.value.cloneCare : undefined;
}

function configMessageOf(cloneCare: unknown): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), cloneCare }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key cloneCare', () => {
  it('[AD-CCC-01] a missing key, an empty section, given values and the file of the repository (valid)', () => {
    const bare = Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => key !== 'cloneCare'),
    );
    const none = decodeConfig(JSON.stringify(bare));
    expect(none.kind === 'ok' && !Object.hasOwn(none.value, 'cloneCare')).toBe(true);
    expect(careOf({})).toStrictEqual(DEFAULT_CLONE_CARE);
    const given = { everyHours: 2, mergedBranches: ['a/b-*', 'x'], mergedBranchDays: 3 };
    expect(careOf(given)).toStrictEqual(given);
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const real = decodeConfig(readFileSync(file, 'utf8'));
    expect(real.kind === 'ok' ? real.value.cloneCare : undefined).toStrictEqual({
      everyHours: 6,
      mergedBranches: [],
      mergedBranchDays: 7,
    });
  });

  it('[AD-CCC-02] a wrong section, number or pattern names its key (invalid)', () => {
    for (const value of [3, 'yes', null, []]) {
      expect(configMessageOf(value)).toBe('the config file has no valid cloneCare');
    }
    expect(configMessageOf({ everyHours: -1, mergedBranchDays: 0 })).toBe(
      'the config file has no valid cloneCare.everyHours, cloneCare.mergedBranchDays',
    );
    for (const mergedBranches of ['issue-*', [1], [''], ['--all'], ['a b'], ['*'], ['a*b']]) {
      expect(configMessageOf({ mergedBranches })).toBe(
        'the config file has no valid cloneCare.mergedBranches',
      );
    }
  });

  it('[AD-CCC-03] zero hours turn the care off and are valid, and an unknown inner key is refused and named (exceptional)', () => {
    expect(careOf({ everyHours: 0 })).toStrictEqual(DEFAULT_CLONE_CARE);
    expect(configMessageOf({ everyHours: 0, other: 1 })).toBe(
      'the config file has no valid cloneCare.other (an unknown key)',
    );
  });
});
