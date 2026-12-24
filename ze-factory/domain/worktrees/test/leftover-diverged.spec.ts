import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { recorded } from '@better-effect/zf-state/testkit';
import { chosenLeftover, divergedRemoteOf, hasDiverged } from '../src/leftover-diverged.ts';
import type { Candidate } from '../src/leftover-candidate.ts';
import type { Pruned, Resumed, WorktreeMade, WorktreePlan } from '../src/worktree-plan.ts';
import { makeWorktree } from '../src/worktree.ts';

const ROOT = '/main/.worktrees';
const OLD_RUN = 'octo/mbp/mbp-worker-1@20261218T090000Z';
const NEW_RUN = 'octo/mbp/mbp-worker-1@20261221T100000Z';
const HEAD = 'c'.repeat(40);
const OTHER_HEAD = 'd'.repeat(40);
const MERGED = 'b'.repeat(40);
const REMOTE = 'origin/issue-12';
const TREE = 'f'.repeat(40);
const conflictIn = (files: readonly string[]) => ({ kind: 'conflict' as const, tree: TREE, files });

function candidateOf(over: {
  readonly name?: string;
  readonly mark?: string;
  readonly head?: string;
  readonly own?: number;
  readonly behind?: number;
}): Candidate {
  const { name = 'red-12', mark = OLD_RUN, head = HEAD, own = 2, behind = 3 } = over;
  return {
    entry: { path: `${ROOT}/${name}`, head, branch: undefined },
    branch: 'issue-12',
    remote: true,
    name,
    mark,
    work: { kind: 'read', head, dirty: [], ignored: [], log: [], own, behind },
  };
}

async function chosen(
  git: FakeGit,
  holding: readonly Candidate[],
  holdHead = false,
): Promise<{ readonly name: string | undefined; readonly kept: readonly Pruned[] }> {
  const kept: Pruned[] = [];
  const found = valueOf(
    await run(chosenLeftover(git, { holding, branch: 'issue-12', kept, holdHead })),
  );
  return { name: found?.name, kept };
}

function fallbackOf(): WorktreePlan {
  return {
    kind: 'add',
    row: 5,
    name: 'red-12-2',
    add: { kind: 'detached', path: `${ROOT}/red-12-2`, commitish: REMOTE },
    fastForward: undefined,
    fetch: undefined,
    expectHead: undefined,
    detached: true,
    branch: null,
    note: undefined,
  };
}

async function reused(
  git: FakeGit,
  resume: Resumed,
  fallback?: WorktreePlan,
): Promise<{ readonly made: WorktreeMade; readonly records: readonly string[] }> {
  const { path, name } = resume;
  const records: string[] = [];
  const made = await run(
    makeWorktree(git, serialLock(), {
      plan: {
        kind: 'reuse',
        name,
        path,
        branch: null,
        resume,
        catchUp: 'origin/main',
        ...(fallback === undefined ? {} : { fallback }),
      },
      runId: NEW_RUN,
      instance: 'inst-a',
      scratch: false,
      record: (tree) => {
        records.push(tree.name);
        return recorded();
      },
    }),
  );
  return { made: valueOf(made), records };
}

function resumedOf(over: { readonly own?: number; readonly behind?: number } = {}): Resumed {
  const { own = 2, behind = 3 } = over;
  return {
    path: `${ROOT}/red-12`,
    name: 'red-12',
    branch: undefined,
    text: 'text',
    note: 'note',
    fastForward: undefined,
    facts: {
      path: `${ROOT}/red-12`,
      mark: OLD_RUN,
      branch: undefined,
      target: 'issue-12',
      head: HEAD,
      dirty: [],
      ignored: [],
      log: [],
      own,
      remote: true,
      behind,
    },
  };
}

