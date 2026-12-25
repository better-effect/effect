import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ENV_BASE, ENV_PR, ENV_QUEUE_REF } from '../pr-size.ts';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import { SOURCE_CONDITION } from './support/changed-lint.ts';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const COMMAND = path.join(ROOT, 'tools/scripts/changed-lint.ts');
const BASE_REF = 'refs/remotes/origin/main';
const PROCESS_TIMEOUT_MS = 240_000;
const TRAILER = 'Mechanical-sweep';
const DOT = '@typescript-eslint/dot-notation';
const ARRAY = '@typescript-eslint/array-type';
const NO_COMMENTS = '@better-effect/no-comments';
const UNKNOWN = '@better-effect/not-a-rule';
const MEMO = 'packages/cache/src/memo.ts';
const OTHER = 'packages/cache/src/other.ts';
const FRESH = 'packages/cache/src/fresh.ts';
const NO_AUTOFIX = 'changed-lint has no autofix for this rule';
const QUEUE_REF = `refs/heads/gh-readonly-queue/main/pr-7-${'a'.repeat(40)}`;
const FINDING = "export * from './other.ts';\n";
const CLEAN = 'export const answer = 42;\n';
const DOT_BASE = "// keep\nconst record = { key: 1 };\nexport const value = record['key'];\n";
const DOT_SWEPT = '// keep\nconst record = { key: 1 };\nexport const value = record.key;\n';
const DOT_EDITED = '// keep\nconst record = { key: 2 };\nexport const value = record.key;\n';
const BOTH_BASE = `${DOT_BASE}export const names: Array<string> = ['a'];\n`;
const BOTH_DOT = `${DOT_SWEPT}export const names: Array<string> = ['a'];\n`;
const BOTH_SWEPT = `${DOT_SWEPT}export const names: string[] = ['a'];\n`;
const GENERIC_BASE = "// keep\nexport const names: string[] = ['a'];\n";
const GENERIC_SWEPT = "// keep\nexport const names: Array<string> = ['a'];\n";
const WORDS = 'alpha-one beta-two gamma-three delta-four eps'.split(' ');
const REFLOW_BASE = `// keep\nexport const identifiers: string[] = [${WORDS.map((word) => `'${word}'`).join(', ')}];\n`;
const REFLOW_SWEPT = `// keep\nexport const identifiers: Array<string> = [\n${WORDS.map((word) => `  '${word}',\n`).join('')}];\n`;

const configOf = (arrayType: string): string => `import tseslint from 'typescript-eslint';
const parserOptions = { projectService: true, tsconfigRootDir: import.meta.dirname };
const rules = { '@typescript-eslint/array-type': ${arrayType}, '@typescript-eslint/dot-notation': 'error' };
export default [{ files: ['**/*.ts'], plugins: { '@typescript-eslint': tseslint.plugin }, languageOptions: { parser: tseslint.parser, parserOptions }, rules }];
`;

const CONFIG = configOf("'error'");
const GENERIC_CONFIG = configOf("['error', { default: 'generic' }]");

const TSCONFIG =
  '{"compilerOptions":{"target":"esnext","module":"nodenext","strict":true,"noEmit":true,"allowImportingTsExtensions":true,"types":[]},"include":["packages/**/*.ts"]}\n';

const temporary: string[] = [];

interface Fixture {
  readonly folder: string;
  readonly root: string;
  readonly environment: GitEnvironment;
}

type Run = SpawnSyncReturns<string>;

const QUEUE_NAMES: readonly string[] = Object.freeze([ENV_BASE, ENV_PR, ENV_QUEUE_REF]);

function repository(files: Readonly<Record<string, string>>, config = CONFIG): Fixture {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-lint-sweep-')));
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
    'repository/package.json': '{ "type": "module" }\n',
    'repository/tsconfig.json': TSCONFIG,
    'repository/packages/kernel/package.json': '{}\n',
    [`repository/${OTHER}`]: CLEAN,
  });
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  fixtureGit(root, ['init', '--quiet'], environment);
  commitAll(root, { ...files, 'eslint.config.ts': config }, environment);
  fixtureGit(root, ['update-ref', BASE_REF, 'HEAD'], environment);
  return { folder, root, environment };
}

function commitSweep(
  { root, environment }: Fixture,
  files: Readonly<Record<string, string>>,
  rules: readonly string[],
): void {
  writeTree(root, files);
  fixtureGit(root, ['add', '--all'], environment);
  const trailers = rules.map((rule) => `${TRAILER}: ${rule}`).join('\n');
  fixtureGit(
    root,
    ['commit', '--quiet', '--allow-empty', '--message', 'sweep', '--message', trailers],
    environment,
  );
}

function revision({ root, environment }: Fixture, ...args: readonly string[]): string {
  return fixtureGit(root, ['rev-parse', ...args], environment).trim();
}

function run(
  { root, environment }: Fixture,
  args: readonly string[] = [],
  extra: GitEnvironment = {},
): Run {
  return spawnSync(execPath, [SOURCE_CONDITION, COMMAND, ...args], {
    cwd: root,
    env: { ...environment, ...extra },
    encoding: 'utf8',
  });
}

