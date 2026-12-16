import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { ENV_BASE, ENV_PR, ENV_QUEUE_REF } from '../../pr-size.ts';
import { BASE_REF, SOURCE_CONDITION } from './changed-lint.ts';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';

export const ROOT = path.resolve(import.meta.dirname, '../../../..');
export const COMMAND = path.join(ROOT, 'tools/scripts/changed-lint.ts');
export const TRAILER = 'Mechanical-sweep';
export const SUFFIX = ' (oxlint --fix-suggestions)';
export const SORT = 'unicorn/no-array-sort';
export const REVERSE = 'unicorn/no-array-reverse';
export const DOT = '@typescript-eslint/dot-notation';
export const SORT_ENTRY = `${SORT}${SUFFIX}`;
export const REVERSE_ENTRY = `${REVERSE}${SUFFIX}`;
export const OXLINTRC = JSON.stringify({
  plugins: ['unicorn'],
  categories: {},
  rules: {
    [SORT]: ['error', { allowExpressionStatement: false }],
    [REVERSE]: 'error',
  },
});

const QUEUE_NAMES: readonly string[] = Object.freeze([ENV_BASE, ENV_PR, ENV_QUEUE_REF]);

const ESLINT_CONFIG = `import tseslint from 'typescript-eslint';
const parserOptions = { projectService: true, tsconfigRootDir: import.meta.dirname };
export default [{ files: ['**/*.ts'], plugins: { '@typescript-eslint': tseslint.plugin }, languageOptions: { parser: tseslint.parser, parserOptions }, rules: { '${DOT}': 'error' } }];
`;

const TSCONFIG =
  '{"compilerOptions":{"target":"esnext","module":"nodenext","strict":true,"noEmit":true,"allowImportingTsExtensions":true,"types":[]},"include":["packages/**/*.ts"]}\n';

export interface Fixture {
  readonly folder: string;
  readonly root: string;
  readonly environment: GitEnvironment;
}

export type Run = SpawnSyncReturns<string>;

const temporary: string[] = [];

export function cleanFixtures(): void {
  for (const folder of temporary.splice(0)) rmSync(folder, { recursive: true, force: true });
}

export function repository(files: Readonly<Record<string, string>>, oxlintrc = OXLINTRC): Fixture {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-lint-oxlint-')));
  temporary.push(folder);
  const root = path.join(folder, 'repository');
  const environment = Object.fromEntries(
    Object.entries(isolatedGitEnvironment(path.join(folder, 'home'))).filter(
      ([name]) => !QUEUE_NAMES.includes(name),
    ),
  );
  writeTree(folder, {
    'home/.keep': '',
    'repository/.gitignore': 'node_modules\n',
    'repository/.oxfmtrc.json': readFileSync(path.join(ROOT, '.oxfmtrc.json'), 'utf8'),
    'repository/.oxlintrc.json': oxlintrc,
    'repository/package.json': '{ "type": "module" }\n',
    'repository/tsconfig.json': TSCONFIG,
    'repository/packages/kernel/package.json': '{}\n',
  });
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  fixtureGit(root, ['init', '--quiet'], environment);
  commitAll(root, { ...files, 'eslint.config.ts': ESLINT_CONFIG }, environment);
  fixtureGit(root, ['update-ref', BASE_REF, 'HEAD'], environment);
  return { folder, root, environment };
}

export function commitSweep(
  { root, environment }: Fixture,
  files: Readonly<Record<string, string>>,
  entries: readonly string[],
): void {
  writeTree(root, files);
  fixtureGit(root, ['add', '--all'], environment);
  const trailers = entries.map((entry) => `${TRAILER}: ${entry}`).join('\n');
  fixtureGit(
    root,
    ['commit', '--quiet', '--allow-empty', '--message', 'sweep', '--message', trailers],
    environment,
  );
}

export function writeFixtureFile(
  { root, environment }: Fixture,
  files: Readonly<Record<string, string>>,
): void {
  commitAll(root, files, environment);
}

export function revision({ root, environment }: Fixture, ...args: readonly string[]): string {
  return fixtureGit(root, ['rev-parse', ...args], environment).trim();
}

export function run({ root, environment }: Fixture, args: readonly string[] = []): Run {
  return spawnSync(execPath, [SOURCE_CONDITION, COMMAND, ...args], {
    cwd: root,
    env: environment,
    encoding: 'utf8',
  });
}

export function linesOf(stdout: string): readonly string[] {
  return stdout.split('\n').filter((line) => line !== '');
}

export function textOf({ root }: Fixture, file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

export const skipLine = (entries: readonly string[], file: string): string =>
  `changed-lint: ${TRAILER} ${entries.join(', ')}: skipped ${file}`;

export const differsLine = (file: string, entries: readonly string[]): string =>
  `changed-lint: ${file} differs from the output of ${TRAILER} ${entries.join(', ')}; linted in full`;
