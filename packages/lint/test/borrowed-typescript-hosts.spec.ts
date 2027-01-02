import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { configs } from '../src/presets.ts';
import { isRecord } from '../src/kit/ast.ts';
import {
  FLAT_ID,
  TYPESCRIPT_FILES,
  TSCONFIG,
  TYPE_ONLY,
  TYPED,
  VALUE_USE,
  JS_EVAL,
  SOURCES,
  isLinterConfig,
  inScratch,
} from './support/borrowed-typescript-hosts.ts';

const OXLINT_CODE = 'typescript(consistent-type-imports)';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const RECOMMENDED_JSON = path.join(PACKAGE_ROOT, 'presets/oxlint/recommended.json');
const CHILD_TIMEOUT_MS = 30_000;

function eslintConfig(withPlugin: boolean): Linter.Config[] {
  const host = {
    files: TYPESCRIPT_FILES,
    languageOptions: { parser: tseslint.parser },
    ...(withPlugin ? { plugins: { '@typescript-eslint': tseslint.plugin } } : {}),
  };
  const all: readonly unknown[] = [host, ...configs.recommended];
  return all.filter(isLinterConfig);
}

function typeImportReports(messages: readonly Linter.LintMessage[]): readonly Linter.LintMessage[] {
  return messages.filter((message) => message.ruleId === FLAT_ID);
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

function oxlintCodes(stdout: string): readonly unknown[] {
  const report: unknown = JSON.parse(stdout);
  const found = isRecord(report) ? report['diagnostics'] : undefined;
  expect(Array.isArray(found), stdout).toBe(true);
  const diagnostics: readonly unknown[] = Array.isArray(found) ? found : [];
  return diagnostics.map((entry) => (isRecord(entry) ? entry['code'] : undefined));
}

function rslintFiles(stdout: string): readonly unknown[] {
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line): unknown => JSON.parse(line))
    .flatMap((entry) => (isRecord(entry) && entry['ruleName'] === FLAT_ID ? [entry] : []))
    .map((entry) => entry['filePath']);
}

describe('DL-166 hosts', () => {
  it('[DL-166] ESLint reports and fixes a value import that is used only as a type', () => {
    const linter = new Linter({ configType: 'flat' });
    const options = { filename: 'a.ts' };
    const config = eslintConfig(true);
    expect(typeImportReports(linter.verify(TYPE_ONLY, config, options))).toHaveLength(1);
    expect(linter.verifyAndFix(TYPE_ONLY, config, options).output).toMatch(
      /^import type \{ Foo \} from '\.\/b\.ts';/,
    );
    for (const valid of [VALUE_USE, TYPED]) {
      expect(typeImportReports(linter.verify(valid, config, options)), valid).toStrictEqual([]);
    }
  });

  it('[DL-166] oxlint reports the same import with the shipped recommended preset', () => {
    inScratch(SOURCES, (folder) => {
      const args = ['-c', RECOMMENDED_JSON, '--format=json'];
      const invalid = runLinter('oxlint', [...args, 'a.ts'], folder);
      expect(oxlintCodes(invalid.stdout).filter((code) => code === OXLINT_CODE)).toHaveLength(1);
      expect(invalid.status).not.toBe(0);
      const valid = runLinter('oxlint', [...args, 'c.ts'], folder);
      expect(oxlintCodes(valid.stdout)).not.toContain(OXLINT_CODE);
    });
  });

  it('[DL-166] rslint reports the same import with the exported preset array', () => {
    const entry = pathToFileURL(path.join(PACKAGE_ROOT, 'src/lint.plugin.ts')).href;
    const files = {
      ...SOURCES,
      'tsconfig.json': `${JSON.stringify(TSCONFIG)}\n`,
      'rslint.config.mjs': [
        `import plugin from '${entry}';`,
        "export default [{ files: ['**/*.ts'], plugins: ['@typescript-eslint'] }, ...plugin.configs.recommended];",
        '',
      ].join('\n'),
    };
    inScratch(files, (folder) => {
      const run = runLinter('rslint', ['--format', 'jsonline', 'a.ts', 'c.ts'], folder);
      expect(rslintFiles(run.stdout), run.stdout).toStrictEqual(['a.ts']);
      expect(run.status).toBe(1);
    });
  });

  it('[DL-166] exceptional: ESLint without the typescript-eslint plugin names it, and JavaScript files stay usable', () => {
    const linter = new Linter({ configType: 'flat' });
    const config = eslintConfig(false);
    expect(() => linter.verify(TYPE_ONLY, config, { filename: 'a.ts' })).toThrow(
      /Could not find plugin "@typescript-eslint"/,
    );
    const inJavaScript = linter.verify(JS_EVAL, config, { filename: 'a.js' });
    expect(inJavaScript.map((message) => message.ruleId ?? message.message)).toStrictEqual([
      'no-eval',
    ]);
  });
});
