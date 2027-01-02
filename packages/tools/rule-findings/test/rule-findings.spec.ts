import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import { op, run as runOp, settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { cancellation } from '@better-effect/kernel/internal';
import { RuleFindingsError, run, SOURCES, USAGE } from '../src/index.ts';
import type { HostCommand, HostOutput, Outcome, ProjectFile, Sources } from '../src/index.ts';

const ROOT = '/work/repo';
const MODULES = path.resolve(import.meta.dirname, '../../../../node_modules');
const COUNT_LINE: Readonly<RegExp> = Object.freeze(/^\d+ \S+$/);
const POLL_MS = 20;
const POLLS = 500;

const FLOATING = '@typescript-eslint/no-floating-promises';
const ASYNC_LOAD = 'export async function load(): Promise<number> {\n  return 1;\n}\n';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempFolder(): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'rule-findings-')));
  roots.push(root);
  return root;
}

function write(root: string, file: string, text: string): void {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
}

function project(folder: string, lint: unknown): ProjectFile {
  return { path: `${folder}/project.json`, text: JSON.stringify({ targets: { lint } }) };
}

const LINT_BOTH = Object.freeze({
  options: { commands: ['oxlint {projectRoot}', 'eslint {projectRoot}'] },
});

const ONE_PROJECT: readonly ProjectFile[] = Object.freeze([project('packages/a', LINT_BOTH)]);

const OXLINT_BASE = JSON.stringify({
  plugins: ['eslint', 'unicorn'],
  jsPlugins: ['./a.plugin.ts'],
  ignorePatterns: ['**/dist/**'],
  options: { reportUnusedDisableDirectives: 'error', respectEslintDisableDirectives: false },
  overrides: [{ files: ['**/*.ts'], rules: { 'eslint/no-var': 'error' } }],
  rules: { 'eslint/no-eval': 'error' },
});

function answerOf(stdout: string, status = 0): HostOutput {
  return { status, stdout, stderr: '' };
}

function oxlintAnswer(files: readonly string[], rules = 1, status = 0): HostOutput {
  const diagnostics = files.map((filename) => ({
    message: 'finding',
    code: 'eslint(rule)',
    severity: 'warning',
    filename,
    labels: [],
  }));
  return answerOf(JSON.stringify({ diagnostics, number_of_rules: rules }), status);
}

function eslintAnswer(
  findings: Readonly<Record<string, readonly string[]>>,
  status = 0,
): HostOutput {
  const results = Object.entries(findings).map(([file, ids]) => ({
    filePath: `${ROOT}/${file}`,
    messages: ids.map((ruleId) => ({ ruleId, severity: 1, message: 'finding' })),
  }));
  return answerOf(JSON.stringify(results), status);
}

function emptyAnswer(command: HostCommand): HostOutput {
  return command.host === 'oxlint' ? oxlintAnswer([]) : eslintAnswer({});
}

interface Fake {
  readonly sources: Sources;
  readonly commands: HostCommand[];
}

function fakeSources(
  answer: (command: HostCommand) => HostOutput,
  projects: readonly ProjectFile[] = ONE_PROJECT,
): Fake {
  const commands: HostCommand[] = [];
  const sources: Sources = {
    readText: () =>
      op<{ errors: RuleFindingsError }>('read-text')(async () => Promise.resolve(OXLINT_BASE)),
    projectFiles: () =>
      op<{ errors: RuleFindingsError }>('project-files')(async () => Promise.resolve(projects)),
    runHost: (command) => {
      commands.push(command);
      return op<{ errors: RuleFindingsError }>('run-host')(async () =>
        Promise.resolve(answer(command)),
      );
    },
  };
  return { sources, commands };
}

function argsOf(root: string, rules: readonly string[], eslintConfig: string): readonly string[] {
  return [
    '--root',
    root,
    '--oxlint-config',
    path.join(root, '.oxlintrc.json'),
    '--eslint-config',
    path.join(root, eslintConfig),
    ...rules,
  ];
}