describe('diverged leftover: unit tests generated from this BDD description: Given leftovers of an item that hold unpushed commits while the remote branch moved, When the runner chooses the worktree of the next run, Then the newest leftover that merges with the remote branch without a conflict is reused and merged, a leftover with a conflict, and each diverged leftover of a run that must hold its head, stays on the disk and is named with its files, a check that fails changes no choice, and a leftover in which git refuses the merge stays as it is while the run gets a new worktree at the remote branch', () => {
  it('[ADLD-01] a leftover that has not diverged is chosen with no merge check (valid)', async () => {
    for (const work of [
      { own: 2, behind: 0 },
      { own: 0, behind: 3 },
    ]) {
      const git = fakeGit();
      expect(await chosen(git, [candidateOf(work)])).toStrictEqual({ name: 'red-12', kept: [] });
      expect(git.calls).toStrictEqual([]);
      expect(hasDiverged(work)).toBe(false);
    }
  });

  it('[ADLD-02] a diverged leftover that merges with no conflict is chosen (valid)', async () => {
    const git = fakeGit();
    expect(await chosen(git, [candidateOf({})])).toStrictEqual({ name: 'red-12', kept: [] });
    expect(git.calls.map((call) => call.args)).toStrictEqual([[HEAD, REMOTE]]);
  });

  it('[ADLD-03] a diverged leftover with a conflict is not chosen, stays and is named with its files (invalid)', async () => {
    const git = fakeGit({ mergeChecks: { [`${HEAD}|${REMOTE}`]: conflictIn(['a.spec.ts']) } });
    expect(await chosen(git, [candidateOf({})])).toStrictEqual({
      name: undefined,
      kept: [
        {
          path: `${ROOT}/red-12`,
          name: 'red-12',
          why: 'it diverged from origin/issue-12 (2 commits of its own, 3 commits behind) and the merge conflicts in a.spec.ts',
        },
      ],
    });
  });

  it('[ADLD-04] the newest leftover goes first, and the next one is taken when the newest conflicts; a long list of files is cut (valid)', async () => {
    const old = candidateOf({ name: 'red-12', head: HEAD });
    const newer = candidateOf({ name: 'red-12-2', mark: NEW_RUN, head: OTHER_HEAD });
    expect((await chosen(fakeGit(), [old, newer])).name).toBe('red-12-2');
    const files = Array.from({ length: 12 }, (_, at) => `f${String(at)}.ts`);
    const git = fakeGit({ mergeChecks: { [`${OTHER_HEAD}|${REMOTE}`]: conflictIn(files) } });
    const found = await chosen(git, [old, newer]);
    expect(found.name).toBe('red-12');
    expect(found.kept[0]?.why).toMatch(/f9\.ts and 2 more$/u);
  });

  it('[ADLD-05] a merge check that git fails keeps the choice, and no leftover gives no choice (exceptional)', async () => {
    const git = fakeGit();
    git.failNext('mergeCheck', 'fatal: broken');
    expect(await chosen(git, [candidateOf({})])).toStrictEqual({ name: 'red-12', kept: [] });
    expect(await chosen(fakeGit(), [])).toStrictEqual({ name: undefined, kept: [] });
  });

  it('[ADLD-06] the reuse of a diverged leftover merges the remote branch before the catch-up with main, and one that has not diverged merges no remote branch (valid, invalid)', async () => {
    expect(divergedRemoteOf(undefined)).toBeUndefined();
    expect(divergedRemoteOf(resumedOf({ behind: 0 }))).toBeUndefined();
    expect(divergedRemoteOf(resumedOf())).toBe(REMOTE);
    for (const [behind, wanted] of [
      [3, [REMOTE]],
      [0, []],
    ] as const) {
      const git = fakeGit({
        head: HEAD,
        mergedCommits: { [`${HEAD}|${REMOTE}`]: { sha: MERGED, conflicts: [] } },
      });
      const resume = resumedOf({ behind });
      const { made } = await reused(git, resume);
      expect(made.kind).toBe('made');
      const theirs = git.calls.filter((call) => call.method === 'mergedCommit');
      expect(theirs.map((call) => call.args[1])).toStrictEqual(wanted);
    }
  });

  it('[ADLD-08] a leftover whose changed file stops the merge or the fast-forward to the remote branch is kept as it is: no merge of main, no new mark, and the run gets a new worktree at the remote branch (invalid)', async () => {
    const refused =
      'error: Your local changes to the following files would be overwritten by merge';
    const diverged = resumedOf();
    const behind = { ...resumedOf({ own: 0 }), fastForward: REMOTE };
    for (const resume of [diverged, behind]) {
      const git = fakeGit({
        head: HEAD,
        mergedCommits: { [`${HEAD}|${REMOTE}`]: { sha: MERGED, conflicts: [] } },
      });
      git.failNext('merge', refused);
      const { made, records } = await reused(git, resume, fallbackOf());
      expect(made).toMatchObject({
        kind: 'made',
        record: { name: 'red-12-2' },
        aside: { path: `${ROOT}/red-12`, name: 'red-12' },
      });
      expect(made.kind === 'made' ? made.resumed : 'x').toBeUndefined();
      expect(records).toStrictEqual(['red-12-2']);
      const inOld = git.calls.filter((call) => call.args[0] === resume.path);
      expect(inOld.filter((call) => call.method === 'merge')).toHaveLength(1);
      expect(inOld.map((call) => call.method)).not.toContain('markWorktree');
    }
  });

  it('[ADLD-09] a fast-forward that fails in a leftover that holds all commits of the remote changes nothing, and a refusal with no other plan ends the preparation (valid, exceptional)', async () => {
    const level = { ...resumedOf({ own: 0, behind: 0 }), fastForward: REMOTE };
    const git = fakeGit({ head: HEAD });
    git.failNext('merge', 'fatal: broken');
    expect((await reused(git, level)).made).toMatchObject({ record: { name: 'red-12' } });
    const busy = fakeGit({ head: HEAD, operation: 'rebase-merge' });
    expect((await reused(busy, resumedOf())).made).toMatchObject({
      kind: 'failed',
      cause: 'worktree-add-failed',
    });
  });

  it('[ADLD-07] a run that must hold its head takes no diverged leftover, also when the merge has no conflict, and it still takes one that has not diverged (invalid, valid)', async () => {
    const git = fakeGit();
    expect(await chosen(git, [candidateOf({})], true)).toStrictEqual({
      name: undefined,
      kept: [
        {
          path: `${ROOT}/red-12`,
          name: 'red-12',
          why: 'it diverged from origin/issue-12 (2 commits of its own, 3 commits behind) and this run must stay at the pushed head',
        },
      ],
    });
    expect(git.calls.map((call) => call.method)).toStrictEqual(['writeGitFile']);
    expect((await chosen(git, [candidateOf({ behind: 0 })], true)).name).toBe('red-12');
  });
});
