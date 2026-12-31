import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ESLint } from 'eslint';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { NamedError, panic } from '@better-effect/core';
import { expect } from '@rstest/core';
import { attempt } from '../../src/airlocks/attempt.ts';
import { nodeExec, nodeFs, nodeGit } from '../../src/node-host.ts';
import type { PolishRequest } from '../../src/polish.ts';
import type { ExecResult, Fs, Ports } from '../../src/ports.ts';
import type { ProjectInfo } from '../../src/types.ts';
import { isRecord } from './json-read.ts';

export const PACKAGES_DIR: string = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
);

export const FIXTURE_TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: 'es2023',
    lib: ['es2024', 'esnext.disposable', 'dom'],
    module: 'nodenext',
    moduleResolution: 'nodenext',
    customConditions: ['@better-effect/source'],
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    skipLibCheck: true,
  },
  include: ['src', 'airlocks', '*.ts'],
});

const created: string[] = [];

class FixtureError extends NamedError('FixtureError')<{ readonly message: string }> {}

export async function makeProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'be-cli-'));
  created.push(dir);
  await writeFile(join(dir, 'tsconfig.json'), FIXTURE_TSCONFIG);
  await writeTree(dir, files);
  return dir;
}

export async function writeTree(
  dir: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
}

export async function readFileText(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), 'utf8');
}

const FIXTURE_GIT_CONFIG =
  '[user]\n\tname = Fixture\n\temail = fixture@example.invalid\n[commit]\n\tgpgsign = false\n';

const AGENT_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

export const LATE_SOURCE =
  "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";

export const FIXED_SOURCE = 'export const later = 1;\n';

export const USER_SOURCE = 'export const user = 1;\n';

export const IGNORED_OUTPUT = 'node_modules/\nbe-check.jsonl\n';

export const lateName = (n: number): string => `src/f${String(n).padStart(2, '0')}.ts`;

export function lateFiles(count: number): Record<string, string> {
  const files: Record<string, string> = {};
  for (let n = 1; n <= count; n += 1) files[lateName(n)] = LATE_SOURCE;
  return files;
}

export function git(dir: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
}

export function commitAll(dir: string): void {
  git(dir, 'init', '-q', '-b', 'main');
  appendFileSync(join(dir, '.git', 'config'), FIXTURE_GIT_CONFIG);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
}

export async function gitProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({
    'package.json': AGENT_PACKAGE,
    '.gitignore': IGNORED_OUTPUT,
    ...files,
  });
  commitAll(dir);
  return dir;
}

export const head = (dir: string): string => git(dir, 'rev-parse', 'HEAD').trim();

export const status = (dir: string): string => git(dir, 'status', '--porcelain');

export const staged = (dir: string): string => git(dir, 'diff', '--cached');

export const subjects = (dir: string): readonly string[] =>
  git(dir, 'log', '--reverse', '--format=%s').trim().split('\n');

export const committedFiles = (dir: string, commit = 'HEAD'): readonly string[] =>
  git(dir, 'show', '--name-only', '--format=', commit).trim().split('\n');

export const filesOfBatch = (batch: string): readonly string[] =>
  [...batch.matchAll(/^([^:\n]+\.ts):\d+: /gm)].map((match) => String(match[1]));

export async function fixBatch(request: PolishRequest): Promise<void> {
  const files = filesOfBatch(request.batch).map((file) => [file, FIXED_SOURCE] as const);
  return writeTree(request.repo, Object.fromEntries(files));
}

type ByteAssertion = (dir: string, expected: Readonly<Record<string, string>>) => Promise<void>;

function byteAssertion(label: (dir: string, file: string) => string): ByteAssertion {
  return async (dir, expected) => {
    for (const [file, text] of Object.entries(expected)) {
      expect(await readFileText(dir, file), label(dir, file)).toBe(text);
    }
  };
}

export const expectBytes: ByteAssertion = byteAssertion((dir, file) => join(dir, file));

export const expectRelativeBytes: ByteAssertion = byteAssertion((_dir, file) => file);

export function expectNoCheckout(dir: string, requests: readonly PolishRequest[] = []): void {
  const listed = git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm);
  expect(listed).toHaveLength(1);
  expect(requests.filter((request) => existsSync(request.repo))).toStrictEqual([]);
}

export async function listDir(dir: string, path: string): Promise<readonly string[]> {
  return (await readdir(join(dir, path))).toSorted();
}

export async function cleanupProjects(): Promise<void> {
  await Promise.all(
    created
      .splice(0)
      .map(async (dir) =>
        rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }),
      ),
  );
}

export async function linkWorkspace(dir: string, names: readonly string[]): Promise<void> {
  await mkdir(join(dir, 'node_modules', '@better-effect'), { recursive: true });
  for (const name of names) {
    await symlink(join(PACKAGES_DIR, name), join(dir, 'node_modules', '@better-effect', name));
  }
  if (!names.includes('kit')) {
    const link = join(dir, 'node_modules', '@better-effect', 'kit');
    await rm(link, { force: true });
    await symlink(join(PACKAGES_DIR, 'kit'), link);
  }
}

