import { describe, expect, it } from '@rstest/core';
import type { WorkState } from '@better-effect/zf-model';
import { reviewTreePathOf, worktreePlan } from '../src/index.ts';
import type { WorktreeFacts } from '../src/index.ts';

const ROOT = '/main/.worktrees';
const ISSUE = 12;
const REVIEWS: readonly WorkState[] = ['red-review', 'code-review'];

function plannedPath(state: WorkState, taken: readonly string[] = []): string | undefined {
  const facts: WorktreeFacts = {
    state,
    issue: ISSUE,
    branch: 'issue-12',
    root: ROOT,
    local: undefined,
    remoteSha: undefined,
    pull: { number: 7, headSha: 'a'.repeat(40) },
    taken: new Set(taken),
    continued: undefined,
  };
  const plan = worktreePlan(facts);
  return plan.kind === 'add' ? plan.add.path : undefined;
}

describe('the folder of a review worktree: unit tests generated from this BDD description: Given a review run with no worktree yet, When the director asks for the folder that its worktree gets, Then the answer is the folder of the worktree plan (WRTP-01), a state that is no review has none (WRTP-02), and a name that is taken makes the plan take another folder than the answer (WRTP-03)', () => {
  it('[WRTP-01] a review gets the folder that the worktree plan makes (valid)', () => {
    for (const state of REVIEWS) {
      const found = reviewTreePathOf(ROOT, { state, issue: ISSUE });
      expect(found).toBe(`${ROOT}/${state}-12`);
      expect(plannedPath(state)).toBe(found);
    }
  });

  it('[WRTP-02] a state that is no review has no such folder (invalid)', () => {
    for (const state of [
      'plan',
      'plan-review',
      'red',
      'green',
      'merge',
      'decide',
      'job',
    ] as const) {
      expect(reviewTreePathOf(ROOT, { state, issue: ISSUE })).toBeUndefined();
    }
  });

  it('[WRTP-03] a taken name moves the plan to a suffix and the answer stays the base name (exceptional)', () => {
    expect(plannedPath('red-review', ['red-review-12'])).toBe(`${ROOT}/red-review-12-2`);
    expect(reviewTreePathOf(ROOT, { state: 'red-review', issue: ISSUE })).toBe(
      `${ROOT}/red-review-12`,
    );
  });
});
