import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import { SOURCE_CONDITION } from './support/changed-lint.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const COMMAND = path.join(ROOT, 'tools/scripts/changed-lint.ts');
const COMPILER = path.join(ROOT, 'node_modules/typescript/lib/tsc.js');
const PROCESS_TIMEOUT_MS = 240_000;
const BASE_REF = 'refs/remotes/origin/main';
const PLACEHOLDER_PATH = 'packages/core/src/placeholder.ts';
const IMPORT_LINE = "import { notImplemented } from '@better-effect/kernel';";

const PLACEHOLDER = [
  IMPORT_LINE,
  '',
  'export function title(): string {',
  '  return notImplemented();',
  '}',
  '',
  'export const load: (id: string) => Promise<string> = notImplemented;',
  '',
  'export const keep: <Value>(value: Value) => Promise<Value> = notImplemented;',
  '',
].join('\n');

const EXACT_TYPE = [
  IMPORT_LINE,
  '',
  'type Same<A, B> =',
  '  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;',
  '',
  'export const exact: Same<typeof notImplemented, () => never> = true;',
  '',
].join('\n');

const TSCONFIG = JSON.stringify({
  extends: path.join(ROOT, 'tsconfig.base.json'),
  compilerOptions: {
    noEmit: true,
    composite: false,
    declaration: false,
    emitDeclarationOnly: false,
    isolatedDeclarations: false,
    paths: { '@better-effect/kernel': [path.join(ROOT, 'packages/kernel/src/index.ts')] },
  },
  files: [],
  include: ['packages/**/*.ts'],
});

const LINT_CONFIG = `import tseslint from 'typescript-eslint';

export default [
  {
    files: ['**/*.ts'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: { 'no-debugger': 'warn' },
  },
];
`;

const temporary: string[] = [];

function folderWith(files: Readonly<Record<string, string>>): string {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'placeholder-')));
  temporary.push(folder);
  writeTree(folder, {
    'repository/.gitignore': 'node_modules\n',
    'repository/package.json': '{ "type": "module" }\n',
    'repository/tsconfig.json': TSCONFIG,
    ...files,
  });
  return folder;
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('tools/not-implemented placeholder', () => {
  it(
    '[NI-02] a strict consumer types both placeholder forms',
    () => {
      const folder = folderWith({
        [`repository/${PLACEHOLDER_PATH}`]: PLACEHOLDER,
        'repository/packages/core/src/exact.ts': EXACT_TYPE,
      });
      const project = path.join(folder, 'repository');
      const compiled = spawnSync(execPath, [COMPILER, '-p', project, '--pretty', 'false'], {
        encoding: 'utf8',
      });
      expect({ status: compiled.status, stdout: compiled.stdout }, compiled.stderr).toStrictEqual({
        status: 0,
        stdout: '',
      });
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[NI-03] [regression] changed-lint accepts both placeholder forms outside the kernel',
    () => {
      const folder = folderWith({ 'home/.keep': '' });
      const root = path.join(folder, 'repository');
      const environment = isolatedGitEnvironment(path.join(folder, 'home'));
      symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
      fixtureGit(root, ['init', '--quiet'], environment);
      const base = { 'packages/kernel/package.json': '{}\n', 'eslint.config.ts': LINT_CONFIG };
      commitAll(root, base, environment);
      fixtureGit(root, ['update-ref', BASE_REF, 'HEAD'], environment);
      commitAll(root, { [PLACEHOLDER_PATH]: PLACEHOLDER }, environment);
      const linted = spawnSync(execPath, [SOURCE_CONDITION, COMMAND], {
        cwd: root,
        env: environment,
        encoding: 'utf8',
      });
      expect({ status: linted.status, stdout: linted.stdout }, linted.stderr).toStrictEqual({
        status: 0,
        stdout: 'changed-lint: 1 files, 0 findings\n',
      });
    },
    PROCESS_TIMEOUT_MS,
  );
});
