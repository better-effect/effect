import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import plugin from '../../../lint/src/lint.plugin.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const MANIFEST_GLOBS: readonly string[] = [
  'package.json',
  'apps/*/package.json',
  'packages/*/package.json',
  'packages/tools/*/package.json',
  'ze-factory/*/*/package.json',
  'tools/*/package.json',
];
const PIN_FILES: readonly string[] = [
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  'ai-sdlc/repository/setup/toolchain.md',
];
const USER_DOC_GLOBS: readonly string[] = [
  'docs/rules/**/*.{md,txt}',
  'docs/migration/**/*.{md,txt}',
  'docs/agent-guide/**/*.{md,txt}',
  'packages/*/docs/*.md',
  'packages/*/README.md',
  'README.md',
];
const DROPPED_SCOPE = '@rslint/';
const DROPPED_TOOL = /rslint/iu;
const DELETED_FILES: readonly string[] = [
  'rslint.config.ts',
  'tools/scripts/run-rslint.ts',
  'tools/scripts/rslint-report.ts',
  'tools/scripts/rslint-error.ts',
  'tools/scripts/airlocks/rslint-io.ts',
  'tools/scripts/check-unused-disables.ts',
  'tools/scripts/unused-disables.ts',
  'tools/scripts/unused-disables-report.ts',
  'tools/scripts/unused-disables-error.ts',
  'tools/scripts/airlocks/unused-disables-io.ts',
];
const TEMPLATE_RULE = 'no-template-curly-in-string';
const TEMPLATE_TEXT = "export const label = 'total: ${count}';\n";
const TEMPLATE_FILES: readonly (readonly [file: string, reported: readonly string[]])[] = [
  ['tools/total.ts', [TEMPLATE_RULE]],
  ['tools/total.spec.ts', []],
  ['tools/test/total.ts', []],
];

