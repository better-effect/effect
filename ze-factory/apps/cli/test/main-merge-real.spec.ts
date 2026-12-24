import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { gitPort } from '@better-effect/zf-git';
import { execOf } from '@better-effect/zf-host-node';
import {
  catchUpOf,
  headIsOnlyMainMerge,
  makeWorktree,
  pruneLeftovers,
  readWorktreeFacts,
  worktreePlan,
} from '@better-effect/zf-worktrees';
import type { CaughtUp, LeftoverScope, WorktreeFacts } from '@better-effect/zf-worktrees';
import { serialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { memoryFolder } from '@better-effect/zf-state/testkit';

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

interface Diverged extends World {
  readonly origin: string;
}

const OLD_RUN = 'octo/mbp/w-1@20261218T090000Z';
const NEXT_RUN = 'octo/mbp/w-1@20261219T090000Z';

function divergedWorld(root: string): Diverged {
  const main = path.join(root, 'main');
  const origin = path.join(root, 'origin.git');
  const tree = path.join(root, 'red-1');
  sh(root, 'init', '-q', '--bare', '-b', 'main', origin);
  sh(root, 'init', '-q', '-b', 'main', main);
  commitFile(main, 'a.ts', 'a\n');
  sh(main, 'remote', 'add', 'origin', origin);
  sh(main, 'checkout', '-q', '-b', 'side');
  commitFile(main, 'r.ts', 'remote\n');
  sh(main, 'push', '-q', 'origin', 'main', 'side:issue-1');
  sh(main, 'checkout', '-q', 'main');
  sh(main, 'worktree', 'add', '-q', '--detach', tree, 'main');
  const own = commitFile(tree, 'own.ts', 'own\n');
  commitFile(main, 'b.ts', 'b\n');
  sh(main, 'push', '-q', 'origin', 'main');
  writeFileSync(
    sh(tree, 'rev-parse', '--path-format=absolute', '--git-path', 'run-id'),
    `${OLD_RUN}\ninst-a\n`,
  );
  return { main, tree, own, origin };
}

function asideFileOf(w: Diverged): string {
  return sh(w.tree, 'rev-parse', '--path-format=absolute', '--git-path', 'set-aside');
}

function portOf(w: Diverged): GitPort {
  return gitPort({
    mainClone: w.main,
    exec: execOf(ENVIRONMENT),
    network: { kind: 'url', url: w.origin },
    lsof: ['true'],
  });
}

function valueOp<A>(value: A): Op<A> {
  return op('value')(async () => Promise.resolve(value));
}

async function done<A>(operation: Op<A, unknown>): Promise<A> {
  const result = await run(operation);
  return result.kind === 'ok'
    ? result.value
    : panic(new Error(`ended as ${JSON.stringify(result)}`));
}

function scopeOf(): LeftoverScope {
  return {
    owner: 'octo/mbp/',
    instance: 'inst-a',
    standing: () => valueOp('ended'),
    lock: serialLock(),
  };
}

async function claimed(
  w: Diverged,
  runID: string,
): Promise<{ readonly facts: WorktreeFacts; readonly made: unknown }> {
  const git = portOf(w);
  const facts = await done(
    readWorktreeFacts(git, memoryFolder(), {
      mainClone: w.main,
      root: path.dirname(w.tree),
      state: 'red',
      issue: 1,
      branch: 'issue-1',
      pull: undefined,
      continues: undefined,
      leftovers: scopeOf(),
    }),
  );
  const made = await done(
    makeWorktree(git, serialLock(), {
      plan: worktreePlan(facts),
      runId: runID,
      instance: 'inst-a',
      scratch: false,
      record: () => valueOp(undefined),
    }),
  );
  return { facts, made };
}

describe('the clean merge of main on a real repository: unit tests generated from this BDD description: Given a worktree with a commit of its own and a newer main, When the runner catches it up through the real git port, Then a clean merge moves the branch to a merge commit with both parents (MMR-01), a conflict leaves the head, the index and the files as they were (MMR-02), a changed file that main did not touch is kept over the merge (MMR-06), one that main changed stops it (MMR-04), and a file rewritten with the text of main plus an own line away from the change of main has no conflict any more (MMR-05); the merge commit alone is no work when its first parent is pushed (MMR-03); a leftover that diverged from the remote branch gets both merges (MMR-07), one with a changed file that the remote changed too stays as it is while the run starts at the remote branch (MMR-08), and a later run skips it and the housekeeping removes it after its work is in patches (MMR-09)', () => {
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

  it(
    '[MMR-07] a leftover that diverged from the remote branch and is clean is reused with the remote branch and main merged (valid)',
    async () => {
      const w = divergedWorld(root);
      const { made } = await claimed(w, NEXT_RUN);
      expect(made).toMatchObject({ record: { path: w.tree }, behindMain: 0 });
      expect(made).not.toHaveProperty('aside');
      expect(sh(w.tree, 'ls-files').split('\n')).toStrictEqual(['a.ts', 'b.ts', 'own.ts', 'r.ts']);
      expect(sh(w.tree, 'rev-list', '--count', 'HEAD..origin/issue-1')).toBe('0');
    },
    CASE_MS,
  );

  it(
    '[MMR-08] a changed file that the remote branch changed too keeps the leftover as it is, and the run gets a new worktree at the remote branch (invalid)',
    async () => {
      const w = divergedWorld(root);
      writeFileSync(path.join(w.tree, 'r.ts'), 'mine\n');
      const { made } = await claimed(w, NEXT_RUN);
      const fresh = path.join(root, 'red-1-2');
      expect(made).toMatchObject({ record: { path: fresh }, aside: { path: w.tree } });
      expect(sh(w.tree, 'rev-parse', 'HEAD')).toBe(w.own);
      expect(readFileSync(path.join(w.tree, 'r.ts'), 'utf8')).toBe('mine\n');
      expect(readFileSync(path.join(fresh, 'r.ts'), 'utf8')).toBe('remote\n');
      expect(sh(fresh, 'ls-files')).not.toContain('own.ts');
      expect(readFileSync(asideFileOf(w), 'utf8')).toContain('git refused the merge');
    },
    CASE_MS,
  );

  it(
    '[MMR-09] a leftover that was set aside is not taken by a later run, also when it is clean, and the housekeeping removes it after its commits and its changes are saved (valid)',
    async () => {
      const w = divergedWorld(root);
      writeFileSync(asideFileOf(w), '2026-12-19T09:00:00.000Z\nit diverged\n');
      const { facts, made } = await claimed(w, NEXT_RUN);
      expect(facts.resumed).toBeUndefined();
      expect(made).toMatchObject({ record: { path: path.join(root, 'red-1-2') } });
      writeFileSync(path.join(w.tree, 'new.ts'), 'new\n');
      const saved = (name: string): string => path.join(root, `${name}.patch`);
      const pruned = await done(
        pruneLeftovers(portOf(w), scopeOf(), {
          root,
          keep: new Set([path.join(root, 'red-1-2')]),
          aside: {
            before: Number.MAX_SAFE_INTEGER,
            sinkOf: () => ({
              fileOf: (name) => valueOp(saved(name)),
              seal: () => valueOp(true),
              discard: () => valueOp(undefined),
            }),
            write: (file, text) => {
              writeFileSync(file, text);
              return valueOp(true);
            },
          },
        }),
      );
      expect(pruned.map((each) => each.path)).toStrictEqual([w.tree]);
      expect(existsSync(w.tree)).toBe(false);
      expect(readFileSync(saved('red-1'), 'utf8')).toContain('new.ts');
      const base = path.join(root, 'check');
      sh(w.main, 'worktree', 'add', '-q', '--detach', base, `origin/issue-1~1`);
      sh(base, 'apply', saved('red-1-commits'));
      expect(readFileSync(path.join(base, 'own.ts'), 'utf8')).toBe('own\n');
    },
    CASE_MS,
  );
});
