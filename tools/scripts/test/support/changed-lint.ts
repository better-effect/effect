import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { expect } from '@rstest/core';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';
import type { Linter } from 'eslint';
import { repoLint } from '@better-effect/tools-lint-config';
import type { RuleEntry } from '../../../../packages/lint/src/presets.ts';
import { LINT_CONFIG } from '../../../config/lint/index.ts';
import type { ChangedBlock } from '../../changed-lint-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');

const COMMAND = path.join(ROOT, 'tools/scripts/changed-lint.ts');

export const SOURCE_CONDITION = '--conditions=@better-effect/source';

export const BASE_REF = 'refs/remotes/origin/main';

export const NO_CONFIG = '';

export const PROCESS_TIMEOUT_MS = 240_000;

export const CLI_TIMEOUT_MS = 120_000;

const CONFIG_FILE = 'eslint.config.ts';

export const MEMO = 'packages/cache/src/memo.ts';

export const FINDING = "export * from './other.ts';\n";

export const CLEAN = 'export const answer = 42;\n';

export const FLOATING = "import { op } from '@better-effect/core';\n\nop('load')(async () => 1);\n";

export const PASS_LINE = /^changed-lint:/m;

const SUMMARY = /^changed-lint: (\d+) files, (\d+) findings$/;

const FINDING_LINE = /^[^\s:]+:\S+ \S+ .+$/;

export const BORROWED =
  'export function drop(flag: boolean): void {\n  if (flag) {}\n  void Promise.resolve(1);\n}\n';

export const ASSERTED = "export const parsed = JSON.parse('1') as number;\n";

export const ASSERTION_TEXT = [
  "export function parsed(): number {\n  return JSON.parse('1') as number;\n}",
  'export function fixed(): readonly [1, 2] {\n  return [1, 2] as const;\n}',
  'export function shaped(): { size: number } {\n  return { size: 1 } satisfies { size: number };\n}',
  "export function loose(): number {\n  return <number>JSON.parse('1');\n}",
  '',
].join('\n');

export const DOUBLE_ASSERTED =
  "export function twice(): string {\n  return JSON.parse('1') as unknown as string;\n}\n";

export const DID_NOT_LOAD =
  /^changed-lint: .*eslint\.config\.ts did not load; nothing was linted$/m;

export const NO_MERGE_BASE =
  /^changed-lint: no merge base of origin\/main and HEAD \(run: git fetch origin\) [\s\S]*; nothing was linted$/m;

export const NOT_ENFORCED =
  'changed-lint: not enforced until packages/kernel is on the base (DL-224)';

export const KERNEL: Readonly<Record<string, string>> = {
  'packages/kernel/package.json':
    '{"exports":{".":"./src/index.ts","./internal":"./src/internal/index.ts"}}\n',
};

const SYNC_MANIFEST: Readonly<Record<string, string>> = {
  'packages/sync/package.json': '{"exports":{".":"./src/index.ts"}}\n',
};

export const NO_KERNEL: Readonly<Record<string, string>> = {};

export const KERNEL_ENTRY = 'packages/kernel/src/index.ts';

export const ANSWER = 'packages/kernel/src/internal/answer.ts';

export const OTHER = 'packages/kernel/src/internal/other.ts';

export const ENTRY_TEXT = "export { answer } from './internal/answer.ts';\n";

export const DOC_BLOCK =
  '/** Gives the fixed answer. @internal @see https://better-effect.dev/api/kernel/answer */\n';

export const NOT_PUBLIC =
  /^packages\/kernel\/src\/internal\/other\.ts:1:1 @better-effect\/no-comments /;

export const FOREIGN_DOC = /^packages\/cache\/src\/memo\.ts:1:1 @better-effect\/no-comments /;

export const DEAD_LINK =
  /^packages\/kernel\/src\/internal\/answer\.ts:1:1 @better-effect\/see-link-resolves /;

export const CONFIG_MARKER = 'config boom';

export const THROWING_CONFIG = `throw new Error('${CONFIG_MARKER}');\n`;

export const STARTUP_WARNING = '--import=data:text/javascript,process.emitWarning(%22startup%22)';

export const WARNING_LINE = /Warning: startup/;

export const CONFIG = `import tseslint from 'typescript-eslint';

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
  { files: ['**/test/**'], rules: { '@better-effect/no-floating-op': 'off' } },
];
`;

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: 'esnext',
    module: 'nodenext',
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    types: [],
  },
  include: ['apps/**/*.ts', 'packages/**/*.ts', 'tools/**/*.ts'],
  exclude: ['packages/outside'],
});

export interface Fixture {
  readonly folder: string;
  readonly root: string;
  readonly environment: GitEnvironment;
}

export interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export function linesOf(stdout: string): readonly string[] {
  return stdout.split('\n').filter((line) => line !== '');
}