export const realPorts: Ports = { exec: nodeExec, fs: nodeFs, git: nodeGit };

const CLEAN_COMPILE: ExecResult = { code: 0, stdout: '', stderr: '' };

export function quietTsc(ports: Ports): Ports {
  return {
    ...ports,
    exec: {
      run: async (command, args, cwd, options) =>
        args.includes('--noEmit') && options?.timeout !== undefined
          ? CLEAN_COMPILE
          : ports.exec.run(command, args, cwd, options),
    },
  };
}

export const quietTscPorts: Ports = quietTsc(realPorts);

export const PIPELINE_TEST_TIMEOUT_MS = 120_000;

export const REAL_OXFMT_TEST_TIMEOUT_MS = 300_000;

const WORKSPACE_OXFMT_CLI = join(PACKAGES_DIR, '..', 'node_modules', 'oxfmt', 'bin', 'oxfmt');
const ESCAPED_QUOTE = `'\\''`;
const shellWord = (value: string): string => `'${value.replaceAll("'", ESCAPED_QUOTE)}'`;

export const OXFMT_WRAPPER = `#!/bin/sh\nexec ${shellWord(process.execPath)} ${shellWord(WORKSPACE_OXFMT_CLI)} "$@"\n`;

export function failingWritePorts(shouldFail: (path: string) => boolean): Ports {
  const fs: Fs = {
    ...nodeFs,
    writeText: async (path, content) =>
      shouldFail(path)
        ? Promise.reject(new FixtureError({ message: `disk full: ${path}` }))
        : nodeFs.writeText(path, content),
    createText: async (path, content) => {
      if (shouldFail(path)) {
        return Promise.reject(new FixtureError({ message: `disk full: ${path}` }));
      }
      return nodeFs.createText === undefined
        ? nodeFs.writeText(path, content)
        : nodeFs.createText(path, content);
    },
    rename: async (from, to) =>
      shouldFail(to)
        ? Promise.reject(new FixtureError({ message: `rename failed: ${to}` }))
        : nodeFs.rename(from, to),
  };
  return { ...realPorts, fs };
}

export async function projectInfo(
  dir: string,
  overrides: Partial<ProjectInfo> = {},
): Promise<ProjectInfo> {
  const read = await attempt(async (): Promise<unknown> =>
    JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')),
  );
  const manifest: Readonly<Record<string, unknown>> =
    read.kind === 'ok' && isRecord(read.value) ? read.value : {};
  return {
    cwd: dir,
    tsconfig: 'tsconfig.json',
    packageJSON: manifest,
    bundlerEntries: [],
    importStyle: 'packages',
    extension: '.ts',
    ...overrides,
  };
}

const isCompatInput = (value: unknown): value is Parameters<typeof eslintCompatPlugin>[0] =>
  isRecord(value) && isRecord(value['meta']) && isRecord(value['rules']);

const isPlugin = (value: unknown): value is ESLint.Plugin =>
  isRecord(value) && isRecord(value['rules']);

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

export async function loadRealPlugin(): Promise<ESLint.Plugin> {
  const url = pathToFileURL(join(PACKAGES_DIR, 'lint', 'src', 'rules', 'index.ts')).href;
  const loaded: unknown = await import(url);
  if (typeof loaded !== 'object' || loaded === null || !('rules' in loaded)) {
    return panic(new FixtureError({ message: 'lint rules index has no `rules` export' }));
  }
  const input: unknown = { meta: { name: 'be' }, rules: loaded.rules };
  if (!isCompatInput(input)) {
    return panic(new FixtureError({ message: 'lint `rules` export is not a rule record' }));
  }
  const compat: unknown = eslintCompatPlugin(input);
  return isPlugin(compat)
    ? compat
    : panic(new FixtureError({ message: 'the compat plugin has no rules' }));
}

export interface MappingFacts {
  readonly group: string;
  readonly outcome: string;
  readonly confidence: string;
}

export async function loadMappingTable(): Promise<ReadonlyMap<string, MappingFacts>> {
  const url = pathToFileURL(join(PACKAGES_DIR, 'lint', 'src', 'mapping.ts')).href;
  const loaded: unknown = await import(url);
  if (typeof loaded !== 'object' || loaded === null || !('MAPPING' in loaded)) {
    return panic(new FixtureError({ message: 'lint mapping module has no `MAPPING` export' }));
  }
  const rows: unknown = loaded.MAPPING;
  if (!isList(rows)) return panic(new FixtureError({ message: 'MAPPING is not an array' }));
  const table = new Map<string, MappingFacts>();
  for (const row of rows) {
    const entry = readMappingRow(row);
    if (entry !== undefined) table.set(entry.key, entry.facts);
  }
  return table;
}

function readMappingRow(row: unknown): { key: string; facts: MappingFacts } | undefined {
  if (!isRecord(row)) return undefined;
  const { key, group, outcome, confidence } = row;
  if (
    typeof key !== 'string' ||
    typeof group !== 'string' ||
    typeof outcome !== 'string' ||
    typeof confidence !== 'string'
  ) {
    return undefined;
  }
  return { key, facts: { group, outcome, confidence } };
}
