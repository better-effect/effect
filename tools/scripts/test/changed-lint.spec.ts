import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  callerRepository,
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  repositoryState,
  writeTree,
} from './support/isolated-git.ts';
import type { GitEnvironment } from './support/isolated-git.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const COMMAND = path.join(ROOT, 'tools/scripts/changed-lint.ts');
const BASE_REF = 'refs/remotes/origin/main';
const NO_CONFIG = '';
const PROCESS_TIMEOUT_MS = 240_000;
const CONFIG_FILE = 'eslint.config.ts';
const MEMO = 'packages/cache/src/memo.ts';
const FINDING = "export * from './other.ts';\n";
const CLEAN = 'export const answer = 42;\n';
const FLOATING = "import { op } from '@better-effect/core';\n\nop('load')(async () => 1);\n";
const PASS_LINE = /^changed-lint:/m;
const SUMMARY = /^changed-lint: (\d+) files, (\d+) findings$/;
const FINDING_LINE = /^[^\s:]+:\S+ \S+ .+$/;
const BORROWED =
  'export function drop(flag: boolean): void {\n  if (flag) {}\n  void Promise.resolve(1);\n}\n';
const ASSERTED = "export const parsed = JSON.parse('1') as number;\n";
const ASSERTION_TEXT = [
  "export const parsed = JSON.parse('1') as number;",
  'export const fixed = [1, 2] as const;',
  'export const shaped = { size: 1 } satisfies { size: number };',
  "export const loose = <number>JSON.parse('1');",
  '',
].join('\n');
const DOUBLE_ASSERTED = "export const twice = JSON.parse('1') as unknown as string;\n";
const ASSERTION_RULE = '@typescript-eslint/consistent-type-assertions';
const HINT = /type guard/;
const DID_NOT_LOAD = /^changed-lint: .*eslint\.config\.ts did not load; nothing was linted$/m;
const NO_MERGE_BASE =
  /^changed-lint: no merge base of origin\/main and HEAD \(run: git fetch origin\) [\s\S]*; nothing was linted$/m;
const NOT_ENFORCED = 'changed-lint: not enforced until packages/kernel is on the base (DL-224)';
const KERNEL: Readonly<Record<string, string>> = { 'packages/kernel/package.json': '{}\n' };
const NO_KERNEL: Readonly<Record<string, string>> = {};
const KERNEL_ENTRY = 'packages/kernel/src/index.ts';
const ANSWER = 'packages/kernel/src/internal/answer.ts';
const OTHER = 'packages/kernel/src/internal/other.ts';
const ENTRY_TEXT = "export { answer } from './internal/answer.ts';\n";
const DOC_BLOCK =
  '/** Gives the fixed answer. @internal @see https://github.com/better-effect/effect/issues/1054 */\n';
const NOT_PUBLIC = /^packages\/kernel\/src\/internal\/other\.ts:1:1 @better-effect\/no-comments /;
const FOREIGN_DOC = /^packages\/cache\/src\/memo\.ts:1:1 @better-effect\/no-comments /;
const PROMISED = 'export function load(): Promise<number> {\n  return Promise.resolve(1);\n}\n';
const BRACKET_READ = [
  'export function read(record: { readonly known: number }, key: string): number {',
  "  return record['known'] + (Object.hasOwn(record, key) ? 1 : 0);",
  '}',
  '',
].join('\n');
const AWAITED =
  'export async function load(): Promise<number> {\n  const value = await Promise.resolve(1);\n  return value;\n}\n\nexport function size(): number {\n  return 1;\n}\n';
const PROMISE_ASYNC = ' @typescript-eslint/promise-function-async ';
const SYNC_CONTRACT = 'packages/kernel/src/fake-clock.ts';
const CHECKED_NEIGHBOUR = 'packages/kernel/src/other-clock.ts';
const THROWING_CONFIG = "throw new Error('config boom');\n";

