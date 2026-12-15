import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { rowOf } from '../src/catalogue.ts';
import { BORROWED_ROWS } from '../src/catalogue/borrowed.ts';
import { isRecord } from '../src/kit/ast.ts';
import { OXLINT_PRESET_FILES, borrowed, configs, renderOxlintPreset } from '../src/presets.ts';
import type { FlatConfigEntry, RuleEntry } from '../src/presets.ts';
import { checkFixFormat, loadApiReports } from './support/catalogue-fix-format.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const RULE_NAME = 'strict-boolean-expressions';
const RULE_ID = `@typescript-eslint/${RULE_NAME}`;
const TYPESCRIPT_FILES = ['**/*.ts'];
const CASE_TIMEOUT_MS = 180_000;
const OTHER_TIERS = [
  'recommended',
  'recommended-type-checked',
  'strict',
  'migrate-from-effect',
  'adopt',
] as const;
const ALL_TIERS = [...OTHER_TIERS, 'strict-type-checked'] as const;

const COUNT_TEST =
  'export function count(items: readonly number[]): number {\n  if (items.length) return 1;\n  return 0;\n}\n';
const NAME_TEST =
  'export function named(name: string): boolean {\n  if (name) return true;\n  return false;\n}\n';
const EXPLICIT = [
  'export function count(items: readonly number[]): number {',
  '  if (items.length > 0) return 1;',
  '  return 0;',
  '}',
  '',
  'export function named(name: string): boolean {',
  "  if (name !== '') return true;",
  '  return false;',
  '}',
  '',
  'export function size(box: { readonly n: number } | undefined): number {',
  '  if (box) return box.n;',
  '  return 0;',
  '}',
  '',
].join('\n');
const INVALID = { 'count.ts': COUNT_TEST, 'named.ts': NAME_TEST };
const TSCONFIG = {
  compilerOptions: { strict: true, module: 'nodenext', noEmit: true },
  include: ['src/**/*.ts'],
};

type Position = readonly [file: string, line: number, column: number];

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

function entriesOf(tier: string): readonly FlatConfigEntry[] {
  for (const [name, entries] of Object.entries(configs)) {
    if (name === tier) return entries;
  }
  return [];
}

function typescriptRules(tier: string): Readonly<Record<string, RuleEntry>> {
  const entries = entriesOf(tier).filter((entry) => entry.files !== undefined);
  return entries.at(-1)?.rules ?? {};
}

function allRuleKeys(tier: string): readonly string[] {
  return entriesOf(tier).flatMap((entry) => Object.keys(entry.rules));
}

function repoOptions(): unknown {
  const row = BORROWED_ROWS.find((entry) => entry.id === RULE_ID);
  return row?.internal[0]?.options?.[0];
}

function inScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'be-lint-strict-boolean-')));
  try {
    mkdirSync(path.join(folder, 'src'));
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(folder, 'src', name), text);
    }
    writeFileSync(path.join(folder, 'tsconfig.json'), `${JSON.stringify(TSCONFIG)}\n`);
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function eslintFound(tier: string, files: Readonly<Record<string, string>>): readonly Position[] {
  return inScratch(files, (folder) => {
    const linter = new Linter({ configType: 'flat', cwd: folder });
    const host: Linter.Config = {
      files: TYPESCRIPT_FILES,
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { projectService: true, tsconfigRootDir: folder },
      },
      plugins: { '@typescript-eslint': tseslint.plugin },
    };
    const all: readonly unknown[] = [host, ...entriesOf(tier)];
    const config = all.filter(isLinterConfig);
    return Object.entries(files).flatMap(([name, text]) =>
      linter
        .verify(text, config, { filename: path.join(folder, 'src', name) })
        .flatMap((message): readonly Position[] =>
          message.ruleId === RULE_ID ? [[name, message.line, message.column]] : [],
        ),
    );
  });
}

function oxlintFileText(name: string): string {
  return readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
}

describe('strict-type-checked strict-boolean-expressions (DL-464)', () => {
  it('[SBP-01] borrowed.typed ends with the rule at error with the repo options and a note with exact code', () => {
    const entry = borrowed.typed.at(-1);
    expect(entry?.id).toBe(RULE_ID);
    expect(entry?.level).toBe('error');
    expect(repoOptions()).toBeDefined();
    expect(entry?.options).toStrictEqual([repoOptions()]);
    expect(entry?.note).toContain('`if (items.length > 0)`');
    expect(borrowed.typed.filter((rule) => rule.id === RULE_ID)).toHaveLength(1);
    expect(borrowed.recommended.some((rule) => rule.id === RULE_ID)).toBe(false);
  });

  it('[SBP-02] the TypeScript-only entry of strict-type-checked enables the rule with the repo options', () => {
    const strict = entriesOf('strict-type-checked').at(-1);
    expect(strict?.name).toBe('@better-effect/strict-type-checked/typescript');
    expect(strict?.files).toStrictEqual(TYPESCRIPT_FILES);
    expect(typescriptRules('strict-type-checked')[RULE_ID]).toStrictEqual(['error', repoOptions()]);
    expect(allRuleKeys('strict-type-checked').filter((id) => id === RULE_ID)).toHaveLength(1);
  });

  it('[SBP-03][regression] recommended, recommended-type-checked, strict, migrate-from-effect, adopt, every oxlint render and both oxlint JSON files do not name the rule', () => {
    for (const tier of OTHER_TIERS) {
      expect(allRuleKeys(tier), tier).not.toContain(RULE_ID);
    }
    for (const tier of ALL_TIERS) {
      expect(renderOxlintPreset(tier), tier).not.toContain(RULE_NAME);
    }
    for (const name of OXLINT_PRESET_FILES) {
      expect(oxlintFileText(name), name).not.toContain(RULE_NAME);
    }
  });

  it('[SBP-04] the catalogue row is a built borrowed type-aware row in strict-type-checked only, with a one-action message', () => {
    const row = rowOf(RULE_NAME);
    expect(row).toMatchObject({
      kind: 'borrowed',
      status: 'built',
      needs: 'types',
      engine: 'L2',
      fix: 'none',
      severity: 'error',
      presets: ['strict-type-checked'],
    });
    expect(Object.keys(row?.messages ?? {})).toStrictEqual(['found']);
    expect(row?.messages['found']?.fix).toContain('if (items.length > 0)');
    const rows = [row].filter((entry) => entry !== undefined);
    expect(rows).toHaveLength(1);
    expect(checkFixFormat(rows, loadApiReports())).toStrictEqual([]);
  });

  it(
    '[SBP-05] ESLint with strict-type-checked reports a length test and a string test at 2:7, and passes explicit comparisons and a nullable object',
    () => {
      expect(eslintFound('strict-type-checked', INVALID)).toStrictEqual([
        ['count.ts', 2, 7],
        ['named.ts', 2, 7],
      ]);
      expect(eslintFound('strict-type-checked', { 'explicit.ts': EXPLICIT })).toStrictEqual([]);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[SBP-06][regression] exceptional: recommended-type-checked does not report the same invalid source',
    () => {
      expect(eslintFound('recommended-type-checked', INVALID)).toStrictEqual([]);
    },
    CASE_TIMEOUT_MS,
  );
});
