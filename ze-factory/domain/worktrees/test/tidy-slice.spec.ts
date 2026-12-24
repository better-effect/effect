import { describe, expect, it } from '@rstest/core';
import type { WorktreeEntry } from '@better-effect/zf-ports';
import { isTidyCandidate, sliceFrom } from '../src/tidy-slice.ts';

const ROOT = '/main/.worktrees';
const LEGACY = '/main/.git/scratch-worktrees';
const SHAPE = { root: ROOT, legacyRoot: LEGACY };

function entry(path: string, branch?: string): WorktreeEntry {
  return { path, head: 'a'.repeat(40), branch };
}

describe('worktree tidy slice: unit tests generated from this BDD description: Given the list of the worktrees of a clone and a bound for one pass, When the cleanup picks the worktrees of the director and the slice of this pass, Then a worktree named <state>-<n>, a room and a detached scratch worktree are candidates, any other worktree is not, the slice has at most the bound and goes on after the cursor, it wraps to the start, and an empty list or a bound of 0 gives an empty slice (ADTS-01 to ADTS-06)', () => {
  it('[ADTS-01] a slot worktree, a room and a detached scratch worktree of a run are candidates (valid)', () => {
    expect(isTidyCandidate(SHAPE, entry(`${ROOT}/red-12`, 'issue-12'))).toBe(true);
    expect(isTidyCandidate(SHAPE, entry(`${ROOT}/code-review-7-2`))).toBe(true);
    expect(isTidyCandidate(SHAPE, entry(`${ROOT}/scratch/slot-w1/room`))).toBe(true);
    expect(
      isTidyCandidate(SHAPE, entry(`${ROOT}/scratch/octo-mbp-w1@20261218T090000Z/plan-5-scratch`)),
    ).toBe(true);
  });

  it('[ADTS-02] a development worktree, a path outside the folder and a scratch worktree on a branch are no candidates (invalid)', () => {
    expect(isTidyCandidate(SHAPE, entry(`${ROOT}/docs`, 'docs'))).toBe(false);
    expect(isTidyCandidate(SHAPE, entry(`${ROOT}/green-1493-w10x`))).toBe(false);
    expect(isTidyCandidate(SHAPE, entry('/elsewhere/red-12'))).toBe(false);
    expect(isTidyCandidate(SHAPE, entry(`${ROOT}/scratch/run-1/plan-5-scratch`, 'topic'))).toBe(
      false,
    );
    expect(isTidyCandidate(SHAPE, entry(`${ROOT}/sub/red-12`))).toBe(false);
  });

  it('[ADTS-03] the slice holds at most the bound and starts at the first path after the cursor (valid)', () => {
    const paths = ['d', 'a', 'c', 'b', 'e'];
    expect(sliceFrom(paths, undefined, 2).take).toStrictEqual(['a', 'b']);
    expect(sliceFrom(paths, 'b', 2)).toStrictEqual({ take: ['c', 'd'], next: 'd', wrapped: false });
  });

  it('[ADTS-04] the slice wraps to the start and tells that the end was reached (valid)', () => {
    const paths = ['a', 'b', 'c'];
    expect(sliceFrom(paths, 'b', 2)).toStrictEqual({ take: ['c', 'a'], next: 'a', wrapped: true });
    expect(sliceFrom(paths, 'z', 2).take).toStrictEqual(['a', 'b']);
  });

  it('[ADTS-05] a bound over the count takes each path once and a bound of 0 takes none (invalid)', () => {
    expect(sliceFrom(['a', 'b'], undefined, 10).take).toStrictEqual(['a', 'b']);
    expect(sliceFrom(['a', 'b'], undefined, 0)).toStrictEqual({
      take: [],
      next: undefined,
      wrapped: false,
    });
  });

  it('[ADTS-06] an empty list gives an empty slice and keeps the cursor (exceptional)', () => {
    expect(sliceFrom([], 'x', 5)).toStrictEqual({ take: [], next: 'x', wrapped: false });
  });
});
