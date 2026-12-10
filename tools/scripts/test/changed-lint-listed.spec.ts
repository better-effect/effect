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
} from './support/isolated-git.ts';
import { SOURCE_CONDITION } from './support/changed-lint.ts';
import type { GitEnvironment } from './support/isolated-git.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const COMMAND = path.join(ROOT, 'tools/scripts/changed-lint.ts');
const BASE_REF = 'refs/remotes/origin/main';
const PROCESS_TIMEOUT_MS = 240_000;
const LIST = 'tools/scripts/changed-lint-listed.json';
const LISTED = 'packages/cache/src/listed.ts';
const MEMO = 'packages/cache/src/memo.ts';
const ABSENT = 'packages/cache/src/absent.ts';
const FINDING = "export * from './other.ts';\n";
const CLEAN = 'export const answer = 42;\n';
const ASSERTED = "export function parsed(): number {\n  return JSON.parse('1') as number;\n}\n";
const ASSERTION_RULE = '@typescript-eslint/consistent-type-assertions';
const DIRECTIVE = ['eslint', 'disable'].join('-');
const KERNEL: Readonly<Record<string, string>> = { 'packages/kernel/package.json': '{}\n' };
const NO_CHANGE_LINE = 'changed-lint: 0 files';
const LISTED_ONE_CLEAN = 'changed-lint: listed 1 files, 0 findings';
const LISTED_ONE_FOUND = 'changed-lint: listed 1 files, 1 findings';
const REFUSAL = /^changed-lint: .+; nothing was linted$/m;
const EXIT_FINDINGS = 1;
const EXIT_SETUP = 2;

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
});

const temporary: string[] = [];

interface Fixture {
  readonly root: string;
  readonly environment: GitEnvironment;
}

interface Run {
  readonly status: number | null;
  readonly lines: readonly string[];
  readonly stdout: string;
  readonly stderr: string;
}

function repository(files: Readonly<Record<string, string>> = {}): Fixture {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-lint-listed-')));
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
  commitAll(root, { ...KERNEL, 'eslint.config.ts': CONFIG, ...files }, environment);
  fixtureGit(root, ['update-ref', BASE_REF, 'HEAD'], environment);
  return { root, environment };
}

function listing(paths: unknown): Readonly<Record<string, string>> {
  return { [LIST]: `${JSON.stringify(paths)}\n` };
}

