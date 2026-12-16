import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env } from 'node:process';
import { unreachable } from '@better-effect/core';
import { afterEach, beforeEach, expect, rs } from '@rstest/core';
import { main } from '../../../../packages/tools/behaviour-coverage/src/index.ts';
import { flagValue, nxRunArgs } from '../../../../packages/tools/repo-checks/src/index.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';
import type { ConsoleLines } from '@better-effect/tools-test-support/console-capture';

interface Row {
  readonly id: string;
  readonly kind: 'spec' | 'open';
}

export interface Layout {
  readonly rows: string;
  readonly allow: string;
  readonly packages: string;
}

export type Files = Readonly<Record<string, string>>;

interface TreeOptions {
  readonly rows: Readonly<Record<string, readonly Row[]>>;
  readonly specs?: Files;
  readonly allowed?: readonly string[];
  readonly layout?: Layout;
  readonly extra?: Files;
  readonly links?: Files;
}

export interface Output {
  readonly code: number;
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
export const DEFAULT_ALLOW_FILE = flagValue(COVERAGE_ARGS, '--allow');
export const DEFAULT_ENFORCED_FILE = flagValue(COVERAGE_ARGS, '--enforced');
export const DEFAULT_PACKAGES_ROOT = flagValue(COVERAGE_ARGS, '--packages-root');
export const SHOWN_SHA_LENGTH = 12;
const GIT_VARIABLE_PREFIX = 'GIT_';
export const DEFAULT_LAYOUT: Layout = {
  rows: DEFAULT_ROWS_DIR,
  allow: DEFAULT_ALLOW_FILE,
  packages: DEFAULT_PACKAGES_ROOT,
};
export const DEMO = 'B-core-demo';
export const PENDING = 'B-core-pending';
export const ADDED = 'B-core-added';
export const CORE_ROWS = `${DEFAULT_ROWS_DIR}/core.jsonl`;
export const DEMO_SPEC = 'core/test/demo.spec.ts';
export const DEMO_SPEC_PATH = `${DEFAULT_PACKAGES_ROOT}/${DEMO_SPEC}`;
export const NO_TEST = 'export {};\n';

const tempDirs: string[] = [];
const consoles: ConsoleLines[] = [];

export function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `ratchet-${prefix}-`));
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

export function linkFolder(root: string, link: string, target: string): void {
  symlinkSync(target, path.join(root, link), 'dir');
}

export function specRows(...ids: readonly string[]): readonly Row[] {
  return ids.map((id) => ({ id, kind: 'spec' }));
}

export function rowLines(rows: readonly Row[]): string {
  return rows.map((row) => `${JSON.stringify(row)}\n`).join('');
}

export function titled(...ids: readonly string[]): string {
  return ids.map((id) => `it('[${id}] checks the feature', () => {});\n`).join('');
}

export function allowList(ids: readonly string[]): string {
  return JSON.stringify({ version: 1, rows: ids.map((id) => ({ id, reason: 'not built' })) });
}

function prefixed(folder: string, files: Files): Files {
  return Object.fromEntries(
    Object.entries(files).map(([file, content]) => [path.join(folder, file), content]),
  );
}

export function treeFiles(options: TreeOptions): Files {
  const layout = options.layout ?? DEFAULT_LAYOUT;
  const rowFiles = Object.fromEntries(
    Object.entries(options.rows).map(([name, rows]) => [`${name}.jsonl`, rowLines(rows)]),
  );
  return {
    ...prefixed(layout.rows, rowFiles),
    ...prefixed(layout.packages, options.specs ?? {}),
    [layout.allow]: allowList(options.allowed ?? []),
    [DEFAULT_ENFORCED_FILE]: JSON.stringify({ packages: [] }),
    [DEFAULT_LEDGER]: rowLines(Object.values(options.rows).flat()),
    ...options.extra,
  };
}

export function makeTree(options: TreeOptions): string {
  const root = tempDir('tree');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 't@example.invalid');
  git(root, 'config', 'user.name', 't');
  git(root, 'config', 'commit.gpgsign', 'false');
  writeFiles(root, treeFiles(options));
  for (const [link, target] of Object.entries(options.links ?? {})) {
    linkFolder(root, link, target);
  }
  commitAll(root, 'base');
  git(root, 'switch', '-q', '-c', 'work');
  return root;
}

export function commitAll(root: string, message: string): void {
  git(root, 'add', '--all');
  git(root, 'commit', '-q', '-m', message);
}

export function coveredTree(file: string = DEMO_SPEC, content: string = titled(DEMO)): string {
  return makeTree({ rows: { core: specRows(DEMO) }, specs: { [file]: content } });
}

export function pendingTree(): string {
  return makeTree({
    rows: { core: specRows(DEMO, PENDING) },
    specs: { [DEMO_SPEC]: titled(DEMO) },
  });
}

export function mergeBaseOf(root: string): string {
  return git(root, 'merge-base', 'main', 'HEAD').slice(0, SHOWN_SHA_LENGTH);
}

export async function run(
  root: string,
  extra: readonly string[] = [],
  ref = 'main',
): Promise<Output> {
  const lines = consoles.at(-1)?.lines ?? unreachable('the ratchet hooks are not registered');
  lines.splice(0);
  const code = await main([...COVERAGE_ARGS, '--base', ref, ...extra], root);
  return { code, text: lines.join('\n') };
}

export function expectCompared(result: Output, root: string): void {
  expect(result.text).toContain(`ratchet: compared with main at ${mergeBaseOf(root)}`);
  expect(result.code).toBe(0);
}

export function expectRise(result: Output, from: number, to: number, ids: readonly string[]): void {
  const head = `core: pending spec rows rose from ${String(from)} to ${String(to)} since main`;
  expect(result.text).toContain(head);
  const line = result.text.split('\n').find((entry) => entry.includes(head)) ?? '';
  expect(line).toContain('add a test titled [B-');
  const named = line.split('for:')[1] ?? '';
  for (const id of ids) {
    expect(named).toContain(id);
  }
  expect(result.code).toBe(1);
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

export function registerRatchetHooks(): void {
  consoles.push(useConsoleCapture());
  beforeEach(isolateGit);

  afterEach(() => {
    rs.unstubAllEnvs();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
