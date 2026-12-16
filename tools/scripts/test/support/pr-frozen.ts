import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env } from 'node:process';
import { unreachable } from '@better-effect/core';
import { expect } from '@rstest/core';

export const NODE_ARGS: readonly string[] = ['--conditions=@better-effect/source'];

export const SOURCE = 'src/a.ts';

export const BASE_SPEC = 'other/test/x.spec.ts';

export const RED_SPEC = 'pkg/test/a.spec.ts';

export const SECOND_RED_SPEC = 'pkg/test/b.spec.ts';

export const SHORT_SHA_LENGTH = 7;

export const PLAIN_BODY = 'Closes #1';

export type Files = Readonly<Record<string, string>>;

export type Variables = Readonly<Record<string, string>>;

export interface Repo {
  readonly cwd: string;
  readonly baseSha: string;
  readonly redSha: string;
}

export interface RepoOptions {
  readonly base?: Files;
  readonly red?: Files;
}

export interface ProcessResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly output: string;
}

export const tempDirs: string[] = [];

export function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

export function cleanEnv(variables: Variables = {}): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(
    Object.entries(env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const clean: NodeJS.ProcessEnv = {
    ...inherited,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    HOME: devNull,
    XDG_CONFIG_HOME: devNull,
    ...variables,
  };
  const forceColorKey = 'FORCE_COLOR';
  const noColorKey = 'NO_COLOR';
  if (typeof clean[forceColorKey] === 'string' && clean[forceColorKey] !== '') {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- Remove the overridden color variable.
    delete clean[noColorKey];
  }
  return clean;
}

export function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd,
    env: cleanEnv(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function identify(cwd: string): void {
  git(cwd, ['config', 'user.email', 't@example.invalid']);
  git(cwd, ['config', 'user.name', 't']);
}

export function commit(cwd: string, message: string, files: Files = {}): string {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(cwd, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
    git(cwd, ['add', '--', relative]);
  }
  git(cwd, ['commit', '-q', '-m', message]);
  return git(cwd, ['rev-parse', 'HEAD']);
}

export function makeRepo(options: RepoOptions = {}): Repo {
  const cwd = tempDir('pr-frozen-');
  git(cwd, ['init', '-q', '-b', 'main']);
  identify(cwd);
  const baseSha = commit(cwd, 'base', {
    [SOURCE]: 'export const a = 1;\n',
    [BASE_SPEC]: 'base x\n',
    ...options.base,
  });
  git(cwd, ['checkout', '-q', '-b', 'issue-1']);
  const redSha = commit(cwd, 'red', {
    [RED_SPEC]: 'red a\n',
    [SECOND_RED_SPEC]: 'red b\n',
    ...options.red,
  });
  return { cwd, baseSha, redSha };
}

export function remove(cwd: string, message: string, paths: readonly string[]): string {
  git(cwd, ['rm', '-q', '--', ...paths]);
  git(cwd, ['commit', '-q', '-m', message]);
  return git(cwd, ['rev-parse', 'HEAD']);
}

export function mergeMain(repo: Repo, files: Files, strategy: readonly string[] = []): string {
  git(repo.cwd, ['checkout', '-q', 'main']);
  const tip = commit(repo.cwd, 'main moves', files);
  git(repo.cwd, ['checkout', '-q', 'issue-1']);
  git(repo.cwd, ['merge', '-q', '--no-ff', '--no-edit', ...strategy, 'main']);
  return tip;
}

export function runProcess(
  command: string,
  args: readonly string[],
  cwd: string,
  variables: Variables,
): ProcessResult {
  const result = spawnSync(command, [...args], {
    cwd,
    env: cleanEnv(variables),
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout,
    output: `${result.stdout}${result.stderr}`,
  };
}

export function linesOf(text: string): readonly string[] {
  return text.split(/\r?\n/u);
}

export function expectEnding(result: ProcessResult, status: number, message: string): void {
  expect(result.output).toContain(message);
  expect(result.status).toBe(status);
}

export function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

export function isContent(line: string): boolean {
  return line.trim() !== '' && !line.trimStart().startsWith('#');
}

export function deeperThan(lines: readonly string[], limit: number): readonly string[] {
  const end = lines.findIndex((line) => isContent(line) && indentOf(line) <= limit);
  return end < 0 ? lines : lines.slice(0, end);
}

export function keyColumn(line: string): number {
  return indentOf(line) + (line.trimStart().startsWith('- ') ? 2 : 0);
}

export function entryOf(lines: readonly string[], key: RegExp): readonly [string, ...string[]] {
  const at = lines.findIndex((line) => key.test(line));
  const head = lines[at];
  return head === undefined
    ? unreachable(`the workflow has no line that matches ${key.source}`)
    : [head, ...deeperThan(lines.slice(at + 1), keyColumn(head))];
}

export function stepHolding(lines: readonly string[], marker: RegExp): readonly string[] {
  const at = lines.findIndex((line) => marker.test(line));
  const start = lines.slice(0, at + 1).findLastIndex((line) => line.trimStart().startsWith('- '));
  const first = lines[start];
  return at < 0 || first === undefined
    ? unreachable(`the workflow has no step with a line that matches ${marker.source}`)
    : [first, ...deeperThan(lines.slice(start + 1), indentOf(first))];
}
