import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { gitPort } from '@better-effect/zf-git';
import type { StateError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import {
  catchUpOf,
  markersText,
  mergeMessageOf,
  stageOpenMerge,
} from '@better-effect/zf-worktrees';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Runner',
  GIT_AUTHOR_EMAIL: 'runner@example.test',
  GIT_COMMITTER_NAME: 'Runner',
  GIT_COMMITTER_EMAIL: 'runner@example.test',
});
const BASE = 'origin/main';
const HOOKS = ['pre-commit', 'commit-msg', 'pre-merge-commit', 'post-merge', 'post-commit'];

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function readText(file: string): Op<string | undefined, StateError> {
  return async () => Promise.resolve(ok(existsSync(file) ? readFileSync(file, 'utf8') : undefined));
}

describe('catch-up of an issue worktree by a merge on real git: unit tests generated from this BDD description. Given a main clone, an issue branch with a commit of its own and a main that moved on, made with real git, and a worktree of the branch, When the director catches the worktree up, Then a branch that is behind and merges cleanly is merged by the director: the head is a merge commit of the old head and origin/main with the identity of the runner, the worktree is clean and no hook of the repository runs (CUM-01). Given the branch and main changed the same lines, Then the merge stays in progress with the conflict markers in the worktree, the head does not move and the conflicted paths are recorded (CUM-02). Given the markers are left, Then the director stages nothing and makes no commit, so the run can push no broken tree (CUM-03). Given the model resolved the markers with its file tools, Then the director stages the file and concludes the merge commit with two parents (CUM-04). Given the rule "refuse" of a worktree that is prepared ahead, Then a merge that conflicts is not started (CUM-05).', () => {
  let root = '';
  let main = '';
  let tree = '';
  let real: GitPort;

  const commitOn = (branch: string, files: Readonly<Record<string, string>>): void => {
    sh(main, 'checkout', '-q', branch);
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(main, name), text);
    sh(main, 'add', '--all');
    sh(main, 'commit', '-q', '-m', `change on ${branch}`);
    sh(main, 'push', '-q', 'origin', branch);
  };

  const worktreeOf = (): string => {
    sh(main, 'checkout', '-q', 'main');
    const folder = path.join(main, '.worktrees', 'red-1');
    mkdirSync(path.dirname(folder), { recursive: true });
    sh(main, 'worktree', 'add', '-q', '--detach', folder, 'origin/issue-1');
    return folder;
  };

  const hooked = (): string => {
    const hooks = path.join(root, 'hooks');
    const ran = path.join(root, 'HOOKRAN');
    mkdirSync(hooks);
    for (const name of HOOKS) {
      writeFileSync(path.join(hooks, name), `#!/bin/sh\necho ${name} >> '${ran}'\n`, {
        mode: 0o755,
      });
    }
    sh(main, 'config', 'core.hooksPath', hooks);
    return ran;
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-catch-up-')));
    const origin = path.join(root, 'origin.git');
    main = path.join(root, 'main');
    sh(root, 'init', '-q', '--bare', '-b', 'main', origin);
    sh(root, 'init', '-q', '-b', 'main', main);
    writeFileSync(path.join(main, 'file.txt'), 'one\n');
    sh(main, 'add', 'file.txt');
    sh(main, 'commit', '-q', '-m', 'first');
    sh(main, 'remote', 'add', 'origin', origin);
    sh(main, 'push', '-q', '-u', 'origin', 'main');
    sh(main, 'branch', 'issue-1');
    real = gitPort({
      mainClone: main,
      exec: execOf(ENVIRONMENT),
      network: { kind: 'url', url: origin },
    });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[CUM-01] a branch that is behind and merges cleanly is merged by the director: a merge commit of the old head and origin/main with the identity of the runner, a clean worktree, and no hook runs (valid)', async () => {
    commitOn('issue-1', { 'own.txt': 'issue\n' });
    commitOn('main', { 'file.txt': 'main\n' });
    tree = worktreeOf();
    const ran = hooked();
    const before = sh(tree, 'rev-parse', 'HEAD');
    const caught = valueOf(await run(catchUpOf(real, tree, BASE)));
    expect(caught).toStrictEqual({
      behindMain: 0,
      catchUpRefused: undefined,
      merged: { base: BASE, state: 'committed', conflicts: [] },
    });
    expect(sh(tree, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').slice(1)).toStrictEqual([
      before,
      sh(main, 'rev-parse', BASE),
    ]);
    expect(sh(tree, 'log', '-1', '--format=%an <%ae> %s')).toBe(
      `Runner <runner@example.test> ${mergeMessageOf(BASE)}`,
    );
    expect(sh(tree, 'status', '--porcelain')).toBe('');
    expect(readFileSync(path.join(tree, 'file.txt'), 'utf8')).toBe('main\n');
    expect(readFileSync(path.join(tree, 'own.txt'), 'utf8')).toBe('issue\n');
    expect(valueOf(await run(real.operationIn(tree)))).toBeUndefined();
    expect(existsSync(ran)).toBe(false);
  });

  it('[CUM-02] a branch that is behind and conflicts keeps the merge in progress: the markers are in the file, the head does not move, and the conflicted paths are recorded (invalid)', async () => {
    commitOn('issue-1', { 'file.txt': 'issue\n' });
    commitOn('main', { 'file.txt': 'main\n', 'main-only.txt': 'new\n' });
    tree = worktreeOf();
    const before = sh(tree, 'rev-parse', 'HEAD');
    const caught = valueOf(await run(catchUpOf(real, tree, BASE)));
    expect(caught).toStrictEqual({
      behindMain: 1,
      catchUpRefused: undefined,
      merged: { base: BASE, state: 'open', conflicts: ['file.txt'] },
    });
    expect(sh(tree, 'rev-parse', 'HEAD')).toBe(before);
    expect(sh(tree, 'rev-parse', 'MERGE_HEAD')).toBe(sh(main, 'rev-parse', BASE));
    const text = readFileSync(path.join(tree, 'file.txt'), 'utf8');
    expect(text).toContain('<<<<<<< HEAD\nissue\n=======\nmain\n>>>>>>> origin/main');
  });

  it('[CUM-03] markers that are left stop the director: nothing is staged, no commit is made and the merge stays in progress, so the run pushes no broken tree (invalid)', async () => {
    commitOn('issue-1', { 'file.txt': 'issue\n' });
    commitOn('main', { 'file.txt': 'main\n' });
    tree = worktreeOf();
    const before = sh(tree, 'rev-parse', 'HEAD');
    await run(catchUpOf(real, tree, BASE));
    const staged = valueOf(await run(stageOpenMerge({ git: real, readText }, tree)));
    expect(staged).toStrictEqual({ kind: 'markers', text: markersText(['file.txt']) });
    expect(sh(tree, 'status', '--porcelain')).toBe('UU file.txt');
    expect(sh(tree, 'rev-parse', 'HEAD')).toBe(before);
    expect(valueOf(await run(real.operationIn(tree)))).toBe('MERGE_HEAD');
    expect((await run(real.commitStaged(tree, 'a commit over markers'))).kind).toBe('failure');
    expect(sh(tree, 'rev-parse', 'HEAD')).toBe(before);
  });

  it('[CUM-04] markers that the model resolved with its file tools let the director conclude the merge: the file is staged, and the commit has the old head and origin/main as parents (valid)', async () => {
    commitOn('issue-1', { 'file.txt': 'issue\n' });
    commitOn('main', { 'file.txt': 'main\n', 'main-only.txt': 'new\n' });
    tree = worktreeOf();
    const ran = hooked();
    const before = sh(tree, 'rev-parse', 'HEAD');
    await run(catchUpOf(real, tree, BASE));
    writeFileSync(path.join(tree, 'file.txt'), 'issue and main\n');
    const staged = valueOf(await run(stageOpenMerge({ git: real, readText }, tree)));
    expect(staged).toStrictEqual({ kind: 'merge', theirs: ['main-only.txt'] });
    expect(sh(tree, 'status', '--porcelain').split('\n')).toStrictEqual([
      'M  file.txt',
      'A  main-only.txt',
    ]);
    expect((await run(real.commitStaged(tree, 'Resolve the conflict with main'))).kind).toBe('ok');
    expect(sh(tree, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').slice(1)).toStrictEqual([
      before,
      sh(main, 'rev-parse', BASE),
    ]);
    expect(sh(tree, 'log', '-1', '--format=%s')).toBe('Resolve the conflict with main');
    expect(readFileSync(path.join(tree, 'file.txt'), 'utf8')).toBe('issue and main\n');
    expect(sh(tree, 'status', '--porcelain')).toBe('');
    expect(valueOf(await run(real.operationIn(tree)))).toBeUndefined();
    expect(valueOf(await run(real.countCommits(tree, `HEAD..${BASE}`)))).toBe(0);
    expect(existsSync(ran)).toBe(false);
  });

  it('[CUM-05] the rule "refuse" starts no merge that conflicts: the worktree stays clean at its head and the catch-up is refused (invalid)', async () => {
    commitOn('issue-1', { 'file.txt': 'issue\n' });
    commitOn('main', { 'file.txt': 'main\n' });
    tree = worktreeOf();
    const before = sh(tree, 'rev-parse', 'HEAD');
    const caught = valueOf(await run(catchUpOf(real, tree, BASE, 'refuse')));
    expect(caught).toStrictEqual({ behindMain: 1, catchUpRefused: BASE });
    expect(sh(tree, 'status', '--porcelain')).toBe('');
    expect(sh(tree, 'rev-parse', 'HEAD')).toBe(before);
    expect(valueOf(await run(real.operationIn(tree)))).toBeUndefined();
  });
});
