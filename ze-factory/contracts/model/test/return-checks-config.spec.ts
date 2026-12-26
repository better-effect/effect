import { describe, expect, it } from '@rstest/core';
import { PLAN_RUN_MODES, PROOF_BRANCH_WORDS } from '../src/return-checks-config.ts';

const BRANCH = new RegExp(`^(?:${PROOF_BRANCH_WORDS})$`, 'u');

describe('names of the checks against returns: unit tests generated from this BDD description: Given the words of a proof branch and the modes of the plan run check, When a caller matches a branch or lists the modes, Then the branch of one run of one issue matches (RCWN-01), a branch with another shape does not (RCWN-02), and the modes are frozen and begin with off (RCWN-03)', () => {
  it('[RCWN-01] the branch of a run matches (valid)', () => {
    expect(BRANCH.test('zf-plan/issue-12/20261226T0100-valmac@1_a')).toBe(true);
  });

  it('[RCWN-02] no run, no number, a second folder, an option word and a parent folder do not match (invalid)', () => {
    for (const branch of [
      '',
      'zf-plan/issue-12',
      'zf-plan/issue-x/run',
      'zf-plan/issue-12/run/more',
      'zf-plan/issue-12/-run',
      'zf-plan/issue-12/..',
      'zf-gates/issue-12/run',
    ]) {
      expect(BRANCH.test(branch)).toBe(false);
    }
  });

  it('[RCWN-03] the modes are frozen, and the first one is off (exceptional)', () => {
    expect(PLAN_RUN_MODES).toStrictEqual(['off', 'note', 'refuse']);
    expect(Object.isFrozen(PLAN_RUN_MODES)).toBe(true);
  });
});
