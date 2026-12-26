import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { changedBlocks } from '../changed-lint-rules.ts';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';

const NO_SHADOW = '@typescript-eslint/no-shadow';
const OPTIONAL_CHAIN = '@typescript-eslint/prefer-optional-chain';
const PREFER_READONLY = '@typescript-eslint/prefer-readonly';
const RULE_IDS: readonly string[] = Object.freeze([NO_SHADOW, OPTIONAL_CHAIN]);
const SHADOW_OPTIONS = Object.freeze({
  ignoreTypeValueShadow: true,
  ignoreFunctionTypeParameterNameValueShadow: true,
});
const ERROR_LEVEL = 2;
const CASE_TIMEOUT_MS = 120_000;
const ROOT = path.resolve(import.meta.dirname, '../../..');
const LIBRARY_FILE = 'packages/core/src/index.ts';
const SHADOW_FILE = 'packages/a/src/shadow.ts';
const CHAIN_FILE = 'packages/a/src/chain.ts';
const CLEAN_FILE = 'packages/a/src/clean.ts';
const SHADOWED_LINE = 4;
const GUARD_LINE = 2;

const SHADOW_SOURCE = [
  'export const total = 1;',
  'export function sum(values: readonly number[]): number {',
  '  return values.reduce((running, value) => {',
  '    const total = running + value;',
  '    return total;',
  '  }, 0);',
  '}',
  '',
].join('\n');

const CHAIN_SOURCE = [
  'declare const held: { readonly next?: { readonly size: number } } | undefined;',
  'export const size = held && held.next && held.next.size;',
  '',
].join('\n');

const CLEAN_SOURCE = [
  'export type Item = string;',
  'export function count(): number {',
  '  const Item = 1;',
  '  return Item;',
  '}',
  'export const value = 1;',
  'export type Handler = (value: number) => void;',
  'declare const held: { readonly next?: { readonly size: number } } | undefined;',
  'export const size = held?.next?.size;',
  '',
].join('\n');

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    strict: true,
    noEmit: true,
    target: 'es2023',
    module: 'esnext',
    moduleResolution: 'bundler',
  },
  include: ['packages/**/*.ts'],
});

const FOLDER = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-names-')));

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

function isRuleEntry(value: unknown): value is Linter.RuleEntry {
  return Array.isArray(value) || typeof value === 'number' || typeof value === 'string';
}

async function rootEntryOf(file: string, ruleId: string): Promise<unknown> {
  const eslint = new ESLint({ cwd: ROOT });
  const config: unknown = await eslint.calculateConfigForFile(path.join(ROOT, file));
  const entry: unknown = Reflect.get(Object(Reflect.get(Object(config), 'rules')), ruleId);
  return entry;
}

async function rootLevelOf(file: string, ruleId: string): Promise<unknown> {
  const level: unknown = Reflect.get(Object(await rootEntryOf(file, ruleId)), 0);
  return level;
}

async function rootRules(): Promise<Linter.RulesRecord> {
  const entries = await Promise.all(RULE_IDS.map(async (id) => rootEntryOf(LIBRARY_FILE, id)));
  const rules: Linter.RulesRecord = {};
  for (const [index, id] of RULE_IDS.entries()) {
    const entry = entries[index];
    if (isRuleEntry(entry)) rules[id] = entry;
  }
  return rules;
}

async function reportsOn(file: string): Promise<readonly Report[]> {
  const eslint = new ESLint({
    cwd: FOLDER,
    overrideConfigFile: true,
    overrideConfig: [HOST, { files: ['**/*.ts'], rules: await rootRules() }],
  });
  const results = await eslint.lintFiles([file]);
  return results.flatMap((result) => result.messages.map(({ ruleId, line }) => ({ ruleId, line })));
}

beforeAll(() => {
  writeTree(FOLDER, {
    'tsconfig.json': TSCONFIG,
    [SHADOW_FILE]: SHADOW_SOURCE,
    [CHAIN_FILE]: CHAIN_SOURCE,
    [CLEAN_FILE]: CLEAN_SOURCE,
  });
});

afterAll(() => {
  rmSync(FOLDER, { recursive: true, force: true });
});

describe('[changed-lint-names] one name for one value and one way to guard', () => {
  it(
    '[LH-1799-05] the root ESLint config reports an inner name that repeats an outer name',
    async () => {
      expect(await rootLevelOf(LIBRARY_FILE, NO_SHADOW)).toBe(ERROR_LEVEL);
      const options: unknown = Reflect.get(Object(await rootEntryOf(LIBRARY_FILE, NO_SHADOW)), 1);
      expect(options).toMatchObject(SHADOW_OPTIONS);
      expect(await reportsOn(SHADOW_FILE)).toStrictEqual([
        { ruleId: NO_SHADOW, line: SHADOWED_LINE },
      ]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[LH-1799-02] the root ESLint config reports a private field that is never reassigned',
    async () => {
      expect(await rootLevelOf(LIBRARY_FILE, PREFER_READONLY)).toBe(ERROR_LEVEL);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[LH-1799-06] the root ESLint config reports an and-chain guard',
    async () => {
      expect(await rootLevelOf(LIBRARY_FILE, OPTIONAL_CHAIN)).toBe(ERROR_LEVEL);
      expect(await reportsOn(CHAIN_FILE)).toStrictEqual([
        { ruleId: OPTIONAL_CHAIN, line: GUARD_LINE },
      ]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[LH-1799-04][regression] a type and a value of one name, a function-type parameter and an optional chain are not reported',
    async () => {
      expect(await reportsOn(CLEAN_FILE)).toStrictEqual([]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[LH-1799-07] the changed gate holds neither rule',
    async () => {
      const ids = (await changedBlocks([])).flatMap((block) => Object.keys(block.rules));
      expect(ids.filter((id) => RULE_IDS.includes(id))).toStrictEqual([]);
    },
    CASE_TIMEOUT_MS,
  );
});
