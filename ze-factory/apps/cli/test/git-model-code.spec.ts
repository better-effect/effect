import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { execOf } from '@better-effect/zf-host-node';
import { HARDENED_WORDS, gitPort } from '@better-effect/zf-git';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { mainPin, scriptedLab } from './support/git-scripted.ts';
import type { ScriptedLab } from './support/git-scripted.ts';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const DIFF_FIXED = [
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

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

describe('git calls in a model worktree: unit tests generated from this BDD description. Given a git port with a main clone and a folder that is not the main clone, When the runner runs a git call in that folder, Then the call starts with the words that turn off the hooks and the file system monitor, so no code that the model configured runs (AGM-01, AGM-02), a call in the main clone carries the same words (AGM-03), and the calls of a real linked worktree with the git folder and the work tree pinned carry the words after the pins (AGM-05)', () => {
  let lab: ScriptedLab;
  beforeEach(() => {
    lab = scriptedLab();
  });
  afterEach(() => {
    lab.drop();
  });

  it('[AGM-01] each call that takes a folder runs with both words in a worktree (valid)', async () => {
    const wtWords = [...lab.pinOf(lab.wt), ...HARDENED_WORDS];
    const exec = lab.scripted();
    const git = gitPort({ mainClone: lab.main, exec });
    await git.strayStatus(lab.wt)({});
    await git.diffCached(lab.wt, ['a b.txt'])({});
    await git.diffWorking(lab.wt)({});
    await git.diff(lab.wt, 'a..b', true)({});
    await git.countCommits(lab.wt, 'origin/main..HEAD')({});
    await git.log(lab.wt, 'origin/main..HEAD')({});
    await git.ownCommits(lab.wt, 'origin/main')({});
    await git.restorePaths(lab.wt, ['a.txt'])({});
    await git.abortMerge(lab.wt)({});
    await git.merge(lab.wt, 'origin/main', 'ff-only')({});
    await git.commonDir(lab.wt)({});
    await git.revParse('HEAD', lab.wt)({});
    expect(lab.verbsOf(exec).map((call) => [...call.args])).toStrictEqual([
      [
        ...wtWords,
        'status',
        '--porcelain=v1',
        '-z',
        '--untracked-files=all',
        '--ignore-submodules=dirty',
      ],
      [
        ...wtWords,
        '-c',
        'core.quotePath=false',
        '--literal-pathspecs',
        'diff',
        '--cached',
        ...DIFF_FIXED,
        '--',
        'a b.txt',
      ],
      [...wtWords, '-c', 'core.quotePath=false', '--literal-pathspecs', 'diff', ...DIFF_FIXED],
      [
        ...wtWords,
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--ignore-submodules=dirty',
        '--name-only',
        'a..b',
      ],
      [...wtWords, 'rev-list', '--count', 'origin/main..HEAD'],
      [...wtWords, 'log', '--oneline', '--no-decorate', 'origin/main..HEAD'],
      [...wtWords, 'rev-list', '--reverse', '--no-merges', 'origin/main..HEAD'],
      [
        ...wtWords,
        '--literal-pathspecs',
        'restore',
        '--source=HEAD',
        '--staged',
        '--worktree',
        '--',
        'a.txt',
      ],
      [...wtWords, 'merge', '--abort'],
      [...wtWords, 'merge', '--ff-only', 'origin/main'],
      [...HARDENED_WORDS, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
      [...wtWords, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'],
    ]);
    expect(lab.verbsOf(exec).every((call) => call.cwd === lab.wt)).toBe(true);
  });

  it('[AGM-02] the push of the runner and the read of the pushed sha carry both words (valid)', async () => {
    const wtWords = [...lab.pinOf(lab.wt), ...HARDENED_WORDS];
    const exec = lab.scripted();
    const git = gitPort({
      mainClone: lab.main,
      exec,
      network: { kind: 'url', url: '/remote.git' },
    });
    await git.push(lab.wt, 'HEAD:refs/heads/issue-1', {})({});
    expect(lab.verbsOf(exec).map((call) => [call.cwd, ...call.args])).toStrictEqual([
      [
        lab.wt,
        ...wtWords,
        'push',
        '--no-recurse-submodules',
        '/remote.git',
        'HEAD:refs/heads/issue-1',
      ],
      [lab.wt, ...wtWords, 'rev-parse', 'HEAD'],
      [
        lab.main,
        ...lab.pinOf(lab.main),
        ...HARDENED_WORDS,
        'update-ref',
        'refs/remotes/origin/issue-1',
        '',
      ],
    ]);
  });

  it('[AGM-03] a call in the main clone carries the hardened words too (valid)', async () => {
    const mainWords = [...lab.pinOf(lab.main), ...HARDENED_WORDS];
    const exec = lab.scripted();
    const git = gitPort({
      mainClone: lab.main,
      exec,
      network: { kind: 'url', url: '/remote.git' },
    });
    await git.countCommits(lab.main, 'origin/main..HEAD')({});
    await git.fetch()({});
    await git.remoteHead('issue-1')({});
    await git.revParse('HEAD')({});
    expect(lab.verbsOf(exec).map((call) => [...call.args])).toStrictEqual([
      [...mainWords, 'rev-list', '--count', 'origin/main..HEAD'],
      [
        ...mainWords,
        'fetch',
        '--prune',
        '--no-recurse-submodules',
        '/remote.git',
        '+refs/heads/*:refs/remotes/origin/*',
      ],
      [...mainWords, 'ls-remote', '/remote.git', 'refs/heads/issue-1'],
      [...mainWords, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'],
    ]);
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
    const verbs = seen.filter(
      (call) =>
        call.args[0]?.startsWith('--git-dir=') === true && !call.args.includes('--show-scope'),
    );
    expect(verbs.map((call) => [...call.args])).toStrictEqual([
      [
        ...pin,
        ...HARDENED_WORDS,
        'status',
        '--porcelain',
        '--untracked-files=normal',
        '--ignore-submodules=dirty',
      ],
      [
        ...pin,
        ...HARDENED_WORDS,
        'status',
        '--porcelain',
        '--untracked-files=normal',
        '--ignore-submodules=dirty',
        '--ignored',
      ],
      [...pin, ...HARDENED_WORDS, 'rev-parse', 'HEAD'],
      [...pin, ...HARDENED_WORDS, 'config', '--get', 'core.fsmonitor'],
    ]);
  });

  it('[AGM-06] removing a worktree runs from the main clone with both words, plain and forced (valid)', async () => {
    const git = gitPort({ mainClone: main, exec: spy() });
    await git.removeWorktree(scratch, false)({});
    expect(seen.at(-1)?.args).toStrictEqual([
      ...mainPin(main),
      ...HARDENED_WORDS,
      'worktree',
      'remove',
      scratch,
    ]);
    expect(seen.at(-1)?.cwd).toBe(main);
    sh(main, 'worktree', 'add', '--detach', scratch, 'HEAD');
    await git.removeWorktree(scratch, true)({});
    expect(seen.at(-1)?.args).toStrictEqual([
      ...mainPin(main),
      ...HARDENED_WORDS,
      'worktree',
      'remove',
      '--force',
      scratch,
    ]);
  });
});