function linesOf(stdout: string): readonly string[] {
  return stdout.split('\n').filter((line) => line !== '');
}

const skipLine = (rule: string, file: string): string =>
  `changed-lint: ${TRAILER} ${rule}: skipped ${file}`;

const differsLine = (file: string, rule: string): string =>
  `changed-lint: ${file} differs from the output of ${TRAILER} ${rule}; linted in full`;

function expectSkipped(result: Run, rule: string, file: string): void {
  const lines = linesOf(result.stdout);
  expect(lines, result.stderr).toContain(skipLine(rule, file));
  expect(result.stdout).not.toContain(NO_COMMENTS);
  expect(result.status, result.stderr).toBe(0);
}

function expectLintedInFull(result: Run, file: string): void {
  expect(result.stdout, result.stderr).toContain(`${file}:1:1 ${NO_COMMENTS} `);
  expect(result.stdout).not.toContain(': skipped ');
  expect(result.status, result.stderr).toBe(1);
}

function expectDiffers(result: Run): void {
  expect(linesOf(result.stdout)).toContain(differsLine(MEMO, DOT));
  expectLintedInFull(result, MEMO);
}

function expectBadTrailer(rule: string): void {
  const fixture = repository({ [MEMO]: DOT_BASE });
  commitSweep(fixture, { [MEMO]: DOT_SWEPT }, [rule]);
  const result = run(fixture);
  expect(`${result.stdout}${result.stderr}`).toContain(
    `changed-lint: ${TRAILER} ${rule} in ${revision(fixture, '--short=7', 'HEAD')}: ${NO_AUTOFIX}; change ${MEMO} in a hand-edit commit without the trailer`,
  );
  expect(result.status).toBe(1);
}