function run({ root, environment }: Fixture): Run {
  const result = spawnSync(execPath, [SOURCE_CONDITION, COMMAND], {
    cwd: root,
    env: environment,
    encoding: 'utf8',
  });
  return {
    status: result.status,
    lines: result.stdout.split('\n').filter((line) => line !== ''),
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function explain(result: Run): string {
  return `${result.stdout}\n${result.stderr}`;
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[changed-lint] the listed files are linted on every run', () => {
  it(
    '[DFL-02] [regression] a root with no list file prints exactly today’s line',
    () => {
      const fixture = repository({ [LISTED]: FINDING });
      const quiet = run(fixture);
      expect(quiet.lines, explain(quiet)).toStrictEqual([NO_CHANGE_LINE]);
      expect(quiet.status, quiet.stderr).toBe(0);

      commitAll(fixture.root, { [MEMO]: CLEAN }, fixture.environment);
      const changed = run(fixture);
      expect(changed.lines, explain(changed)).toStrictEqual(['changed-lint: 1 files, 0 findings']);
      expect(changed.status, changed.stderr).toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[DFL-03] a clean listed file outside the diff adds the listed line and passes',
    () => {
      const result = run(repository({ ...listing([LISTED]), [LISTED]: CLEAN }));

      expect(result.lines, explain(result)).toStrictEqual([NO_CHANGE_LINE, LISTED_ONE_CLEAN]);
      expect(result.status, result.stderr).toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[DFL-03] a clean listed file and a clean change print the usual line before the listed line',
    () => {
      const fixture = repository({ ...listing([LISTED]), [LISTED]: CLEAN });
      commitAll(fixture.root, { [MEMO]: CLEAN }, fixture.environment);
      const result = run(fixture);

      expect(result.lines, explain(result)).toStrictEqual([
        'changed-lint: 1 files, 0 findings',
        LISTED_ONE_CLEAN,
      ]);
      expect(result.status, result.stderr).toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[DFL-04] a finding in a listed file that is not in the diff fails the run and names the file',
    () => {
      const result = run(repository({ ...listing([LISTED]), [LISTED]: FINDING }));

      expect(
        result.lines.filter((line) =>
          line.startsWith(`${LISTED}:1:1 local/no-export-all Use named`),
        ),
        explain(result),
      ).toHaveLength(1);
      expect(result.lines.at(-1), explain(result)).toBe(LISTED_ONE_FOUND);
      expect(result.status, result.stderr).toBe(EXIT_FINDINGS);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[DFL-05] an inline directive in a listed file fails the run and names the file',
    () => {
      const text = `export const note = '${DIRECTIVE}-next-line no-debugger';\n`;
      const result = run(repository({ ...listing([LISTED]), [LISTED]: text }));

      expect(result.lines, explain(result)).toContain(`${LISTED} inline disable`);
      expect(result.status, result.stderr).toBe(EXIT_FINDINGS);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[DFL-06] a listed path that does not exist fails the run and names the path',
    () => {
      const result = run(repository({ ...listing([ABSENT, LISTED]), [LISTED]: CLEAN }));

      expect(result.lines, explain(result)).toContain(`${ABSENT} listed file is missing`);
      expect(result.lines.filter((line) => line.startsWith(LISTED))).toStrictEqual([]);
      expect(result.status, result.stderr).toBe(EXIT_FINDINGS);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[DFL-07] a type assertion in a listed file is not reported, and the same text in a changed file is',
    () => {
      const fixture = repository({ ...listing([LISTED]), [LISTED]: ASSERTED });
      const listed = run(fixture);
      expect(listed.lines, explain(listed)).toStrictEqual([NO_CHANGE_LINE, LISTED_ONE_CLEAN]);
      expect(listed.status, listed.stderr).toBe(0);

      commitAll(fixture.root, { [MEMO]: ASSERTED }, fixture.environment);
      const changed = run(fixture);
      const assertions = changed.lines.filter((line) => line.includes(` ${ASSERTION_RULE} `));
      expect(assertions, explain(changed)).toHaveLength(1);
      expect(assertions.every((line) => line.startsWith(`${MEMO}:`))).toBe(true);
      expect(changed.lines.filter((line) => line.startsWith(LISTED))).toStrictEqual([]);
      expect(changed.status, changed.stderr).toBe(EXIT_FINDINGS);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[DFL-08] a list that is not JSON, not an array or not made of strings refuses the run',
    () => {
      const broken: readonly Readonly<Record<string, string>>[] = [
        { [LIST]: '[ "packages/cache/src/listed.ts"\n' },
        listing({ files: [LISTED] }),
        listing([LISTED, 7]),
      ];
      for (const files of broken) {
        const result = run(repository({ ...files, [LISTED]: CLEAN }));

        expect(result.stderr, explain(result)).toMatch(REFUSAL);
        expect(result.stdout).not.toMatch(/findings|0 files/);
        expect(result.status, result.stderr).toBe(EXIT_SETUP);
      }
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[DFL-09] [regression] a file that is listed and changed has its finding printed once',
    () => {
      const fixture = repository({ ...listing([LISTED]), [LISTED]: CLEAN });
      commitAll(fixture.root, { [LISTED]: FINDING }, fixture.environment);
      const result = run(fixture);

      expect(
        result.lines.filter((line) => line.startsWith(`${LISTED}:1:1 local/no-export-all`)),
        explain(result),
      ).toHaveLength(1);
      expect(result.status, result.stderr).toBe(EXIT_FINDINGS);
    },
    PROCESS_TIMEOUT_MS,
  );
});
