import { describe, expect, it } from '@rstest/core';
import { gitPort } from '@better-effect/zf-git';
import { GitError } from '@better-effect/zf-model';
import { scriptedExec } from '@better-effect/zf-testkit';

const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];
const NO_FSMONITOR = ['-c', 'core.fsmonitor=false'];
const NO_CODE = [...NO_FSMONITOR, ...NO_HOOKS];
const MAIN = '/main';

function commandsOf(exec: ReturnType<typeof scriptedExec>): string[][] {
  return exec.calls.map((call) => [...call.args]);
}

describe('git hooks: unit tests generated from this BDD description: Given a git port on a scripted exec, When the director runs a git command that can run a hook of the repository (merge, checkout, worktree add), Then the command starts with the words -c core.hooksPath=/dev/null, exactly as the push does (AGH-01 to AGH-03), and a command that runs no hook keeps its words (AGH-04), and a failed merge is still a GitError and a conflict still answers conflict (AGH-05)', () => {
  it('[AGH-01] each merge mode starts with the no-hooks words and keeps its flags and the ref (valid)', async () => {
    const exec = scriptedExec();
    const git = gitPort({ mainClone: MAIN, exec });
    for (const mode of ['ff-only', 'no-edit', 'no-commit-no-ff'] as const) {
      expect((await git.merge('/wt', 'origin/issue-1', mode)({})).kind).toBe('ok');
    }
    expect(commandsOf(exec)).toStrictEqual([
      [...NO_CODE, 'merge', '--ff-only', 'origin/issue-1'],
      [...NO_CODE, 'merge', '--no-edit', 'origin/issue-1'],
      [...NO_CODE, 'merge', '--no-commit', '--no-ff', 'origin/issue-1'],
    ]);
    expect(exec.calls.map((call) => call.cwd)).toStrictEqual(['/wt', '/wt', '/wt']);
  });

  it('[AGH-02] standOn detaches with the no-hooks words (valid)', async () => {
    const exec = scriptedExec();
    const git = gitPort({ mainClone: MAIN, exec });
    expect((await git.standOn('origin/main')({})).kind).toBe('ok');
    expect(commandsOf(exec)).toContainEqual([...NO_HOOKS, 'checkout', '--detach', 'origin/main']);
    expect(commandsOf(exec).filter((words) => words.includes('checkout'))).toHaveLength(1);
  });

  it('[AGH-03] each kind of worktree add starts with the no-hooks words and keeps the rest (valid)', async () => {
    const exec = scriptedExec();
    const git = gitPort({ mainClone: MAIN, exec });
    await git.addWorktree({
      kind: 'new-branch',
      branch: 'issue-1',
      path: '/wt/a',
      base: 'origin/main',
    })({});
    await git.addWorktree({ kind: 'branch', branch: 'issue-2', path: '/wt/b' })({});
    await git.addWorktree({ kind: 'detached', path: '/wt/c', commitish: 'origin/main' })({});
    expect(commandsOf(exec)).toStrictEqual([
      [...NO_HOOKS, 'worktree', 'add', '-b', 'issue-1', '/wt/a', 'origin/main'],
      [...NO_HOOKS, 'worktree', 'add', '/wt/b', 'issue-2'],
      [...NO_HOOKS, 'worktree', 'add', '--detach', '/wt/c', 'origin/main'],
    ]);
  });

  it('[AGH-04] the commands in the main clone keep their words (status, head) and the commands in a worktree get the words of no hook and no fsmonitor (merge --abort), and worktree remove runs from the main clone with the same words, because git checks the status of the worktree it removes (valid)', async () => {
    const exec = scriptedExec();
    const git = gitPort({ mainClone: MAIN, exec });
    await git.status(MAIN)({});
    await git.head(MAIN)({});
    await git.abortMerge('/wt')({});
    await git.removeWorktree('/wt', false)({});
    expect(commandsOf(exec)).toStrictEqual([
      [...NO_FSMONITOR, 'status', '--porcelain', '--untracked-files=normal'],
      ['rev-parse', 'HEAD'],
      [...NO_HOOKS, ...NO_FSMONITOR, 'merge', '--abort'],
      [...NO_CODE, 'worktree', 'remove', '/wt'],
    ]);
  });

  it('[AGH-05] a merge that fails without a conflict is a GitError, and a merge that prints a conflict answers conflict (invalid, exceptional)', async () => {
    const failing = scriptedExec({
      [['git', ...NO_CODE, 'merge', '--no-edit', 'origin/issue-1'].join(' ')]: [1],
    });
    const result = await gitPort({ mainClone: MAIN, exec: failing }).merge(
      '/wt',
      'origin/issue-1',
      'no-edit',
    )({});
    expect(result.kind === 'failure' ? result.error : undefined).toBeInstanceOf(GitError);
    const conflicted = scriptedExec(
      { [['git', ...NO_CODE, 'merge', '--no-edit', 'origin/issue-1'].join(' ')]: [1] },
      {
        stdout: {
          [['git', ...NO_CODE, 'merge', '--no-edit', 'origin/issue-1'].join(' ')]:
            'CONFLICT (content): Merge conflict in a.txt',
        },
      },
    );
    const answered = await gitPort({ mainClone: MAIN, exec: conflicted }).merge(
      '/wt',
      'origin/issue-1',
      'no-edit',
    )({});
    expect(answered.kind === 'ok' ? answered.value : undefined).toBe('conflict');
  });
});
