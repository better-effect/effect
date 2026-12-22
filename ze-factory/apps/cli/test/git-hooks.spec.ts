import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { HARDENED_WORDS, gitPort } from '@better-effect/zf-git';
import { GitError } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';
import { scriptedLab } from './support/git-scripted.ts';
import type { ScriptedLab } from './support/git-scripted.ts';

function commandsOf(calls: readonly ExecInput[]): string[][] {
  return calls.map((call) => [...call.args]);
}

describe('git hooks: unit tests generated from this BDD description: Given a git port on a scripted exec over a real main clone and a linked worktree, When the director runs a git command that can run a hook of the repository (merge, checkout, worktree add), Then the command starts with the pins and the hardened words, which hold -c core.hooksPath=/dev/null, exactly as every other call (AGH-01 to AGH-03), and a command in the main clone and a command in the worktree carry the same words (AGH-04), and a failed merge is still a GitError and a conflict still answers conflict (AGH-05)', () => {
  let lab: ScriptedLab;
  beforeEach(() => {
    lab = scriptedLab();
  });
  afterEach(() => {
    lab.drop();
  });

  it('[AGH-01] each merge mode starts with the pins and the hardened words and keeps its flags and the ref (valid)', async () => {
    const exec = lab.scripted();
    const git = gitPort({ mainClone: lab.main, exec });
    for (const mode of ['ff-only', 'no-edit', 'no-commit-no-ff'] as const) {
      expect((await git.merge(lab.wt, 'origin/issue-1', mode)({})).kind).toBe('ok');
    }
    const pin = lab.pinOf(lab.wt);
    expect(commandsOf(lab.verbsOf(exec))).toStrictEqual([
      [...pin, ...HARDENED_WORDS, 'merge', '--ff-only', 'origin/issue-1'],
      [...pin, ...HARDENED_WORDS, 'merge', '--no-edit', 'origin/issue-1'],
      [...pin, ...HARDENED_WORDS, 'merge', '--no-commit', '--no-ff', 'origin/issue-1'],
    ]);
    expect(lab.verbsOf(exec).map((call) => call.cwd)).toStrictEqual([lab.wt, lab.wt, lab.wt]);
  });

  it('[AGH-02] standOn detaches with the hardened words (valid)', async () => {
    const exec = lab.scripted();
    const git = gitPort({ mainClone: lab.main, exec });
    expect((await git.standOn('origin/main')({})).kind).toBe('ok');
    const calls = commandsOf(lab.verbsOf(exec));
    expect(calls).toContainEqual([
      ...lab.pinOf(lab.main),
      ...HARDENED_WORDS,
      'checkout',
      '--detach',
      'origin/main',
    ]);
    expect(calls.filter((words) => words.includes('checkout'))).toHaveLength(1);
  });

  it('[AGH-03] each kind of worktree add starts with the pins and the hardened words and keeps the rest (valid)', async () => {
    const exec = lab.scripted();
    const git = gitPort({ mainClone: lab.main, exec });
    await git.addWorktree({
      kind: 'new-branch',
      branch: 'issue-1',
      path: '/wt/a',
      base: 'origin/main',
    })({});
    await git.addWorktree({ kind: 'branch', branch: 'issue-2', path: '/wt/b' })({});
    await git.addWorktree({ kind: 'detached', path: '/wt/c', commitish: 'origin/main' })({});
    const head = [...lab.pinOf(lab.main), ...HARDENED_WORDS, 'worktree', 'add'];
    expect(commandsOf(lab.verbsOf(exec))).toStrictEqual([
      [...head, '-b', 'issue-1', '/wt/a', 'origin/main'],
      [...head, '/wt/b', 'issue-2'],
      [...head, '--detach', '/wt/c', 'origin/main'],
    ]);
  });

  it('[AGH-04] the commands in the main clone and in a worktree carry the same words, and worktree remove runs from the main clone, because git checks the status of the worktree it removes (valid)', async () => {
    const exec = lab.scripted();
    const git = gitPort({ mainClone: lab.main, exec });
    await git.status(lab.main)({});
    await git.head(lab.main)({});
    await git.restorePaths(lab.wt, ['a.txt'])({});
    await git.removeWorktree(lab.wt, false)({});
    const main = [...lab.pinOf(lab.main), ...HARDENED_WORDS];
    expect(commandsOf(lab.verbsOf(exec))).toStrictEqual([
      [...main, 'status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=dirty'],
      [...main, 'rev-parse', 'HEAD'],
      [
        ...lab.pinOf(lab.wt),
        ...HARDENED_WORDS,
        '--literal-pathspecs',
        'restore',
        '--source=HEAD',
        '--staged',
        '--worktree',
        '--',
        'a.txt',
      ],
      [...main, 'worktree', 'remove', lab.wt],
    ]);
  });

  it('[AGH-05] a merge that fails without a conflict is a GitError, and a merge that prints a conflict answers conflict (invalid, exceptional)', async () => {
    const key = lab.keyOf(lab.wt, 'merge', '--no-edit', 'origin/issue-1');
    const failing = lab.scripted({ [key]: [1] });
    const result = await gitPort({ mainClone: lab.main, exec: failing }).merge(
      lab.wt,
      'origin/issue-1',
      'no-edit',
    )({});
    expect(result.kind === 'failure' ? result.error : undefined).toBeInstanceOf(GitError);
    const conflicted = lab.scripted(
      { [key]: [1] },
      { stdout: { [key]: 'CONFLICT (content): Merge conflict in a.txt' } },
    );
    const answered = await gitPort({ mainClone: lab.main, exec: conflicted }).merge(
      lab.wt,
      'origin/issue-1',
      'no-edit',
    )({});
    expect(answered.kind === 'ok' ? answered.value : undefined).toBe('conflict');
  });
});