function parseObject(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function parseJSON(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  return parseObject(parsed);
}

function jsonFile(file: string): Readonly<Record<string, unknown>> {
  return parseJSON(readFileSync(path.join(ROOT, file), 'utf8'));
}

function filesOf(patterns: readonly string[]): readonly string[] {
  return patterns.flatMap((pattern) => globSync(pattern, { cwd: ROOT }));
}

function textOf(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

function child(value: unknown, key: string): unknown {
  return Reflect.get(Object(value), key);
}

function projectFiles(folder: string): readonly string[] {
  if (!existsSync(path.join(ROOT, folder))) return [];
  const entries = globSync(`${folder}/**/project.json`, { cwd: ROOT });
  return entries.map((entry) => path.join(ROOT, entry));
}

function commandText(entry: unknown): string {
  const text: unknown = typeof entry === 'string' ? entry : child(entry, 'command');
  return typeof text === 'string' ? text : '';
}

function breaksLintOrder(file: string): boolean {
  const project = parseJSON(readFileSync(file, 'utf8'));
  const options = child(child(child(project, 'targets'), 'lint'), 'options');
  const listed: unknown = child(options, 'commands');
  const commands = Array.isArray(listed) ? listed.map((entry) => commandText(entry)) : [];
  const isKnown = commands.every(
    (command) => /^(?:oxlint|eslint) /.test(command) && !command.includes('rslint'),
  );
  const isOrdered =
    commands[0]?.startsWith('oxlint ') === true &&
    commands.some((command) => command.startsWith('eslint '));
  const isSerial = child(options, 'parallel') === false && child(options, 'command') === undefined;
  return !(isKnown && isOrdered && isSerial);
}

describe('[lint-tools][DL-366] lint targets use ESLint and oxlint', () => {
  it('[LT-01] every file removed by GREEN is absent', () => {
    expect(DELETED_FILES.filter((file) => existsSync(path.join(ROOT, file)))).toEqual([]);
  });

  it('[LT-02] [regression] every project lint target runs oxlint and then ESLint without rslint', () => {
    const files = [
      ...projectFiles('packages'),
      ...projectFiles('tools'),
      ...projectFiles('ze-factory'),
    ];
    expect(files.length).toBeGreaterThan(0);
    const broken = files.filter(breaksLintOrder).map((file) => path.relative(ROOT, file));
    expect(broken).toStrictEqual([]);
  });

  it('[LT-03] [regression] every lintConfig input names an existing file or path', () => {
    const nx = jsonFile('nx.json');
    const inputs: unknown = child(child(nx, 'namedInputs'), 'lintConfig');
    const patterns = Array.isArray(inputs)
      ? inputs.filter((item): item is string => typeof item === 'string')
      : [];
    const missing = patterns.filter((input) => {
      const pattern = input.replace('{workspaceRoot}/', '');
      return globSync(pattern, { cwd: ROOT }).length === 0;
    });
    expect(missing).toEqual([]);
  });

  it('[LT-04] ESLint reports an unused disable directive as an error', async () => {
    const eslint = new ESLint({
      cwd: ROOT,
      overrideConfigFile: path.join(ROOT, 'eslint.config.ts'),
    });
    const results = await eslint.lintText(
      '// eslint-disable-next-line @typescript-eslint/no-explicit-any\nexport const value = 1;\n',
      { filePath: path.join(ROOT, 'packages/tools/repo-checks/test/lint-tools.spec.ts') },
    );
    expect(results[0]?.errorCount).toBe(1);
    expect(results[0]?.warningCount).toBe(0);
    expect(results[0]?.messages[0]?.severity).toBe(2);
  });

  it('[LT-05] [regression] ESLint does not enable the two syntax rules already covered by selectors', async () => {
    const eslint = new ESLint({
      cwd: ROOT,
      overrideConfigFile: path.join(ROOT, 'eslint.config.ts'),
    });
    const config: unknown = await eslint.calculateConfigForFile(
      path.join(ROOT, 'packages/kernel/src/index.ts'),
    );
    const rules = parseObject(child(config, 'rules'));
    expect(Reflect.get(rules, 'import/no-namespace')).toBeUndefined();
    expect(Reflect.get(rules, 'import/consistent-type-specifier-style')).toBeUndefined();
  });

  it('[LT-06] [regression] placeholder text in a plain string is reported in a source file and not in a spec file or a test folder', async () => {
    const eslint = new ESLint({
      cwd: ROOT,
      overrideConfigFile: path.join(ROOT, 'eslint.config.ts'),
      overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
      ruleFilter: ({ ruleId }) => ruleId === TEMPLATE_RULE,
    });
    const found = await Promise.all(
      TEMPLATE_FILES.map(async ([file]) => {
        const results = await eslint.lintText(TEMPLATE_TEXT, { filePath: path.join(ROOT, file) });
        return [file, results.flatMap(({ messages }) => messages.map(({ ruleId }) => ruleId))];
      }),
    );
    expect(found).toStrictEqual(TEMPLATE_FILES);
  });

  it('[LT-07] no manifest, catalog, lockfile or toolchain list names @rslint/', () => {
    const files = [...filesOf(MANIFEST_GLOBS), ...filesOf(PIN_FILES)];
    expect(files.length).toBeGreaterThan(PIN_FILES.length);
    expect(files).toEqual(expect.arrayContaining([...PIN_FILES]));
    expect(files.filter((file) => textOf(file).includes(DROPPED_SCOPE))).toStrictEqual([]);
  });

  it('[LT-08] no user doc names rslint', () => {
    const files = filesOf(USER_DOC_GLOBS);
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => DROPPED_TOOL.test(textOf(file)))).toStrictEqual([]);
  });

  it('[LT-09] no rule description names rslint', () => {
    const rules = Object.entries(plugin.rules);
    expect(rules.length).toBeGreaterThan(0);
    const named = rules.filter(([, rule]) => DROPPED_TOOL.test(rule.meta?.docs?.description ?? ''));
    expect(named.map(([name]) => name)).toStrictEqual([]);
  });
});
