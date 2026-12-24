import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import { gitPort } from '@better-effect/zf-git';
import { execOf } from '@better-effect/zf-host-node';
import { catchUpOf, headIsOnlyMainMerge } from '@better-effect/zf-worktrees';
import type { CaughtUp } from '@better-effect/zf-worktrees';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const CASE_MS = 180_000;

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function commitFile(cwd: string, file: string, text: string): string {
  writeFileSync(path.join(cwd, file), text);
  sh(cwd, 'add', file);
  sh(cwd, 'commit', '-q', '-m', file);
  return sh(cwd, 'rev-parse', 'HEAD');
}

interface World {
  readonly main: string;
  readonly tree: string;
  readonly own: string;
}

function world(
  root: string,
  onMain: { readonly file: string; readonly text: string; readonly base?: string },
): World {
  const main = path.join(root, 'main');
  const tree = path.join(root, 'green-1');
  sh(root, 'init', '-q', '-b', 'main', main);
  commitFile(main, 'a.ts', onMain.base ?? 'a\n');
  sh(main, 'worktree', 'add', '-q', '-b', 'issue-1', tree);
  const own = commitFile(tree, 'a.ts', 'own\n');
  commitFile(main, onMain.file, onMain.text);
  sh(main, 'update-ref', 'refs/remotes/origin/main', 'main');
  return { main, tree, own };
}

async function caughtUp(w: World): Promise<CaughtUp> {
  const git = gitPort({ mainClone: w.main, exec: execOf(ENVIRONMENT) });
  const result = await run(catchUpOf(git, w.tree, 'origin/main'));
  return result.kind === 'ok' ? result.value : panic(new Error(`ended as ${result.kind}`));
}

describe('the clean merge of main on a real repository: unit tests generated from this BDD description: Given a worktree with a commit of its own and a newer main, When the runner catches it up through the real git port, Then a clean merge moves the branch to a merge commit with both parents (MMR-01), a conflict leaves the head, the index and the files as they were (MMR-02), a changed file that main did not touch is kept over the merge (MMR-06), one that main changed stops it (MMR-04), and a file rewritten with the text of main plus an own line away from the change of main has no conflict any more (MMR-05); and the merge commit alone is no work when its first parent is pushed (MMR-03)', () => {
  let root = '';
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zf-main-merge-')));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[MMR-01] a clean merge moves the branch to a commit whose parents are the own head and main (valid)',
    async () => {
      const w = world(root, { file: 'b.ts', text: 'b\n' });
      const caught = await caughtUp(w);
      const head = sh(w.tree, 'rev-parse', 'issue-1');
      expect(caught).toStrictEqual({
        behindMain: 0,
        catchUpRefused: undefined,
        mergedMain: { sha: head, commits: 1 },
      });
      expect(sh(w.tree, 'rev-parse', 'HEAD^1', 'HEAD^2').split('\n')).toStrictEqual([
        w.own,
        sh(w.main, 'rev-parse', 'main'),
      ]);
      expect(sh(w.tree, 'status', '--porcelain')).toBe('');
      expect(sh(w.tree, 'ls-files')).toBe('a.ts\nb.ts');
    },
    CASE_MS,
  );

  it(
    '[MMR-03] the merge commit alone is no work once its first parent is pushed, and a commit on top is work (valid, invalid)',
    async () => {
      const w = world(root, { file: 'b.ts', text: 'b\n' });
      await caughtUp(w);
      const git = gitPort({ mainClone: w.main, exec: execOf(ENVIRONMENT) });
      const only = async () => run(headIsOnlyMainMerge(git, { path: w.tree, branch: 'issue-1' }));
      expect(await only()).toMatchObject({ kind: 'ok', value: false });
      sh(w.main, 'update-ref', 'refs/remotes/origin/issue-1', w.own);
      expect(await only()).toMatchObject({ kind: 'ok', value: true });
      commitFile(w.tree, 'c.ts', 'c\n');
      expect(await only()).toMatchObject({ kind: 'ok', value: false });
    },
    CASE_MS,
  );

  it(
    '[MMR-02] a conflict changes nothing in the worktree and stays with the session (invalid)',
    async () => {
      const w = world(root, { file: 'a.ts', text: 'main\n' });
      expect(await caughtUp(w)).toStrictEqual({
        behindMain: 1,
        catchUpRefused: 'origin/main',
        mainConflicts: ['a.ts'],
      });
      expect(sh(w.tree, 'rev-parse', 'HEAD')).toBe(w.own);
      expect(sh(w.tree, 'status', '--porcelain')).toBe('');
    },
    CASE_MS,
  );

  it(
    '[MMR-06] a changed file, a staged file and a new file that main did not touch stay over the merge (valid)',
    async () => {
      const w = world(root, { file: 'b.ts', text: 'b\n' });
      writeFileSync(path.join(w.tree, 'a.ts'), 'changed\n');
      writeFileSync(path.join(w.tree, 'staged.ts'), 'staged\n');
      sh(w.tree, 'add', 'staged.ts');
      writeFileSync(path.join(w.tree, 'new.ts'), 'new\n');
      expect(await caughtUp(w)).toMatchObject({ behindMain: 0, catchUpRefused: undefined });
      expect(
        sh(w.tree, 'status', '--porcelain')
          .split('\n')
          .map((line) => line.trim()),
      ).toStrictEqual(['M a.ts', 'A  staged.ts', '?? new.ts']);
      expect(readFileSync(path.join(w.tree, 'a.ts'), 'utf8')).toBe('changed\n');
    },
    CASE_MS,
  );

  it(
    '[MMR-04] a new file of the worktree that main also added stops the merge, and nothing is lost (invalid)',
    async () => {
      const w = world(root, { file: 'b.ts', text: 'b\n' });
      writeFileSync(path.join(w.tree, 'b.ts'), 'mine\n');
      expect(await caughtUp(w)).toStrictEqual({ behindMain: 1, catchUpRefused: 'origin/main' });
      expect(sh(w.tree, 'rev-parse', 'HEAD')).toBe(w.own);
      expect(readFileSync(path.join(w.tree, 'b.ts'), 'utf8')).toBe('mine\n');
    },
    CASE_MS,
  );

  it(
    '[MMR-05] the text of main plus an own line that does not touch a line of main clears the conflict, and an own line next to it does not (valid, invalid)',
    async () => {
      const w = world(root, { file: 'a.ts', base: 'a\nb\nc\n', text: 'main\nb\nc\n' });
      expect((await caughtUp(w)).mainConflicts).toStrictEqual(['a.ts']);
      commitFile(w.tree, 'a.ts', 'main\nown\nb\nc\n');
      expect((await caughtUp(w)).mainConflicts).toStrictEqual(['a.ts']);
      commitFile(w.tree, 'a.ts', 'main\nb\nc\nown\n');
      expect(await caughtUp(w)).toMatchObject({ behindMain: 0, catchUpRefused: undefined });
      expect(readFileSync(path.join(w.tree, 'a.ts'), 'utf8')).toBe('main\nb\nc\nown\n');
    },
    CASE_MS,
  );
});