async function ran(args: readonly string[], sources: Sources): Promise<Outcome> {
  const result = await runOp(run(args, sources));
  expect(result.kind).toBe('ok');
  return result.kind === 'ok' ? result.value : { code: -1, lines: [] };
}

async function measured(rules: readonly string[], sources: Sources): Promise<Outcome> {
  return ran(argsOf(ROOT, rules, 'eslint.config.mjs'), sources);
}

function hasNumber(text: string, value: number): boolean {
  return new RegExp(`(^|\\D)${String(value)}(\\D|$)`).test(text);
}

interface Section {
  readonly total: boolean;
  readonly files: readonly string[];
}

function sectionOf(
  outcome: Outcome,
  id: string,
  total: number,
  ids: readonly string[] = [id],
): Section {
  const at = outcome.lines.findIndex((line) => line.includes(id));
  if (at === -1) return { total: false, files: [] };
  const rest = outcome.lines.slice(at + 1);
  const next = rest.findIndex((line) => ids.some((other) => line.includes(other)));
  const head = outcome.lines.at(at) ?? '';
  return {
    total: hasNumber(head.replaceAll(id, ''), total),
    files: next === -1 ? rest : rest.slice(0, next),
  };
}

function reasons(outcome: Outcome): string {
  return outcome.lines.filter((line) => line !== USAGE).join('\n');
}

function countLines(outcome: Outcome): readonly string[] {
  return outcome.lines.filter((line) => COUNT_LINE.test(line));
}

function expectFailure(outcome: Outcome, ...named: readonly string[]): void {
  expect(outcome.code).toBe(2);
  for (const text of named) expect(reasons(outcome)).toContain(text);
  expect(countLines(outcome)).toStrictEqual([]);
}

function parsed(text: string): Readonly<Record<string, unknown>> {
  const value: unknown = JSON.parse(text);
  return isRecord(value) ? value : {};
}

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : {};
}

function oxlintRules(command: HostCommand): Readonly<Record<string, unknown>> {
  return recordOf(parsed(command.configText)['rules']);
}

const ESLINT_BASE = `export default [
  { ignores: ['vendor/**'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  { files: ['**/*.ts'], rules: { 'no-var': 'error' } },
  { ignores: ['generated/**'], rules: { 'no-eval': 'error' } },
];
`;

async function eslintEntries(rules: readonly string[]): Promise<readonly unknown[]> {
  const root = tempFolder();
  write(root, 'eslint.base.mjs', ESLINT_BASE);
  const entries: unknown[] = [];
  const fake = fakeSources((command) => {
    writeFileSync(command.configFile, command.configText);
    const url = JSON.stringify(pathToFileURL(command.configFile).href);
    const script = `import config from ${url}; process.stdout.write(JSON.stringify(config.flat(10)));`;
    const text = execFileSync(process.execPath, ['--input-type=module', '--eval', script], {
      encoding: 'utf8',
    });
    const value: unknown = JSON.parse(text);
    const list: readonly unknown[] = Array.isArray(value) ? value : [];
    entries.push(...list);
    return eslintAnswer({});
  });
  const outcome = await ran(argsOf(root, rules, 'eslint.base.mjs'), fake.sources);
  expect(outcome.code).toBe(0);
  return entries;
}

function measuredEntries(entries: readonly unknown[]): readonly unknown[] {
  return entries
    .map(recordOf)
    .filter((entry) => Object.keys(recordOf(entry['rules'])).length > 0)
    .map((entry) => ({ files: entry['files'], rules: entry['rules'] }));
}

const SAMPLE_OXLINT = Object.freeze({
  plugins: ['eslint'],
  categories: { correctness: 'off' },
  options: { reportUnusedDisableDirectives: 'error' },
  rules: { 'eslint/no-var': 'error' },
});

