import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env } from 'node:process';
import { unreachable } from '@better-effect/core';
import { afterEach, beforeEach, rs } from '@rstest/core';
import { EXIT_CODES, checkBehaviourCoverage } from '../../src/index.ts';
import { flagValue, nxRunArgs } from '@better-effect/tools-repo-checks';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';
import type { ConsoleLines } from '@better-effect/tools-test-support/console-capture';
import { runToolMain } from '@better-effect/tools-test-support/tool-run';

interface Row {
  readonly id: string;
  readonly kind: 'spec' | 'open' | 'na';
  readonly target?: string;
}

export type Files = Readonly<Record<string, string>>;

interface TreeOptions {
  readonly rows: Readonly<Record<string, readonly Row[]>>;
  readonly specs?: Files;
  readonly extra?: Files;
}

export interface Output {
  readonly code: number | undefined;
  readonly text: string;
}

const TARGET_ARGS: readonly string[] = nxRunArgs('packages/tools/behaviour-coverage');
const BASE_AT = TARGET_ARGS.indexOf('--base');
export const COVERAGE_ARGS: readonly string[] =
  BASE_AT === -1
    ? TARGET_ARGS
    : [...TARGET_ARGS.slice(0, BASE_AT), ...TARGET_ARGS.slice(BASE_AT + 2)];
export const DEFAULT_ROWS_DIR = flagValue(COVERAGE_ARGS, '--rows');
export const DEFAULT_LEDGER = flagValue(COVERAGE_ARGS, '--ledger');
export const DEFAULT_PACKAGES_ROOT = flagValue(COVERAGE_ARGS, '--packages-root');
const GIT_VARIABLE_PREFIX = 'GIT_';
export const DEMO = 'B-core-demo';
export const PENDING = 'B-core-pending';
export const DEMO_SPEC = 'core/test/demo.spec.ts';
export const DEMO_EXPORT = 'demo';
export const DEMO_DECLARATION = `export function ${DEMO_EXPORT}(): void;`;
export const CORE_ROWS = `${DEFAULT_ROWS_DIR}/core.jsonl`;

const tempDirs: string[] = [];
const consoles: ConsoleLines[] = [];

export function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `behaviour-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

export function git(cwd: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
}

export function writeFiles(root: string, files: Files): void {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

export function targetRows(target: string, ...ids: readonly string[]): readonly Row[] {
  return ids.map((id) => ({ id, kind: 'spec', target }));
}

export function specRows(...ids: readonly string[]): readonly Row[] {
  return targetRows(DEMO_EXPORT, ...ids);
}

export function reportFile(name: string): string {
  return `${DEFAULT_PACKAGES_ROOT}/${name}/etc/${name}.api.md`;
}

export function apiReport(...declarations: readonly string[]): string {
  return `## API Report File for "demo"\n\n\`\`\`ts\n\n${declarations.join('\n\n')}\n\n\`\`\`\n`;
}

export function rowLines(rows: readonly Row[]): string {
  return rows.map((row) => `${JSON.stringify(row)}\n`).join('');
}

export function titled(...ids: readonly string[]): string {
  return ids.map((id) => `it('[${id}] checks the feature', () => {});\n`).join('');
}

function prefixed(folder: string, files: Files): Files {
  return Object.fromEntries(
    Object.entries(files).map(([file, content]) => [path.join(folder, file), content]),
  );
}

export function treeFiles(options: TreeOptions): Files {
  const rowFiles = Object.fromEntries(
    Object.entries(options.rows).map(([name, rows]) => [`${name}.jsonl`, rowLines(rows)]),
  );
  const reports = Object.fromEntries(
    Object.keys(options.rows).map((name) => [reportFile(name), apiReport(DEMO_DECLARATION)]),
  );
  return {
    ...reports,
    ...prefixed(DEFAULT_ROWS_DIR, rowFiles),
    ...prefixed(DEFAULT_PACKAGES_ROOT, options.specs ?? {}),
    [DEFAULT_LEDGER]: rowLines(Object.values(options.rows).flat()),
    ...options.extra,
  };
}

export function commitAll(root: string, message: string): void {
  git(root, 'add', '--all');
  git(root, 'commit', '-q', '-m', message);
}

export function makeTree(options: TreeOptions): string {
  const root = tempDir('tree');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 't@example.invalid');
  git(root, 'config', 'user.name', 't');
  git(root, 'config', 'commit.gpgsign', 'false');
  writeFiles(root, treeFiles(options));
  commitAll(root, 'base');
  git(root, 'switch', '-q', '-c', 'work');
  return root;
}

export async function run(
  root: string,
  extra: readonly string[] = [],
  args: readonly string[] = COVERAGE_ARGS,
): Promise<Output> {
  const lines = consoles.at(-1)?.lines ?? unreachable('the behaviour hooks are not registered');
  lines.splice(0);
  const ended = await runToolMain(
    checkBehaviourCoverage,
    EXIT_CODES,
    [...args, '--base', 'main', ...extra],
    root,
  );
  const text = [...lines, ...(ended.failure === '' ? [] : [ended.failure])].join('\n');
  return { code: ended.code, text };
}

function isolateGit(): void {
  const inherited = Object.keys(env)
    .filter((key) => key.startsWith(GIT_VARIABLE_PREFIX))
    .map((name) => [name, undefined] as const);
  const isolated = [
    ['GIT_CONFIG_GLOBAL', devNull],
    ['GIT_CONFIG_NOSYSTEM', '1'],
  ] as const;
  for (const [name, value] of [...inherited, ...isolated]) {
    rs.stubEnv(name, value);
  }
}

export function registerBehaviourHooks(): void {
  consoles.push(useConsoleCapture());
  beforeEach(isolateGit);

  afterEach(() => {
    rs.unstubAllEnvs();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