const CONFIG = `import tseslint from 'typescript-eslint';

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
  include: ['packages/**/*.ts', 'tools/**/*.ts'],
  exclude: ['packages/outside'],
});

const temporary: string[] = [];

interface Fixture {
  readonly folder: string;
  readonly root: string;
  readonly environment: GitEnvironment;
}

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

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
  const base = { ...kernel, ...files };
  commitAll(root, config === NO_CONFIG ? base : { ...base, [CONFIG_FILE]: config }, environment);
  fixtureGit(root, ['update-ref', BASE_REF, 'HEAD'], environment);
  return { folder, root, environment };
}

function changed(files: Readonly<Record<string, string>>, config = CONFIG): Fixture {
  const fixture = repository({}, config);
  commitAll(fixture.root, files, fixture.environment);
  return fixture;
}

function run({ root, environment }: Fixture, ...args: readonly string[]): Run {
  const result = spawnSync(execPath, [COMMAND, ...args], {
    cwd: root,
    env: environment,
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function linesOf(stdout: string): readonly string[] {
  return stdout.split('\n').filter((line) => line !== '');
}

function expectFindings(result: Run, files: number): readonly string[] {
  const lines = linesOf(result.stdout);
  const findings = lines.slice(0, -1);
  const summary = SUMMARY.exec(lines.at(-1) ?? '');
  expect(summary?.slice(1), `${result.stdout}\n${result.stderr}`).toEqual([
    String(files),
    String(findings.length),
  ]);
  expect(findings.filter((line) => !FINDING_LINE.test(line))).toEqual([]);
  expect(result.status, result.stderr).toBe(1);
  return findings;
}

function expectLine(findings: readonly string[], pattern: RegExp): void {
  const matching = findings.filter((line) => pattern.test(line));
  expect(matching, findings.join('\n')).toHaveLength(1);
}

function pathsOf(findings: readonly string[]): readonly string[] {
  return [...new Set(findings.map((line) => line.slice(0, line.indexOf(':'))))].toSorted();
}

function expectPass(result: Run, line: string): void {
  expect(linesOf(result.stdout), result.stderr).toEqual([line]);
  expect(result.status, result.stderr).toBe(0);
}

function expectNotEnforced(result: Run): void {
  expectPass(result, NOT_ENFORCED);
  expect(result.stderr).toBe('');
}

function expectRefusal(result: Run, message: RegExp): void {
  expect(`${result.stdout}${result.stderr}`).toMatch(message);
  expect(result.stdout).not.toMatch(/^changed-lint: \d+ files/m);
  expect(result.status, result.stderr).toBe(2);
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[changed-lint] the full rule set on the changed files', () => {
  it(
    '[CL-1] a finding in a changed source file fails the run with its place and rule, warnings too',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: `${FINDING}debugger;\n` })), 1);
      expectLine(findings, /^packages\/cache\/src\/memo\.ts:1:1 local\/no-export-all Use named/);
      expectLine(findings, /^packages\/cache\/src\/memo\.ts:2:1 no-debugger /);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-2] a clean change passes while unchanged files hold findings',
    () => {
      const fixture = repository({ 'packages/cache/src/old.ts': FINDING });
      commitAll(fixture.root, { [MEMO]: CLEAN }, fixture.environment);
      expectPass(run(fixture), 'changed-lint: 1 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-3] no change and a docs-only change lint nothing',
    () => {
      const fixture = repository({ 'packages/cache/src/old.ts': FINDING });
      expectPass(run(fixture), 'changed-lint: 0 files');
      commitAll(fixture.root, { 'docs/note.md': 'note\n' }, fixture.environment);
      expectPass(run(fixture), 'changed-lint: 0 files');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-4] a changed spec and a changed tool script are both reported',
    () => {
      const fixture = changed({
        'packages/cache/test/memo.spec.ts': FINDING.replace('./other.ts', '../src/other.ts'),
        'tools/scripts/report.ts': FINDING.replace(
          './other.ts',
          '../../packages/cache/src/other.ts',
        ),
      });
      expect(pathsOf(expectFindings(run(fixture), 2))).toEqual([
        'packages/cache/test/memo.spec.ts',
        'tools/scripts/report.ts',
      ]);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-5] a deleted file is not linted and a renamed file is linted at its new path',
    () => {
      const fixture = repository({
        'packages/cache/src/gone.ts': FINDING,
        'packages/cache/src/before.ts': `${FINDING}export const kept = 1;\n`,
      });
      const source = path.join(fixture.root, 'packages/cache/src');
      rmSync(path.join(source, 'gone.ts'));
      renameSync(path.join(source, 'before.ts'), path.join(source, 'after.ts'));
      commitAll(fixture.root, {}, fixture.environment);
      expect(pathsOf(expectFindings(run(fixture), 1))).toEqual(['packages/cache/src/after.ts']);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-6] [regression] a missing base ref is a setup problem and never a pass, with or without the kernel',
    () => {
      const kernelless = repository({}, CONFIG, NO_KERNEL);
      commitAll(kernelless.root, { [MEMO]: CLEAN }, kernelless.environment);
      for (const fixture of [changed({ [MEMO]: CLEAN }), kernelless]) {
        fixtureGit(fixture.root, ['update-ref', '-d', BASE_REF], fixture.environment);
        expectRefusal(run(fixture), NO_MERGE_BASE);
      }
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-7] a finding is reported in a spec although the base config switches the rule off',
    () => {
      const findings = expectFindings(
        run(changed({ 'packages/cache/test/load.spec.ts': FLOATING })),
        1,
      );
      expectLine(
        findings,
        /^packages\/cache\/test\/load\.spec\.ts:3:\d+ @better-effect\/no-floating-op /,
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-8] a changed file that belongs to no TypeScript project fails the run and is named',
    () => {
      const findings = expectFindings(run(changed({ 'packages/outside/src/lost.ts': CLEAN })), 1);
      expectLine(findings, /^packages\/outside\/src\/lost\.ts:\S+ parse /);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-9] a missing root config and a default export that is no array are setup problems',
    () => {
      const missing = repository({}, NO_CONFIG);
      commitAll(missing.root, { [MEMO]: CLEAN }, missing.environment);
      const wrong = changed({ [MEMO]: CLEAN }, 'export default { rules: {} };\n');
      for (const fixture of [missing, wrong]) {
        expectRefusal(run(fixture), /^changed-lint: .+; nothing was linted$/m);
      }
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-10] an unknown argument and a base option without a value print the usage and lint nothing',
    () => {
      const fixture = changed({ [MEMO]: FINDING });
      for (const args of [['--all'], ['--base'], ['--base', 'origin/main', 'extra']]) {
        const result = run(fixture, ...args);
        expect(`${result.stdout}${result.stderr}`).toMatch(/usage.*--base/i);
        expect(result.stdout).not.toMatch(/findings|0 files/);
        expect(result.status, result.stderr).toBe(2);
      }
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-11] another base ref given on the command line is the one compared with',
    () => {
      const fixture = changed({ [MEMO]: FINDING });
      fixtureGit(fixture.root, ['update-ref', 'refs/heads/reviewed', 'HEAD'], fixture.environment);
      expectPass(run(fixture, '--base', 'reviewed'), 'changed-lint: 0 files');
      expect(pathsOf(expectFindings(run(fixture), 1))).toEqual([MEMO]);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-12] inherited git variables of another repository do not redirect the run or change it',
    () => {
      const fixture = changed({ [MEMO]: FINDING });
      const caller = path.join(fixture.folder, 'caller');
      const inherited = callerRepository(caller, fixture.environment);
      const before = repositoryState(caller, fixture.environment);
      const result = run({ ...fixture, environment: inherited });
      expect(pathsOf(expectFindings(result, 1))).toEqual([MEMO]);
      expect(repositoryState(caller, fixture.environment)).toEqual(before);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-13] a root config that does not finish loading is named and never ends as a pass',
    () => {
      const load = (statement: string): Run => run(changed({ [MEMO]: CLEAN }, `${statement};\n`));
      const thrown = ["throw new Error('config boom')", "throw 'config boom'"].map(load);
      const bare = load('throw undefined');
      const silent = load('process.exit(0)');
      const loud = load('process.exit(3)');
      for (const result of [...thrown, bare, silent, loud]) {
        expect(result.stderr).toMatch(DID_NOT_LOAD);
        expect(result.stdout).not.toMatch(PASS_LINE);
      }
      for (const result of [...thrown, bare]) {
        expect(result.status).toEqual(expect.any(Number));
        expect(result.status).not.toBe(0);
      }
      for (const result of thrown) expect(result.stderr).toContain('config boom');
      expect([silent.status, loud.status]).toEqual([2, 3]);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-15] [regression] over a base without the kernel the gate is not enforced and loads no config, with a finding or no change',
    () => {
      const created = repository({}, THROWING_CONFIG, NO_KERNEL);
      const fixture: Fixture = {
        ...created,
        environment: { ...created.environment, FORCE_COLOR: undefined, NO_COLOR: undefined },
      };
      expectNotEnforced(run(fixture));
      commitAll(fixture.root, { [MEMO]: FINDING }, fixture.environment);
      expectNotEnforced(run(fixture));
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-16] a change that adds the kernel is not enforced and a missing base is still refused',
    () => {
      const fixture = repository({}, CONFIG, NO_KERNEL);
      commitAll(fixture.root, { ...KERNEL, [MEMO]: FINDING }, fixture.environment);
      expectPass(run(fixture), NOT_ENFORCED);
      fixtureGit(fixture.root, ['update-ref', '-d', BASE_REF], fixture.environment);
      expectRefusal(run(fixture), NO_MERGE_BASE);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-14] both borrowed rule lists run on a changed file with their options',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: BORROWED })), 1);
      expectLine(findings, /^packages\/cache\/src\/memo\.ts:2:\d+ no-empty /);
      expectLine(
        findings,
        /^packages\/cache\/src\/memo\.ts:3:\d+ @typescript-eslint\/no-floating-promises /,
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-17] a doc block on a declaration the kernel entry re-exports passes without a directive',
    () => {
      const fixture = changed({
        [KERNEL_ENTRY]: ENTRY_TEXT,
        [ANSWER]: `${DOC_BLOCK}export const answer = 42;\n`,
      });
      expectPass(run(fixture), 'changed-lint: 2 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-18] [regression] a doc block on a kernel declaration the entry does not export is reported',
    () => {
      const fixture = repository({
        [KERNEL_ENTRY]: ENTRY_TEXT,
        [ANSWER]: `${DOC_BLOCK}export const answer = 42;\n`,
      });
      commitAll(
        fixture.root,
        { [OTHER]: `${DOC_BLOCK}export const answer = 1;\n` },
        fixture.environment,
      );
      expectLine(expectFindings(run(fixture), 1), NOT_PUBLIC);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-19] [regression] a doc block in another package is reported although the kernel entry exports',
    () => {
      const fixture = repository({
        [KERNEL_ENTRY]: ENTRY_TEXT,
        [ANSWER]: `${DOC_BLOCK}export const answer = 42;\n`,
      });
      commitAll(
        fixture.root,
        { [MEMO]: `${DOC_BLOCK}export const memo = 1;\n` },
        fixture.environment,
      );
      expectLine(expectFindings(run(fixture), 1), FOREIGN_DOC);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-20] a type assertion in a changed file is reported with a hint, while as const and satisfies pass',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: ASSERTION_TEXT })), 1);
      const assertion = (line: number): RegExp =>
        new RegExp(
          `^packages/cache/src/memo\\.ts:${String(line)}:\\d+ @typescript-eslint/consistent-type-assertions Do not use any type assertions\\. .*${HINT.source}`,
        );
      expectLine(findings, assertion(1));
      expectLine(findings, assertion(4));
      expect(findings.filter((line) => line.includes(` ${ASSERTION_RULE} `))).toHaveLength(2);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-21] a double assertion gives two findings on its line',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: DOUBLE_ASSERTED })), 1);
      const onLine = findings.filter(
        (line) =>
          line.startsWith('packages/cache/src/memo.ts:1:') && line.includes(` ${ASSERTION_RULE} `),
      );
      expect(onLine, findings.join('\n')).toHaveLength(2);
      for (const line of onLine) expect(line).toMatch(HINT);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-1786] a changed function that returns a promise without async is reported with its place',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: PROMISED })), 1);
      expectLine(
        findings,
        /^packages\/cache\/src\/memo\.ts:1:\d+ @typescript-eslint\/promise-function-async Functions that return promises must be async\./,
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-1800] a bracket read of a declared property in a changed file is reported with its place',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: BRACKET_READ })), 1);
      expectLine(
        findings,
        /^packages\/cache\/src\/memo\.ts:2:\d+ @typescript-eslint\/dot-notation /,
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-22] [regression] an unchanged file with an assertion passes while a clean change is linted',
    () => {
      const fixture = repository({ 'packages/cache/src/old.ts': ASSERTED });
      commitAll(fixture.root, { [MEMO]: CLEAN }, fixture.environment);
      expectPass(run(fixture), 'changed-lint: 1 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-1786-clean] [regression] an async function and a function without a promise pass this rule',
    () => {
      const result = run(changed({ [MEMO]: AWAITED }));
      expect(linesOf(result.stdout).filter((line) => line.includes(PROMISE_ASYNC))).toEqual([]);
      expect(result.stdout).toMatch(PASS_LINE);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-1786-sync] the fake clock file keeps its synchronous contract while its neighbour is checked',
    () => {
      const result = run(changed({ [SYNC_CONTRACT]: PROMISED, [CHECKED_NEIGHBOUR]: PROMISED }));
      const reported = linesOf(result.stdout).filter((line) => line.includes(PROMISE_ASYNC));
      expect(pathsOf(reported)).toEqual([CHECKED_NEIGHBOUR]);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-1786-unchanged] [regression] an unchanged file with a finding does not fail a clean change',
    () => {
      const fixture = repository({ 'packages/cache/src/old.ts': PROMISED });
      commitAll(fixture.root, { [MEMO]: CLEAN }, fixture.environment);
      expectPass(run(fixture), 'changed-lint: 1 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );
});