const SAMPLE_ESLINT = `import tseslint from 'typescript-eslint';
export default [
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: { 'no-var': 'error' },
  },
];
`;

function sample(files: Readonly<Record<string, string>>): string {
  const root = tempFolder();
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root, stdio: 'pipe' });
  symlinkSync(MODULES, path.join(root, 'node_modules'), 'dir');
  write(root, '.gitignore', 'node_modules\n');
  write(root, 'app/project.json', project('app', LINT_BOTH).text);
  write(root, '.oxlintrc.json', JSON.stringify(SAMPLE_OXLINT));
  write(root, 'eslint.config.mjs', SAMPLE_ESLINT);
  const compilerOptions = { strict: true, noEmit: true, lib: ['es2022', 'dom'], types: [] };
  write(root, 'tsconfig.json', JSON.stringify({ compilerOptions, include: ['app/**/*.ts'] }));
  for (const [file, text] of Object.entries(files)) write(root, file, text);
  return root;
}

async function onSample(
  root: string,
  rules: readonly string[],
  sources = SOURCES,
): Promise<Outcome> {
  return ran(argsOf(root, rules, 'eslint.config.mjs'), sources);
}

function temporaryConfigs(root: string): readonly string[] {
  return readdirSync(root).filter((name) => name.startsWith('.rule-findings-'));
}

function hostFolder(start: string): string {
  const root = tempFolder();
  const manifest = { name: 'eslint', version: '0.0.0', bin: { eslint: './start.js' } };
  write(root, 'node_modules/eslint/package.json', JSON.stringify(manifest));
  write(root, 'node_modules/eslint/start.js', start);
  write(root, 'app/a.ts', 'export const a = 1;\n');
  return root;
}

function eslintCommand(root: string): HostCommand {
  return {
    host: 'eslint',
    root,
    configFile: path.join(root, '.rule-findings-probe.eslint.config.mjs'),
    configText: 'export default [];\n',
    paths: ['app'],
  };
}

function alive(pid: number): boolean {
  return settleSync(() => process.kill(pid, 0)).kind === 'ok';
}

async function until(done: () => boolean): Promise<boolean> {
  const waited = await runOp(
    op('until')(async (ctx) => {
      for (let attempt = 0; attempt < POLLS; attempt += 1) {
        if (done()) return true;
        await ctx.sleep(POLL_MS);
      }
      return false;
    }),
  );
  return waited.kind === 'ok' && waited.value;
}

