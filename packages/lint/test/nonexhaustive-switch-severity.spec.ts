import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { rowOf } from '../src/catalogue.ts';
import type { PresetName } from '../src/catalogue/row-types.ts';
import { isRecord } from '../src/kit/ast.ts';
import { configs, presets, renderOxlintPreset } from '../src/presets.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const RECOMMENDED_JSON = path.join(PACKAGE_ROOT, 'presets/oxlint/recommended.json');
const CHILD_TIMEOUT_MS = 30_000;
const RULE = 'no-nonexhaustive-switch';
const FULL_ID = `@better-effect/${RULE}`;
const OXLINT_CODE = `@better-effect(${RULE})`;
const UNKNOWN_PRESET = 'not-a-preset';
const TSCONFIG = {
  compilerOptions: { strict: true, module: 'nodenext', noEmit: true },
  include: ['*.ts'],
};

const INVALID = [
  "type NotFound = { readonly _tag: 'NotFound'; readonly id: string };",
  "type Gone = { readonly _tag: 'Gone'; readonly id: string };",
  'type Failure = NotFound | Gone;',
  '',
  'export function label(e: Failure): string {',
  '  switch (e._tag) {',
  "    case 'NotFound':",
  '      return `missing ${e.id}`;',
  "    case 'Gone':",
  '      return `gone ${e.id}`;',
  '  }',
  '}',
  '',
].join('\n');
const VALID = INVALID.replace(
  '      return `gone ${e.id}`;\n',
  '      return `gone ${e.id}`;\n    default:\n      return e satisfies never;\n',
);

function ruleReports(messages: readonly Linter.LintMessage[]): readonly Linter.LintMessage[] {
  return messages.filter((message) => message.ruleId === FULL_ID);
}

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

function recommendedConfig(): Linter.Config[] {
  const host = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
  };
  const all: readonly unknown[] = [host, ...configs.recommended];
  return all.filter(isLinterConfig);
}

function inScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = mkdtempSync(path.join(tmpdir(), 'be-lint-nx-switch-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(folder, name), text);
    }
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function runLinter(
  binary: 'oxlint' | 'rslint',
  args: readonly string[],
  folder: string,
): { readonly status: number | null; readonly stdout: string } {
  const child = spawnSync(path.join(REPO_ROOT, 'node_modules/.bin', binary), args, {
    cwd: folder,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
  });
  expect(child.error, binary).toBeUndefined();
  return { status: child.status, stdout: child.stdout };
}

function oxlintSeverities(stdout: string): readonly unknown[] {
  const report: unknown = JSON.parse(stdout);
  const found = isRecord(report) ? report['diagnostics'] : undefined;
  expect(Array.isArray(found), stdout).toBe(true);
  const diagnostics: readonly unknown[] = Array.isArray(found) ? found : [];
  return diagnostics.flatMap((entry) =>
    isRecord(entry) && entry['code'] === OXLINT_CODE ? [entry['severity']] : [],
  );
}

function rslintSeverities(stdout: string): readonly unknown[] {
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line): unknown => JSON.parse(line))
    .flatMap((entry) =>
      isRecord(entry) && entry['ruleName'] === FULL_ID ? [entry['severity']] : [],
    );
}

function rslintFiles(): Readonly<Record<string, string>> {
  const entry = pathToFileURL(path.join(PACKAGE_ROOT, 'src/lint.plugin.ts')).href;
  return {
    'invalid.ts': INVALID,
    'valid.ts': VALID,
    'tsconfig.json': `${JSON.stringify(TSCONFIG)}\n`,
    'rslint.config.mjs': [
      `import plugin from '${entry}';`,
      "export default [{ files: ['**/*.ts'], plugins: ['@typescript-eslint'] }, ...plugin.configs.recommended];",
      '',
    ].join('\n'),
  };
}

function levelOf(name: string): unknown {
  const map: Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>> = presets;
  return map[name]?.[FULL_ID];
}

describe('no-nonexhaustive-switch severity', () => {
  it('[NX-01] the catalogue row and presets.recommended give no-nonexhaustive-switch at error', () => {
    expect(rowOf(RULE)?.severity).toBe('error');
    expect(presets.recommended[FULL_ID]).toBe('error');
  });

  it('[NX-02][regression] strict and migrate-from-effect keep error', () => {
    const names: readonly PresetName[] = ['strict', 'migrate-from-effect'];
    for (const name of names) expect(presets[name][FULL_ID], name).toBe('error');
  });

  it('[NX-03] configs.recommended, the shipped oxlint recommended file and its render say error', () => {
    expect(configs.recommended[0]?.rules[FULL_ID]).toBe('error');
    const shipped = readFileSync(RECOMMENDED_JSON, 'utf8');
    for (const text of [shipped, renderOxlintPreset('recommended')]) {
      const parsed: unknown = JSON.parse(text);
      const rules = isRecord(parsed) ? parsed['rules'] : undefined;
      expect(isRecord(rules) ? rules[FULL_ID] : undefined).toBe('error');
    }
  });

  it('[NX-04] ESLint reports a tag switch without default at severity 2 with the recommended preset', () => {
    const linter = new Linter({ configType: 'flat' });
    const reports = ruleReports(linter.verify(INVALID, recommendedConfig(), { filename: 'a.ts' }));
    expect(reports.map((report) => report.severity)).toStrictEqual([2]);
    expect(reports.map((report) => [report.line, report.column])).toStrictEqual([[6, 3]]);
  });

  it('[NX-05] rslint reports the same switch with severity error', () => {
    inScratch(rslintFiles(), (folder) => {
      const run = runLinter('rslint', ['--format', 'jsonline', 'invalid.ts'], folder);
      expect(rslintSeverities(run.stdout), run.stdout).toStrictEqual(['error']);
      expect(run.status).toBe(1);
    });
  });

  it('[NX-06] oxlint with the shipped recommended file reports it with severity error', () => {
    inScratch({ 'invalid.ts': INVALID }, (folder) => {
      const run = runLinter(
        'oxlint',
        ['-c', RECOMMENDED_JSON, '--format=json', 'invalid.ts'],
        folder,
      );
      expect(oxlintSeverities(run.stdout), run.stdout).toStrictEqual(['error']);
      expect(run.status).toBe(1);
    });
  });

  it('[NX-07][regression] a switch that ends in default return satisfies never is not reported by any host (valid)', () => {
    expect(VALID).toContain('default:');
    const linter = new Linter({ configType: 'flat' });
    expect(
      ruleReports(linter.verify(VALID, recommendedConfig(), { filename: 'a.ts' })),
    ).toStrictEqual([]);
    inScratch(rslintFiles(), (folder) => {
      const run = runLinter('rslint', ['--format', 'jsonline', 'valid.ts'], folder);
      expect(rslintSeverities(run.stdout), run.stdout).toStrictEqual([]);
    });
    inScratch({ 'valid.ts': VALID }, (folder) => {
      const run = runLinter(
        'oxlint',
        ['-c', RECOMMENDED_JSON, '--format=json', 'valid.ts'],
        folder,
      );
      expect(oxlintSeverities(run.stdout), run.stdout).toStrictEqual([]);
    });
  });

  it('[NX-08][regression] an unknown preset key reads as undefined, not as error (exceptional)', () => {
    expect(levelOf(UNKNOWN_PRESET)).toBeUndefined();
  });
});