function queued(): { readonly fixture: Fixture; readonly queue: GitEnvironment } {
  const fixture = repository({ [MEMO]: DOT_BASE });
  const { folder, root, environment } = fixture;
  fixtureGit(root, ['checkout', '--quiet', '-b', 'pr'], environment);
  commitSweep(fixture, { [MEMO]: DOT_SWEPT }, [DOT]);
  fixtureGit(folder, ['init', '--bare', '--quiet', 'origin.git'], environment);
  fixtureGit(root, ['remote', 'add', 'origin', path.join(folder, 'origin.git')], environment);
  fixtureGit(root, ['push', '--quiet', 'origin', 'HEAD:refs/pull/7/head'], environment);
  fixtureGit(root, ['checkout', '--quiet', 'main'], environment);
  commitAll(root, { [OTHER]: FINDING }, environment);
  const queue = { [ENV_QUEUE_REF]: QUEUE_REF, [ENV_BASE]: revision(fixture, 'HEAD') };
  commitAll(root, { [MEMO]: DOT_SWEPT }, environment);
  return { fixture, queue };
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[changed-lint] mechanical sweep commits', () => {
  it(
    '[MS-01] a file changed only by the formatted fix of the trailer rule is skipped and named',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      commitSweep(fixture, { [MEMO]: DOT_SWEPT }, [DOT]);
      expectSkipped(run(fixture), DOT, MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-02] a hand edit inside a trailer commit makes the file linted in full with a notice',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      commitSweep(fixture, { [MEMO]: `${DOT_SWEPT}export const extra = 1;\n` }, [DOT]);
      expectDiffers(run(fixture));
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-03] a later commit without the trailer that edits the swept file makes it linted in full',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      commitSweep(fixture, { [MEMO]: DOT_SWEPT }, [DOT]);
      commitAll(fixture.root, { [MEMO]: DOT_EDITED }, fixture.environment);
      expectDiffers(run(fixture));
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-04] a swept file is skipped while the hand-edited file is linted and counted',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      commitSweep(fixture, { [MEMO]: DOT_SWEPT }, [DOT]);
      commitAll(fixture.root, { [OTHER]: FINDING }, fixture.environment);
      const result = run(fixture);
      const lines = linesOf(result.stdout);
      expect(lines).toContain(skipLine(DOT, MEMO));
      expect(lines.at(-1)).toMatch(/^changed-lint: 1 files, [1-9]\d* findings$/);
      expect(lines.filter((line) => line.startsWith(`${OTHER}:`))).not.toHaveLength(0);
      expect(result.stdout).not.toContain(`${MEMO}:`);
      expect(result.status, result.stderr).toBe(1);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-05] two trailer commits with different rules on one file run in order and name both',
    () => {
      const fixture = repository({ [MEMO]: BOTH_BASE });
      commitSweep(fixture, { [MEMO]: BOTH_DOT }, [DOT]);
      commitSweep(fixture, { [MEMO]: BOTH_SWEPT }, [ARRAY]);
      const result = run(fixture);
      expect(result.stdout, result.stderr).toMatch(
        new RegExp(`^changed-lint: ${TRAILER} ${DOT}.*${ARRAY}.*: skipped ${MEMO}$`, 'm'),
      );
      expect(result.stdout).not.toContain(NO_COMMENTS);
      expect(result.status, result.stderr).toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-06] the re-run uses the rule options of the head config',
    () => {
      const fixture = repository({ [MEMO]: GENERIC_BASE }, GENERIC_CONFIG);
      commitSweep(fixture, { [MEMO]: GENERIC_SWEPT }, [ARRAY]);
      expectSkipped(run(fixture), ARRAY, MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-07] a fix whose result the formatter reflows is skipped when committed formatted',
    () => {
      const fixture = repository({ [MEMO]: REFLOW_BASE }, GENERIC_CONFIG);
      commitSweep(fixture, { [MEMO]: REFLOW_SWEPT }, [ARRAY]);
      expectSkipped(run(fixture), ARRAY, MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-08] [regression] a file that is new in the PR is linted in full even under a trailer',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      commitSweep(fixture, { [FRESH]: '// keep\nexport const fresh = 1;\n' }, [DOT]);
      expectLintedInFull(run(fixture), FRESH);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-09] [regression] the fix output committed without a trailer is linted in full',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      commitAll(fixture.root, { [MEMO]: DOT_SWEPT }, fixture.environment);
      expectLintedInFull(run(fixture), MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-10] a trailer naming an unknown rule fails with the commit, the rule and the way forward',
    () => {
      expectBadTrailer(UNKNOWN);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-11] [regression] a trailer naming a rule that has no autofix fails the same way',
    () => {
      expectBadTrailer('@better-effect/no-raw-throw');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-12] [regression] a later hand-edit commit takes over every file of a bad trailer commit',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      commitSweep(fixture, { [MEMO]: DOT_SWEPT }, [UNKNOWN]);
      commitAll(fixture.root, { [MEMO]: DOT_EDITED }, fixture.environment);
      const result = run(fixture);
      expect(`${result.stdout}${result.stderr}`).not.toContain(NO_AUTOFIX);
      expectLintedInFull(result, MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-13] in the merge queue only this entry is considered and trailers come from the PR head',
    () => {
      const { fixture, queue } = queued();
      const result = run(fixture, [], queue);
      expect(linesOf(result.stdout), result.stderr).toContain(skipLine(DOT, MEMO));
      expect(result.stdout).not.toContain(`${OTHER}:`);
      expect(result.stdout).not.toContain(NO_COMMENTS);
      expect(result.status, result.stderr).toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-14] [regression] queue variables with a base that is no commit act as outside the queue',
    () => {
      const fixture = repository({ [MEMO]: CLEAN });
      commitAll(fixture.root, { [MEMO]: FINDING }, fixture.environment);
      const result = run(fixture, [], { [ENV_QUEUE_REF]: QUEUE_REF, [ENV_BASE]: 'f'.repeat(40) });
      expect(result.stdout, result.stderr).toMatch(
        new RegExp(`^${MEMO}:1:1 @better-effect/no-wildcard-module-syntax `, 'm'),
      );
      expect(result.status, result.stderr).toBe(1);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-15] in the merge queue a PR head that cannot be fetched stops the run before any lint',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      const base = revision(fixture, 'HEAD');
      commitSweep(fixture, { [MEMO]: DOT_SWEPT }, [DOT]);
      const result = run(fixture, [], { [ENV_QUEUE_REF]: QUEUE_REF, [ENV_BASE]: base });
      expect(result.stderr).toContain('nothing was linted');
      expect(result.status).toBe(2);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-16] --sweep writes the formatted fix, reports the count and the trailer, and the commit passes',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      const result = run(fixture, ['--sweep', DOT, MEMO, OTHER]);
      expect(linesOf(result.stdout), result.stderr).toContain(
        `changed-lint: ${TRAILER} ${DOT}: rewrote 1 of 2 files; commit them with the trailer "${TRAILER}: ${DOT}"`,
      );
      expect(result.status, result.stderr).toBe(0);
      expect(readFileSync(path.join(fixture.root, MEMO), 'utf8')).toBe(DOT_SWEPT);
      expect(readFileSync(path.join(fixture.root, OTHER), 'utf8')).toBe(CLEAN);
      commitSweep(fixture, {}, [DOT]);
      expectSkipped(run(fixture), DOT, MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-17] [regression] --sweep with an unknown rule or a rule without autofix names the rule and writes nothing',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      for (const rule of [UNKNOWN, '@better-effect/no-raw-throw']) {
        const result = run(fixture, ['--sweep', rule, MEMO]);
        expect(result.stderr).toContain(rule);
        expect(result.status).toBe(2);
        expect(readFileSync(path.join(fixture.root, MEMO), 'utf8')).toBe(DOT_BASE);
      }
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[MS-18] --sweep without a file prints the usage line with both flags and exits 2',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      for (const args of [['--sweep'], ['--sweep', DOT]]) {
        const result = run(fixture, args);
        expect(result.stderr).toMatch(/usage.*--base.*--sweep|usage.*--sweep.*--base/);
        expect(result.status).toBe(2);
      }
    },
    PROCESS_TIMEOUT_MS,
  );
});
