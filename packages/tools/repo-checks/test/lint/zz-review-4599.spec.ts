import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { localEslintPlugin } from '../../../../../tools/lint-local/eslint-plugin.ts';
import { sharedHelpersFrom } from '../../../../../tools/lint-local/no-shared-copy.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const RULE = 'local/no-shared-copy';
const GUARD_RULE = 'local/no-guard-copy';
const SPEC = 'packages/cli/test/sample.spec.ts';
const SOURCE = 'packages/cli/src/sample.ts';
const TOOLING = 'packages/tools/repo-checks/test/a.spec.ts';
const RECORD = "typeof input === 'object' && input !== null && !Array.isArray(input)";
const TERNARY = '(e instanceof Error ? e.message : String(e))';

function reports(code: string, filename: string, rules: readonly string[] = [RULE]) {
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { local: localEslintPlugin },
    rules: Object.fromEntries(rules.map((rule) => [rule, 'error'])),
  };
  return new Linter({ configType: 'flat' })
    .verify(code, [config], { filename })
    .map(({ ruleId, message }) => `${String(ruleId)} ${message}`);
}

function oxlintReports(code: string, filename: string): number {
  const folder = mkdtempSync(path.join(tmpdir(), 'review-copy-'));
  const config = path.join(folder, 'oxlintrc.json');
  const sample = path.join(folder, filename);
  mkdirSync(path.dirname(sample), { recursive: true });
  writeFileSync(sample, code);
  writeFileSync(
    config,
    JSON.stringify({
      categories: { correctness: 'off' },
      jsPlugins: [path.join(ROOT, 'tools/lint-local/local.plugin.ts')],
      rules: { [RULE]: 'error' },
    }),
  );
  const run = spawnSync(
    path.join(ROOT, 'node_modules/.bin/oxlint'),
    ['--disable-nested-config', '-c', config, '-f', 'json', 'packages'],
    {
      cwd: folder,
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: '--conditions=@better-effect/source' },
    },
  );
  rmSync(folder, { recursive: true, force: true });
  const parsed: unknown = JSON.parse(run.stdout);
  const list = isRecord(parsed) && isArray(parsed['diagnostics']) ? parsed['diagnostics'] : [];
  return list.length;
}

function counts(code: string, filename: string): readonly number[] {
  return [reports(code, filename).length, oxlintReports(code, filename)];
}

describe('review findings of #4599', () => {
  it('[REV-A] a wrapped ternary gets one report in a source and in a spec', () => {
    for (const code of [
      `const copy = (e: unknown) => ${TERNARY}!;`,
      `const copy = (e: unknown) => (${TERNARY}!! as string) satisfies string;`,
      `function copy(e: unknown) { return ${TERNARY}!; }`,
      `function copy(e: unknown) { type T = unknown; return ${TERNARY}; }`,
    ]) {
      expect(reports(code, SOURCE, [GUARD_RULE, RULE]).length, code).toBe(1);
      expect(counts(code, SPEC), code).toStrictEqual([1, 1]);
    }
  });

  it('[REV-B] an overflowed number is not null', () => {
    const overflow = `const copy = (input: unknown) => ${RECORD.replace('null', '1e999')};`;
    expect(counts(overflow, SPEC)).toStrictEqual([0, 0]);
    expect(counts(`const copy = (input: unknown) => ${RECORD};`, SPEC)).toStrictEqual([1, 1]);
  });

  it('[REV-C] each export of a home is the same under its import path', () => {
    const body = "r.kind === 'failure' ? r.error.message : ";
    const results = '@better-effect/tools-test-support/results';
    for (const [specifier, name, found] of [
      ['NO_FAILURE_TEXT', 'NO_FAILURE_TEXT', 1],
      ['NO_FAILURE_TEXT as fallback', 'fallback', 1],
    ] as const) {
      const code = `import { ${specifier} } from '${results}';\nconst copy = (r: R) => ${body}${name};`;
      expect(counts(code, TOOLING), code).toStrictEqual([found, found]);
    }
    const other = `import { NO_FAILURE_TEXT } from './other.ts';\nconst copy = (r: R) => ${body}NO_FAILURE_TEXT;`;
    expect(counts(other, TOOLING)).toStrictEqual([0, 0]);
  });

  it('[REV-D] type declarations do not count before the single return', () => {
    for (const types of [
      'type T = unknown;',
      'interface I {}',
      'type T = unknown; interface I {}',
    ]) {
      const code = `function copy(input: unknown) { ${types} return ${RECORD}; }`;
      expect(counts(code, SPEC), types).toStrictEqual([1, 1]);
    }
    const runtime = `function copy(input: unknown) { log(); return ${RECORD}; }`;
    expect(counts(runtime, SPEC)).toStrictEqual([0, 0]);
  });

  it('[REV-E] the own name of a function expression is the function itself', () => {
    const entry = { home: 'h.ts', name: 'helper', importPath: '@s/h', folders: ['packages/'] };
    const home = 'export function helper(n: number) { return n > 0 ? n + helper(n - 1) : 0; }';
    const shapeOfHome = (text: string) => sharedHelpersFrom([entry], () => text).helpers[0]?.shape;
    const named =
      'export const helper = function inner(n: number) { return n > 0 ? n + inner(n - 1) : 0; };';
    const stranger = named.replace('inner(n - 1)', 'other(n - 1)');
    expect(shapeOfHome(named)).toBe(shapeOfHome(home));
    expect(shapeOfHome(stranger)).not.toBe(shapeOfHome(home));
  });

  it('[REV-F] a home gives a helper only under an exported name', () => {
    const entry = { home: 'h.ts', name: 'helper', importPath: '@s/h', folders: ['packages/'] };
    const text = 'function helper(n: number) { return n + n + n + n + n + -n; }';
    const homes = [
      text,
      `export ${text}`,
      `${text}\nexport { helper };`,
      `${text}\nexport { helper as other };`,
    ];
    expect(
      homes.map((home) => sharedHelpersFrom([entry], () => home).helpers.length),
    ).toStrictEqual([0, 1, 1, 0]);
  });
});
