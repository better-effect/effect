import { execFileSync } from 'node:child_process';
import {
  chmodSync,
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
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { gitPort, mainCloneOf } from '@better-effect/zf-git';
import { GitError } from '@better-effect/zf-model';
import type { Command } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { scriptedExec, writeStubCommand } from '@better-effect/zf-testkit';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const SHA: Readonly<RegExp> = Object.freeze(/^[0-9a-f]{40}$/u);
const LOCK_SCRIPT =
  "const fs=require('node:fs');const c=process.argv[1];fs.appendFileSync(c,'x');if(fs.readFileSync(c,'utf8').length<=Number(process.argv[2])){process.stderr.write('error: cannot lock ref refs/remotes/origin/main');process.exit(1);}";

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function valueOf<A>(result: Result<A, GitError>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function failureOf<A>(result: Result<A, GitError>): GitError {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

describe('git airlock: unit tests generated from this BDD description: Given a repository and a remote, When each method runs, Then worktrees, marks, branches, files and pushes are as the vcs actions say', () => {
  let root = '';
  let main = '';
  let git: GitPort;

  const portOn = (
    options: { readonly command?: Command; readonly lsof?: Command; readonly ps?: Command } = {},
  ): GitPort => gitPort({ mainClone: main, exec: execOf(ENVIRONMENT), ...options });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-git-')));
    const origin = path.join(root, 'origin.git');
    main = path.join(root, 'main');
    sh(root, 'init', '--bare', '-b', 'main', origin);
    sh(root, 'init', '-b', 'main', main);
    writeFileSync(path.join(main, 'file.txt'), 'one\n');
    sh(main, 'add', 'file.txt');
    sh(main, 'commit', '-m', 'first');
    sh(main, 'remote', 'add', 'origin', origin);
    sh(main, 'push', '-u', 'origin', 'main');
    git = portOn();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[ADG-01] status lists a dirty file and head is a full sha', async () => {
    expect(valueOf(await git.status(main)({}))).toStrictEqual([]);
    writeFileSync(path.join(main, 'dirty.txt'), 'x');
    expect(valueOf(await git.status(main)({}))).toStrictEqual(['?? dirty.txt']);
    expect(valueOf(await git.head(main)({}))).toMatch(SHA);
  });

  it('[ADG-02] standOn detaches on the ref and returns its sha, after a fetch', async () => {
    valueOf(await git.fetch()({}));
    const sha = valueOf(await git.standOn('origin/main')({}));
    expect(sha).toBe(sh(main, 'rev-parse', 'origin/main'));
    expect(sh(main, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD');
  });

  it('[ADG-03] revParse gives the sha of a commit', async () => {
    expect(valueOf(await git.revParse('HEAD')({}))).toBe(sh(main, 'rev-parse', 'HEAD'));
  });

  it('[ADG-04] revParse of a missing ref is undefined', async () => {
    expect(valueOf(await git.revParse('no-such-ref')({}))).toBeUndefined();
  });

  it('[ADG-05] showFile gives the text at a ref and undefined for a missing file', async () => {
    expect(valueOf(await git.showFile('origin/main', 'file.txt')({}))).toBe('one\n');
    expect(valueOf(await git.showFile('origin/main', 'nope.txt')({}))).toBeUndefined();
  });

  it('[ADG-06] the three worktree forms are made, listed and removed', async () => {
    sh(main, 'branch', 'issue-2', 'origin/main');
    const [a, b, c] = ['wt-a', 'wt-b', 'wt-c'].map((name) => path.join(root, name));
    valueOf(
      await git.addWorktree({
        kind: 'new-branch',
        path: a ?? '',
        branch: 'issue-1',
        base: 'origin/main',
      })({}),
    );
    valueOf(await git.addWorktree({ kind: 'branch', path: b ?? '', branch: 'issue-2' })({}));
    valueOf(
      await git.addWorktree({ kind: 'detached', path: c ?? '', commitish: 'origin/main' })({}),
    );
    const listed = valueOf(await git.worktrees()({}));
    expect(listed.map((entry) => entry.branch)).toStrictEqual([
      'main',
      'issue-1',
      'issue-2',
      undefined,
    ]);
    valueOf(await git.removeWorktree(c ?? '', false)({}));
    expect(valueOf(await git.worktrees()({}))).toHaveLength(3);
  });

  it('[ADG-07] a worktree mark round-trips and is undefined before it is written', async () => {
    const wt = path.join(root, 'wt-m');
    valueOf(await git.addWorktree({ kind: 'detached', path: wt, commitish: 'origin/main' })({}));
    expect(valueOf(await git.readWorktreeMark(wt)({}))).toBeUndefined();
    expect(valueOf(await git.readWorktreeInstance(wt)({}))).toBeUndefined();
    valueOf(await git.markWorktree(wt, 'octo/mbp/mbp-worker-1@20261218T100000Z', 'abc123')({}));
    expect(valueOf(await git.readWorktreeMark(wt)({}))).toBe(
      'octo/mbp/mbp-worker-1@20261218T100000Z',
    );
    expect(valueOf(await git.readWorktreeInstance(wt)({}))).toBe('abc123');
  });

  it('[ADG-07b] a mark in the old format holds only the run id: its instance is undefined, and a new mark replaces it (invalid)', async () => {
    const wt = path.join(root, 'wt-old');
    valueOf(await git.addWorktree({ kind: 'detached', path: wt, commitish: 'origin/main' })({}));
    const file = path.join(sh(wt, 'rev-parse', '--absolute-git-dir'), 'run-id');
    writeFileSync(file, 'octo/mbp/mbp-worker-1@20261218T100000Z\n');
    expect(valueOf(await git.readWorktreeMark(wt)({}))).toBe(
      'octo/mbp/mbp-worker-1@20261218T100000Z',
    );
    expect(valueOf(await git.readWorktreeInstance(wt)({}))).toBeUndefined();
    valueOf(await git.markWorktree(wt, 'octo/mbp/mbp-worker-1@20261219T100000Z', 'abc123')({}));
    expect(valueOf(await git.readWorktreeInstance(wt)({}))).toBe('abc123');
  });

  it('[ADG-07c] ignored lists the paths that the ignore rules hide, and no changed or untracked path (valid)', async () => {
    const wt = path.join(root, 'wt-i');
    writeFileSync(path.join(main, '.gitignore'), 'dist/\nnotes/\n*.log\n');
    sh(main, 'add', '.gitignore');
    sh(main, 'commit', '-m', 'ignore');
    valueOf(await git.addWorktree({ kind: 'detached', path: wt, commitish: 'HEAD' })({}));
    expect(valueOf(await git.ignored(wt)({}))).toStrictEqual([]);
    mkdirSync(path.join(wt, 'dist'));
    writeFileSync(path.join(wt, 'dist', 'a.js'), 'x');
    mkdirSync(path.join(wt, 'notes'));
    writeFileSync(path.join(wt, 'notes', 'agent.md'), 'x');
    writeFileSync(path.join(wt, 'run.log'), 'x');
    writeFileSync(path.join(wt, 'plain.txt'), 'x');
    expect(valueOf(await git.ignored(wt)({}))).toStrictEqual(['dist/', 'notes/', 'run.log']);
  });

  it('[ADG-07d] ignored of a folder that is no worktree fails with a GitError (exceptional)', async () => {
    const failure = failureOf(await git.ignored(path.join(root, 'nowhere'))({}));
    expect(failure).toBeInstanceOf(GitError);
  });

  it('[ADG-08] localBranch counts the own commits against the remote branch or main', async () => {
    const wt = path.join(root, 'wt-b3');
    valueOf(
      await git.addWorktree({
        kind: 'new-branch',
        path: wt,
        branch: 'issue-3',
        base: 'origin/main',
      })({}),
    );
    writeFileSync(path.join(wt, 'more.txt'), 'x');
    sh(wt, 'add', 'more.txt');
    sh(wt, 'commit', '-m', 'second');
    const found = valueOf(await git.localBranch('issue-3')({}));
    expect([found?.ownCommits, found?.checkedOutAt]).toStrictEqual([1, wt]);
    expect(found?.sha).toBe(sh(wt, 'rev-parse', 'HEAD'));
    expect(valueOf(await git.localBranch('missing')({}))).toBeUndefined();
  });

  it('[ADG-09] a merge with a conflict answers conflict and can be aborted', async () => {
    sh(main, 'checkout', '-b', 'feature');
    writeFileSync(path.join(main, 'file.txt'), 'feature\n');
    sh(main, 'commit', '-am', 'feature');
    sh(main, 'checkout', 'main');
    writeFileSync(path.join(main, 'file.txt'), 'main\n');
    sh(main, 'commit', '-am', 'main change');
    expect(valueOf(await git.merge(main, 'feature', 'no-edit')({}))).toBe('conflict');
    valueOf(await git.abortMerge(main)({}));
    expect(valueOf(await git.status(main)({}))).toStrictEqual([]);
  });

  it('[ADG-10] processesIn keeps the processes that lsof lists with a cwd in the folder and gives the full command line of each, read with ps (valid)', async () => {
    const wt = path.join(root, 'wt-p');
    const script = `${wt}/node_modules/.pnpm/nx@24.0.6/node_modules/nx/dist/src/daemon/server/start.js`;
    const lsof = writeStubCommand(path.join(root, 'lsof'), [
      {
        match: ['-d', 'cwd'],
        stdout: [
          'COMMAND   PID   USER   FD   TYPE DEVICE SIZE/OFF   NODE NAME',
          `node     4242  octo  cwd    DIR   1,18      128      3 ${wt}`,
          `node     4243  octo  cwd    DIR   1,18      128      3 ${wt}/packages/a`,
          `zsh        99  octo  cwd    DIR   1,18        3      4 /elsewhere`,
          `node     4300  octo  cwd    DIR   1,18      128      3 ${wt}-2`,
          '',
        ].join('\n'),
      },
    ]);
    const ps = writeStubCommand(path.join(root, 'ps'), [
      { match: ['-o', 'args=', '-p', '4242'], stdout: `/usr/local/bin/node ${script}\n` },
      { match: ['-o', 'args=', '-p', '4243'], stdout: 'node build.js --watch\n' },
    ]);
    const found = valueOf(await portOn({ lsof: lsof.command, ps: ps.command }).processesIn(wt)({}));
    expect(found).toStrictEqual([
      { pid: 4242, command: `/usr/local/bin/node ${script}` },
      { pid: 4243, command: 'node build.js --watch' },
    ]);
  });

  it('[ADG-10b] a process that ps no longer knows is dropped, and one whose command line ps cannot give keeps the program name of lsof, so it still counts as busy (exceptional)', async () => {
    const wt = path.join(root, 'wt-q');
    const lsof = writeStubCommand(path.join(root, 'lsof'), [
      {
        match: ['-d', 'cwd'],
        stdout: `node 1 octo cwd DIR 1,2 128 3 ${wt}\nnode 2 octo cwd DIR 1,2 128 3 ${wt}\n`,
      },
    ]);
    const ps = writeStubCommand(path.join(root, 'ps'), [
      { match: ['-o', 'args=', '-p', '1'], stdout: '', exit: 1 },
      { match: ['-o', 'args=', '-p', '2'], stderr: 'ps: broken', exit: 2 },
    ]);
    const found = valueOf(await portOn({ lsof: lsof.command, ps: ps.command }).processesIn(wt)({}));
    expect(found).toStrictEqual([{ pid: 2, command: 'node' }]);
  });

  it('[ADG-10c] processesIn gives no process when lsof exits 1 with no output and no text, and keeps the lines that lsof prints when it exits 1 with warnings (valid)', async () => {
    const wt = path.join(root, 'wt-s');
    const none = writeStubCommand(path.join(root, 'lsof-none'), [
      { match: ['-d', 'cwd'], stdout: '', exit: 1 },
    ]);
    expect(valueOf(await portOn({ lsof: none.command }).processesIn(wt)({}))).toStrictEqual([]);
    const partial = writeStubCommand(path.join(root, 'lsof-partial'), [
      {
        match: ['-d', 'cwd'],
        stdout: `node 5 octo cwd DIR 1,2 128 3 ${wt}\n`,
        stderr: 'lsof: WARNING: can not stat() fuse file system',
        exit: 1,
      },
    ]);
    const ps = writeStubCommand(path.join(root, 'ps-s'), [
      { match: ['-o', 'args=', '-p', '5'], stdout: 'node build.js\n' },
    ]);
    expect(
      valueOf(await portOn({ lsof: partial.command, ps: ps.command }).processesIn(wt)({})),
    ).toStrictEqual([{ pid: 5, command: 'node build.js' }]);
  });

  it('[ADG-10d] processesIn fails when lsof cannot start, exits above 1, or exits 1 with an error text and no output, so that the caller cannot read an unknown as no process (invalid)', async () => {
    const wt = path.join(root, 'wt-t');
    const broken = writeStubCommand(path.join(root, 'lsof-broken'), [
      { match: ['-d', 'cwd'], stderr: 'lsof: unsupported', exit: 2 },
    ]);
    const failed = failureOf(await portOn({ lsof: broken.command }).processesIn(wt)({}));
    expect(failed.message).toBe('git -d cwd: lsof: unsupported');
    const warned = writeStubCommand(path.join(root, 'lsof-warned'), [
      { match: ['-d', 'cwd'], stdout: '', stderr: 'lsof: permission denied', exit: 1 },
    ]);
    expect(failureOf(await portOn({ lsof: warned.command }).processesIn(wt)({})).message).toBe(
      'git -d cwd: lsof: permission denied',
    );
    const missing = ['/nonexistent/lsof-never'];
    failureOf(await portOn({ lsof: missing }).processesIn(wt)({}));
  });

  it('[ADG-11] mainCloneOf finds the main clone from a linked worktree', async () => {
    const wt = path.join(root, 'wt-r');
    valueOf(await git.addWorktree({ kind: 'detached', path: wt, commitish: 'origin/main' })({}));
    expect(valueOf(await mainCloneOf({ cwd: wt, exec: execOf(ENVIRONMENT) })({}))).toBe(main);
  });

  it('[ADG-12] a worktree on a taken path fails with a GitError', async () => {
    const failure = failureOf(
      await git.addWorktree({ kind: 'detached', path: main, commitish: 'origin/main' })({}),
    );
    expect(failure).toBeInstanceOf(GitError);
    expect(failure.args.slice(0, 4)).toStrictEqual([
      '-c',
      'core.hooksPath=/dev/null',
      'worktree',
      'add',
    ]);
  });

  it('[ADG-13] fetch retries a lock error twice, then succeeds', async () => {
    const counter = path.join(root, 'count');
    const command: Command = [process.execPath, '-e', LOCK_SCRIPT, counter, '2'];
    valueOf(await portOn({ command }).fetch()({}));
    expect(readFileSync(counter, 'utf8')).toBe('xxx');
  });

  it('[ADG-14] fetch gives up after the third lock error', async () => {
    const counter = path.join(root, 'count');
    const command: Command = [process.execPath, '-e', LOCK_SCRIPT, counter, '9'];
    const failure = failureOf(await portOn({ command }).fetch()({}));
    expect(failure.stderr).toContain('cannot lock ref');
    expect(readFileSync(counter, 'utf8')).toBe('xxx');
  });

  it('[ADG-15] push sends the refspec with the hooks of the worktree off and returns the pushed sha', async () => {
    writeFileSync(path.join(main, 'more.txt'), 'x');
    sh(main, 'add', 'more.txt');
    sh(main, 'commit', '-m', 'second');
    const sha = valueOf(await git.push(main, 'HEAD:refs/heads/issue-9', {})({}));
    expect(sha).toBe(sh(main, 'rev-parse', 'HEAD'));
    expect(valueOf(await git.remoteHead('issue-9')({}))).toBe(sha);
    expect(valueOf(await git.remoteHead('no-such-branch')({}))).toBeUndefined();
  });

  it('[ADG-15b] push does not run a pre-push hook of the worktree, which a model may have written', async () => {
    const hook = path.join(main, '.git', 'hooks', 'pre-push');
    writeFileSync(hook, '#!/bin/sh\nexit 1\n');
    chmodSync(hook, 0o755);
    writeFileSync(path.join(main, 'hooked.txt'), 'x');
    sh(main, 'add', 'hooked.txt');
    sh(main, 'commit', '-m', 'hooked');
    const sha = valueOf(await git.push(main, 'HEAD:refs/heads/issue-10', {})({}));
    expect(valueOf(await git.remoteHead('issue-10')({}))).toBe(sha);
  });

  it('[ADG-16] ownCommits, countCommits, changedFiles and diff read the range', async () => {
    writeFileSync(path.join(main, 'more.txt'), 'x');
    sh(main, 'add', 'more.txt');
    sh(main, 'commit', '-m', 'second');
    const own = valueOf(await git.ownCommits(main, 'origin/main')({}));
    expect(own).toStrictEqual([sh(main, 'rev-parse', 'HEAD')]);
    expect(valueOf(await git.countCommits(main, 'origin/main..HEAD')({}))).toBe(1);
    expect(valueOf(await git.changedFiles('origin/main', 'HEAD', ['more.txt'])({}))).toStrictEqual([
      'more.txt',
    ]);
    expect(valueOf(await git.diff(main, 'origin/main..HEAD', true)({}))).toBe('more.txt\n');
  });

  it('[ADG-17] log prints one oneline entry for each commit of the range, and none for an empty range (valid)', async () => {
    writeFileSync(path.join(main, 'logged.txt'), 'x');
    sh(main, 'add', 'logged.txt');
    sh(main, 'commit', '-m', 'third change');
    const lines = valueOf(await git.log(main, 'origin/main..HEAD')({}));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^[0-9a-f]+ third change$/u);
    expect(valueOf(await git.log(main, 'HEAD..HEAD')({}))).toStrictEqual([]);
  });

  it('[ADG-18] log of a range that git cannot resolve fails with the git text (exceptional)', async () => {
    const result = await git.log(main, 'origin/no-such-branch..HEAD')({});
    expect(result.kind).toBe('failure');
  });

  it('[ADG-19] strayStatus prints the NUL separated status with each untracked file and no ignored file, diffCached and diffWorking print binary safe patches, and restorePaths brings the listed paths back from HEAD and leaves the others (valid)', async () => {
    writeFileSync(path.join(main, '.gitignore'), 'ignored.txt\n');
    sh(main, 'add', '.gitignore');
    sh(main, 'commit', '-m', 'ignore');
    writeFileSync(path.join(main, 'file.txt'), 'one\nstaged\n');
    sh(main, 'add', 'file.txt');
    writeFileSync(path.join(main, 'file.txt'), 'one\nstaged\nworking\n');
    writeFileSync(path.join(main, 'new file.txt'), 'added\n');
    sh(main, 'add', 'new file.txt');
    mkdirSync(path.join(main, 'dir'));
    writeFileSync(path.join(main, 'dir', 'in.txt'), 'u\n');
    writeFileSync(path.join(main, 'ignored.txt'), 'i\n');
    expect(valueOf(await git.strayStatus(main)({})).split('\0')).toStrictEqual([
      'MM file.txt',
      'A  new file.txt',
      '?? dir/in.txt',
      '',
    ]);
    expect(valueOf(await git.diffCached(main)({}))).toContain('+staged');
    expect(valueOf(await git.diffCached(main)({}))).toContain('+++ b/new file.txt');
    expect(valueOf(await git.diffWorking(main)({}))).toContain('+working');
    valueOf(await git.restorePaths(main, ['file.txt', 'new file.txt'])({}));
    expect(valueOf(await git.strayStatus(main)({})).split('\0')).toStrictEqual([
      '?? dir/in.txt',
      '',
    ]);
    expect(readFileSync(path.join(main, 'file.txt'), 'utf8')).toBe('one\n');
    expect(readFileSync(path.join(main, 'ignored.txt'), 'utf8')).toBe('i\n');
    expect(readFileSync(path.join(main, 'dir', 'in.txt'), 'utf8')).toBe('u\n');
  });

  it('[ADG-20] restorePaths runs one restore command with the listed paths after a double dash, taken literally, and no reset, clean, stash or checkout (valid)', async () => {
    const exec = scriptedExec();
    const recorded = gitPort({ mainClone: main, exec });
    valueOf(await recorded.restorePaths(main, ['a b.txt', '*.ts', ':(top)x', '-n'])({}));
    expect(exec.calls).toHaveLength(1);
    const [call] = exec.calls;
    expect(call?.command).toBe('git');
    expect(call?.cwd).toBe(main);
    expect(call?.args).toStrictEqual([
      '--literal-pathspecs',
      'restore',
      '--source=HEAD',
      '--staged',
      '--worktree',
      '--',
      'a b.txt',
      '*.ts',
      ':(top)x',
      '-n',
    ]);
    const joined = (call?.args ?? []).join(' ');
    for (const word of ['reset', 'clean', 'stash', 'checkout']) {
      expect(joined).not.toContain(word);
    }
  });

  it('[ADG-21] restorePaths with no path runs no command, and a path git does not know fails with a GitError that restores nothing (invalid, exceptional)', async () => {
    const exec = scriptedExec();
    const recorded = gitPort({ mainClone: main, exec });
    valueOf(await recorded.restorePaths(main, [])({}));
    expect(exec.calls).toHaveLength(0);
    writeFileSync(path.join(main, 'file.txt'), 'one\nlocal\n');
    const result = await git.restorePaths(main, ['file.txt', 'no-such-file.txt'])({});
    expect(failureOf(result)).toBeInstanceOf(GitError);
    expect(readFileSync(path.join(main, 'file.txt'), 'utf8')).toBe('one\nlocal\n');
  });

  it('[ADG-22] strayStatus, diffCached and diffWorking of a folder that is no repository fail with a GitError (exceptional)', async () => {
    const outside = path.join(root, 'outside');
    mkdirSync(outside);
    for (const read of [git.strayStatus, git.diffCached, git.diffWorking]) {
      expect(failureOf(await read(outside)({}))).toBeInstanceOf(GitError);
    }
  });

  it('[ADG-23] diffCached and diffWorking ignore the git config of the person: no external diff, no text conversion, no color, always a/ and b/ prefixes and full object names (valid)', async () => {
    writeFileSync(path.join(main, '.gitattributes'), '*.txt diff=weird\n');
    sh(main, 'config', 'diff.noprefix', 'true');
    sh(main, 'config', 'diff.mnemonicPrefix', 'true');
    sh(main, 'config', 'color.ui', 'always');
    sh(main, 'config', 'diff.external', 'false');
    sh(main, 'config', 'diff.weird.textconv', 'false');
    sh(main, 'config', 'diff.renames', 'copies');
    writeFileSync(path.join(main, 'file.txt'), 'one\nstaged\n');
    sh(main, 'add', 'file.txt');
    writeFileSync(path.join(main, 'file.txt'), 'one\nstaged\nworking\n');
    for (const text of [
      valueOf(await git.diffCached(main)({})),
      valueOf(await git.diffWorking(main)({})),
    ]) {
      expect(text.startsWith('diff --git a/file.txt b/file.txt\n')).toBe(true);
      expect(text).toContain('--- a/file.txt\n+++ b/file.txt\n');
      expect(text).not.toContain('\u001b');
      expect(text).toMatch(/\nindex [0-9a-f]{40}\.\.[0-9a-f]{40} /u);
    }
    expect(valueOf(await git.diffCached(main)({}))).toContain('+staged');
    expect(valueOf(await git.diffWorking(main)({}))).toContain('+working');
  });

  it('[ADG-24] diffCached and diffWorking with paths list only those paths, taken literally, and an empty list lists all (valid)', async () => {
    writeFileSync(path.join(main, 'b.txt'), 'b\n');
    writeFileSync(path.join(main, '*.txt'), 'star\n');
    sh(main, 'add', 'b.txt', '*.txt');
    sh(main, 'commit', '-m', 'more');
    for (const name of ['file.txt', 'b.txt', '*.txt'])
      writeFileSync(path.join(main, name), 'changed\n');
    sh(main, 'add', 'file.txt', 'b.txt', '*.txt');
    const only = valueOf(await git.diffCached(main, ['*.txt'])({}));
    expect(only).toContain('diff --git a/*.txt b/*.txt');
    expect(only).not.toContain('a/file.txt');
    expect(only).not.toContain('a/b.txt');
    const all = valueOf(await git.diffCached(main, [])({}));
    expect(all).toContain('a/file.txt');
    expect(all).toContain('a/b.txt');
    writeFileSync(path.join(main, 'file.txt'), 'again\n');
    const working = valueOf(await git.diffWorking(main, ['file.txt'])({}));
    expect(working).toContain('diff --git a/file.txt b/file.txt');
    expect(working).not.toContain('a/b.txt');
  });

  it('[ADG-25] diffCached and diffWorking run one diff command with the fixed option words and the paths after a double dash (valid)', async () => {
    const exec = scriptedExec();
    const recorded = gitPort({ mainClone: main, exec });
    valueOf(await recorded.diffCached(main, ['a b.txt'])({}));
    valueOf(await recorded.diffWorking(main)({}));
    const fixed = [
      '--binary',
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      '--no-renames',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      '--full-index',
    ];
    expect(exec.calls.map((call) => call.args)).toStrictEqual([
      [
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.quotePath=false',
        '--literal-pathspecs',
        'diff',
        '--cached',
        ...fixed,
        '--',
        'a b.txt',
      ],
      [
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.quotePath=false',
        '--literal-pathspecs',
        'diff',
        ...fixed,
      ],
    ]);
  });

  it('[ADG-26] operationIn names the merge, rebase, cherry-pick, revert or bisect state file that exists in the git dir, and is undefined with none (valid, invalid)', async () => {
    expect(valueOf(await git.operationIn(main)({}))).toBeUndefined();
    const gitDir = path.join(main, '.git');
    for (const name of [
      'MERGE_HEAD',
      'REBASE_HEAD',
      'CHERRY_PICK_HEAD',
      'REVERT_HEAD',
      'BISECT_LOG',
    ]) {
      writeFileSync(path.join(gitDir, name), 'x\n');
      expect(valueOf(await git.operationIn(main)({}))).toBe(name);
      rmSync(path.join(gitDir, name));
    }
    for (const name of ['rebase-merge', 'rebase-apply']) {
      mkdirSync(path.join(gitDir, name));
      expect(valueOf(await git.operationIn(main)({}))).toBe(name);
      rmSync(path.join(gitDir, name), { recursive: true });
    }
    expect(valueOf(await git.operationIn(main)({}))).toBeUndefined();
  });

  it('[ADG-27] operationIn of a folder that is no repository fails with a GitError (exceptional)', async () => {
    const outside = path.join(root, 'outside');
    mkdirSync(outside);
    expect(failureOf(await git.operationIn(outside)({}))).toBeInstanceOf(GitError);
  });

  it('[ADG-28] stageAll stages a changed, a deleted and a new file of a detached worktree, leaves the ignored files out, and diffCached then prints a patch that git apply takes in a clean worktree (valid)', async () => {
    writeFileSync(path.join(main, '.gitignore'), 'dist/\n');
    sh(main, 'add', '.gitignore');
    sh(main, 'commit', '-m', 'ignore');
    sh(main, 'push', 'origin', 'main');
    const scratch = path.join(root, 'scratch-a');
    const fresh = path.join(root, 'scratch-b');
    for (const folder of [scratch, fresh]) {
      valueOf(
        await git.addWorktree({ kind: 'detached', path: folder, commitish: 'origin/main' })({}),
      );
    }
    writeFileSync(path.join(scratch, 'file.txt'), 'one\nchanged\n');
    writeFileSync(path.join(scratch, 'new file.txt'), 'added\n');
    mkdirSync(path.join(scratch, 'dist'));
    writeFileSync(path.join(scratch, 'dist', 'out.js'), 'built\n');
    valueOf(await git.stageAll(scratch)({}));
    const patch = valueOf(await git.diffCached(scratch)({}));
    expect(patch).toContain('+changed');
    expect(patch).toContain('+++ b/new file.txt');
    expect(patch).not.toContain('dist/out.js');
    expect(sh(scratch, 'rev-parse', 'HEAD')).toBe(sh(main, 'rev-parse', 'origin/main'));
    const file = path.join(root, 'saved.patch');
    writeFileSync(file, patch);
    sh(fresh, 'apply', file);
    expect(readFileSync(path.join(fresh, 'file.txt'), 'utf8')).toBe('one\nchanged\n');
    expect(readFileSync(path.join(fresh, 'new file.txt'), 'utf8')).toBe('added\n');
  });

  it('[ADG-29] stageAll of a clean worktree changes nothing and diffCached prints an empty patch (invalid)', async () => {
    const scratch = path.join(root, 'scratch-clean');
    valueOf(
      await git.addWorktree({ kind: 'detached', path: scratch, commitish: 'origin/main' })({}),
    );
    valueOf(await git.stageAll(scratch)({}));
    expect(valueOf(await git.diffCached(scratch)({}))).toBe('');
    expect(valueOf(await git.status(scratch)({}))).toStrictEqual([]);
  });

  it('[ADG-30] stageAll runs one add command with -A and no reset, clean or checkout, and a folder that is no repository fails with a GitError (exceptional)', async () => {
    const exec = scriptedExec();
    const recorded = gitPort({ mainClone: main, exec });
    valueOf(await recorded.stageAll(main)({}));
    expect(exec.calls.map((call) => call.args.join(' '))).toStrictEqual([
      '-c core.hooksPath=/dev/null -c core.fsmonitor=false add -A',
    ]);
    const outside = path.join(root, 'outside');
    mkdirSync(outside);
    expect(failureOf(await git.stageAll(outside)({}))).toBeInstanceOf(GitError);
  });

  it('[ADG-31] diffCachedRaw lists a nested repository and an embedded worktree as gitlinks of mode 160000 after stageAll, and nothing for a clean worktree (valid, invalid)', async () => {
    const scratch = path.join(root, 'scratch-nested');
    valueOf(
      await git.addWorktree({ kind: 'detached', path: scratch, commitish: 'origin/main' })({}),
    );
    expect(valueOf(await git.diffCachedRaw(scratch)({}))).toBe('');
    const nested = path.join(scratch, 'nested');
    mkdirSync(nested);
    sh(nested, 'init', '-b', 'main');
    writeFileSync(path.join(nested, 'work.txt'), 'precious\n');
    sh(nested, 'add', 'work.txt');
    sh(nested, 'commit', '-m', 'inner');
    writeFileSync(path.join(scratch, 'plain.txt'), 'plain\n');
    valueOf(await git.stageAll(scratch)({}));
    const lines = valueOf(await git.diffCachedRaw(scratch)({}))
      .trim()
      .split('\n');
    expect(lines.map((line) => line.split(' ').slice(0, 2).join(' '))).toStrictEqual([
      ':000000 160000',
      ':000000 100644',
    ]);
  });

  it('[ADG-32] writePatch lets git write the file itself, so bytes that are no UTF-8 survive, checkPatchApplied proves that the file round-trips, and a cut file or a file of other changes fails the check (valid, invalid, exceptional)', async () => {
    const scratch = path.join(root, 'scratch-bytes');
    const fresh = path.join(root, 'scratch-fresh');
    for (const folder of [scratch, fresh]) {
      valueOf(
        await git.addWorktree({ kind: 'detached', path: folder, commitish: 'origin/main' })({}),
      );
    }
    const bytes = Buffer.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28, 0x0a]);
    writeFileSync(path.join(scratch, 'blob.bin'), bytes);
    writeFileSync(path.join(scratch, 'latin.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
    valueOf(await git.stageAll(scratch)({}));
    const file = path.join(root, 'saved.patch');
    valueOf(await git.writePatch(scratch, file)({}));
    valueOf(await git.checkPatchApplied(scratch, file)({}));
    sh(fresh, 'apply', file);
    expect(readFileSync(path.join(fresh, 'blob.bin')).equals(bytes)).toBe(true);
    expect(readFileSync(path.join(fresh, 'latin.txt'))[3]).toBe(0xe9);
    const whole = readFileSync(file);
    const cut = path.join(root, 'cut.patch');
    writeFileSync(cut, whole.subarray(0, Math.floor(whole.length / 2)));
    expect(failureOf(await git.checkPatchApplied(scratch, cut)({}))).toBeInstanceOf(GitError);
    const other = path.join(root, 'other.patch');
    writeFileSync(
      other,
      'diff --git a/file.txt b/file.txt\n--- a/file.txt\n+++ b/file.txt\n@@ -1 +1,2 @@\n one\n+two\n',
    );
    expect(failureOf(await git.checkPatchApplied(scratch, other)({}))).toBeInstanceOf(GitError);
  });

  it('[ADG-33] writeGitFile and readGitFile keep a file in the git folder of the worktree, outside the tree, and a missing file reads as undefined (valid, invalid)', async () => {
    const scratch = path.join(root, 'scratch-admin');
    valueOf(
      await git.addWorktree({ kind: 'detached', path: scratch, commitish: 'origin/main' })({}),
    );
    expect(valueOf(await git.readGitFile(scratch, 'room-prepared')({}))).toBeUndefined();
    valueOf(await git.writeGitFile(scratch, 'room-prepared', 'abc\nhash\n')({}));
    expect(valueOf(await git.readGitFile(scratch, 'room-prepared')({}))).toBe('abc\nhash\n');
    expect(valueOf(await git.status(scratch)({}))).toStrictEqual([]);
    expect(valueOf(await git.readGitFile(main, 'room-prepared')({}))).toBeUndefined();
    const adminFile = sh(scratch, 'rev-parse', '--git-path', 'room-prepared');
    expect(readFileSync(path.resolve(scratch, adminFile), 'utf8')).toBe('abc\nhash\n');
  });

  it('[ADG-34] status and ignored still list an untracked file and an ignored file when the repository config hides untracked files (invalid)', async () => {
    writeFileSync(path.join(main, '.gitignore'), 'notes/\n');
    sh(main, 'add', '.gitignore');
    sh(main, 'commit', '-m', 'ignore');
    sh(main, 'config', 'status.showUntrackedFiles', 'no');
    writeFileSync(path.join(main, 'new.txt'), 'x');
    mkdirSync(path.join(main, 'notes'));
    writeFileSync(path.join(main, 'notes', 'a.md'), 'x');
    expect(valueOf(await git.status(main)({}))).toStrictEqual(['?? new.txt']);
    expect(valueOf(await git.ignored(main)({}))).toContain('notes/');
  });

  it('[ADG-35] status, ignored and the diff calls turn the file system monitor off, and checkPatchApplied runs git apply with the same word (exceptional)', async () => {
    const exec = scriptedExec();
    const recorded = gitPort({ mainClone: main, exec });
    valueOf(await recorded.status(main)({}));
    valueOf(await recorded.ignored(main)({}));
    valueOf(await recorded.diffCachedRaw(main)({}));
    valueOf(await recorded.writePatch(main, '/x.patch')({}));
    valueOf(await recorded.checkPatchApplied(main, '/x.patch')({}));
    expect(
      exec.calls.every(
        (call) =>
          call.args.slice(0, 2).join(' ') === '-c core.fsmonitor=false' ||
          call.args.slice(0, 2).join(' ') === '-c core.hooksPath=/dev/null',
      ),
    ).toBe(true);
    expect(exec.calls.map((call) => call.args.join(' '))).toContain(
      '-c core.fsmonitor=false apply --check --reverse --cached /x.patch',
    );
  });
});
