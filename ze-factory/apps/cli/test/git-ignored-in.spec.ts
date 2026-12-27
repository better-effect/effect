import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/kernel';
import { HARDENED_WORDS, gitPort } from '@better-effect/zf-git';
import { execOf } from '@better-effect/zf-host-node';
import { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { mainPin, scriptedOn, verbsOf } from './support/git-scripted.ts';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const CASE_MS = 60_000;

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function valueOf<A>(result: Result<A, GitError>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function put(main: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(main, file)), { recursive: true });
  writeFileSync(path.join(main, file), text);
}

describe('git ignoredIn: unit tests generated from this BDD description: Given a real repository with ignored files in and beside the listed paths, When the runner asks for the ignored files of some paths, Then it gets each ignored file at or under the listed paths whole, also a name with a space or a newline, never a tracked or an untracked file that is not ignored and never a file beside the paths, the folded read gives an ignored folder once with a slash, the paths are taken literally, a call with no path runs no command and so never lists the whole repository, and a folder that is no repository fails with a GitError (GII-01)', () => {
  let root = '';
  let main = '';
  let git: GitPort;
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zf-ignored-in-')));
    main = path.join(root, 'main');
    sh(root, 'init', '-q', '-b', 'main', main);
    put(main, 'kept.txt', 'k\n');
    put(main, '.gitignore', '*.log\nbuild/\n');
    sh(main, 'add', '.');
    sh(main, 'commit', '-q', '-m', 'first');
    git = gitPort({ mainClone: main, exec: execOf(ENVIRONMENT) });
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[GII-01] the ignored files at and under the listed paths come back whole, and untracked, tracked and outside files do not (valid)',
    async () => {
      put(main, 'a/one.log', '1\n');
      put(main, 'a/deep/two words.log', '2\n');
      put(main, 'a/line\nbreak.log', '3\n');
      put(main, 'a/plain.txt', 'u\n');
      put(main, 'b/outside.log', '4\n');
      put(main, 'kept.log', '5\n');
      const found = valueOf(await git.ignoredIn(main, ['a', 'kept.log', 'kept.txt'])({}));
      expect([...found].toSorted()).toStrictEqual([
        'a/deep/two words.log',
        'a/line\nbreak.log',
        'a/one.log',
        'kept.log',
      ]);
    },
    CASE_MS,
  );

  it(
    '[GII-02] the folded read gives an ignored folder once with a slash and an ignored file by its name (valid)',
    async () => {
      put(main, 'build/x/out.js', 'o\n');
      put(main, 'build/y.js', 'y\n');
      put(main, 'top.log', 't\n');
      const folded = valueOf(await git.ignoredIn(main, ['build', 'top.log'], true)({}));
      expect([...folded].toSorted()).toStrictEqual(['build/', 'top.log']);
      const whole = valueOf(await git.ignoredIn(main, ['build'])({}));
      expect([...whole].toSorted()).toStrictEqual(['build/x/out.js', 'build/y.js']);
    },
    CASE_MS,
  );

  it(
    '[GII-03] a call with no path runs no command, and the paths go after a double dash, taken literally (invalid)',
    async () => {
      const exec = scriptedOn(main);
      const recorded = gitPort({ mainClone: main, exec });
      expect(valueOf(await recorded.ignoredIn(main, [])({}))).toStrictEqual([]);
      expect(valueOf(await recorded.ignoredIn(main, [], true)({}))).toStrictEqual([]);
      expect(verbsOf(exec, main)).toHaveLength(0);
      await recorded.ignoredIn(main, ['*.log', '-n'], true)({});
      const [call] = verbsOf(exec, main);
      expect(call?.args).toStrictEqual([
        ...mainPin(main),
        ...HARDENED_WORDS,
        '--literal-pathspecs',
        'ls-files',
        '-z',
        '--others',
        '--ignored',
        '--exclude-standard',
        '--directory',
        '--',
        '*.log',
        '-n',
      ]);
    },
    CASE_MS,
  );

  it(
    '[GII-04] a folder that is no repository fails with a GitError (exceptional)',
    async () => {
      const outside = path.join(root, 'outside');
      mkdirSync(outside);
      const result = await git.ignoredIn(outside, ['a'])({});
      expect(result.kind === 'failure' ? result.error : undefined).toBeInstanceOf(GitError);
    },
    CASE_MS,
  );
});
