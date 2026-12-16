import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env, execPath } from 'node:process';
import { fileURLToPath } from 'node:url';
import { unreachable } from '@better-effect/core';
import { expect } from '@rstest/core';
import { containsAll } from '@better-effect/tools-test-support/matchers';

export const GATE_SCRIPT = fileURLToPath(new URL('../../check-pr-frozen.ts', import.meta.url));

export const WORKFLOW_FILE = fileURLToPath(
  new URL('../../../../.github/workflows/frozen-tests.yml', import.meta.url),
);

export const BUNDLE_PATH = 'tools/gates/check-pr-frozen.mjs';

export const NODE_ARGS: readonly string[] = ['--conditions=@better-effect/source'];

export const SOURCE = 'src/a.ts';

export const BASE_SPEC = 'other/test/x.spec.ts';

export const RED_SPEC = 'pkg/test/a.spec.ts';

export const SECOND_RED_SPEC = 'pkg/test/b.spec.ts';

export const MERGE_SPEC = 'other/test/z.spec.ts';

export const MOVED_BASE_SPEC = 'pkg/test/x.spec.ts';

export const MOVED_RED_SPEC = 'pkg/test/moved/a.spec.ts';

export const BASE_TEXT = 'base x\n';

export const EDITED_TEXT = 'weakened\n';

export const OWN_COPY = 'pkg/test/y.spec.ts';

export const MAIN_MOVED_SPEC = 'other/test/moved/x.spec.ts';

export const SHORT_SHA_LENGTH = 7;

export const PLAIN_BODY = 'Closes #1';

export const GATE_VARIABLES: readonly string[] = ['PR_BODY', 'PR_DRAFT', 'BASE_SHA', 'BASE_REF'];

export const DRAFT_NOTICE = 'draft pull request without RED-SHA: frozen paths are not locked yet';

export const NOT_NEEDED_NOTICE = 'no frozen path changed; no RED-SHA needed';

export const NEEDS_BASELINE =
  'a ready pull request that changes frozen paths needs a RED-SHA line from RED review';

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
    Object.entries(env).filter(
      ([name]) => !name.startsWith('GIT_') && !GATE_VARIABLES.includes(name),
    ),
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

export function stageMove(cwd: string, from: string, to: string): void {
  mkdirSync(path.dirname(path.join(cwd, to)), { recursive: true });
  git(cwd, ['mv', '--', from, to]);
}

export function move(
  cwd: string,
  message: string,
  moves: readonly (readonly [string, string])[],
): string {
  for (const [from, to] of moves) stageMove(cwd, from, to);
  return commit(cwd, message);
}

export function mergeMainWith(repo: Repo, change: () => string): string {
  git(repo.cwd, ['checkout', '-q', 'main']);
  const tip = change();
  git(repo.cwd, ['checkout', '-q', 'issue-1']);
  git(repo.cwd, ['merge', '-q', '--no-ff', '--no-edit', 'main']);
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

export function runGate(cwd: string, variables: Variables): ProcessResult {
  return runProcess(execPath, [...NODE_ARGS, GATE_SCRIPT], cwd, variables);
}

export function ready(body: string, baseSha: string): Variables {
  return { PR_BODY: body, PR_DRAFT: 'false', BASE_SHA: baseSha };
}

export function baseline(sha: string): string {
  return `${PLAIN_BODY}\n\nRED-SHA: ${sha}\n`;
}

export function changedSince(sha: string): string {
  return `frozen paths changed since ${sha.slice(0, SHORT_SHA_LENGTH)}`;
}

export function unchangedSince(sha: string): string {
  return `frozen paths unchanged since ${sha.slice(0, SHORT_SHA_LENGTH)}`;
}

export function refusedBaseline(sha: string): string {
  return `RED-SHA ${sha} is in the history of the base branch; it must name the RED commit of this pull request`;
}

export function linesOf(text: string): readonly string[] {
  return text.split(/\r?\n/u);
}

export function expectEnding(result: ProcessResult, status: number, message: string): void {
  expect(result.output).toContain(message);
  expect(result.status).toBe(status);
}

export function expectListed(result: ProcessResult, paths: readonly string[]): void {
  containsAll(linesOf(result.output), paths);
}

export function workflowText(): string {
  return readFileSync(WORKFLOW_FILE, 'utf8');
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

export function gateStepLines(text?: string): readonly string[] {
  return stepHolding(frozenTestsJob(text), /^\s*(?:- )?id:\s*frozen-gate\s*$/u);
}

export function gateStepScript(text?: string): string {
  const step = gateStepLines(text);
  const run = step.findIndex((line) => /^\s*(?:- )?run:\s*\|[-+]?\s*$/u.test(line));
  const key = step[run] ?? unreachable('the gate step has no "run: |" block');
  const body = deeperThan(step.slice(run + 1), key.indexOf('run:'));
  const common = Math.min(...body.filter((line) => line.trim() !== '').map(indentOf));
  return `${body
    .map((line) => line.slice(common))
    .join('\n')
    .trimEnd()}\n`;
}

export function frozenTestsJob(text: string = workflowText()): readonly string[] {
  const jobs = entryOf(linesOf(text), /^jobs:\s*$/u);
  return entryOf(jobs, /^ {2}frozen-tests:\s*$/u);
}
