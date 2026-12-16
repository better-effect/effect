import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { expect } from '@rstest/core';
import type { SizeException } from '../../size-exceptions.ts';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');

const SCRIPT = path.join(REPO_ROOT, 'tools/scripts/pr-size.ts');

const CALLER_VARIABLES: readonly string[] = [
  'PR_SIZE_BASE',
  'PR_SIZE_QUEUE_REF',
  'PR_NUMBER',
  'PR_BODY',
  'GITHUB_REPOSITORY',
  'GITHUB_ACTIONS',
  'GITHUB_HEAD_REF',
  'GITHUB_REF',
  'GITHUB_REF_NAME',
];

const PASS_TAIL = '(limit 2000, warn above 1000)';

export const WARNING = 'added lines is above 1000; aim to split';

export const FAILURE = 'added lines is above the limit of';

export const TRAILER = 'Formatter-only: true';

export const RENAME_TRAILER = 'Rename-only:';

export const NO_RENAME_CLAIM = 'Rename-only claim does not hold for';

export const BODY_LINES = 300;

export const SHORT_SHA = 7;

const FORMATTER_CONFIG = '{ "singleQuote": true }\n';

export const QUEUE_PR = 7;

export const SAMPLE_EXCEPTION: SizeException = {
  repository: 'owner/repo',
  pr: QUEUE_PR,
  issue: 4321,
  limit: 3000,
  decision: 'DL-999',
  reason: 'sample',
};

export type Files = Readonly<Record<string, string>>;

export interface Repo {
  readonly cwd: string;
  readonly env: GitEnvironment;
}

export interface Outcome {
  readonly status: number | null;
  readonly stdout: string;
  readonly output: string;
}

const tempDirs: string[] = [];

export function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'pr-size-'));
  tempDirs.push(dir);
  return dir;
}

export function cleanEnvironment(home: string): GitEnvironment {
  return Object.fromEntries(
    Object.entries(isolatedGitEnvironment(home)).filter(
      ([name]) => !CALLER_VARIABLES.includes(name),
    ),
  );
}

export function lines(count: number, label: string): string {
  return Array.from(
    { length: count },
    (_, index) => `export const ${label}${String(index)} = ${String(index)};\n`,
  ).join('');
}

export function git(repo: Repo, ...args: readonly string[]): string {
  return fixtureGit(repo.cwd, args, repo.env).trim();
}

export function commit(repo: Repo, files: Files = {}, message = 'change'): string {
  writeTree(repo.cwd, files);
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '--allow-empty', '--message', message);
  return git(repo, 'rev-parse', 'HEAD');
}

export function claim(repo: Repo, files: Files = {}): string {
  return commit(repo, files, `style: format\n\n${TRAILER}`);
}

export function usage(count: number, name: string): string {
  return Array.from({ length: count }, (_, index) => `step(${name}, ${String(index)});\n`).join('');
}

export function renameCommit(repo: Repo, files: Files, names: readonly string[]): string {
  const trailers = names.map((name) => `${RENAME_TRAILER} ${name}`).join('\n');
  return commit(repo, files, `refactor: rename\n\n${trailers}`);
}

export function repository(base: Files = {}): Repo {
  const root = tempDir();
  const repo: Repo = { cwd: path.join(root, 'repo'), env: cleanEnvironment(root) };
  writeTree(repo.cwd, { 'README.md': 'fixture\n', ...base });
  git(repo, 'init', '--quiet');
  commitAll(repo.cwd, {}, repo.env);
  git(repo, 'checkout', '--quiet', '-b', 'issue-740');
  return repo;
}

export function run(repo: Repo, variables: GitEnvironment = {}): Outcome {
  const result = spawnSync(execPath, [SCRIPT], {
    cwd: repo.cwd,
    env: { ...repo.env, PR_SIZE_BASE: 'main', ...variables },
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout,
    output: `${result.stdout}${result.stderr}`,
  };
}

export function expectPass(outcome: Outcome, count: number): void {
  expect(outcome.output).toContain(`pr-size: ${String(count)} added lines ${PASS_TAIL}`);
  expect(outcome.output).not.toContain(WARNING);
  expect(outcome.status, outcome.output).toBe(0);
}

export function expectWarning(outcome: Outcome, count: number): void {
  expect(outcome.output).toContain(`pr-size: ${String(count)} ${WARNING} (limit 2000)`);
  expect(outcome.status, outcome.output).toBe(0);
}

export function expectFailure(outcome: Outcome, count: number): void {
  expect(outcome.output).toContain(`pr-size: ${String(count)} ${FAILURE} 2000;`);
  expect(outcome.status, outcome.output).toBe(1);
}

export function added(count: number, file = 'src/new.ts'): Repo {
  const repo = repository();
  commit(repo, { [file]: lines(count, 'added') });
  return repo;
}

export function block(signature: string, opening: readonly string[], indent: string): string {
  const body = Array.from({ length: BODY_LINES }, (_, index) => `${indent}step(${String(index)});`);
  const closing = opening.length === 0 ? [] : ['  }'];
  return [signature, ...opening, ...body, ...closing, "  step('end');", '}', ''].join('\n');
}

export const PLAIN = block('export function f(): void {', [], '  ');

export const WRAPPED = block('export function f(flag: boolean): void {', ['  if (flag) {'], '  ');

export const REINDENTED = block(
  'export function f(flag: boolean): void {',
  ['  if (flag) {'],
  '    ',
);

const UNFORMATTED = block('export function f(): void {', [], '');

export const WRAP_FILES: Files = { '.oxfmtrc.json': FORMATTER_CONFIG, 'src/f.ts': PLAIN };

export const INDENT_FILES: Files = { '.oxfmtrc.json': FORMATTER_CONFIG, 'src/f.ts': UNFORMATTED };

export function removeTempDirs(): void {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
}