describe('rule-findings output and paths', () => {
  it('[RLF-01] a rule prints its total line and one line for each file, highest count first, then by path', async () => {
    const files = ['b', 'z', 'a', 'z', 'z'].map((name) => `packages/a/src/${name}.ts`);
    const fake = fakeSources(() => oxlintAnswer(files, 1, 1));
    const outcome = await measured(['--oxlint', 'eslint/no-var'], fake.sources);
    expect(outcome.code).toBe(0);
    expect(sectionOf(outcome, 'eslint/no-var', 5)).toStrictEqual({
      total: true,
      files: ['3 packages/a/src/z.ts', '1 packages/a/src/a.ts', '1 packages/a/src/b.ts'],
    });
    expect(outcome.lines).toHaveLength(4);
  });

  it('[RLF-02] a rule with no findings prints a total of 0 and exits 0', async () => {
    const fake = fakeSources(emptyAnswer);
    const outcome = await measured(['--oxlint', 'eslint/no-var'], fake.sources);
    expect(outcome.code).toBe(0);
    expect(sectionOf(outcome, 'eslint/no-var', 0)).toStrictEqual({ total: true, files: [] });
    expect(outcome.lines).toHaveLength(1);
  });

  it('[RLF-03] the paths come from the lint commands of each project file, with the project root filled in', async () => {
    const commands = [
      'oxlint {projectRoot}/src',
      { command: 'oxlint {projectRoot}/test' },
      'oxlint {projectRoot}/src',
      'eslint {projectRoot}',
    ];
    const projects = [
      project('packages/a', LINT_BOTH),
      project('packages/b', { options: { commands } }),
      project('packages/c', { options: { command: 'oxlint {projectRoot}' } }),
      { path: 'packages/d/project.json', text: JSON.stringify({ targets: {} }) },
    ];
    const onePerPath = (command: HostCommand): HostOutput =>
      command.host === 'oxlint'
        ? oxlintAnswer([])
        : eslintAnswer(
            Object.fromEntries(command.paths.map((folder) => [`${folder}/x.ts`, ['no-eval']])),
          );
    const fake = fakeSources(onePerPath, projects);
    const rules = ['--oxlint', 'eslint/no-var', '--eslint', 'no-eval'];
    const outcome = await measured(rules, fake.sources);
    expect(outcome.code).toBe(0);
    expect(sectionOf(outcome, 'no-eval', 2, ['eslint/no-var', 'no-eval'])).toStrictEqual({
      total: true,
      files: ['1 packages/a/x.ts', '1 packages/b/x.ts'],
    });
    const pathsOf = (host: string): readonly (readonly string[])[] =>
      fake.commands.filter((command) => command.host === host).map((command) => command.paths);
    expect(pathsOf('oxlint')).toStrictEqual([
      ['packages/a', 'packages/b/src', 'packages/b/test', 'packages/c'],
    ]);
    expect(pathsOf('eslint')).toStrictEqual([['packages/a'], ['packages/b']]);
  });

  it('[RLF-04] flags and the number after a flag are no paths, and a command of another host is left out', async () => {
    const commands = [
      'oxlint --max-warnings 0 --quiet {projectRoot}',
      'eslint {projectRoot}/only-eslint',
      'node tools/check.ts {projectRoot}/other',
    ];
    const fake = fakeSources(emptyAnswer, [project('packages/a', { options: { commands } })]);
    await measured(['--oxlint', 'eslint/no-var'], fake.sources);
    expect(fake.commands.map((command) => command.paths)).toStrictEqual([['packages/a']]);
  });
});

