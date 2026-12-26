import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import { FAKE_SHA, FAKE_TREE, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { gate, movedBy, whyOf } from './support/gate-bench.ts';

const CONFIG_REFUSED = 'git config refuses the merge driver merge.custom.driver';

async function redMerge(
  files: readonly string[],
  tweak?: NonNullable<Parameters<typeof gate>[0]>['tweak'],
): ReturnType<typeof gate> {
  const conflict = { kind: 'conflict', tree: FAKE_TREE, files } as const;
  return gate({
    input: { state: 'red', localGates: ['clean-tree', 'has-commits', 'main-merge'] },
    git: files.length === 0 ? {} : { mergeChecks: { [`${FAKE_SHA}|origin/main`]: conflict } },
    ...(tweak === undefined ? {} : { tweak }),
  });
}

describe('the remote-moved gate: unit tests generated from this BDD description: Given a branch whose remote head differs from the worktree head, When the gate checks it, Then the counts and the merge check run in the main clone with the head sha (GRM-01), a GREEN head is checked for a merge with main and a RED head is not (GMM-01 to GMM-04, GMM-07), an adopted PR is compared with its own branch, and the recorded branch comes before the branch of the PR (GRM-02, GRM-05), a tracking ref that is not the live remote head after the fetch is a runner fault (GRM-06), an error of the merge check ends the gates with gate-tool-fault and gives the model no round (GRM-03, GRM-04), and the runner never merges, commits or aborts in the worktree, and a RED run whose config lists the check is sent back only for a conflict in a file that GREEN may not edit (GMM-08, GMM-09, GMM-10), and a conflict in a frozen file at GREEN names the dispute without a push (GMM-11)', () => {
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
    expect(result).toMatchObject({
      kind: 'follow-up',
      gate: 'main-merge',
      findings: [{ logs: [], exit: undefined }],
    });
    expect(whyOf(result)).toMatch(
      /Your branch conflicts with main in: a\.ts, b\.ts\. You may not merge\. .*Then send the files as `change`\./u,
    );
  });

  it('[GMM-07] the conflict files are written again from the fetched main before the follow-up, which names the commit of main; when that fails, the follow-up warns about the old copies (valid, exceptional)', async () => {
    const written: (readonly string[])[] = [];
    const conflict = { kind: 'conflict', tree: FAKE_TREE, files: ['a.ts'] } as const;
    const git = { mergeChecks: { [`${FAKE_SHA}|origin/main`]: conflict } };
    const good = await gate({
      git,
      mainSides: (files) => async () => {
        written.push(files);
        return Promise.resolve(ok(undefined));
      },
    });
    expect(written).toStrictEqual([['a.ts']]);
    expect(whyOf(good.result)).toMatch(/with the text of main at `[0-9a-z]{40}`/u);
    expect(whyOf(good.result)).toContain('Read `inputs/main-conflicts.md` of your run again.');
    const bad = await gate({
      git,
      mainSides: () => async () =>
        Promise.resolve(err(new StateError({ message: 'disk full', file: '/runs', problems: [] }))),
    });
    expect(whyOf(bad.result)).toContain('can be old: do not use them');
    expect(whyOf(bad.result)).not.toContain('main-conflicts.md');
  });

  it('[GMM-08] a RED run that lists main-merge gets a follow-up for a conflict in a file that GREEN may not edit, and the text tells RED to add its cases again (invalid)', async () => {
    const { result } = await redMerge(['src/a.ts', 'test/a.spec.ts']);
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'main-merge' });
    expect(whyOf(result)).toContain(
      'conflicts with main in: test/a.spec.ts, and also in: src/a.ts.',
    );
    expect(whyOf(result)).toContain('Add your cases again on the text of main');
    expect(whyOf(result)).not.toContain('dispute');
    const only = await redMerge(['test/a.spec.ts']);
    expect(whyOf(only.result)).not.toContain('and also in');
  });

  it('[GMM-09] a RED run that lists main-merge passes with a note when only files of GREEN conflict, and with no note when nothing conflicts (valid)', async () => {
    const left = await redMerge(['src/a.ts']);
    expect(left.result).toMatchObject({ kind: 'pass' });
    expect(JSON.stringify(left.result)).toContain(
      'main-merge: the branch conflicts with main in src/a.ts; GREEN clears it',
    );
    const clean = await redMerge([]);
    expect(clean.result.kind).toBe('pass');
    expect(JSON.stringify(clean.result)).not.toContain('main-merge');
  });

  it('[GMM-10] a merge check that fails at RED is a runner fault, as at GREEN (exceptional)', async () => {
    const ended = await redMerge([], (git) => {
      git.failNext('mergeCheck', 'fatal: bad object', 'merge-check-failed: no tree id');
      return git;
    });
    expect(ended.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: main-merge: merge-check-failed: no tree id',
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

  it('[GMM-11] at GREEN the follow-up names the frozen files of the conflict and the dispute that needs no push (invalid)', async () => {
    const files = ['src/a.ts', 'test/a.spec.ts'];
    const conflict = { kind: 'conflict', tree: FAKE_TREE, files } as const;
    const { result } = await gate({
      git: { mergeChecks: { [`${FAKE_SHA}|origin/main`]: conflict } },
    });
    expect(whyOf(result)).toContain('These files are frozen: test/a.spec.ts.');
    expect(whyOf(result)).toContain('Send the dispute without the effect `push`');
    expect(whyOf(result)).toContain('ask no question');
  });
});
