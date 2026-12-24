import { describe, expect, it } from '@rstest/core';
import { FAKE_SHA, FAKE_TREE, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { WORKTREE, gate, movedBy, whyOf } from './support/gate-bench.ts';

const CONFIG_REFUSED = 'git config refuses the merge driver merge.custom.driver';

describe('the remote-moved gate: unit tests generated from this BDD description: Given a branch whose remote head differs from the worktree head, When the gate checks it, Then the counts and the merge check run in the main clone with the head sha (GRM-01), a GREEN head is checked for a merge with main and a RED head is not (GMM-01 to GMM-04), an adopted PR is compared with its own branch, and the recorded branch comes before the branch of the PR (GRM-02, GRM-05), a tracking ref that is not the live remote head after the fetch is a runner fault (GRM-06), an error of the merge check ends the gates with gate-tool-fault and gives the model no round (GRM-03, GRM-04), and on a conflict with main the director starts the merge in the worktree and never commits or aborts it there, and the follow-up tells the model no git command (GMM-02, GMM-07)', () => {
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
    const ended = await gate({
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
    expect(ended.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: remote-moved: merge-check-failed: no tree id',
    });
  });

  it('[GRM-04] a git config that the git adapter refuses ends the gates with gate-tool-fault (exceptional)', async () => {
    const ended = await gate({
      git: movedBy(1),
      tweak: (git) => {
        git.failNext('listCommits', CONFIG_REFUSED, `git-config-refused: ${CONFIG_REFUSED}`);
        return git;
      },
    });
    expect(ended.result).toStrictEqual({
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

  it('[GMM-02] a GREEN head that conflicts with main is a follow-up that names the files and tells no git command: the director starts the merge in the worktree with no commit (invalid)', async () => {
    const { result, s } = await gate({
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
      findings: [
        {
          what: `Your branch conflicts with main. The merge conflicts in: a.ts, b.ts. The agent-director started the merge of origin/main in your worktree and left each conflict as markers in these files. You run no git command. Resolve each file by editing it, and remove every marker line. Write the result again with \`change\`, the base ${FAKE_SHA} and no \`patch\`: the agent-director then concludes the merge commit.`,
          logs: [],
          exit: undefined,
        },
      ],
    });
    expect(whyOf(result)).not.toContain('git -C');
    expect(s.git.calls.filter((call) => call.method === 'merge')).toStrictEqual([
      { method: 'merge', args: [WORKTREE, 'origin/main', 'no-commit-no-ff'] },
    ]);
    expect(s.git.calls.map((call) => call.method)).not.toContain('commitStaged');
  });

  it('[GMM-07] a merge that the director cannot start ends the gates with gate-tool-fault, so the model gets no follow-up that it cannot answer (exceptional) [regression]', async () => {
    const ended = await gate({
      git: {
        mergeChecks: {
          [`${FAKE_SHA}|origin/main`]: { kind: 'conflict', tree: FAKE_TREE, files: ['a.ts'] },
        },
      },
      tweak: (git) => {
        git.failNext('merge', 'error: the worktree is locked', 'git merge: the worktree is locked');
        return git;
      },
    });
    expect(ended.result).toStrictEqual({
      kind: 'failed',
      cause:
        'gate-tool-fault: main-merge: git merge of origin/main could not start: git merge: the worktree is locked',
    });
  });

  it('[GMM-08] a conflict with main when the run has fewer than two rounds left starts no merge, and the follow-up says so and names the next run; with two rounds left the merge starts (boundary) [regression]', async () => {
    const git = {
      mergeChecks: {
        [`${FAKE_SHA}|origin/main`]: {
          kind: 'conflict' as const,
          tree: FAKE_TREE,
          files: ['a.ts'],
        },
      },
    };
    const last = await gate({ git, input: { roundsLeft: 1 } });
    expect(last.result).toMatchObject({ kind: 'follow-up', gate: 'main-merge' });
    expect(whyOf(last.result)).toBe(
      'Your branch conflicts with main. The merge conflicts in: a.ts. The agent-director did not start the merge of origin/main, because this run has no round left for it. You run no git command. The agent-director merges origin/main at the start of the next run of this item.',
    );
    expect(last.s.git.calls.map((call) => call.method)).not.toContain('merge');
    const two = await gate({ git, input: { roundsLeft: 2 } });
    expect(two.s.git.calls.filter((call) => call.method === 'merge')).toHaveLength(1);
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
    expect(whyOf(long.result)).toContain('f29.ts and 10 more.');
    const ended = await gate({
      tweak: (git) => {
        git.failNext('mergeCheck', 'fatal: bad object', 'merge-check-failed: no tree id');
        return git;
      },
    });
    expect(ended.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: main-merge: merge-check-failed: no tree id',
    });
  });

  it('[GMM-05] the main merge check first refreshes origin/main in the main clone, so a stale ref is never judged (valid)', async () => {
    const { result, s } = await gate();
    expect(result.kind).toBe('pass');
    const methods = s.git.calls.map((call) => call.method);
    expect(methods.indexOf('fetch')).toBeGreaterThanOrEqual(0);
    expect(methods.indexOf('fetch')).toBeLessThan(methods.indexOf('mergeCheck'));
  });

  it('[GMM-06] a failed fetch before the main merge check is a runner fault and no merge check runs on the stale ref (exceptional)', async () => {
    const ended = await gate({
      tweak: (git) => {
        git.failNext('fetch', 'fatal: unable to access origin', 'fetch-failed: no route');
        return git;
      },
    });
    expect(ended.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: main-merge: git fetch: fetch-failed: no route',
    });
    expect(ended.s.git.calls.map((call) => call.method)).not.toContain('mergeCheck');
  });

  it('[GRM-06] a tracking ref that differs from the live remote head after the fetch, or is missing, is a runner fault and runs no merge check (exceptional)', async () => {
    const stale = await gate({
      git: {
        ...movedBy(1),
        remote: { 'issue-3570': 'c'.repeat(40), 'origin/issue-3570': 'd'.repeat(40) },
      },
    });
    expect(stale.result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: remote-moved: the tracking ref origin/issue-3570 is ${'d'.repeat(7)} after the fetch, the remote head is ${'c'.repeat(7)}; the fetch refspec of the main clone may be narrow`,
    });
    expect(stale.s.git.calls.map((call) => call.method)).not.toContain('mergeCheck');
    const missing = await gate({
      git: { ...movedBy(1), remote: { 'issue-3570': 'c'.repeat(40) } },
    });
    expect(missing.result.kind).toBe('failed');
  });

  it('[GRM-05] the gates read the branch that the work order recorded, before the branch of the PR and the name issue-<n> (valid)', async () => {
    const recorded = await gate({
      input: {
        branch: 'feature-x',
        pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' },
      },
      git: movedBy(1, 'feature-x'),
    });
    expect(recorded.result).toMatchObject({ kind: 'follow-up', gate: 'remote-moved' });
    expect(whyOf(recorded.result)).toContain('The branch feature-x moved on the remote');
    const fallback = await gate({ git: movedBy(1) });
    expect(whyOf(fallback.result)).toContain('The branch issue-3570 moved on the remote');
  });
});
