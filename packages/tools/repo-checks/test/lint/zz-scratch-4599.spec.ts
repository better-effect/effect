import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { assert, describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { eslintCompatPlugin } from '@oxlint/plugins';
import tseslint from 'typescript-eslint';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { localEslintPlugin } from '../../../../../tools/lint-local/eslint-plugin.ts';
import {
  createNoSharedCopy,
  sharedHelpersFrom,
} from '../../../../../tools/lint-local/no-shared-copy.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const RULE = 'local/no-shared-copy';
const SPEC = 'ze-factory/domain/sample/test/sample.spec.ts';
const ENTRY = {
  home: 'packages/sample/src/home.ts',
  name: 'helper',
  importPath: '@sample/home',
  folders: ['packages/'],
};
const BODY = "typeof input === 'object' && input !== null && !Array.isArray(input)";
const SUM = 'n + n + n + n + n + -n';

function isPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

function countOf(code: string, filename: string, plugin: ESLint.Plugin): number {
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { local: plugin },
    rules: { [RULE]: 'error' },
  };
  return new Linter({ configType: 'flat' }).verify(code, [config], { filename }).length;
}

function sample(home: string): ESLint.Plugin {
  const plugin: unknown = eslintCompatPlugin({
    meta: { name: 'local' },
    rules: { 'no-shared-copy': createNoSharedCopy(() => sharedHelpersFrom([ENTRY], () => home)) },
  });
  assert(isPlugin(plugin), 'the plugin has no rules');
  return plugin;
}

describe('scratch probes of code review round 2', () => {
  it('[SCR-01] a receiver is not a parameter, and a void parameter is one', () => {
    const json = `function isJson(this: void, input: unknown) { return ${BODY}; }`;
    expect(countOf(json, SPEC, localEslintPlugin)).toBe(1);
    const plugin = sample(`export function helper(this: void, n: number) { return ${SUM}; }`);
    const file = 'packages/sample/src/copy.ts';
    expect(countOf(`const copy = (n: number) => ${SUM};`, file, plugin)).toBe(1);
    expect(countOf(`function copy(this: void, n: number) { return ${SUM}; }`, file, plugin)).toBe(
      1,
    );
    expect(countOf(`function copy(x: void, n: number) { return ${SUM}; }`, file, plugin)).toBe(0);
  });

  it('[SCR-02] an import of the home counts by its exported name', () => {
    const body = 'n + n + n + n + n + n + fallback';
    const helper = `export function helper(n: number) { return ${body}; }`;
    const swapped = sample(
      `const fallback = 7; const other = 8; export { fallback as actual, other as fallback }; ${helper}`,
    );
    const twice = sample(`const fallback = 7; export { fallback, fallback as actual }; ${helper}`);
    for (const [file, from] of [
      ['packages/sample/src/copy.ts', './home.ts'],
      ['packages/sample/test/copy.ts', '../src/home.ts'],
      ['packages/sample/test/copy.ts', '@sample/home'],
    ] as const) {
      const copy = (specifier: string): string =>
        `import { ${specifier} } from '${from}';\nconst copy = (n: number) => ${body};`;
      expect(countOf(copy('fallback'), file, swapped), from).toBe(0);
      expect(countOf(copy('actual as fallback'), file, swapped), from).toBe(1);
      expect(countOf(copy('actual as fallback'), file, twice), from).toBe(1);
    }
  });

  it('[SCR-03] the oxlint binary ignores the receiver too', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'scratch-4599-'));
    const config = path.join(folder, 'oxlintrc.json');
    const file = path.join(folder, SPEC);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `function isJson(this: void, input: unknown) { return ${BODY}; }\n`);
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
      ['--disable-nested-config', '-c', config, '-f', 'json', 'ze-factory'],
      {
        cwd: folder,
        encoding: 'utf8',
        env: { ...process.env, NODE_OPTIONS: '--conditions=@better-effect/source' },
      },
    );
    rmSync(folder, { recursive: true, force: true });
    const parsed: unknown = run.stdout.startsWith('{') ? JSON.parse(run.stdout) : undefined;
    const list = isRecord(parsed) && isArray(parsed['diagnostics']) ? parsed['diagnostics'] : [];
    expect(list.length).toBe(1);
  }, 60_000);
});
