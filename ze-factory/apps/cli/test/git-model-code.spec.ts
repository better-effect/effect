import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { execOf } from '@better-effect/zf-host-node';
import { gitPort } from '@better-effect/zf-git';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { scriptedExec } from '@better-effect/zf-testkit';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const MAIN = '/main';
const WT = '/wt';
const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];
const NO_FSMONITOR = ['-c', 'core.fsmonitor=false'];
const NO_CODE = [...NO_HOOKS, ...NO_FSMONITOR];
const NO_CODE_FIRST = [...NO_FSMONITOR, ...NO_HOOKS];
const DIFF_FIXED = [
  '--binary',
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--no-renames',
  '--src-prefix=a/',
  '--dst-prefix=b/',
  '--full-index',
];

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

describe('git calls in a model worktree: unit tests generated from this BDD description. Given a git port with a main clone and a folder that is not the main clone, When the runner runs a git call in that folder, Then the call starts with the words that turn off the hooks and the file system monitor, so no code that the model configured runs (AGM-01, AGM-02), a call in the main clone keeps its words (AGM-03), a call that has one of the words gets the other and keeps its own (AGM-04), and the calls of a real linked worktree with the git folder and the work tree pinned carry the words after the pins (AGM-05)', () => {
  it('[AGM-01] each call that takes a folder runs with both words in a worktree (valid)', async () => {
    const exec = scriptedExec();
    const git = gitPort({ mainClone: MAIN, exec });
    await git.strayStatus(WT)({});
    await git.diffCached(WT, ['a b.txt'])({});
    await git.diffWorking(WT)({});
    await git.diff(WT, 'a..b', true)({});
    await git.countCommits(WT, 'origin/main..HEAD')({});
    await git.log(WT, 'origin/main..HEAD')({});
    await git.ownCommits(WT, 'origin/main')({});
    await git.restorePaths(WT, ['a.txt'])({});
    await git.abortMerge(WT)({});
    await git.merge(WT, 'origin/main', 'ff-only')({});
    await git.commonDir(WT)({});
    await git.revParse('HEAD', WT)({});
    expect(exec.calls.map((call) => [...call.args])).toStrictEqual([
      [...NO_CODE, 'status', '--porcelain=v1', '-z', '--untracked-files=all'],
      [
        ...NO_CODE,
        '-c',
        'core.quotePath=false',
        '--literal-pathspecs',
        'diff',
        '--cached',
        ...DIFF_FIXED,
        '--',
        'a b.txt',
      ],
      [...NO_CODE, '-c', 'core.quotePath=false', '--literal-pathspecs', 'diff', ...DIFF_FIXED],
      [...NO_CODE, 'diff', '--name-only', 'a..b'],
      [...NO_CODE, 'rev-list', '--count', 'origin/main..HEAD'],
      [...NO_CODE, 'log', '--oneline', '--no-decorate', 'origin/main..HEAD'],
      [...NO_CODE, 'rev-list', '--reverse', '--no-merges', 'origin/main..HEAD'],
      [
        ...NO_CODE,
        '--literal-pathspecs',
        'restore',
        '--source=HEAD',
        '--staged',
        '--worktree',
        '--',
        'a.txt',
      ],
      [...NO_CODE, 'merge', '--abort'],
      [...NO_CODE_FIRST, 'merge', '--ff-only', 'origin/main'],
      [...NO_CODE, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
      [...NO_CODE, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'],
    ]);
    expect(exec.calls.every((call) => call.cwd === WT)).toBe(true);
  });

  it('[AGM-02] the push of the runner and the read of the pushed sha carry both words (valid)', async () => {
    const exec = scriptedExec();
    const git = gitPort({ mainClone: MAIN, exec });
    await git.push(WT, 'HEAD:refs/heads/issue-1', {})({});
    expect(exec.calls.map((call) => [call.cwd, ...call.args])).toStrictEqual([
      [WT, ...NO_CODE_FIRST, 'push', 'origin', 'HEAD:refs/heads/issue-1'],
      [WT, ...NO_CODE, 'rev-parse', 'HEAD'],
    ]);
  });

  it('[AGM-03] a call in the main clone keeps its words (valid)', async () => {
    const exec = scriptedExec();
    const git = gitPort({ mainClone: MAIN, exec });
    await git.countCommits(MAIN, 'origin/main..HEAD')({});
    await git.fetch()({});
    await git.remoteHead('issue-1')({});
    await git.revParse('HEAD')({});
    expect(exec.calls.map((call) => [...call.args])).toStrictEqual([
      ['rev-list', '--count', 'origin/main..HEAD'],
      ['fetch', '--prune', 'origin'],
      ['ls-remote', 'origin', 'refs/heads/issue-1'],
      ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'],
    ]);
  });

  it('[AGM-04] a call that has one word gets the other and keeps its own, and a call that has both is not changed (valid, invalid)', async () => {
    const exec = scriptedExec();
    const git = gitPort({ mainClone: MAIN, exec });
    await git.merge(WT, 'origin/main', 'no-edit')({});
    expect(exec.calls[0]?.args).toStrictEqual([
      ...NO_CODE_FIRST,
      'merge',
      '--no-edit',
      'origin/main',
    ]);
    const words = exec.calls[0]?.args ?? [];
    expect(words.filter((word) => word === 'core.hooksPath=/dev/null')).toHaveLength(1);
    expect(words.filter((word) => word === 'core.fsmonitor=false')).toHaveLength(1);
  });
});

describe('git calls in a real linked worktree: unit tests generated from this BDD description. Given a main clone and a linked worktree on real git, When the runner reads the status, the ignored files, the head and the config of the worktree, Then each call pins the git folder and the work tree first and then carries both words (AGM-05), and removing the worktree runs from the main clone with both words (AGM-06)', () => {
  let root = '';
  let main = '';
  let scratch = '';
  const seen: ExecInput[] = [];

  const spy = (): Exec => {
    const inner = execOf(ENVIRONMENT);
    return (input) => {
      seen.push(input);
      return inner(input);
    };
  };

  beforeEach(() => {
    seen.length = 0;
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ad-model-')));
    main = path.join(root, 'main');
    sh(root, 'init', '-b', 'main', main);
    writeFileSync(path.join(main, 'file.txt'), 'one\n');
    sh(main, 'add', 'file.txt');
    sh(main, 'commit', '-m', 'first');
    scratch = path.join(root, 'scratch');
    sh(main, 'worktree', 'add', '--detach', scratch, 'HEAD');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('[AGM-05] status, ignored, head and configValue pin first and carry both words (valid)', async () => {
    const git = gitPort({ mainClone: main, exec: spy() });
    await git.status(scratch)({});
    await git.ignored(scratch)({});
    await git.head(scratch)({});
    await git.configValue(scratch, 'core.fsmonitor')({});
    const admin = sh(scratch, 'rev-parse', '--absolute-git-dir');
    const pin = [`--git-dir=${admin}`, `--work-tree=${scratch}`];
    const verbs = seen.filter((call) => call.args[0]?.startsWith('--git-dir=') === true);
    expect(verbs.map((call) => [...call.args])).toStrictEqual([
      [...pin, ...NO_HOOKS, ...NO_FSMONITOR, 'status', '--porcelain', '--untracked-files=normal'],
      [
        ...pin,
        ...NO_HOOKS,
        ...NO_FSMONITOR,
        'status',
        '--porcelain',
        '--untracked-files=normal',
        '--ignored',
      ],
      [...pin, ...NO_CODE, 'rev-parse', 'HEAD'],
      [...pin, ...NO_CODE, 'config', '--get', 'core.fsmonitor'],
    ]);
  });

  it('[AGM-06] removing a worktree runs from the main clone with both words, plain and forced (valid)', async () => {
    const git = gitPort({ mainClone: main, exec: spy() });
    await git.removeWorktree(scratch, false)({});
    expect(seen.at(-1)?.args).toStrictEqual([...NO_CODE_FIRST, 'worktree', 'remove', scratch]);
    expect(seen.at(-1)?.cwd).toBe(main);
    sh(main, 'worktree', 'add', '--detach', scratch, 'HEAD');
    await git.removeWorktree(scratch, true)({});
    expect(seen.at(-1)?.args).toStrictEqual([
      ...NO_CODE_FIRST,
      'worktree',
      'remove',
      '--force',
      scratch,
    ]);
  });
});
