import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { HARDENED_WORDS, gitPort, mainCloneOf } from '@better-effect/zf-git';
import { GitError } from '@better-effect/zf-model';
import type { Command } from '@better-effect/zf-model';
import type { Exec, ExecInput, GitPort } from '@better-effect/zf-ports';
import { writeStubCommand } from '@better-effect/zf-testkit';
import { GIT_ENVIRONMENT, sh } from './support/git-fixture.ts';
import { mainPin, scriptedOn, verbsOf } from './support/git-scripted.ts';

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const SHA: Readonly<RegExp> = Object.freeze(/^[0-9a-f]{40}$/u);
const LOCK_SCRIPT =
  "const fs=require('node:fs');if(process.argv.includes('--git-common-dir')){process.stdout.write(process.argv[3]+'\\n');process.exit(0);}if(!process.argv.includes('fetch')){process.exit(0);}const c=process.argv[1];fs.appendFileSync(c,'x');if(fs.readFileSync(c,'utf8').length<=Number(process.argv[2])){process.stderr.write('error: cannot lock ref refs/remotes/origin/main');process.exit(1);}";

interface LabFolders {
  readonly root: string;
  readonly main: string;
  readonly origin: string;
}

function templateLab(): string {
  const template = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-git-template-')));
  const templateOrigin = path.join(template, 'origin.git');
  const templateMain = path.join(template, 'main');
  sh(template, 'init', '--bare', '-b', 'main', templateOrigin);
  sh(template, 'init', '-b', 'main', templateMain);
  writeFileSync(path.join(templateMain, 'file.txt'), 'one\n');
  sh(templateMain, 'add', 'file.txt');
  sh(templateMain, 'commit', '-m', 'first');
  sh(templateMain, 'remote', 'add', 'origin', templateOrigin);
  sh(templateMain, 'push', '-u', 'origin', 'main');
  return template;
}

