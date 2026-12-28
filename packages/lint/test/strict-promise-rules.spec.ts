import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { isRecord } from '../src/kit/ast.ts';
import { configs } from '../src/presets.ts';
import type { FlatConfigEntry } from '../src/presets.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const CHILD_TIMEOUT_MS = 30_000;
const EXECUTOR = 'no-promise-executor-return';
const RETHROW = 'preserve-caught-error';
const OXLINT_PRESET_FILES = ['recommended', 'migrate-from-effect'] as const;

const RETURNING_EXECUTOR = 'export const ready = new Promise<number>((resolve) => resolve(1));\n';
const BLOCK_EXECUTOR =
  'export const ready = new Promise<number>((resolve) => {\n  resolve(1);\n});\n';
const rethrowSource = (thrown: string): string =>
  [
    'declare function run(): void;',
    '',
    'export function work(): void {',
    '  try {',
    '    run();',
    '  } catch (error) {',
    `    ${thrown}`,
    '  }',
    '}',
    '',
  ].join('\n');
const LOSING_RETHROW = rethrowSource("throw new Error('work failed');");
const KEEPING_RETHROW = rethrowSource("throw new Error('work failed', { cause: error });");
const NESTED_RETHROW = [
  'declare function run(): void;',
  '',
  'export function work(): () => void {',
  '  try {',
  '    run();',
  '  } catch (error) {',
  "    return () => { throw new Error('later', { cause: error }); };",
  '  }',
  '  return () => {};',
  '}',
  '',
].join('\n');
const TSCONFIG = {
  compilerOptions: { strict: true, module: 'nodenext', noEmit: true },
  include: ['*.ts'],
};

interface Report {
  readonly rule: unknown;
  readonly line: unknown;
  readonly column: unknown;
  readonly severity: unknown;
}

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

function eslintReports(
  source: string,
  config: readonly FlatConfigEntry[],
  rule: string,
): readonly Report[] {
  const linter = new Linter({ configType: 'flat' });
  const host = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
  };
  const all: readonly unknown[] = [host, ...config];
  const messages = linter.verify(source, all.filter(isLinterConfig), { filename: 'a.ts' });
  return messages
    .filter((message) => message.ruleId === rule)
    .map((message) => ({
      rule: message.ruleId,
      line: message.line,
      column: message.column,
      severity: message.severity === 2 ? 'error' : 'warn',
    }));
}

function inScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = mkdtempSync(path.join(tmpdir(), 'be-lint-strict-promise-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(folder, name), text);
    }
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function runLinter(binary: 'oxlint' | 'rslint', args: readonly string[], folder: string): string {
  const child = spawnSync(path.join(REPO_ROOT, 'node_modules/.bin', binary), args, {
    cwd: folder,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
  });
  expect(child.error, binary).toBeUndefined();
  return child.stdout;
}

function oxlintReports(stdout: string, code: string): readonly Report[] {
  const parsed: unknown = JSON.parse(stdout);
  const found = isRecord(parsed) ? parsed['diagnostics'] : undefined;
  expect(Array.isArray(found), stdout).toBe(true);
  const diagnostics: readonly unknown[] = Array.isArray(found) ? found : [];
  return diagnostics.flatMap((entry) => {
    if (!isRecord(entry) || entry['code'] !== `eslint(${code})`) return [];
    const labels = entry['labels'];
    const first: unknown = Array.isArray(labels) ? labels[0] : undefined;
    const span = isRecord(first) ? first['span'] : undefined;
    return [
      {
        rule: code,
        line: isRecord(span) ? span['line'] : undefined,
        column: isRecord(span) ? span['column'] : undefined,
        severity: entry['severity'] === 'warning' ? 'warn' : entry['severity'],
      },
    ];
  });
}

function rslintReports(stdout: string, rule: string): readonly Report[] {
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line): unknown => JSON.parse(line))
    .flatMap((entry) => {
      if (!isRecord(entry) || entry['ruleName'] !== rule) return [];
      const range = entry['range'];
      const start = isRecord(range) ? range['start'] : undefined;
      return [
        {
          rule,
          line: isRecord(start) ? start['line'] : undefined,
          column: isRecord(start) ? start['column'] : undefined,
          severity: entry['severity'],
        },
      ];
    });
}

function oxlintConfig(): string {
  const rules = Object.fromEntries(
    Object.entries(configs.strict[0]?.rules ?? {}).filter(([id]) => !id.includes('/')),
  );
  return `${JSON.stringify({ plugins: [], categories: { correctness: 'off' }, rules })}\n`;
}