export function expectFindings(result: Run, files: number): readonly string[] {
  const lines = linesOf(result.stdout);
  const findings = lines.slice(0, -1);
  const summary = SUMMARY.exec(lines.at(-1) ?? '');
  expect(summary?.slice(1), `${result.stdout}\n${result.stderr}`).toStrictEqual([
    String(files),
    String(findings.length),
  ]);
  expect(findings.filter((line) => !FINDING_LINE.test(line))).toStrictEqual([]);
  expect(result.status, result.stderr).toBe(1);
  return findings;
}

export function expectLine(findings: readonly string[], pattern: RegExp): void {
  const matching = findings.filter((line) => pattern.test(line));
  expect(matching, findings.join('\n')).toHaveLength(1);
}

export function pathsOf(findings: readonly string[]): readonly string[] {
  return [...new Set(findings.map((line) => line.slice(0, line.indexOf(':'))))].toSorted();
}

export function expectPass(result: Run, line: string): void {
  expect(linesOf(result.stdout), result.stderr).toStrictEqual([line]);
  expect(result.status, result.stderr).toBe(0);
}

export function expectNotEnforced(result: Run): void {
  expectPass(result, NOT_ENFORCED);
  expect(result.stderr).not.toMatch(DID_NOT_LOAD);
  expect(result.stderr).not.toContain(CONFIG_MARKER);
}

export function expectRefusal(result: Run, message: RegExp): void {
  expect(`${result.stdout}${result.stderr}`).toMatch(message);
  expect(result.stdout).not.toMatch(/^changed-lint: \d+ files/m);
  expect(result.status, result.stderr).toBe(2);
}

export function spawnChangedLint(
  { root, environment }: Pick<Fixture, 'environment' | 'root'>,
  args: readonly string[] = [],
  timeoutMs: number = CLI_TIMEOUT_MS,
): SpawnSyncReturns<string> {
  const result = spawnSync(execPath, [SOURCE_CONDITION, COMMAND, ...args], {
    cwd: root,
    env: environment,
    encoding: 'utf8',
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
  });
  const command = ['changed-lint.ts', ...args].join(' ');
  const failure = result.error === undefined ? '' : result.error.message;
  expect(failure, `${command} (deadline ${String(timeoutMs)} ms)\n${failure}`).toBe('');
  return result;
}

function changedEntry(entry: RuleEntry): Linter.RuleEntry {
  if (typeof entry !== 'object') return entry;
  const [level, ...ruleOptions] = entry;
  return [level, ...ruleOptions];
}

export function rootBlocksFor(ids: readonly string[]): readonly ChangedBlock[] {
  const { gateBlocks } = repoLint(ROOT, LINT_CONFIG);
  return gateBlocks('eslint', 'root', []).map((block) => ({
    ...block,
    rules: Object.fromEntries(
      Object.entries(block.rules)
        .filter(([id]) => ids.includes(id))
        .map(([id, entry]) => [id, changedEntry(entry)]),
    ),
  }));
}

interface FixtureSet {
  readonly repository: (
    files?: Readonly<Record<string, string>>,
    config?: string,
    kernel?: Readonly<Record<string, string>>,
  ) => Fixture;
  readonly changed: (files: Readonly<Record<string, string>>, config?: string) => Fixture;
  readonly run: (fixture: Fixture, ...args: readonly string[]) => Run;
  readonly cleanup: () => void;
}

export function createFixtures(): FixtureSet {
  const temporary: string[] = [];

  function repository(
    files: Readonly<Record<string, string>> = {},
    config = CONFIG,
    kernel = KERNEL,
  ): Fixture {
    const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-lint-')));
    temporary.push(folder);
    const root = path.join(folder, 'repository');
    const environment = isolatedGitEnvironment(path.join(folder, 'home'));
    writeTree(folder, {
      'home/.keep': '',
      'repository/.gitignore': 'node_modules\n',
      'repository/package.json': '{ "type": "module" }\n',
      'repository/tsconfig.json': TSCONFIG,
      'repository/packages/cache/src/other.ts': CLEAN,
    });
    symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
    fixtureGit(root, ['init', '--quiet'], environment);
    const base = { ...SYNC_MANIFEST, ...kernel, ...files };
    commitAll(root, config === NO_CONFIG ? base : { ...base, [CONFIG_FILE]: config }, environment);
    fixtureGit(root, ['update-ref', BASE_REF, 'HEAD'], environment);
    return { folder, root, environment };
  }

  function changed(files: Readonly<Record<string, string>>, config = CONFIG): Fixture {
    const fixture = repository({}, config);
    commitAll(fixture.root, files, fixture.environment);
    return fixture;
  }

  function run(fixture: Fixture, ...args: readonly string[]): Run {
    const result = spawnChangedLint(fixture, args);
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  function cleanup(): void {
    for (const folder of temporary.splice(0)) rmSync(folder, { recursive: true, force: true });
  }

  return { repository, changed, run, cleanup };
}