describe('rule-findings temporary configs', () => {
  it('[RLF-05] options reach the rule as given, and a rule without options runs with its defaults', async () => {
    const fake = fakeSources(emptyAnswer);
    await measured(
      ['--oxlint', 'eslint/max-lines=[{"max":400}]', '--oxlint', 'eslint/no-eval'],
      fake.sources,
    );
    const settings = fake.commands.flatMap((command) =>
      Object.entries(oxlintRules(command)).map(([id, value]) => [id, [value].flat()]),
    );
    expect(settings).toStrictEqual([
      ['eslint/max-lines', ['warn', { max: 400 }]],
      ['eslint/no-eval', ['warn']],
    ]);
    const entries = await eslintEntries([
      '--eslint',
      'no-eval=[{"allowIndirect":true}]',
      '--eslint',
      'no-with',
    ]);
    expect(measuredEntries(entries)).toStrictEqual([
      {
        files: ['**/*.ts'],
        rules: { 'no-eval': ['warn', { allowIndirect: true }], 'no-with': ['warn'] },
      },
    ]);
  });

  it('[RLF-06] the oxlint config keeps the plugins and ignores of the base and holds only the measured rule', async () => {
    const fake = fakeSources(emptyAnswer);
    await measured(['--oxlint', 'eslint/no-var'], fake.sources);
    const config = parsed(fake.commands.at(0)?.configText ?? '{}');
    expect(config['plugins']).toStrictEqual(['eslint', 'unicorn']);
    expect(config['jsPlugins']).toStrictEqual(['./a.plugin.ts']);
    expect(config['ignorePatterns']).toStrictEqual(['**/dist/**']);
    expect(Object.keys(recordOf(config['rules']))).toStrictEqual(['eslint/no-var']);
    expect(config['overrides'] ?? []).toStrictEqual([]);
    const options = recordOf(config['options']);
    expect(options['reportUnusedDisableDirectives']).toBeUndefined();
    expect(options['respectEslintDisableDirectives']).toBe(false);
  });

  it('[RLF-07] the ESLint config empties the rules of each base entry and keeps an entry with ignores local', async () => {
    const entries = await eslintEntries(['--eslint', 'no-with']);
    expect(entries).toContainEqual({ ignores: ['vendor/**'] });
    expect(entries).toContainEqual({ files: ['**/*.ts'], rules: {} });
    expect(entries).toContainEqual({ ignores: ['generated/**'], rules: {} });
    expect(measuredEntries(entries)).toStrictEqual([
      { files: ['**/*.ts'], rules: { 'no-with': ['warn'] } },
    ]);
    const unused = entries
      .map((entry) => recordOf(recordOf(entry)['linterOptions']))
      .map((options) => options['reportUnusedDisableDirectives'])
      .filter((value) => value !== undefined);
    expect(['off', 0]).toContain(unused.at(-1));
  });

  it('[RLF-08] two rules of each host have their own totals', async () => {
    const ids = ['unicorn/no-null', 'eslint/no-var', 'import/no-cycle', 'local/no-module-state'];
    const fake = fakeSources((command) => {
      if (command.host === 'eslint') {
        return eslintAnswer({
          'packages/a/c.ts': ['import/no-cycle', 'local/no-module-state'],
          'packages/a/d.ts': ['local/no-module-state'],
        });
      }
      return Object.hasOwn(oxlintRules(command), 'unicorn/no-null')
        ? oxlintAnswer(['packages/a/a.ts'])
        : oxlintAnswer(['packages/a/b.ts', 'packages/a/b.ts']);
    });
    const rules = [
      ['--oxlint', 'unicorn/no-null'],
      ['--oxlint', 'eslint/no-var'],
      ['--eslint', 'import/no-cycle'],
      ['--eslint', 'local/no-module-state'],
    ].flat();
    const outcome = await measured(rules, fake.sources);
    expect(outcome.code).toBe(0);
    expect(sectionOf(outcome, 'unicorn/no-null', 1, ids)).toStrictEqual({
      total: true,
      files: ['1 packages/a/a.ts'],
    });
    expect(sectionOf(outcome, 'eslint/no-var', 2, ids)).toStrictEqual({
      total: true,
      files: ['2 packages/a/b.ts'],
    });
    expect(sectionOf(outcome, 'import/no-cycle', 1, ids)).toStrictEqual({
      total: true,
      files: ['1 packages/a/c.ts'],
    });
    expect(sectionOf(outcome, 'local/no-module-state', 2, ids)).toStrictEqual({
      total: true,
      files: ['1 packages/a/c.ts', '1 packages/a/d.ts'],
    });
  });
});

