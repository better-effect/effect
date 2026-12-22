import { describe, expect, it } from '@rstest/core';
import { FAKE_SHA, FAKE_TREE, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { WORKTREE, gate, movedBy, setup, whyOf } from './support/gate-bench.ts';

const FROZEN = 'f'.repeat(40);
const base = setup();
const CONFIG_REFUSED = 'git config refuses the merge driver merge.custom.driver';

describe('the remote-moved gate: unit tests generated from this BDD description: Given a branch whose remote head differs from the worktree head, When the gate checks it, Then the counts and the merge check run in the main clone with the head sha (GRM-01), a GREEN head is checked for a merge with main and a RED head is not (GMM-01 to GMM-04), a GREEN change of a frozen path since the RED commit is a follow-up and a path that only a merge of main changed is not (GFP-01 to GFP-05), an adopted PR is compared with its own branch (GRM-02), an error of the merge check ends the gates with gate-tool-fault and gives the model no round (GRM-03, GRM-04), and the runner never merges, commits or aborts in the worktree', () => {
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
      findings: [
        {
          what: `Your branch conflicts with main in: a.ts, b.ts. Merge origin/main into your worktree (git -C ${WORKTREE} merge --no-edit origin/main), resolve each file, run the tests of the files, then write the result again.`,
          logs: [],
          exit: undefined,
        },
      ],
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

  it('[GFP-01] a GREEN change of a spec since the RED commit is a follow-up that names the spec (invalid)', async () => {
    const { result } = await gate({
      input: { frozenSha: FROZEN },
      git: {
        changed: ['tools/test/x.spec.ts', 'src/a.ts'],
        diff: 'tools/test/x.spec.ts\nsrc/a.ts\n',
      },
    });
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'frozen-paths',
      findings: [
        {
          what: 'GREEN changed frozen paths since the RED commit fffffff: tools/test/x.spec.ts. Undo each change. When a test is wrong, dispute it (ai-sdlc/responsibilities/green/dispute-a-frozen-test.md) and do not edit it.',
          logs: [],
          exit: undefined,
        },
      ],
    });
  });

  it('[GFP-02] a spec that a merge of main changed is no violation: the files of the branch against its merge base decide (valid)', async () => {
    const { result } = await gate({
      input: { frozenSha: FROZEN },
      git: { changed: ['tools/test/x.spec.ts'], diff: 'src/a.ts\n' },
    });
    expect(result.kind).toBe('pass');
  });

  it('[GFP-03] no frozen sha means no check and no git read (exceptional)', async () => {
    const { result, s } = await gate({ git: { changed: ['tools/test/x.spec.ts'] } });
    expect(result.kind).toBe('pass');
    expect(s.git.calls.map((call) => call.method)).not.toContain('changedFiles');
  });

  it('[GFP-04] the frozen patterns come from the config: a source file is no violation, and a pattern of the config is one (valid)', async () => {
    const source = await gate({
      input: { frozenSha: FROZEN },
      git: { changed: ['src/a.ts'], diff: 'src/a.ts\n' },
    });
    expect(source.result.kind).toBe('pass');
    const config = await gate({
      input: { frozenSha: FROZEN, commands: { ...base.input.commands, frozenPaths: ['^src/'] } },
      git: { changed: ['src/a.ts'], diff: 'src/a.ts\n' },
    });
    expect(config.result).toMatchObject({ kind: 'follow-up', gate: 'frozen-paths' });
  });

  it('[GFP-05] a pattern that is no regular expression, and a failed git read, are runner faults (exceptional)', async () => {
    const pattern = await gate({
      input: { frozenSha: FROZEN, commands: { ...base.input.commands, frozenPaths: ['('] } },
    });
    expect(pattern.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: frozen-paths: a frozen path pattern is no regular expression',
    });
    const read = await gate({
      input: { frozenSha: FROZEN },
      tweak: (git) => {
        git.failNext('changedFiles', 'fatal: bad object', 'git diff failed');
        return git;
      },
    });
    expect(read.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: frozen-paths: git diff failed',
    });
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
