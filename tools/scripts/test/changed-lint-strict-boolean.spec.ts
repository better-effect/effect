import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { changedSet } from '../changed-lint-rules.ts';
import { repoLint } from '@better-effect/tools-lint-config';
import { LINT_CONFIG } from '../../config/lint/index.ts';
import type { RuleEntry } from '../../../packages/lint/src/presets.ts';
import type { ChangedBlock } from '../changed-lint-rules.ts';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';

const { gateBlocks } = repoLint(path.resolve(import.meta.dirname, '../../..'), LINT_CONFIG);

const RULE = '@typescript-eslint/strict-boolean-expressions';
const CASE_TIMEOUT_MS = 120_000;
const SOURCE_FILE = 'packages/a/src/loose.ts';
const EXPLICIT_FILE = 'packages/a/src/explicit.ts';
const TOOL_FILE = 'tools/scripts/loose.ts';
const TEST_FILES: readonly string[] = Object.freeze([
  'packages/a/test/a.spec.ts',
  'tools/scripts/test/a.spec.ts',
]);
const FIRST_LOOSE_LINE = 10;
const LOOSE_NAMES: readonly string[] = Object.freeze([
  'count',
  'text',
  'flag',
  'label',
  'size',
  'mode',
  'anything',
]);

const LOOSE_SOURCE = [
  'declare enum Mode { Off, On }',
  'declare const count: number;',
  'declare const text: string;',
  'declare const flag: boolean | undefined;',
  'declare const label: string | undefined;',
  'declare const size: number | null;',
  'declare const mode: Mode | undefined;',
  'declare const anything: any;',
  'export const results = [',
  ...LOOSE_NAMES.map((name) => `  ${name} ? 1 : 0,`),
  '];',
  '',
].join('\n');

const EXPLICIT_SOURCE = [
  'declare const thing: { readonly id: number } | undefined;',
  'declare const text: string;',
  'declare const count: number;',
  'declare const flag: boolean | undefined;',
  'export const results = [',
  '  thing ? 1 : 0,',
  "  text !== '' ? 1 : 0,",
  '  count > 0 ? 1 : 0,',
  '  flag === true ? 1 : 0,',
  '];',
  '',
].join('\n');

const NUMBER_CONDITION = 'declare const count: number;\nexport const result = count ? 1 : 0;\n';

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    strict: true,
    noEmit: true,
    target: 'es2023',
    module: 'esnext',
    moduleResolution: 'bundler',
  },
  include: ['packages/**/*.ts', 'tools/**/*.ts'],
});

const FOLDER = realpathSync(mkdtempSync(path.join(tmpdir(), 'strict-boolean-')));

const HOST: Linter.Config = {
  files: ['**/*.ts'],
  plugins: { '@typescript-eslint': tseslint.plugin },
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true, tsconfigRootDir: FOLDER },
  },
};

interface Report {
  readonly ruleId: string | null;
  readonly line: number;
}

function changedEntry(entry: RuleEntry): Linter.RuleEntry {
  if (typeof entry !== 'object') return entry;
  const [level, ...ruleOptions] = entry;
  return [level, ...ruleOptions];
}

function conditionBlocks(): readonly ChangedBlock[] {
  return gateBlocks('eslint', 'root', []).map((block) => ({
    ...block,
    rules: Object.fromEntries(
      Object.entries(block.rules)
        .filter(([id]) => id === RULE)
        .map(([id, entry]) => [id, changedEntry(entry)]),
    ),
  }));
}

async function reportsOn(file: string): Promise<readonly Report[]> {
  const eslint = new ESLint({
    cwd: FOLDER,
    overrideConfigFile: true,
    overrideConfig: [
      HOST,
      ...changedSet({
        ours: { rules: {} },
        local: { rules: {} },
        blocks: conditionBlocks(),
      }),
    ],
  });
  const results = await eslint.lintFiles([file]);
  return results.flatMap((result) => result.messages.map(({ ruleId, line }) => ({ ruleId, line })));
}

beforeAll(() => {
  writeTree(FOLDER, {
    'tsconfig.json': TSCONFIG,
    [SOURCE_FILE]: LOOSE_SOURCE,
    [EXPLICIT_FILE]: EXPLICIT_SOURCE,
    [TOOL_FILE]: NUMBER_CONDITION,
    ...Object.fromEntries(TEST_FILES.map((file) => [file, NUMBER_CONDITION])),
  });
});

afterAll(() => {
  rmSync(FOLDER, { recursive: true, force: true });
});

describe('[root-lint-strict-boolean] conditions in root files', () => {
  it(
    '[SB-1] a source file is reported on every condition that is not clearly a boolean',
    async () => {
      expect(await reportsOn(SOURCE_FILE)).toStrictEqual(
        LOOSE_NAMES.map((_, index) => ({ ruleId: RULE, line: FIRST_LOOSE_LINE + index })),
      );
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[SB-2] a tool script is reported on a number condition',
    async () => {
      expect(await reportsOn(TOOL_FILE)).toStrictEqual([{ ruleId: RULE, line: 2 }]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[SB-3][regression] nullable object conditions and explicit comparisons are not reported',
    async () => {
      expect(await reportsOn(EXPLICIT_FILE)).toStrictEqual([]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[SB-4] number conditions in package and tool tests are reported by the root rule',
    async () => {
      for (const file of TEST_FILES) {
        expect(await reportsOn(file)).toStrictEqual([{ ruleId: RULE, line: 2 }]);
      }
    },
    CASE_TIMEOUT_MS,
  );
});
