import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { headIsOnlyMainMerge, tryMerge } from '../src/main-merge.ts';
import type { MergedMain } from '../src/main-merge.ts';
import { holdsWork, inspectWork } from '../src/leftover-work.ts';
import { catchUpOf } from '../src/worktree.ts';

const PATH = '/main/.worktrees/green-12';
const BASE = 'origin/main';
const HEAD = 'a'.repeat(40);
const MERGED = 'b'.repeat(40);
const INPUT = Object.freeze({ path: PATH, base: BASE, behind: 3 });

async function valueOf<A>(operation: Op<A, unknown>): Promise<A> {
  const result = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`ended as ${result.kind}`));
}

function gitOf(over: Parameters<typeof fakeGit>[0] = {}): FakeGit {
  return fakeGit({
    head: HEAD,
    mergedCommits: { [`${HEAD}|${BASE}`]: { sha: MERGED, conflicts: [] } },
    ...over,
  });
}

async function merged(git: FakeGit, behind = 3): Promise<MergedMain | undefined> {
  const tried = await valueOf(tryMerge(git, { ...INPUT, behind }));
  return tried.kind === 'merged' ? tried.merged : undefined;
}

function methods(git: FakeGit): readonly string[] {
  return git.calls.map((call) => call.method);
}

describe('clean merge of main: unit tests generated from this BDD description: Given a worktree with commits of its own that is behind main, When the runner catches it up, Then a merge with no conflict is made as a commit and the worktree moves to it by fast-forward, a changed file that main did not touch stays, and a conflict, an operation in progress or a failed git call leaves the worktree as it is', () => {
  it('[ADMM-01] a clean merge is committed and the worktree moves to the merge commit (valid)', async () => {
    const git = gitOf();
    expect(await merged(git)).toStrictEqual({ sha: MERGED, commits: 3 });
    expect(git.calls.at(-1)).toMatchObject({ method: 'merge', args: [PATH, MERGED, 'ff-only'] });
  });

  it('[ADMM-02] a merge with a conflict moves nothing: the conflict stays with the session (invalid)', async () => {
    const git = gitOf({
      mergedCommits: { [`${HEAD}|${BASE}`]: { sha: MERGED, conflicts: ['a.ts'] } },
    });
    expect(await merged(git)).toBeUndefined();
    expect(methods(git)).not.toContain('merge');
  });

  it('[ADMM-03] an operation in progress stops the merge before any commit is made (invalid)', async () => {
    const git = gitOf({ operation: 'merge' });
    expect(await merged(git)).toBeUndefined();
    expect(methods(git)).not.toContain('mergedCommit');
  });

  it('[ADMM-12] a changed file does not stop the merge: the fast-forward of git keeps it, and a refused fast-forward leaves the worktree as it is (valid, invalid)', async () => {
    expect(await merged(gitOf({ status: [' M a.ts'] }))).toStrictEqual({ sha: MERGED, commits: 3 });
    expect(await merged(gitOf({ status: [' M a.ts'], merge: 'conflict' }))).toBeUndefined();
  });

  it('[ADMM-13] a merge of main with a conflict names each conflicted file beside the refusal (invalid)', async () => {
    const git = gitOf({
      commits: 4,
      mergedCommits: { [`${HEAD}|${BASE}`]: { sha: MERGED, conflicts: ['a.ts', 'b.ts'] } },
      merge: 'conflict',
    });
    expect(await valueOf(catchUpOf(git, PATH, BASE))).toStrictEqual({
      behindMain: 4,
      catchUpRefused: BASE,
      mainConflicts: ['a.ts', 'b.ts'],
    });
  });

  it('[ADMM-04] a worktree that is not behind, or whose distance is unknown, is not read at all (invalid)', async () => {
    const git = gitOf();
    expect(await merged(git, 0)).toBeUndefined();
    expect(await valueOf(tryMerge(git, { ...INPUT, behind: undefined }))).toStrictEqual({
      kind: 'none',
    });
    expect(git.calls).toStrictEqual([]);
  });

  it('[ADMM-05] each git call that fails leaves the worktree as it is (exceptional)', async () => {
    for (const method of ['operationIn', 'head', 'mergedCommit', 'merge'] as const) {
      const git = gitOf();
      git.failNext(method, 'fatal: broken');
      expect(await merged(git)).toBeUndefined();
    }
  });

  it('[ADMM-06] a refused fast-forward with a clean merge gives behind 0, no refusal and the merge commit (valid)', async () => {
    const git = gitOf({ commits: 4 });
    git.failNext('merge', 'fatal: Not possible to fast-forward, aborting.');
    expect(await valueOf(catchUpOf(git, PATH, BASE))).toStrictEqual({
      behindMain: 0,
      catchUpRefused: undefined,
      mergedMain: { sha: MERGED, commits: 4 },
    });
  });

  it('[ADMM-07] a run that must hold its head gets no merge commit: the refusal and the distance stay (invalid)', async () => {
    const git = gitOf({ commits: 4 });
    git.failNext('merge', 'fatal: Not possible to fast-forward, aborting.');
    expect(await valueOf(catchUpOf(git, PATH, BASE, true))).toStrictEqual({
      behindMain: 4,
      catchUpRefused: BASE,
    });
    expect(methods(git)).not.toContain('mergedCommit');
  });
});

