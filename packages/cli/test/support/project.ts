import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ESLint } from 'eslint';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { nodeClock, nodeExec, nodeFs, nodeGit } from '../../src/node-ports.ts';
import type { Fs, Ports } from '../../src/ports.ts';
import type { ProjectInfo } from '../../src/types.ts';
import { isRecord } from './json-read.ts';

/** Root of the workspace packages (`packages/`). */
export const PACKAGES_DIR: string = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
);

/** Strict tsconfig that every fixture project uses. */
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

/** Writes `files` (path to text) into a fresh temp project that has a strict tsconfig. */
export async function makeProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'be-cli-'));
  created.push(dir);
  await writeFile(join(dir, 'tsconfig.json'), FIXTURE_TSCONFIG);
  await writeTree(dir, files);
  return dir;
}

/** Writes (or overwrites) files below `dir`, creating directories. */
export async function writeTree(
  dir: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
}

/** Reads one file of a project as text. */
export function readFileText(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), 'utf8');
}

/** Names in one directory of a project, sorted. */
export async function listDir(dir: string, path: string): Promise<readonly string[]> {
  return (await readdir(join(dir, path))).sort();
}

/** Removes every project made by `makeProject`. */
export async function cleanupProjects(): Promise<void> {
  // T-1285: under load a late pipeline write can race the removal (ENOTEMPTY), so retry.
  await Promise.all(
    created
      .splice(0)
      .map((dir) => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })),
  );
}

/** Makes `@better-effect/<name>` resolvable from the project (symlinks to the workspace packages). */
export async function linkWorkspace(dir: string, names: readonly string[]): Promise<void> {
  await mkdir(join(dir, 'node_modules', '@better-effect'), { recursive: true });
  for (const name of names) {
    await symlink(join(PACKAGES_DIR, name), join(dir, 'node_modules', '@better-effect', name));
  }
}

/** Real ports (processes, files, git, clock). */
export const realPorts: Ports = { exec: nodeExec, fs: nodeFs, git: nodeGit, clock: nodeClock };

/**
 * Time budget for a case that runs the real migration pipeline (codemod runs, the repair loop and
 * `tsc` over a linked temp project). The first such case of a file pays for the whole run, and on a
 * loaded GitHub runner that has taken more than the 30 s default (#713).
 */
export const PIPELINE_TEST_TIMEOUT_MS = 120_000;

export const REAL_OXFMT_TEST_TIMEOUT_MS = 300_000;

const WORKSPACE_OXFMT_CLI = join(PACKAGES_DIR, '..', 'node_modules', 'oxfmt', 'bin', 'oxfmt');
const ESCAPED_QUOTE = `'\\''`;
const shellWord = (value: string): string => `'${value.replaceAll("'", ESCAPED_QUOTE)}'`;

export const OXFMT_WRAPPER = `#!/bin/sh\nexec ${shellWord(process.execPath)} ${shellWord(WORKSPACE_OXFMT_CLI)} "$@"\n`;

/** Ports whose `fs` wraps the real one but fails every write or rename whose path matches `shouldFail`. */
export function failingWritePorts(shouldFail: (path: string) => boolean): Ports {
  const fs: Fs = {
    ...nodeFs,
    writeText: (path, content) =>
      shouldFail(path)
        ? Promise.reject(new Error(`disk full: ${path}`))
        : nodeFs.writeText(path, content),
    createText: (path, content) =>
      shouldFail(path)
        ? Promise.reject(new Error(`disk full: ${path}`))
        : (nodeFs.createText ?? nodeFs.writeText)(path, content),
    rename: (from, to) =>
      shouldFail(to) ? Promise.reject(new Error(`rename failed: ${to}`)) : nodeFs.rename(from, to),
  };
  return { ...realPorts, fs };
}

/** Project info for a fixture directory; `packageJson` is parsed from the project's package.json when it has one. */
export async function projectInfo(
  dir: string,
  overrides: Partial<ProjectInfo> = {},
): Promise<ProjectInfo> {
  let packageJson: Readonly<Record<string, unknown>> = {};
  try {
    const parsed: unknown = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
    packageJson = isRecord(parsed) ? parsed : {};
  } catch {
    packageJson = {};
  }
  return {
    cwd: dir,
    tsconfig: 'tsconfig.json',
    packageJson,
    bundlerEntries: [],
    importStyle: 'packages',
    extension: '.ts',
    ...overrides,
  };
}

/** The real migrate rules of `@better-effect/lint`, wrapped as an ESLint plugin (loaded from the workspace sources). */
export async function loadRealPlugin(): Promise<ESLint.Plugin> {
  const url = pathToFileURL(join(PACKAGES_DIR, 'lint', 'src', 'rules', 'index.ts')).href;
  const loaded: unknown = await import(/* webpackIgnore: true */ url);
  if (typeof loaded !== 'object' || loaded === null || !('rules' in loaded)) {
    throw new Error('lint rules index has no `rules` export');
  }
  const rules: unknown = loaded.rules;
  assert(isRuleMap(rules), 'lint rules index `rules` is not a map of rule objects');
  const compat: unknown = eslintCompatPlugin({ meta: { name: 'be' }, rules });
  assert(isEslintPlugin(compat), 'the compat plugin holds no rule objects');
  return compat;
}

type CompatRules = Parameters<typeof eslintCompatPlugin>[0]['rules'];

function isRuleMap(value: unknown): value is CompatRules {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (rule) =>
        isRecord(rule) &&
        (typeof rule['create'] === 'function' || typeof rule['createOnce'] === 'function'),
    )
  );
}

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return (
    isRecord(value) &&
    isRecord(value['rules']) &&
    Object.values(value['rules']).every(
      (rule) => isRecord(rule) && typeof rule['create'] === 'function',
    )
  );
}

/** Group, outcome and confidence of one row of the lint mapping table. */
export interface MappingFacts {
  readonly group: string;
  readonly outcome: string;
  readonly confidence: string;
}

/** The real lint mapping table by key, read from its source module (not the package entry). */
export async function loadMappingTable(): Promise<ReadonlyMap<string, MappingFacts>> {
  const url = pathToFileURL(join(PACKAGES_DIR, 'lint', 'src', 'mapping.ts')).href;
  const loaded: unknown = await import(/* webpackIgnore: true */ url);
  if (typeof loaded !== 'object' || loaded === null || !('MAPPING' in loaded)) {
    throw new Error('lint mapping module has no `MAPPING` export');
  }
  const rows: unknown = loaded.MAPPING;
  if (!Array.isArray(rows)) throw new Error('MAPPING is not an array');
  const table = new Map<string, MappingFacts>();
  for (const row of rows) {
    const entry = readMappingRow(row);
    if (entry !== undefined) table.set(entry.key, entry.facts);
  }
  return table;
}

/** One mapping row as `[key, facts]`, or undefined when the row is not a fully string-typed record. */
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