function rslintFiles(source: string): Readonly<Record<string, string>> {
  const entry = pathToFileURL(path.join(PACKAGE_ROOT, 'src/lint.plugin.ts')).href;
  return {
    'a.ts': source,
    'tsconfig.json': `${JSON.stringify(TSCONFIG)}\n`,
    'rslint.config.mjs': [
      `import plugin from '${entry}';`,
      "export default [{ files: ['**/*.ts'], plugins: ['@typescript-eslint'] }, ...plugin.configs.strict];",
      '',
    ].join('\n'),
  };
}

function rslintFound(source: string, rule: string): readonly Report[] {
  return inScratch(rslintFiles(source), (folder) =>
    rslintReports(runLinter('rslint', ['--format', 'jsonline', 'a.ts'], folder), rule),
  );
}

function oxlintFound(source: string, code: string): readonly Report[] {
  return inScratch({ 'a.ts': source, '.oxlintrc.json': oxlintConfig() }, (folder) =>
    oxlintReports(
      runLinter('oxlint', ['-c', '.oxlintrc.json', '--format=json', 'a.ts'], folder),
      code,
    ),
  );
}

describe('strict promise and rethrow rules', () => {
  it('[PX-01] strict holds no-promise-executor-return at error and preserve-caught-error at warn', () => {
    expect(configs.strict[0]?.rules[EXECUTOR]).toBe('error');
    expect(configs.strict[0]?.rules[RETHROW]).toBe('warn');
  });

  it('[PX-02][regression] strict-type-checked holds both at the strict levels, adopt at warn, recommended-type-checked and migrate-from-effect hold neither', () => {
    const configMap: Readonly<Record<string, readonly FlatConfigEntry[] | undefined>> = configs;
    const folded = (name: string): Readonly<Record<string, unknown>> =>
      Object.fromEntries((configMap[name] ?? []).flatMap((entry) => Object.entries(entry.rules)));
    for (const name of ['recommended-type-checked', 'migrate-from-effect']) {
      const keys = Object.keys(folded(name));
      expect(keys, name).not.toContain(EXECUTOR);
      expect(keys, name).not.toContain(RETHROW);
    }
    expect(folded('strict-type-checked')[EXECUTOR], 'strict-type-checked').toBe('error');
    expect(folded('strict-type-checked')[RETHROW], 'strict-type-checked').toBe('warn');
    expect(folded('adopt')[EXECUTOR], 'adopt').toBe('warn');
    expect(folded('adopt')[RETHROW], 'adopt').toBe('warn');
  });

  it('[PX-03] ESLint reports an executor that returns a value, and a block-bodied executor passes', () => {
    expect(eslintReports(RETURNING_EXECUTOR, configs.strict, EXECUTOR)).toStrictEqual([
      { rule: EXECUTOR, line: 1, column: 55, severity: 'error' },
    ]);
    expect(eslintReports(BLOCK_EXECUTOR, configs.strict, EXECUTOR)).toStrictEqual([]);
  });

  it('[PX-04] ESLint reports a rethrow without cause as a warning, and a throw with { cause } passes', () => {
    expect(eslintReports(LOSING_RETHROW, configs.strict, RETHROW)).toStrictEqual([
      { rule: RETHROW, line: 7, column: 5, severity: 'warn' },
    ]);
    expect(eslintReports(KEEPING_RETHROW, configs.strict, RETHROW)).toStrictEqual([]);
  });

  it('[PX-05] rslint reports both rules with the exported strict preset', () => {
    expect(rslintFound(RETURNING_EXECUTOR, EXECUTOR)).toStrictEqual([
      { rule: EXECUTOR, line: 1, column: 55, severity: 'error' },
    ]);
    expect(rslintFound(LOSING_RETHROW, RETHROW)).toStrictEqual([
      { rule: RETHROW, line: 7, column: 5, severity: 'warn' },
    ]);
    expect(rslintFound(KEEPING_RETHROW, RETHROW)).toStrictEqual([]);
  });

  it('[PX-06] oxlint reports both rules with the core rule entries of the strict preset', () => {
    expect(oxlintFound(RETURNING_EXECUTOR, EXECUTOR)).toStrictEqual([
      { rule: EXECUTOR, line: 1, column: 55, severity: 'error' },
    ]);
    expect(oxlintFound(LOSING_RETHROW, RETHROW)).toStrictEqual([
      { rule: RETHROW, line: 7, column: 5, severity: 'warn' },
    ]);
    expect(oxlintFound(KEEPING_RETHROW, RETHROW)).toStrictEqual([]);
  });

  it('[PX-07][regression] neither oxlint JSON preset names either rule', () => {
    for (const name of OXLINT_PRESET_FILES) {
      const text = readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
      expect(text, name).not.toContain(EXECUTOR);
      expect(text, name).not.toContain(RETHROW);
    }
  });

  it('[PX-08][regression] exceptional: a rethrow of a caught error passed as cause in a nested function is not reported', () => {
    expect(eslintReports(NESTED_RETHROW, configs.strict, RETHROW)).toStrictEqual([]);
  });
});
