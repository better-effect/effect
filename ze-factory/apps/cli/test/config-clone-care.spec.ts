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

function messageOf(cloneCare: unknown): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), cloneCare }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key cloneCare: unit tests generated from this BDD description: Given the text of a config file with or without the key cloneCare, When the start decodes the config, Then a missing key gives no care, an empty section gives zero hours, no pattern and 7 days, given values are kept, and the file of the repository gives 6 hours and its two patterns (AD-CCC-01), a value of a wrong type or a pattern that git could read as an option names its key (AD-CCC-02), and zero hours are valid and an unknown inner key is ignored (AD-CCC-03)', () => {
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
      mergedBranches: ['issue-*', 'worktree-agent-*'],
      mergedBranchDays: 7,
    });
  });

  it('[AD-CCC-02] a wrong section, number or pattern names its key (invalid)', () => {
    for (const value of [3, 'yes', null, []]) {
      expect(messageOf(value)).toBe('the config file has no valid cloneCare');
    }
    expect(messageOf({ everyHours: -1, mergedBranchDays: 0 })).toBe(
      'the config file has no valid cloneCare.everyHours, cloneCare.mergedBranchDays',
    );
    for (const mergedBranches of ['issue-*', [1], [''], ['--all'], ['a b'], ['*'], ['a*b']]) {
      expect(messageOf({ mergedBranches })).toBe(
        'the config file has no valid cloneCare.mergedBranches',
      );
    }
  });

  it('[AD-CCC-03] zero hours turn the care off and are valid, and an unknown inner key is ignored (exceptional)', () => {
    expect(careOf({ everyHours: 0, other: 1 })).toStrictEqual(DEFAULT_CLONE_CARE);
  });
});
