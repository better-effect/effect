import { describe, expect, it } from '@rstest/core';
import { FAKE_SHA, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { gate, movedBy } from './support/gate-bench.ts';

const CONFIG_REFUSED = 'git config refuses the merge driver merge.custom.driver';

describe('the remote-moved gate: unit tests generated from this BDD description: Given a branch whose remote head differs from the worktree head, When the gate checks it, Then the counts and the merge check run in the main clone with the head sha (GRM-01), an adopted PR is compared with its own branch (GRM-02), an error of the merge check ends the gates with gate-tool-fault and gives the model no round (GRM-03, GRM-04), and the runner never merges, commits or aborts in the worktree', () => {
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
});