describe('rule-findings failures', () => {
  it('[RLF-09] an oxlint run that loaded no rule is a failure, not a count of 0', async () => {
    const fake = fakeSources(() => oxlintAnswer([], 0));
    const outcome = await measured(['--oxlint', 'import/no-cycle'], fake.sources);
    expectFailure(outcome, 'import/no-cycle');
  });

  it('[RLF-10] output that is no JSON is a failure that names the host', async () => {
    for (const host of ['oxlint', 'eslint']) {
      const fake = fakeSources(() => answerOf('Failed to parse the configuration'));
      const outcome = await measured([`--${host}`, 'no-eval'], fake.sources);
      expectFailure(outcome, host, 'packages/a');
    }
  });

  it('[RLF-11] a file that the host cannot parse is a failure that names the file', async () => {
    const file = 'packages/a/src/broken.ts';
    const noCode = { message: 'Unexpected token', severity: 'error', filename: file, labels: [] };
    const fatal = { ruleId: null, fatal: true, severity: 2, message: 'Parsing error' };
    const answers = {
      oxlint: answerOf(JSON.stringify({ diagnostics: [noCode], number_of_rules: 1 }), 1),
      eslint: answerOf(JSON.stringify([{ filePath: `${ROOT}/${file}`, messages: [fatal] }]), 1),
    };
    for (const host of ['oxlint', 'eslint'] as const) {
      const fake = fakeSources(() => answers[host]);
      const outcome = await measured([`--${host}`, 'eslint/no-var'], fake.sources);
      expectFailure(outcome, file);
    }
  });

  it('[RLF-12] a failure after a passed run prints no partial count', async () => {
    const fake = fakeSources((command) =>
      Object.hasOwn(oxlintRules(command), 'eslint/no-var')
        ? oxlintAnswer(['packages/a/a.ts'])
        : oxlintAnswer([], 0),
    );
    const outcome = await measured(
      ['--oxlint', 'eslint/no-var', '--oxlint', 'import/no-cycle'],
      fake.sources,
    );
    expectFailure(outcome, 'import/no-cycle');
    expect(reasons(outcome)).not.toContain('eslint/no-var');
    expect(reasons(outcome)).not.toContain('packages/a/a.ts');
  });

  it('[RLF-13] no lint target for a requested host, and a project file with invalid JSON, are failures', async () => {
    const onlyOxlint = project('packages/a', { options: { command: 'oxlint {projectRoot}' } });
    const none = fakeSources(emptyAnswer, [onlyOxlint]);
    expectFailure(await measured(['--eslint', 'no-eval'], none.sources), 'eslint');
    expect(none.commands).toStrictEqual([]);
    const file = 'packages/broken/project.json';
    const broken = fakeSources(emptyAnswer, [...ONE_PROJECT, { path: file, text: '{' }]);
    expectFailure(await measured(['--oxlint', 'eslint/no-var'], broken.sources), file);
    expect(broken.commands).toStrictEqual([]);
  });

  it('[RLF-24] valid JSON with an exit code other than 0 or 1 is a failure that names the host and the code, not a count', async () => {
    const answers = {
      oxlint: oxlintAnswer(['packages/a/a.ts'], 1, 2),
      eslint: eslintAnswer({ 'packages/a/a.ts': ['no-eval'] }, 2),
    };
    for (const host of ['oxlint', 'eslint'] as const) {
      const fake = fakeSources(() => answers[host]);
      const outcome = await measured([`--${host}`, 'no-eval'], fake.sources);
      expectFailure(outcome, host, 'packages/a');
      expect(hasNumber(reasons(outcome), 2)).toBe(true);
    }
  });

  it('[RLF-25] an ESLint finding with an id that was not requested is in no total and in no file line, and the run passes', async () => {
    const findings = {
      'packages/a/a.ts': ['no-eval'],
      'packages/a/b.ts': ['local/undecided-side-table-disable'],
    };
    const fake = fakeSources(() => eslintAnswer(findings, 1));
    const outcome = await measured(['--eslint', 'no-eval'], fake.sources);
    expect(outcome.code).toBe(0);
    expect(sectionOf(outcome, 'no-eval', 1)).toStrictEqual({
      total: true,
      files: ['1 packages/a/a.ts'],
    });
    expect(outcome.lines).toHaveLength(2);
  });
});

describe('rule-findings usage', () => {
  it('[RLF-20] wrong arguments print the usage and start no host', async () => {
    const good = argsOf(ROOT, ['--oxlint', 'eslint/no-var'], 'eslint.config.mjs');
    const wrong = [
      argsOf(ROOT, [], 'eslint.config.mjs'),
      ['--root', ROOT, '--oxlint', 'eslint/no-var'],
      ['--root', ROOT, '--eslint', 'no-eval'],
      [...good, '--oxlint', 'eslint/max-lines={"max":1}'],
      [...good, '--oxlint', 'eslint/max-lines=[1'],
      [...good, '--eslint', 'no-eval=true'],
    ];
    for (const args of wrong) {
      const fake = fakeSources(emptyAnswer);
      const outcome = await ran(args, fake.sources);
      expect(outcome.code).toBe(2);
      expect(outcome.lines).toContain(USAGE);
      expect(fake.commands).toStrictEqual([]);
    }
  });

  it('[RLF-21] the same rule twice for one host is a usage error', async () => {
    for (const flag of ['--oxlint', '--eslint']) {
      const fake = fakeSources(emptyAnswer);
      const outcome = await measured([flag, 'no-eval', flag, 'no-eval=[]'], fake.sources);
      expect(outcome.code).toBe(2);
      expect(outcome.lines).toContain(USAGE);
      expect(fake.commands).toStrictEqual([]);
    }
  });
});