const PUSHED = 'c'.repeat(40);
const MAIN = 'd'.repeat(40);
const ASK = Object.freeze({ path: PATH, branch: 'issue-12', remote: true });

function mergedGit(over: Parameters<typeof fakeGit>[0] = {}): FakeGit {
  return fakeGit({
    head: MERGED,
    parents: { [MERGED]: [PUSHED, MAIN], [HEAD]: [MERGED] },
    ...over,
    ranges: {
      [`${PATH} origin/main..HEAD`]: 3,
      [`${PATH} origin/issue-12..HEAD`]: 5,
      ...over.ranges,
    },
  });
}

describe('a head that is only the merge of main: unit tests generated from this BDD description: Given a worktree whose head the runner merged with main, When its work is read, Then the merge commit alone is no work, and a changed file, a commit on top, an unpushed commit below, a resolved conflict or a failed git call keeps the count', () => {
  it('[ADMM-08] the merge of the pushed head and main with a clean tree holds no work, in the full and the quick read (valid)', async () => {
    expect(await valueOf(headIsOnlyMainMerge(mergedGit(), ASK))).toBe(true);
    for (const quick of [{}, { quick: 'work' }, { quick: 'commits' }] as const) {
      const work = await valueOf(inspectWork(mergedGit(), { ...ASK, ...quick }));
      expect(work.kind === 'read' && holdsWork(work)).toBe(false);
    }
  });

  it('[ADMM-09] a changed file, a commit on top and an unpushed commit below the merge are work (invalid)', async () => {
    const cases = [
      mergedGit({ status: [' M a.ts'] }),
      mergedGit({ head: HEAD }),
      mergedGit({ ranges: { [`${PATH} origin/issue-12..${PUSHED}`]: 1 } }),
    ];
    for (const git of cases) {
      const work = await valueOf(inspectWork(git, ASK));
      expect(work).toMatchObject({ kind: 'read', own: 5 });
    }
  });

  it('[ADMM-10] a merge of another branch, a resolved conflict and a tree that differs from the clean merge are work (invalid)', async () => {
    const conflict = { kind: 'conflict', tree: 'e'.repeat(40), files: ['a.ts'] } as const;
    const cases = [
      mergedGit({ ranges: { [`${PATH} origin/main..${MAIN}`]: 1 } }),
      mergedGit({ mergeChecks: { [`${PUSHED}|${MAIN}`]: conflict } }),
      mergedGit({ diff: 'a.ts\n' }),
    ];
    for (const git of cases) expect(await valueOf(headIsOnlyMainMerge(git, ASK))).toBe(false);
  });

  it('[ADMM-11] each git call that fails counts the commits as work (exceptional)', async () => {
    for (const method of ['head', 'parentsOf', 'countCommits', 'mergeCheck', 'diff'] as const) {
      const git = mergedGit();
      git.failNext(method, 'fatal: broken');
      expect(await valueOf(headIsOnlyMainMerge(git, ASK))).toBe(false);
    }
  });
});
