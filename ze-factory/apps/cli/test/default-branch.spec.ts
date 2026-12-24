import { describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import { fakeExec } from '@better-effect/zf-testkit';
import { branchNameOf, readDefaultBranch, startBranchOf } from '../src/default-branch.ts';

describe('default branch of the repository: unit tests generated from this BDD description: Given the exec of the machine and the repository name, When the start reads the default branch, Then a branch name that gh returns is kept without its line end (ADDB-01), a name that is no valid branch name, a repository name that is no owner and name, a failed command and an exec that cannot start gh give no branch and never fail the start (ADDB-02), and a start that has no reader or a reader that gives a bad name goes on with no default branch (ADDB-03)', () => {
  it('[ADDB-01] the default branch is the trimmed line that gh api gives, and gh gets the repository path and the jq filter (valid)', async () => {
    const exec = fakeExec([{ match: ['gh', 'api'], output: { code: 0, stdout: 'trunk\n' } }]);
    const found = await run(readDefaultBranch(exec, 'octo/repo'));
    expect(found).toStrictEqual(ok('trunk'));
    expect(exec.calls[0]?.command).toBe('gh');
    expect(exec.calls[0]?.args).toStrictEqual([
      'api',
      'repos/octo/repo',
      '--jq',
      '.default_branch',
    ]);
    expect(branchNameOf(' release/2026.1 \n')).toBe('release/2026.1');
  });

  it('[ADDB-02] a bad name, a bad repository, a failed command and a missing gh give no branch (invalid, exceptional)', async () => {
    for (const text of ['', '\n', '-force', 'a b', 'a..b', 'topic/', 'x;rm -rf', 'a'.repeat(201)]) {
      expect(branchNameOf(text)).toBeUndefined();
    }
    const bad = fakeExec([{ match: ['gh'], output: { code: 0, stdout: 'main\n' } }]);
    expect(await run(readDefaultBranch(bad, 'not a repository'))).toStrictEqual(ok(undefined));
    expect(await run(readDefaultBranch(bad, '../etc'))).toStrictEqual(ok(undefined));
    expect(bad.calls).toHaveLength(0);
    const failed = fakeExec([
      { match: ['gh'], output: { code: 1, stdout: 'main\n', stderr: 'no' } },
    ]);
    expect(await run(readDefaultBranch(failed, 'octo/repo'))).toStrictEqual(ok(undefined));
    const missing = fakeExec([]);
    expect(await run(readDefaultBranch(missing, 'octo/repo'))).toStrictEqual(ok(undefined));
    const timedOut = fakeExec([{ match: ['gh'], error: 'timeout' }]);
    expect(await run(readDefaultBranch(timedOut, 'octo/repo'))).toStrictEqual(ok(undefined));
  });

  it('[ADDB-03] a start with no reader or with a reader that gives a bad name has no default branch, and a good name passes (valid, invalid)', async () => {
    const reader = (text: string | undefined) => ({
      defaultBranch: () => op('reader')(async () => Promise.resolve(text)),
    });
    expect(await run(startBranchOf({}, 'octo/repo'))).toStrictEqual(ok(undefined));
    expect(await run(startBranchOf(reader(undefined), 'octo/repo'))).toStrictEqual(ok(undefined));
    expect(await run(startBranchOf(reader('bad name'), 'octo/repo'))).toStrictEqual(ok(undefined));
    expect(await run(startBranchOf(reader('trunk'), 'octo/repo'))).toStrictEqual(ok('trunk'));
  });
});
