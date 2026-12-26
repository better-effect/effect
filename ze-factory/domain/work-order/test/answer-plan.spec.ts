import { describe, expect, it } from '@rstest/core';
import { sampleOrder } from '@better-effect/zf-testkit';
import { mergedInOrder, plannedOf, treeGroupsOf, treeKeyOf } from '../src/answer-plan.ts';
import type { InputRequest } from '../src/request-kinds.ts';

const TREE = { path: '/t', branch: null, detached: true, baseSha: 'a' };
const WITH = sampleOrder({ pull: null, worktree: TREE });
const BARE = sampleOrder({ pull: null, worktree: null });
const SPECS = { kind: 'run-tests', specs: ['a.spec.ts'] } as const;
const LINT = { kind: 'run-target', project: 'cli', target: 'lint' } as const;
const SHA = 'd'.repeat(40);

describe('the trees of one answer: unit tests generated from this BDD description: Given the requests of one answer, When the director plans them, Then two requests get the same key exactly when they may stand on the same worktree, the groups keep the order of the requests, and the steps come back in the order of the plan (ANSP-01 to ANSP-05)', () => {
  it('[ANSP-01] requests with no patch, no base and no commit stand on the tree of the order (valid)', () => {
    expect(treeKeyOf(WITH, SPECS)).toBe('order');
    expect(treeKeyOf(WITH, LINT)).toBe('order');
    expect(treeKeyOf(BARE, SPECS)).toBe('scratch origin/main');
  });

  it('[ANSP-02] a patched target on main has a tree of its own, and a patched spec shares the scratch of its base (valid)', () => {
    const base = 'origin/main';
    expect(treeKeyOf(BARE, { ...LINT, base, patch: 'p' })).toBe('patched origin/main');
    expect(treeKeyOf(BARE, { ...SPECS, base, patch: 'p' })).toBe('scratch origin/main');
    expect(treeKeyOf(BARE, { kind: 'scratch-worktree', base })).toBe('scratch origin/main');
    expect(treeKeyOf(BARE, { ...LINT, base: 'issue-branch', patch: 'p' })).toBe(
      'scratch issue-branch',
    );
  });

  it('[ANSP-03] a short and a full name of one commit give one key, and with a worktree a commit counts as the tree of the order, which can stand there (exceptional)', () => {
    const short = treeKeyOf(BARE, { ...SPECS, at: SHA.slice(0, 7) });
    expect(treeKeyOf(BARE, { ...SPECS, at: SHA })).toBe(short);
    expect(treeKeyOf(WITH, { ...SPECS, at: SHA })).toBe('order');
  });

  it('[ANSP-04] the groups hold each request once in the order of the plan, and no request gives no group (valid, invalid)', () => {
    const requests: readonly InputRequest[] = [
      SPECS,
      { ...LINT, base: 'origin/main', patch: 'p' },
      LINT,
    ];
    const groups = treeGroupsOf(WITH, plannedOf(requests, 1));
    expect(groups.map((group) => group.map(({ slot }) => slot.ordinal))).toStrictEqual([
      [1, 3],
      [2],
    ]);
    expect(treeGroupsOf(WITH, [])).toStrictEqual([]);
  });

  it('[ANSP-05] the reads and the runs come back in the order of the plan (valid)', () => {
    const planned = plannedOf([SPECS, { kind: 'issue', number: 1 }, LINT], 1);
    expect(mergedInOrder(planned, { reads: ['read'], serial: ['one', 'two'] })).toStrictEqual([
      'one',
      'read',
      'two',
    ]);
  });
});
