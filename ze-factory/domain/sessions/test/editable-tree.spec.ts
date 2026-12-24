import { describe, expect, it } from '@rstest/core';
import { sampleRun } from '@better-effect/zf-testkit';
import { editableTreeOf, editsCode } from '../src/editable-tree.ts';

const TREE = {
  path: '/main/.worktrees/issue-3562',
  name: 'issue-3562',
  branch: 'issue-3562',
  detached: false,
  scratch: false,
  madeByThisRun: true,
} as const;

describe('editable tree: unit tests generated from this BDD description: Given the run record of an order, When the sessions ask which worktree the model may edit, Then a red or green run with a real worktree names the path of that worktree (EDT-01), a run of any other stage names none (EDT-02), a scratch worktree or no worktree names none (EDT-03), and a decide or job run names none (EDT-04). Given the same run record, When the sessions ask if the stage edits code, Then red and green say yes whatever the worktree (EDT-05), and every other stage says no (EDT-06)', () => {
  it('[EDT-01] a red or green run with a real worktree names its path (valid)', () => {
    for (const state of ['red', 'green'] as const) {
      expect(editableTreeOf(sampleRun({ state, worktree: TREE }))).toBe(TREE.path);
    }
  });

  it('[EDT-02] a plan, a review or a merge run names no worktree (invalid)', () => {
    for (const state of ['plan', 'plan-review', 'red-review', 'code-review', 'merge'] as const) {
      expect(editableTreeOf(sampleRun({ state, worktree: TREE }))).toBeUndefined();
    }
  });

  it('[EDT-03] a scratch worktree and no worktree name none (invalid, exceptional)', () => {
    expect(
      editableTreeOf(sampleRun({ state: 'green', worktree: { ...TREE, scratch: true } })),
    ).toBeUndefined();
    expect(editableTreeOf(sampleRun({ state: 'green', worktree: null }))).toBeUndefined();
  });

  it('[EDT-04] a decide or job run names no worktree (exceptional)', () => {
    for (const state of ['decide', 'job'] as const) {
      expect(editableTreeOf(sampleRun({ state, worktree: TREE }))).toBeUndefined();
    }
  });

  it('[EDT-05] a red or green run edits code, with a real worktree or with none (valid)', () => {
    for (const state of ['red', 'green'] as const) {
      expect(editsCode(sampleRun({ state, worktree: TREE }))).toBe(true);
      expect(editsCode(sampleRun({ state, worktree: null }))).toBe(true);
    }
  });

  it('[EDT-06] a plan, a review, a merge, a decide or a job run edits no code (invalid)', () => {
    for (const state of [
      'plan',
      'plan-review',
      'red-review',
      'code-review',
      'merge',
      'decide',
      'job',
    ] as const) {
      expect(editsCode(sampleRun({ state }))).toBe(false);
    }
  });
});