describe('rule-findings with the real hosts', () => {
  it('[RLF-14] real oxlint counts the findings of a rule with options in a sample folder', async () => {
    const root = sample({
      'app/src/one.ts': 'console.log(1);\nconsole.warn(2);\n',
      'app/src/two.ts': 'console.log(1);\nconsole.log(2);\n',
    });
    const outcome = await onSample(root, ['--oxlint', 'eslint/no-console=[{"allow":["warn"]}]']);
    expect(outcome.code).toBe(0);
    expect(sectionOf(outcome, 'eslint/no-console', 3)).toStrictEqual({
      total: true,
      files: ['2 app/src/two.ts', '1 app/src/one.ts'],
    });
  });

  it('[RLF-15] real ESLint counts the findings of a type-aware rule in a sample folder', async () => {
    const root = sample({
      'app/src/load.ts': `${ASYNC_LOAD}load();\nload();\n`,
      'app/src/once.ts': `${ASYNC_LOAD}load();\n`,
    });
    const outcome = await onSample(root, ['--eslint', FLOATING]);
    expect(outcome.code).toBe(0);
    expect(sectionOf(outcome, FLOATING, 3)).toStrictEqual({
      total: true,
      files: ['2 app/src/load.ts', '1 app/src/once.ts'],
    });
  });

  it('[RLF-16] real oxlint refuses an unknown rule, an unknown plugin and a wrong option', async () => {
    const root = sample({ 'app/src/a.ts': 'export const a = 1;\n' });
    const refused = [
      ['eslint/no-such-rule', 'no-such-rule'],
      ['nope/no-such-rule', 'nope'],
      ['eslint/max-lines=[{"max":"many"}]', 'max-lines'],
    ] as const;
    for (const [rule, named] of refused) {
      expectFailure(await onSample(root, ['--oxlint', rule]), named);
    }
  });

  it('[RLF-17] real ESLint refuses an unknown rule, an unknown plugin and a wrong option', async () => {
    const root = sample({ 'app/src/a.ts': 'export const a = 1;\n' });
    const refused = [
      ['no-such-rule', 'no-such-rule'],
      ['nope/no-such-rule', 'nope'],
      [`${FLOATING}=[{"ignoreVoid":"many"}]`, FLOATING],
    ] as const;
    for (const [rule, named] of refused) {
      expectFailure(await onSample(root, ['--eslint', rule]), named);
    }
  });

  it('[RLF-18] the temporary config is gone after a pass and after a failure', async () => {
    const root = sample({ 'app/src/a.ts': 'export const a = 1;\n' });
    const configs: string[] = [];
    const sources: Sources = {
      ...SOURCES,
      runHost: (command) => {
        configs.push(command.configFile);
        return SOURCES.runHost(command);
      },
    };
    const passed = await onSample(root, ['--oxlint', 'eslint/no-var'], sources);
    expect(passed.code).toBe(0);
    expect(temporaryConfigs(root)).toStrictEqual([]);
    const failed = await onSample(root, ['--oxlint', 'eslint/no-such-rule'], sources);
    expect(failed.code).toBe(2);
    expect(temporaryConfigs(root)).toStrictEqual([]);
    expect(configs.map((file) => path.dirname(file))).toStrictEqual([root, root]);
    expect(new Set(configs).size).toBe(2);
    const prefixed = configs.map((file) => path.basename(file).startsWith('.rule-findings-'));
    expect(prefixed).toStrictEqual([true, true]);
  });

  it('[RLF-19] an abort stops the host and removes the temporary config', async () => {
    const root = hostFolder(
      "require('node:fs').writeFileSync('pid', String(process.pid));\nsetInterval(() => {}, 1000);\n",
    );
    const command = eslintCommand(root);
    const abort = cancellation();
    const pending = runOp(SOURCES.runHost(command), {}, { signal: abort.signal });
    const pidFile = path.join(root, 'pid');
    const started = await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8') !== '');
    expect(started).toBe(true);
    const pid = Number(readFileSync(pidFile, 'utf8'));
    abort.abort();
    const result = await pending;
    expect(result.kind).not.toBe('ok');
    expect(await until(() => !alive(pid))).toBe(true);
    expect(await until(() => !existsSync(command.configFile))).toBe(true);
  });

  it('[RLF-22] a disable comment hides its own finding, and one for another rule adds none', async () => {
    const root = sample({
      'app/src/talk.ts': [
        'console.log(1);',
        '// oxlint-disable-next-line no-console',
        'console.log(2);',
        '// oxlint-disable-next-line no-var',
        'export const value = 1;',
        '',
      ].join('\n'),
      'app/src/load.ts': [
        `${ASYNC_LOAD}load();`,
        `// eslint-disable-next-line ${FLOATING}`,
        'load();',
        '// eslint-disable-next-line no-var',
        'export const other = 1;',
        '',
      ].join('\n'),
    });
    const ids = ['eslint/no-console', FLOATING];
    const outcome = await onSample(root, ['--oxlint', 'eslint/no-console', '--eslint', FLOATING]);
    expect(outcome.code).toBe(0);
    expect(sectionOf(outcome, 'eslint/no-console', 1, ids)).toStrictEqual({
      total: true,
      files: ['1 app/src/talk.ts'],
    });
    expect(sectionOf(outcome, FLOATING, 1, ids)).toStrictEqual({
      total: true,
      files: ['1 app/src/load.ts'],
    });
  });

  it('[RLF-23] a host that ends by a signal is a failure that names the host, the signal and the path, and the temporary config is gone', async () => {
    const root = hostFolder("process.kill(process.pid, 'SIGKILL');\n");
    const result = await runOp(SOURCES.runHost(eslintCommand(root)));
    expect(result.kind).toBe('failure');
    const error = result.kind === 'failure' ? result.error : undefined;
    expect(error).toBeInstanceOf(RuleFindingsError);
    const text = String(error?.message);
    expect(['eslint', 'SIGKILL', 'app'].filter((named) => !text.includes(named))).toStrictEqual([]);
    expect(temporaryConfigs(root)).toStrictEqual([]);
  });

  it('[RLF-26] real oxlint counts the findings of a rule from a `jsPlugins` entry with a relative path', async () => {
    const root = sample({ 'app/src/talk.ts': 'debugger;\n' });
    const plugin = [
      "export default { meta: { name: 'probe' }, rules: { 'no-stop': { create(context) {",
      "  return { DebuggerStatement(node) { context.report({ node, message: 'stop' }); } };",
      '} } } };',
      '',
    ].join('\n');
    write(root, 'probe.plugin.mjs', plugin);
    const base = { ...SAMPLE_OXLINT, jsPlugins: ['./probe.plugin.mjs'] };
    write(root, '.oxlintrc.json', JSON.stringify(base));
    const outcome = await onSample(root, ['--oxlint', 'probe/no-stop']);
    expect(outcome.code).toBe(0);
    expect(sectionOf(outcome, 'probe/no-stop', 1)).toStrictEqual({
      total: true,
      files: ['1 app/src/talk.ts'],
    });
  });
});
