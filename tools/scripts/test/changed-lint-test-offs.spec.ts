import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import local from '../../lint-local/plugin.ts';
import { publicExportsOf } from '../changed-lint-public.ts';
import { fullSet } from '../changed-lint-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const CONFIG_FILE = path.join(ROOT, 'eslint.config.ts');
const LINT_ENTRY = path.join(ROOT, 'packages/lint/src/index.ts');
const CHANGED_BLOCKS_ENTRY = path.join(ROOT, 'packages/lint/src/repo/changed-blocks.ts');
const CASE_TIMEOUT_MS = 120_000;
const ERROR = 2;
const OFF = 0;
const OURS = '@better-effect';
const SPEC_FILES: readonly string[] = [
  'packages/core/test/outcome.spec.ts',
  'tools/scripts/test/changed-lint.spec.ts',
];
const SOURCE_FILES: readonly string[] = [
  'packages/core/src/index.ts',
  'tools/scripts/changed-lint.ts',
];
const DEBT_FILE = 'packages/kernel/src/result.ts';
const TEST_FILE_OFFS: readonly string[] = [
  'forward-signal',
  'name-your-ops',
  'no-effect-data-shape',
  'no-floating-op',
  'no-ignored-outcome',
  'no-instanceof-failure',
  'no-name-class-mismatch',
  'no-nonexhaustive-switch',
  'no-orphan-promise',
  'no-promise-all-in-op',
  'no-shared-op-state',
  'no-underscore-tag',
].map((name) => `${OURS}/${name}`);
const STILL_ON: readonly string[] = [`${OURS}/no-comments`, `${OURS}/kernel-boundary`];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isConfigList = (value: unknown): value is readonly Linter.Config[] =>
  Array.isArray(value) && value.every(isRecord);

const isPlugin = (value: unknown): value is ESLint.Plugin =>
  isRecord(value) && isRecord(value['rules']);

const severity = (entry: unknown): unknown => (Array.isArray(entry) ? entry[0] : entry);

async function loadExport(file: string, name: string): Promise<unknown> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  return isRecord(loaded) ? loaded[name] : undefined;
}

async function builtBlocks(): Promise<readonly Linter.Config[]> {
  const build = await loadExport(CHANGED_BLOCKS_ENTRY, 'changedBlocks');
  const blocks: unknown = typeof build === 'function' ? Reflect.apply(build, undefined, [[]]) : [];
  return isConfigList(blocks) ? blocks : [];
}

async function rulesAt(file: string): Promise<Readonly<Record<string, unknown>>> {
  const base = await loadExport(CONFIG_FILE, 'default');
  const ours = await loadExport(LINT_ENTRY, 'plugin');
  if (!isConfigList(base) || !isPlugin(ours) || !isPlugin(local)) {
    return {};
  }
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [
      ...base,
      ...fullSet({
        ours,
        local,
        blocks: await builtBlocks(),
        publicExports: publicExportsOf(ROOT),
      }),
    ],
  });
  const calculated: unknown = await eslint.calculateConfigForFile(path.join(ROOT, file));
  const rules = isRecord(calculated) ? calculated['rules'] : undefined;
  return isRecord(rules) ? rules : {};
}

const levelsOf = (
  rules: Readonly<Record<string, unknown>>,
  ids: readonly string[],
): readonly unknown[] => ids.map((id) => severity(rules[id]));

describe('[changed-lint-test-offs][DL-224] test files keep the offs of the root configs', () => {
  it(
    '[CLT-1] a changed spec has the 12 test-file rules off',
    async () => {
      for (const file of SPEC_FILES) {
        const found = levelsOf(await rulesAt(file), TEST_FILE_OFFS);
        expect({ file, found }).toEqual({ file, found: TEST_FILE_OFFS.map(() => OFF) });
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLT-2] the same 12 rules are errors on a changed source file',
    async () => {
      for (const file of SOURCE_FILES) {
        const found = levelsOf(await rulesAt(file), TEST_FILE_OFFS);
        expect({ file, found }).toEqual({ file, found: TEST_FILE_OFFS.map(() => ERROR) });
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLT-3] a changed spec still reports the rules that are not in the 12',
    async () => {
      for (const file of SPEC_FILES) {
        const found = levelsOf(await rulesAt(file), STILL_ON);
        expect({ file, found }).toEqual({ file, found: STILL_ON.map(() => ERROR) });
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLT-4] a file on the no-generic-error debt list keeps the rule at error',
    async () => {
      const id = `${OURS}/no-generic-error`;
      expect(severity((await rulesAt(DEBT_FILE))[id])).toBe(ERROR);
    },
    CASE_TIMEOUT_MS,
  );
});
