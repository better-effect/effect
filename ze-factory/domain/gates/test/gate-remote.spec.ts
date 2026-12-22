import { describe, expect, it } from '@rstest/core';
import { FAKE_SHA, FAKE_TREE, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { WORKTREE, gate, movedBy } from './support/gate-bench.ts';

const CONFIG_REFUSED = 'git config refuses the merge driver merge.custom.driver';

describe('the remote-moved gate: unit tests generated from this BDD description: Given a branch whose remote head differs from the worktree head, When the gate checks it, Then the counts and the merge check run in the main clone with the head sha (GRM-01), a GREEN head is checked for a merge with main and a RED head is not (GMM-01 to GMM-04), an adopted PR is compared with its own branch (GRM-02), an error of the merge check ends the gates with gate-tool-fault and gives the model no round (GRM-03, GRM-04), and the runner never merges, commits or aborts in the worktree', () => {
  it('[GRM-01] the counts and the merge check run in the main clone with the head sha (valid)', async () => {
    const { s } = await gate({ git: movedBy(1) });
    const calls = s.git.calls.filter((call) =>
      ['countCommits', 'listCommits', 'mergeCheck'].includes(call.method),
    );
    expect(calls).toStrictEqual([
      { method: 'countCommits', args: [SAMPLE_MAIN_CLONE, `origin/main..${FAKE_SHA}`] },
      { method: 'countCommits', args: [SAMPLE_MAIN_CLONE, `${FAKE_SHA}..origin/issue-3570`] },
      {
        method: 'listCommits',
        args: [
          SAMPLE_MAIN_CLONE,
          { include: 'origin/issue-3570', exclude: [FAKE_SHA, 'origin/main'], noMerges: true },
        ],
      },
      { method: 'mergeCheck', args: [FAKE_SHA, 'origin/issue-3570'] },
    ]);
  });

  it('[GRM-02] an adopted PR on another branch is compared with that branch (valid)', async () => {
    const { result, s } = await gate({
      git: movedBy(1, 'issue-3622-page'),
      input: { pull: { number: 9, branch: 'issue-3622-page', body: 'Closes #3570' } },
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'remote-moved' });
    expect(s.git.calls.map((call) => call.args)).toContainEqual([
      FAKE_SHA,
      'origin/issue-3622-page',
    ]);
  });

  it('[GRM-03] a merge check error ends the gates with gate-tool-fault and no model round (exceptional)', async () => {
    const made = await gate({
      git: movedBy(1),
      tweak: (git) => {
        git.failNext(
          'mergeCheck',
          'fatal: not a valid object name origin/issue-3570',
          'merge-check-failed: no tree id',
        );
        return git;
      },
    });
    expect(made.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: remote-moved: merge-check-failed: no tree id',
    });
  });

  it('[GRM-04] a git config that the git adapter refuses ends the gates with gate-tool-fault (exceptional)', async () => {
    const made = await gate({
      git: movedBy(1),
      tweak: (git) => {
        git.failNext('listCommits', CONFIG_REFUSED, `git-config-refused: ${CONFIG_REFUSED}`);
        return git;
      },
    });
    expect(made.result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: remote-moved: git-config-refused: ${CONFIG_REFUSED}`,
    });
  });

  it('[GMM-01] a GREEN head that merges cleanly with main passes, and the check runs with the head sha and origin/main (valid)', async () => {
    const { result, s } = await gate();
    expect(result.kind).toBe('pass');
    expect(s.git.calls.filter((call) => call.method === 'mergeCheck')).toStrictEqual([
      { method: 'mergeCheck', args: [FAKE_SHA, 'origin/main'] },
    ]);
  });

  it('[GMM-02] a GREEN head that conflicts with main is a follow-up that names the files (invalid)', async () => {
    const { result } = await gate({
      git: {
        mergeChecks: {
          [`${FAKE_SHA}|origin/main`]: {
            kind: 'conflict',
            tree: FAKE_TREE,
            files: ['a.ts', 'b.ts'],
          },
        },
      },
    });
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'main-merge',
      why: `Your branch conflicts with main in: a.ts, b.ts. Merge origin/main into your worktree (git -C ${WORKTREE} merge --no-edit origin/main), resolve each file, run the tests of the files, then write the result again.`,
      logs: [],
    });
  });

  it('[GMM-03] a RED run does not run the main merge check (valid)', async () => {
    const { result, s } = await gate({ input: { state: 'red' } });
    expect(result.kind).toBe('pass');
    expect(s.git.calls.map((call) => call.method)).not.toContain('mergeCheck');
  });

  it('[GMM-04] an error of the merge check against main is a runner fault, and a list of 40 files is cut at 30 names (exceptional)', async () => {
    const files = Array.from({ length: 40 }, (_, at) => `f${String(at)}.ts`);
    const long = await gate({
      git: {
        mergeChecks: { [`${FAKE_SHA}|origin/main`]: { kind: 'conflict', tree: FAKE_TREE, files } },
      },
    });
    expect(long.result).toMatchObject({ kind: 'follow-up', gate: 'main-merge' });
    expect(long.result.kind === 'follow-up' ? long.result.why : '').toContain(
      'f29.ts and 10 more.',
    );
    const made = await gate({
      tweak: (git) => {
        git.failNext('mergeCheck', 'fatal: bad object', 'merge-check-failed: no tree id');
        return git;
      },
    });
    expect(made.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: main-merge: merge-check-failed: no tree id',
    });
  });
});