function labFrom(template: string): LabFolders {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-git-')));
  const origin = path.join(root, 'origin.git');
  const main = path.join(root, 'main');
  cpSync(template, root, { recursive: true });
  sh(main, 'remote', 'set-url', 'origin', origin);
  return { root, main, origin };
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
  let origin = '';
  let git: GitPort;

  const portOn = (
    options: { readonly command?: Command; readonly lsof?: Command; readonly ps?: Command } = {},
  ): GitPort =>
    gitPort({
      mainClone: main,
      exec: execOf(GIT_ENVIRONMENT),
      network: { kind: 'url', url: origin },
      ...options,
    });

  let template = '';

  beforeAll(() => {
    template = templateLab();
  });

  afterAll(() => {
    rmSync(template, { recursive: true, force: true });
  });

  beforeEach(() => {
    ({ root, main, origin } = labFrom(template));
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

  it('[ADG-09] a merge with a conflict answers conflict and leaves the merge to git, which a person aborts', async () => {
    sh(main, 'checkout', '-b', 'feature');
    writeFileSync(path.join(main, 'file.txt'), 'feature\n');
    sh(main, 'commit', '-am', 'feature');
    sh(main, 'checkout', 'main');
    writeFileSync(path.join(main, 'file.txt'), 'main\n');
    sh(main, 'commit', '-am', 'main change');
    expect(valueOf(await git.merge(main, 'feature', 'no-commit-no-ff')({}))).toBe('conflict');
    sh(main, 'merge', '--abort');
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
    expect(valueOf(await mainCloneOf({ cwd: wt, exec: execOf(GIT_ENVIRONMENT) })({}))).toBe(main);
  });

  it('[ADG-12] a worktree on a taken path fails with a GitError', async () => {
    const failure = failureOf(
      await git.addWorktree({ kind: 'detached', path: main, commitish: 'origin/main' })({}),
    );
    expect(failure).toBeInstanceOf(GitError);
    const verb = failure.args.indexOf('worktree');
    expect(failure.args.slice(verb, verb + 2)).toStrictEqual(['worktree', 'add']);
  });

  it('[ADG-13] fetch retries a lock error twice, then succeeds', async () => {
    const counter = path.join(root, 'count');
    const command: Command = [
      process.execPath,
      '-e',
      LOCK_SCRIPT,
      counter,
      '2',
      path.join(main, '.git'),
    ];
    valueOf(await portOn({ command }).fetch()({}));
    expect(readFileSync(counter, 'utf8')).toBe('xxx');
  });

  it('[ADG-14] fetch gives up after the third lock error', async () => {
    const counter = path.join(root, 'count');
    const command: Command = [
      process.execPath,
      '-e',
      LOCK_SCRIPT,
      counter,
      '9',
      path.join(main, '.git'),
    ];
    const failure = failureOf(await portOn({ command }).fetch()({}));
    expect(failure.stderr).toContain('cannot lock ref');
    expect(readFileSync(counter, 'utf8')).toBe('xxx');
  });

  it('[ADG-15] pushSha sends the sha to the branch with the hooks of the worktree off and the tracking ref follows', async () => {
    writeFileSync(path.join(main, 'more.txt'), 'x');
    sh(main, 'add', 'more.txt');
    sh(main, 'commit', '-m', 'second');
    const sha = sh(main, 'rev-parse', 'HEAD');
    valueOf(await git.pushSha({ sha, branch: 'issue-9' })({}));
    expect(valueOf(await git.remoteHead('issue-9')({}))).toBe(sha);
    expect(valueOf(await git.remoteHead('no-such-branch')({}))).toBeUndefined();
  });

  it('[ADG-15b] pushSha does not run a pre-push hook of the worktree, which a model may have written', async () => {
    const hook = path.join(main, '.git', 'hooks', 'pre-push');
    writeFileSync(hook, '#!/bin/sh\nexit 1\n');
    chmodSync(hook, 0o755);
    writeFileSync(path.join(main, 'hooked.txt'), 'x');
    sh(main, 'add', 'hooked.txt');
    sh(main, 'commit', '-m', 'hooked');
    const sha = sh(main, 'rev-parse', 'HEAD');
    valueOf(await git.pushSha({ sha, branch: 'issue-10' })({}));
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
    const exec = scriptedOn(main);
    const recorded = gitPort({ mainClone: main, exec });
    valueOf(await recorded.restorePaths(main, ['a b.txt', '*.ts', ':(top)x', '-n'])({}));
    expect(verbsOf(exec, main)).toHaveLength(1);
    const [call] = verbsOf(exec, main);
    expect(call?.command).toBe('git');
    expect(call?.cwd).toBe(main);
    expect(call?.args).toStrictEqual([
      ...mainPin(main),
      ...HARDENED_WORDS,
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
    const exec = scriptedOn(main);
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

  it('[ADG-23] diffCached and diffWorking ignore the git config of the person: no color, always a/ and b/ prefixes and full object names (valid)', async () => {
    writeFileSync(path.join(main, '.gitattributes'), '*.txt diff=weird\n');
    sh(main, 'config', 'diff.noprefix', 'true');
    sh(main, 'config', 'diff.mnemonicPrefix', 'true');
    sh(main, 'config', 'color.ui', 'always');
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
    const exec = scriptedOn(main);
    const recorded = gitPort({ mainClone: main, exec });
    valueOf(await recorded.diffCached(main, ['a b.txt'])({}));
    valueOf(await recorded.diffWorking(main)({}));
    const fixed = [
      '--ignore-submodules=dirty',
      '--binary',
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      '--no-renames',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      '--full-index',
    ];
    expect(verbsOf(exec, main).map((call) => call.args)).toStrictEqual([
      [
        ...mainPin(main),
        ...HARDENED_WORDS,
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
        ...mainPin(main),
        ...HARDENED_WORDS,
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
      'BISECT_START',
    ]) {
      writeFileSync(path.join(gitDir, name), 'x\n');
      expect(valueOf(await git.operationIn(main)({}))).toBe(name);
      rmSync(path.join(gitDir, name));
    }
    for (const name of ['rebase-merge', 'rebase-apply', 'sequencer']) {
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
});

describe('git airlock, the staged copy and the trusted git folder: unit tests generated from this BDD description: Given a repository, a remote and a linked scratch worktree, When the runner stages, saves, checks and reads the work of the scratch, Then the real index stays as it was, the patch gives the work back byte for byte, and a forged git folder is never trusted', () => {
  let root = '';
  let main = '';
  let origin = '';
  let git: GitPort;

  const portOn = (
    options: { readonly command?: Command; readonly lsof?: Command; readonly ps?: Command } = {},
  ): GitPort =>
    gitPort({
      mainClone: main,
      exec: execOf(GIT_ENVIRONMENT),
      network: { kind: 'url', url: origin },
      ...options,
    });

  let template = '';

  beforeAll(() => {
    template = templateLab();
  });

  afterAll(() => {
    rmSync(template, { recursive: true, force: true });
  });

  beforeEach(() => {
    ({ root, main, origin } = labFrom(template));
    git = portOn();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const stagedScratch = async (name: string): Promise<string> => {
    const scratch = path.join(root, name);
    valueOf(
      await git.addWorktree({ kind: 'detached', path: scratch, commitish: 'origin/main' })({}),
    );
    return scratch;
  };

  const recorded = (): { readonly exec: Exec; readonly calls: ExecInput[] } => {
    const calls: ExecInput[] = [];
    const real = execOf(GIT_ENVIRONMENT);
    return {
      calls,
      exec: (input) => {
        calls.push(input);
        return real(input);
      },
    };
  };

  it('[ADG-28] stageCopy stages a changed, a deleted and a new file into a copy of the index, leaves the ignored files out and the real index as it was, and a patch of the copy applies in a clean worktree (valid)', async () => {
    writeFileSync(path.join(main, '.gitignore'), 'dist/\n');
    sh(main, 'add', '.gitignore');
    sh(main, 'commit', '-m', 'ignore');
    sh(main, 'push', 'origin', 'main');
    const scratch = await stagedScratch('scratch-a');
    const fresh = await stagedScratch('scratch-b');
    writeFileSync(path.join(scratch, 'file.txt'), 'one\nchanged\n');
    writeFileSync(path.join(scratch, 'new file.txt'), 'added\n');
    mkdirSync(path.join(scratch, 'dist'));
    writeFileSync(path.join(scratch, 'dist', 'out.js'), 'built\n');
    const before = sh(scratch, 'ls-files', '-s');
    const index = valueOf(await git.stageCopy(scratch)({}));
    expect(existsSync(index)).toBe(true);
    expect(sh(scratch, 'ls-files', '-s')).toBe(before);
    expect(sh(scratch, 'diff', '--cached', '--name-only')).toBe('');
    const raw = valueOf(await git.diffCachedRaw(scratch, index)({}));
    expect(raw.split('\0').filter((part) => part !== '' && !part.startsWith(':'))).toStrictEqual([
      'file.txt',
      'new file.txt',
    ]);
    expect(path.dirname(path.dirname(index))).toBe(path.join(main, '.git', 'zf-stage'));
    expect(statSync(path.dirname(index)).mode % 0o1000).toBe(0o700);
    const file = valueOf(await git.writePatch(scratch, index)({}));
    expect(path.dirname(file)).toBe(path.dirname(index));
    sh(fresh, 'apply', file);
    expect(readFileSync(path.join(fresh, 'file.txt'), 'utf8')).toBe('one\nchanged\n');
    expect(readFileSync(path.join(fresh, 'new file.txt'), 'utf8')).toBe('added\n');
    expect(readFileSync(file, 'utf8')).not.toContain('dist/out.js');
    valueOf(await git.dropStage(index)({}));
    expect(existsSync(path.dirname(index))).toBe(false);
  });

  it('[ADG-29] stageCopy of a clean worktree changes nothing and the raw diff of the copy is empty (invalid)', async () => {
    const scratch = await stagedScratch('scratch-clean');
    const index = valueOf(await git.stageCopy(scratch)({}));
    expect(valueOf(await git.diffCachedRaw(scratch, index)({}))).toBe('');
    expect(valueOf(await git.status(scratch)({}))).toStrictEqual([]);
    valueOf(await git.dropStage(index)({}));
  });

  it('[ADG-30] stageCopy runs one add -A on the copy with the git folder and the work tree pinned and with no reset, clean or checkout, and a folder that is no repository fails with a GitError (exceptional)', async () => {
    const scratch = await stagedScratch('scratch-words');
    const spy = recorded();
    const index = valueOf(
      await gitPort({ mainClone: main, exec: spy.exec }).stageCopy(scratch)({}),
    );
    const admin = sh(scratch, 'rev-parse', '--absolute-git-dir');
    const adds = spy.calls.filter((call) => call.args.includes('add'));
    expect(adds.map((call) => call.args.join(' '))).toStrictEqual([
      `--git-dir=${admin} --work-tree=${scratch} ${HARDENED_WORDS.join(' ')} --attr-source=${EMPTY_TREE} -c core.attributesFile=/dev/null -c core.autocrlf=false -c core.eol=lf -c core.safecrlf=false add -A`,
    ]);
    expect(adds[0]?.env?.['GIT_INDEX_FILE']).toBe(index);
    expect(adds[0]?.env?.['GIT_ATTR_NOSYSTEM']).toBe('1');
    expect(
      spy.calls.some((call) =>
        call.args.some((word) => ['reset', 'clean', 'checkout', 'restore'].includes(word)),
      ),
    ).toBe(false);
    valueOf(await git.dropStage(index)({}));
    const outside = path.join(root, 'outside');
    mkdirSync(outside);
    expect(failureOf(await git.stageCopy(outside)({}))).toBeInstanceOf(GitError);
  });

  it('[ADG-31] diffCachedRaw of the copy lists a nested repository and an embedded worktree as gitlinks of mode 160000 with full shas, an ignored submodule diff config does not hide them, and indexEntries lists the mode (valid, invalid)', async () => {
    const scratch = await stagedScratch('scratch-nested');
    const clean = valueOf(await git.stageCopy(scratch)({}));
    expect(valueOf(await git.diffCachedRaw(scratch, clean)({}))).toBe('');
    valueOf(await git.dropStage(clean)({}));
    const nested = path.join(scratch, 'nested');
    mkdirSync(nested);
    sh(nested, 'init', '-b', 'main');
    writeFileSync(path.join(nested, 'work.txt'), 'precious\n');
    sh(nested, 'add', 'work.txt');
    sh(nested, 'commit', '-m', 'inner');
    writeFileSync(path.join(scratch, 'plain.txt'), 'plain\n');
    sh(main, 'config', 'diff.ignoreSubmodules', 'all');
    const index = valueOf(await git.stageCopy(scratch)({}));
    const records = valueOf(await git.diffCachedRaw(scratch, index)({})).split('\0');
    expect(
      records
        .filter((record) => record.startsWith(':'))
        .map((record) => record.split(' ').slice(0, 2).join(' ')),
    ).toStrictEqual([':000000 160000', ':000000 100644']);
    expect(records[0]).toMatch(/^:000000 160000 0{40} [0-9a-f]{40} A$/u);
    expect(valueOf(await git.indexEntries(scratch, index)({}))).toContain('160000 ');
    expect(valueOf(await git.indexEntries(scratch)({}))).not.toContain('160000 ');
    valueOf(await git.dropStage(index)({}));
  });

  it('[ADG-32] writePatch lets git write the file itself, so bytes that are no UTF-8 survive, checkPatchApplied proves that the file takes the staged index back to the head tree, and a cut file, a file cut at a file border or a file of other changes fails the check (valid, invalid, exceptional)', async () => {
    const scratch = await stagedScratch('scratch-bytes');
    const fresh = await stagedScratch('scratch-fresh');
    const bytes = Buffer.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28, 0x0a]);
    writeFileSync(path.join(scratch, 'blob.bin'), bytes);
    writeFileSync(path.join(scratch, 'latin.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
    const index = valueOf(await git.stageCopy(scratch)({}));
    const file = valueOf(await git.writePatch(scratch, index)({}));
    valueOf(await git.checkPatchApplied(scratch, file, index)({}));
    sh(fresh, 'apply', file);
    expect(readFileSync(path.join(fresh, 'blob.bin')).equals(bytes)).toBe(true);
    expect(readFileSync(path.join(fresh, 'latin.txt'))[3]).toBe(0xe9);
    const whole = readFileSync(file);
    const cut = path.join(root, 'cut.patch');
    writeFileSync(cut, whole.subarray(0, Math.floor(whole.length / 2)));
    expect(failureOf(await git.checkPatchApplied(scratch, cut, index)({}))).toBeInstanceOf(
      GitError,
    );
    const text = whole.toString('latin1');
    const border = path.join(root, 'border.patch');
    writeFileSync(
      border,
      Buffer.from(text.slice(0, text.indexOf('diff --git a/latin.txt')), 'latin1'),
    );
    expect(failureOf(await git.checkPatchApplied(scratch, border, index)({}))).toBeInstanceOf(
      GitError,
    );
    const other = path.join(root, 'other.patch');
    writeFileSync(
      other,
      'diff --git a/file.txt b/file.txt\n--- a/file.txt\n+++ b/file.txt\n@@ -1 +1,2 @@\n one\n+two\n',
    );
    expect(failureOf(await git.checkPatchApplied(scratch, other, index)({}))).toBeInstanceOf(
      GitError,
    );
    expect(sh(scratch, 'diff', '--cached', '--name-only')).toBe('');
    valueOf(await git.dropStage(index)({}));
  });

  it('[ADG-36] writePatch lets git write the patch into the private stage folder and replaces an older one there, placePatch copies its bytes into a new file through an exclusive no-follow open and gives the inode token, and it refuses a path that exists, a link, a link put in the place of the old temp path and a folder that is missing, and dropPatch removes only the file of its token (valid, invalid, exceptional)', async () => {
    const scratch = await stagedScratch('scratch-exclusive');
    writeFileSync(path.join(scratch, 'new.txt'), 'x\n');
    const index = valueOf(await git.stageCopy(scratch)({}));
    const stagePatch = valueOf(await git.writePatch(scratch, index)({}));
    expect(stagePatch).toBe(path.join(path.dirname(index), 'patch'));
    expect(valueOf(await git.writePatch(scratch, index)({}))).toBe(stagePatch);
    const file = path.join(root, 'out.patch');
    const token = valueOf(await git.placePatch(stagePatch, file)({}));
    expect(token).toBe(`${String(statSync(file).dev)}:${String(statSync(file).ino)}`);
    expect(readFileSync(file).equals(readFileSync(stagePatch))).toBe(true);
    expect(readdirSync(root).filter((name) => name.includes('.tmp-'))).toStrictEqual([]);
    const before = readFileSync(file, 'utf8');
    expect(failureOf(await git.placePatch(stagePatch, file)({}))).toBeInstanceOf(GitError);
    expect(readFileSync(file, 'utf8')).toBe(before);
    const victim = path.join(root, 'victim.txt');
    writeFileSync(victim, 'victim\n');
    const link = path.join(root, 'link.patch');
    symlinkSync(victim, link);
    expect(failureOf(await git.placePatch(stagePatch, link)({}))).toBeInstanceOf(GitError);
    expect(readFileSync(victim, 'utf8')).toBe('victim\n');
    const missing = path.join(root, 'no-such-folder', 'x.patch');
    expect(failureOf(await git.placePatch(stagePatch, missing)({}))).toBeInstanceOf(GitError);
    valueOf(await git.dropPatch(file, `0:0`)({}));
    expect(existsSync(file)).toBe(true);
    valueOf(await git.dropPatch(file, token)({}));
    expect(existsSync(file)).toBe(false);
    valueOf(await git.dropStage(index)({}));
  });

  it('[ADG-43] a patch that git writes cannot be pointed away by a link put in the place of the old temp path, because the stage folder is private and the old path is never opened by name for writing (invalid)', async () => {
    const scratch = await stagedScratch('scratch-race');
    writeFileSync(path.join(scratch, 'new.txt'), 'x\n');
    const index = valueOf(await git.stageCopy(scratch)({}));
    const victim = path.join(root, 'victim.txt');
    writeFileSync(victim, 'victim\n');
    symlinkSync(victim, path.join(path.dirname(index), 'patch'));
    const stagePatch = valueOf(await git.writePatch(scratch, index)({}));
    expect(lstatSync(stagePatch).isSymbolicLink()).toBe(false);
    expect(readFileSync(victim, 'utf8')).toBe('victim\n');
    const linked = path.join(root, 'linked.patch');
    symlinkSync(victim, linked);
    expect(failureOf(await git.placePatch(stagePatch, linked)({}))).toBeInstanceOf(GitError);
    expect(readFileSync(victim, 'utf8')).toBe('victim\n');
    valueOf(await git.dropStage(index)({}));
  });

  it('[ADG-37] dropStage removes only a folder that stageCopy made, and refuses any other folder (invalid)', async () => {
    const other = path.join(root, 'other-folder');
    mkdirSync(other);
    writeFileSync(path.join(other, 'index'), 'keep\n');
    expect(failureOf(await git.dropStage(path.join(other, 'index'))({}))).toBeInstanceOf(GitError);
    expect(readFileSync(path.join(other, 'index'), 'utf8')).toBe('keep\n');
    const named = path.join(root, 'run-abc');
    mkdirSync(named);
    writeFileSync(path.join(named, 'index'), 'keep\n');
    expect(failureOf(await git.dropStage(path.join(named, 'index'))({}))).toBeInstanceOf(GitError);
    expect(existsSync(named)).toBe(true);
  });

  it('[ADG-44] a stage folder that an older run left behind does not break the next save, and the folder of the new save is another one that is gone after dropStage (exceptional, valid)', async () => {
    const scratch = await stagedScratch('scratch-leftover');
    const left = path.join(main, '.git', 'zf-stage', 'run-old');
    mkdirSync(left, { recursive: true });
    writeFileSync(path.join(left, 'index'), 'junk\n');
    const index = valueOf(await git.stageCopy(scratch)({}));
    expect(path.dirname(index)).not.toBe(left);
    valueOf(await git.dropStage(index)({}));
    expect(existsSync(path.dirname(index))).toBe(false);
    expect(existsSync(left)).toBe(true);
  });

  it('[ADG-45] stageCopy fails with a GitError when info/attributes of the common git folder holds a rule, because --attr-source cannot turn it off, and the stage folder is not left behind (exceptional)', async () => {
    const scratch = await stagedScratch('scratch-info-attributes');
    mkdirSync(path.join(main, '.git', 'info'), { recursive: true });
    writeFileSync(path.join(main, '.git', 'info', 'attributes'), '*.txt text=auto\n');
    expect(failureOf(await git.stageCopy(scratch)({}))).toBeInstanceOf(GitError);
    expect(
      existsSync(path.join(main, '.git', 'zf-stage')) &&
        readdirSync(path.join(main, '.git', 'zf-stage')).length > 0,
    ).toBe(false);
    writeFileSync(path.join(main, '.git', 'info', 'attributes'), '# only a comment\n\n');
    valueOf(await git.dropStage(valueOf(await git.stageCopy(scratch)({})))({}));
  });

  it('[ADG-46] nestedGitPaths finds a path named .GIT or .Git in any letter case, finds none at the root of the worktree where its own git file is, skips no build folder, and stops with a failure on a folder it cannot read (valid, invalid, exceptional)', async () => {
    const scratch = await stagedScratch('scratch-case');
    mkdirSync(path.join(scratch, 'node_modules', 'pkg', '.git'), { recursive: true });
    expect(valueOf(await git.nestedGitPaths(scratch)({}))).toStrictEqual([
      path.join('node_modules', 'pkg', '.git'),
    ]);
    rmSync(path.join(scratch, 'node_modules'), { recursive: true });
    mkdirSync(path.join(scratch, 'up', '.GIT'), { recursive: true });
    expect(valueOf(await git.nestedGitPaths(scratch)({}))).toStrictEqual([path.join('up', '.GIT')]);
    rmSync(path.join(scratch, 'up'), { recursive: true });
    mkdirSync(path.join(scratch, 'sub', '.Git'), { recursive: true });
    expect(valueOf(await git.nestedGitPaths(scratch)({}))).toStrictEqual([
      path.join('sub', '.Git'),
    ]);
    expect(failureOf(await git.nestedGitPaths(path.join(scratch, 'missing'))({}))).toBeInstanceOf(
      GitError,
    );
  });

  it('[ADG-48] one save asks git for the common git folder once and never for the admin folder of the worktree, which is read from the git file, also after dropStage (valid)', async () => {
    const scratch = await stagedScratch('scratch-once');
    writeFileSync(path.join(scratch, 'n.txt'), 'x\n');
    const spy = recorded();
    const port = gitPort({ mainClone: main, exec: spy.exec });
    const asked = (word: string): number =>
      spy.calls.filter((call) => call.args.includes(word)).length;
    const index = valueOf(await port.stageCopy(scratch)({}));
    valueOf(await port.diffCachedRaw(scratch, index)({}));
    valueOf(await port.indexEntries(scratch, index)({}));
    const stagePatch = valueOf(await port.writePatch(scratch, index)({}));
    valueOf(await port.checkPatchApplied(scratch, stagePatch, index)({}));
    expect(asked('--git-common-dir')).toBe(1);
    expect(asked('--absolute-git-dir')).toBe(0);
    valueOf(await port.dropStage(index)({}));
    valueOf(await port.status(scratch)({}));
    expect(asked('--absolute-git-dir')).toBe(0);
    expect(asked('--git-common-dir')).toBe(1);
  });

  it('[ADG-49] checkAttributes gives the NUL separated triples for the paths at the work tree and at a source commit, even for a path with a blank, and configValue gives a value, nothing for an unset key, and a failure for a folder that is no worktree (valid, invalid, exceptional)', async () => {
    writeFileSync(path.join(main, '.gitattributes'), '*.dat filter=lfs\n');
    sh(main, 'add', '.gitattributes');
    sh(main, 'commit', '-m', 'attributes');
    sh(main, 'push', 'origin', 'main');
    const scratch = await stagedScratch('scratch-attrs');
    writeFileSync(path.join(scratch, '.gitattributes'), '*.dat filter=other\n');
    const asked = ['a b.dat', 'plain.txt'];
    const work = valueOf(await git.checkAttributes(scratch, asked)({}));
    expect(work.split('\0').filter((part) => part === 'filter')).toHaveLength(2);
    expect(work).toContain('a b.dat\0filter\0other\0');
    expect(work).toContain('plain.txt\0filter\0unspecified\0');
    const base = valueOf(await git.checkAttributes(scratch, asked, 'HEAD')({}));
    expect(base).toContain('a b.dat\0filter\0lfs\0');
    expect(base).toContain('plain.txt\0filter\0unspecified\0');
    sh(main, 'config', 'core.autocrlf', 'input');
    expect(valueOf(await git.configValue(scratch, 'core.autocrlf')({}))).toBe('input');
    expect(valueOf(await git.configValue(scratch, 'core.eol')({}))).toBeUndefined();
    const outside = path.join(root, 'outside');
    mkdirSync(outside);
    expect(failureOf(await git.configValue(outside, 'core.eol')({}))).toBeInstanceOf(GitError);
  });

  it('[ADG-50] placePatch copies a file of several megabytes in chunks byte for byte with the size and hash compared, refuses a source that is missing without making the target, and an empty source gives an empty target (valid, invalid, exceptional)', async () => {
    const source = path.join(root, 'source.bin');
    const bytes = Buffer.alloc(3 * 1024 * 1024 + 4097);
    for (let at = 0; at < bytes.length; at += 1) bytes[at] = (at * 31 + 7) % 251;
    writeFileSync(source, bytes);
    const target = path.join(root, 'target.bin');
    valueOf(await git.placePatch(source, target)({}));
    expect(readFileSync(target).equals(bytes)).toBe(true);
    const missing = path.join(root, 'missing-target.bin');
    expect(
      failureOf(await git.placePatch(path.join(root, 'no-source'), missing)({})),
    ).toBeInstanceOf(GitError);
    expect(existsSync(missing)).toBe(false);
    const empty = path.join(root, 'empty.bin');
    writeFileSync(path.join(root, 'empty-source'), '');
    valueOf(await git.placePatch(path.join(root, 'empty-source'), empty)({}));
    expect(readFileSync(empty)).toHaveLength(0);
  });

  it('[ADG-51] the reverse apply on the check index runs with the same attribute words and environment as the staged index, and the check index is gone after it (valid)', async () => {
    const scratch = await stagedScratch('scratch-check-words');
    writeFileSync(path.join(scratch, 'n.txt'), 'x\n');
    const spy = recorded();
    const port = gitPort({ mainClone: main, exec: spy.exec });
    const index = valueOf(await port.stageCopy(scratch)({}));
    const stagePatch = valueOf(await port.writePatch(scratch, index)({}));
    spy.calls.length = 0;
    valueOf(await port.checkPatchApplied(scratch, stagePatch, index)({}));
    const check = spy.calls.filter(
      (call) => call.args.includes('apply') || call.args.includes('write-tree'),
    );
    expect(check).toHaveLength(2);
    for (const call of check) {
      expect(call.args.some((word) => word === `--attr-source=${EMPTY_TREE}`)).toBe(true);
      expect(call.args).toContain('core.autocrlf=false');
      expect(call.env?.['GIT_ATTR_NOSYSTEM']).toBe('1');
      expect(call.env?.['GIT_INDEX_FILE']).toBe(path.join(path.dirname(index), 'check-index'));
    }
    expect(existsSync(path.join(path.dirname(index), 'check-index'))).toBe(false);
    valueOf(await port.dropStage(index)({}));
  });

  it('[ADG-52] stageCopy removes the stage folders older than an hour and keeps the young ones, and a stage parent that is missing does not fail it (valid, exceptional)', async () => {
    const scratch = await stagedScratch('scratch-stale');
    const first = valueOf(await git.stageCopy(scratch)({}));
    valueOf(await git.dropStage(first)({}));
    const parent = path.join(main, '.git', 'zf-stage');
    rmSync(parent, { recursive: true, force: true });
    const index = valueOf(await git.stageCopy(scratch)({}));
    valueOf(await git.dropStage(index)({}));
    const old = path.join(parent, 'run-old');
    const young = path.join(parent, 'run-young');
    const other = path.join(parent, 'not-a-run');
    for (const folder of [old, young, other]) mkdirSync(folder, { recursive: true });
    const longAgo = new Date(Date.now() - 2 * 3_600_000);
    utimesSync(old, longAgo, longAgo);
    utimesSync(other, longAgo, longAgo);
    const next = valueOf(await git.stageCopy(scratch)({}));
    expect(readdirSync(parent).toSorted()).toStrictEqual(
      ['not-a-run', path.basename(path.dirname(next)), 'run-young'].toSorted(),
    );
    valueOf(await git.dropStage(next)({}));
  });

  it('[ADG-47] a gitdir pointer that is relative is resolved against the folder of the pointer file and not the working folder of the process, so adminDir still trusts such a worktree (valid)', async () => {
    const scratch = await stagedScratch('scratch-relative');
    const admin = sh(scratch, 'rev-parse', '--absolute-git-dir');
    const pointerFile = path.join(admin, 'gitdir');
    writeFileSync(pointerFile, `${path.relative(admin, path.join(scratch, '.git'))}\n`);
    const pointer = readFileSync(pointerFile, 'utf8').trim();
    expect(path.isAbsolute(pointer)).toBe(false);
    expect(valueOf(await git.adminDir(scratch)({}))).toBe(
      sh(scratch, 'rev-parse', '--absolute-git-dir'),
    );
  });

  it('[ADG-38] hashFiles gives the blob hash of the bytes on disk with no filter, which equals the staged hash because the staging turns the attribute rules off even for a text=auto rule, and a count or a failure is a GitError (valid, invalid, exceptional)', async () => {
    writeFileSync(path.join(main, '.gitattributes'), '*.txt text=auto\n');
    sh(main, 'add', '.gitattributes');
    sh(main, 'commit', '-m', 'attributes');
    sh(main, 'push', 'origin', 'main');
    const scratch = await stagedScratch('scratch-hash');
    writeFileSync(path.join(scratch, 'crlf.txt'), 'a\r\nb\r\n');
    writeFileSync(path.join(scratch, 'plain.bin'), 'same\n');
    const index = valueOf(await git.stageCopy(scratch)({}));
    const raw = valueOf(await git.diffCachedRaw(scratch, index)({}));
    const parts = raw.split('\0').filter((part) => part !== '');
    const staged = new Map<string, string>();
    for (let at = 0; at + 1 < parts.length; at += 2) {
      staged.set(parts[at + 1] ?? '', (parts[at] ?? '').split(' ')[3] ?? '');
    }
    const hashes = valueOf(await git.hashFiles(scratch, ['crlf.txt', 'plain.bin'])({}));
    expect(hashes[0]).toBe(sh(scratch, 'hash-object', '--no-filters', 'crlf.txt'));
    expect(hashes[0]).toBe(staged.get('crlf.txt'));
    expect(hashes[1]).toBe(staged.get('plain.bin'));
    expect(valueOf(await git.hashFiles(scratch, [])({}))).toStrictEqual([]);
    expect(failureOf(await git.hashFiles(scratch, ['no-such-file.txt'])({}))).toBeInstanceOf(
      GitError,
    );
    valueOf(await git.dropStage(index)({}));
  });

  it('[ADG-39] indexTags prints the flag of each tracked file, lowercase for assume-unchanged and S for skip-worktree, and nestedGitPaths finds a path named .git below the root but not the .git of the root, and follows no link (valid, invalid)', async () => {
    const scratch = await stagedScratch('scratch-flags');
    expect(valueOf(await git.indexTags(scratch)({}))).toBe('H file.txt\0');
    sh(scratch, 'update-index', '--assume-unchanged', 'file.txt');
    expect(valueOf(await git.indexTags(scratch)({}))).toBe('h file.txt\0');
    sh(scratch, 'update-index', '--no-assume-unchanged', 'file.txt');
    sh(scratch, 'update-index', '--skip-worktree', 'file.txt');
    expect(valueOf(await git.indexTags(scratch)({}))).toBe('S file.txt\0');
    expect(valueOf(await git.nestedGitPaths(scratch)({}))).toStrictEqual([]);
    mkdirSync(path.join(scratch, 'a', 'b'), { recursive: true });
    writeFileSync(path.join(scratch, 'a', 'b', '.git'), 'gitdir: /nowhere\n');
    symlinkSync(root, path.join(scratch, 'link-to-root'));
    expect(valueOf(await git.nestedGitPaths(scratch)({}))).toStrictEqual([
      path.join('a', 'b', '.git'),
    ]);
  });

  it('[ADG-40] adminDir gives the git folder of the main clone for the main clone and the folder under worktrees that names the worktree for a linked one, and nothing for a folder with a forged git file, for a folder that points at another worktree and for a folder that is no worktree (valid, invalid)', async () => {
    const a = await stagedScratch('scratch-trusted-a');
    const b = await stagedScratch('scratch-trusted-b');
    expect(valueOf(await git.adminDir(main)({}))).toBe(path.join(main, '.git'));
    const adminA = sh(a, 'rev-parse', '--absolute-git-dir');
    expect(valueOf(await git.adminDir(a)({}))).toBe(adminA);
    const forged = await stagedScratch('scratch-forged');
    const copy = path.join(root, 'copy-of-admin');
    cpSync(sh(forged, 'rev-parse', '--absolute-git-dir'), copy, { recursive: true });
    writeFileSync(path.join(forged, '.git'), `gitdir: ${copy}\n`);
    expect(valueOf(await git.adminDir(forged)({}))).toBeUndefined();
    writeFileSync(path.join(b, '.git'), `gitdir: ${adminA}\n`);
    expect(valueOf(await git.adminDir(b)({}))).toBeUndefined();
    const plain = path.join(root, 'plain-folder');
    mkdirSync(plain);
    expect(valueOf(await git.adminDir(plain)({}))).toBeUndefined();
  });

  it('[ADG-41] a folder with a forged git file fails every call that reads state through the folder, with a GitError, and the marker of the fake git folder is never read (invalid, exceptional)', async () => {
    const room = await stagedScratch('scratch-room');
    const admin = sh(room, 'rev-parse', '--absolute-git-dir');
    valueOf(await git.markWorktree(room, 'run-1', 'inst-1')({}));
    valueOf(await git.writeGitFile(room, 'room-prepared', 'real\n')({}));
    const copy = path.join(root, 'fake-admin');
    cpSync(admin, copy, { recursive: true });
    writeFileSync(path.join(copy, 'room-prepared'), 'FAKE\n');
    writeFileSync(path.join(room, '.git'), `gitdir: ${copy}\n`);
    expect(failureOf(await git.readGitFile(room, 'room-prepared')({}))).toBeInstanceOf(GitError);
    expect(failureOf(await git.readWorktreeMark(room)({}))).toBeInstanceOf(GitError);
    expect(failureOf(await git.readWorktreeInstance(room)({}))).toBeInstanceOf(GitError);
    expect(failureOf(await git.status(room)({}))).toBeInstanceOf(GitError);
    expect(failureOf(await git.ignored(room)({}))).toBeInstanceOf(GitError);
    expect(failureOf(await git.head(room)({}))).toBeInstanceOf(GitError);
    expect(failureOf(await git.operationIn(room)({}))).toBeInstanceOf(GitError);
    expect(failureOf(await git.stageCopy(room)({}))).toBeInstanceOf(GitError);
    expect(readFileSync(path.join(admin, 'room-prepared'), 'utf8')).toBe('real\n');
  });

  it('[ADG-42] status of a linked worktree runs with the git folder and the work tree pinned to the trusted folder, and a .git file in the tree is ignored by it (valid)', async () => {
    const room = await stagedScratch('scratch-pinned');
    const spy = recorded();
    const pinned = gitPort({ mainClone: main, exec: spy.exec });
    valueOf(await pinned.status(room)({}));
    const call = spy.calls.find((each) => each.args.includes('status'));
    expect(call?.args.slice(0, 2)).toStrictEqual([
      `--git-dir=${sh(room, 'rev-parse', '--absolute-git-dir')}`,
      `--work-tree=${room}`,
    ]);
    expect(valueOf(await pinned.status(room)({}))).toStrictEqual([]);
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

  it('[ADG-35] status, ignored and the diff calls turn the file system monitor and the hooks off, and the staged calls pin the git folder and carry both words (exceptional)', async () => {
    const scratch = await stagedScratch('scratch-words-2');
    writeFileSync(path.join(scratch, 'n.txt'), 'x\n');
    const spy = recorded();
    const port = gitPort({ mainClone: main, exec: spy.exec });
    const index = valueOf(await port.stageCopy(scratch)({}));
    spy.calls.length = 0;
    valueOf(await port.status(scratch)({}));
    valueOf(await port.ignored(scratch)({}));
    valueOf(await port.diffCachedRaw(scratch, index)({}));
    valueOf(await port.indexEntries(scratch, index)({}));
    valueOf(await port.indexTags(scratch)({}));
    const stagePatch = valueOf(await port.writePatch(scratch, index)({}));
    valueOf(await port.checkPatchApplied(scratch, stagePatch, index)({}));
    const words = spy.calls
      .map((call) =>
        call.args.filter(
          (word) => !word.startsWith('--git-dir=') && !word.startsWith('--work-tree='),
        ),
      )
      .filter((args) => args[0] !== 'rev-parse' && !args.includes('rev-parse'));
    expect(words.length).toBeGreaterThanOrEqual(7);
    expect(
      words.every(
        (args) =>
          args.includes('core.fsmonitor=false') && args.includes('core.hooksPath=/dev/null'),
      ),
    ).toBe(true);
    expect(words.map((args) => args.join(' '))).toContain(
      `${HARDENED_WORDS.join(' ')} --attr-source=${EMPTY_TREE} -c core.attributesFile=/dev/null -c core.autocrlf=false -c core.eol=lf -c core.safecrlf=false apply --whitespace=nowarn --reverse --cached ${stagePatch}`,
    );
    valueOf(await port.dropStage(index)({}));
  });

  it('[ADG-60] a test repository copied from the template has its own origin, tracks origin/main, and a push reaches only its own origin (valid, invalid, exceptional)', () => {
    expect(sh(main, 'remote', 'get-url', 'origin')).toBe(origin);
    expect(sh(main, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/main');
    expect(sh(main, 'rev-parse', 'origin/main')).toBe(sh(main, 'rev-parse', 'HEAD'));
    writeFileSync(path.join(main, 'file.txt'), 'two\n');
    sh(main, 'commit', '-am', 'second');
    sh(main, 'push', 'origin', 'main');
    expect(sh(origin, 'rev-parse', 'main')).toBe(sh(main, 'rev-parse', 'HEAD'));
    expect(sh(path.join(template, 'origin.git'), 'rev-parse', 'main')).not.toBe(
      sh(origin, 'rev-parse', 'main'),
    );
    expect(existsSync(path.join(template, 'main', 'dirty.txt'))).toBe(false);
  });
});
