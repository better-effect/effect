import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { devNull } from 'node:os';
import path from 'node:path';
import { expect } from '@rstest/core';

export type GitEnvironment = Readonly<Record<string, string | undefined>>;

export const FIXTURE_IDENTITY: readonly string[] = Object.freeze([
  '-c',
  'user.name=fixture',
  '-c',
  'user.email=fixture@example.invalid',
  '-c',
  'commit.gpgsign=false',
  '-c',
  'init.defaultBranch=main',
]);

const CALLER_FILES: readonly string[] = Object.freeze(['kept.txt', 'loose.txt']);

export function isolatedGitEnvironment(home: string): GitEnvironment {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  return {
    ...inherited,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    HOME: home,
    XDG_CONFIG_HOME: devNull,
  };
}

export const FIXTURE_GIT_TIMEOUT_MS = 30_000;

export function fixtureGit(
  cwd: string,
  args: readonly string[],
  environment: GitEnvironment,
  timeoutMs: number = FIXTURE_GIT_TIMEOUT_MS,
): string {
  const result = spawnSync('git', [...FIXTURE_IDENTITY, ...args], {
    cwd,
    env: environment,
    encoding: 'utf8',
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
  });
  const command = `git ${args.join(' ')}`;
  const failure =
    result.error === undefined
      ? result.stderr
      : `${result.error.message} (deadline ${String(timeoutMs)} ms)`;
  expect(result.status, `${command}\n${failure}`).toBe(0);
  return result.stdout;
}

export function writeTree(root: string, files: Readonly<Record<string, string>>): void {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

export function commitAll(
  root: string,
  files: Readonly<Record<string, string>>,
  environment: GitEnvironment,
): void {
  writeTree(root, files);
  fixtureGit(root, ['add', '--all'], environment);
  fixtureGit(root, ['commit', '--quiet', '--allow-empty', '--message', 'fixture'], environment);
}

export function callerRepository(root: string, environment: GitEnvironment): GitEnvironment {
  mkdirSync(root, { recursive: true });
  fixtureGit(root, ['init', '--quiet'], environment);
  commitAll(root, { 'kept.txt': 'caller\n' }, environment);
  writeTree(root, { 'kept.txt': 'edited\n', 'loose.txt': 'caller\n' });
  return {
    ...environment,
    GIT_DIR: path.join(root, '.git'),
    GIT_WORK_TREE: root,
    GIT_INDEX_FILE: path.join(root, '.git/index'),
  };
}

export function repositoryState(root: string, environment: GitEnvironment): readonly string[] {
  const status = fixtureGit(root, ['--no-optional-locks', 'status', '--porcelain'], environment);
  return [
    status,
    fixtureGit(root, ['for-each-ref'], environment),
    readFileSync(path.join(root, '.git/config'), 'utf8'),
    readFileSync(path.join(root, '.git/index'), 'base64'),
    ...CALLER_FILES.map((file) => readFileSync(path.join(root, file), 'base64')),
  ];
}
