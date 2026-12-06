import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { fullSet } from '../changed-lint-rules.ts';
import { writeTree } from './support/isolated-git.ts';

const RULE = '@typescript-eslint/strict-boolean-expressions';
const CHANGED_BLOCKS_ENTRY = path.resolve(
  import.meta.dirname,
  '../../../packages/lint/src/repo/changed-blocks.ts',
);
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

const isConfigList = (value: unknown): value is readonly Linter.Config[] =>
  Array.isArray(value) &&
  value.every((block) => typeof block === 'object' && block !== null && !Array.isArray(block));

async function strictBooleanBlocks(): Promise<readonly Linter.Config[]> {
  const loaded: unknown = await import(pathToFileURL(CHANGED_BLOCKS_ENTRY).href);
  const build: unknown =
    typeof loaded === 'object' && loaded !== null
      ? Reflect.get(loaded, 'changedBlocks')
      : undefined;
  const blocks: unknown = typeof build === 'function' ? Reflect.apply(build, undefined, [[]]) : [];
  return (isConfigList(blocks) ? blocks : []).flatMap((block) => {
    const entry = block.rules?.[RULE];
    return entry === undefined ? [] : [{ ...block, rules: { [RULE]: entry } }];
  });
}

async function reportsOn(file: string): Promise<readonly Report[]> {
  const eslint = new ESLint({
    cwd: FOLDER,
    overrideConfigFile: true,
    overrideConfig: [
      HOST,
      ...fullSet({
        ours: { rules: {} },
        local: { rules: {} },
        blocks: await strictBooleanBlocks(),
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

describe('[changed-lint-strict-boolean] conditions on changed files', () => {
  it(
    '[SB-1] a source file is reported on every condition that is not clearly a boolean',
    async () => {
      expect(await reportsOn(SOURCE_FILE)).toEqual(
        LOOSE_NAMES.map((_, index) => ({ ruleId: RULE, line: FIRST_LOOSE_LINE + index })),
      );
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[SB-2] a tool script is reported on a number condition',
    async () => {
      expect(await reportsOn(TOOL_FILE)).toEqual([{ ruleId: RULE, line: 2 }]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[SB-3][regression] nullable object conditions and explicit comparisons are not reported',
    async () => {
      expect(await reportsOn(EXPLICIT_FILE)).toEqual([]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[SB-4][regression] test files of packages and tool scripts are not reported',
    async () => {
      for (const file of TEST_FILES) {
        expect(await reportsOn(file)).toEqual([]);
      }
    },
    CASE_TIMEOUT_MS,
  );
});
