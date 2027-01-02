import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { USAGE } from '../src/index.ts';

const MAIN = path.join(import.meta.dirname, '../src/main.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const CHILD_LIMIT_MS = 30_000;
const CASE_MS = 60_000;

let work = '';

beforeEach(() => {
  work = realpathSync(mkdtempSync(path.join(tmpdir(), 'worker-report-entry-')));
  mkdirSync(path.join(work, 'home'));
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

function environment() {
  return {
    PATH: process.env['PATH'],
    HOME: path.join(work, 'home'),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };
}

function folderOf(name: string): string {
  const folder = path.join(work, name);
  mkdirSync(folder);
  return folder;
}

function repositoryOf(): string {
  const folder = folderOf('repository');
  const git = (...args: readonly string[]): void => {
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: folder,
      env: environment(),
      stdio: 'ignore',
    });
  };
  git('init', '--quiet', '-b', 'main');
  writeFileSync(path.join(folder, 'file.txt'), 'one\n');
  git('add', 'file.txt');
  git('commit', '--quiet', '-m', 'first');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return folder;
}

function started(cwd: string, words: readonly string[]) {
  const ended = spawnSync(execPath, [SOURCE_CONDITION, MAIN, ...words], {
    cwd,
    encoding: 'utf8',
    env: environment(),
    timeout: CHILD_LIMIT_MS,
  });
  return { status: ended.status, stdout: ended.stdout, stderr: ended.stderr };
}

describe('worker-report entry', () => {
  it(
    '[WRM-01] [regression] a clean worktree ends with 0 and its text on stdout',
    () => {
      const folder = repositoryOf();
      expect(started(folder, ['--self'])).toStrictEqual({
        status: 0,
        stdout: `worker-report: clean (${folder})\n`,
        stderr: '',
      });
    },
    CASE_MS,
  );

  it(
    '[WRM-02] [regression] wrong words end with 2 and the usage on stderr',
    () => {
      expect(started(folderOf('plain'), ['--unknown'])).toStrictEqual({
        status: 2,
        stdout: '',
        stderr: `${USAGE}\n`,
      });
    },
    CASE_MS,
  );

  it(
    '[WRM-03] [regression] a folder with no git ends with 1 and its reason on stderr',
    () => {
      expect(started(folderOf('plain'), ['--self'])).toStrictEqual({
        status: 1,
        stdout: '',
        stderr: 'worker-report: not in a git worktree\n',
      });
    },
    CASE_MS,
  );
});
