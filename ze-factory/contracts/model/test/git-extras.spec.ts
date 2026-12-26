import { describe, expect, it } from '@rstest/core';
import { DEFAULT_TUNING, gitExtrasOf } from '../src/index.ts';

describe('git extras of the config: unit tests generated from this BDD description: Given the git times of the config and the default branch that the start read, When the extras of a git port are made, Then they hold the times and the branch (ADGE-01), a branch that is missing or empty is left out (ADGE-02), and the times are the ones of the config object and not a copy of the defaults (ADGE-03)', () => {
  it('[ADGE-01] the extras hold the git times and the default branch (valid)', () => {
    expect(gitExtrasOf(DEFAULT_TUNING, 'trunk')).toStrictEqual({
      times: DEFAULT_TUNING.git,
      defaultBranch: 'trunk',
    });
  });

  it('[ADGE-02] a missing or an empty default branch is left out of the extras (invalid, exceptional)', () => {
    expect(gitExtrasOf(DEFAULT_TUNING, undefined)).toStrictEqual({ times: DEFAULT_TUNING.git });
    const empty = gitExtrasOf(DEFAULT_TUNING, '');
    expect(Object.hasOwn(empty, 'defaultBranch')).toBe(false);
  });

  it('[ADGE-03] the times of a changed config reach the extras as they are (valid)', () => {
    const git = { callSeconds: 9, fetchSeconds: 8, listSeconds: 6, listTries: 2, pushMinutes: 7 };
    expect(gitExtrasOf({ git }, 'main').times).toStrictEqual(git);
  });
});
