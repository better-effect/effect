import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { rowOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { OXLINT_PRESET_FILES, configs, renderOxlintPreset } from '../src/presets.ts';
import type { FlatConfigEntry, RuleEntry } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const RULE_NAME = 'no-unsafe-type-assertion';
const RULE_ID = `@typescript-eslint/${RULE_NAME}`;
const STRICT_BOOLEAN_ID = '@typescript-eslint/strict-boolean-expressions';
const TYPESCRIPT_FILES = ['**/*.ts'];
const CHILD_TIMEOUT_MS = 120_000;
const CASE_TIMEOUT_MS = 180_000;
const OTHER_TIERS = [
  'recommended-type-checked',
  'strict',
  'recommended',
  'migrate-from-effect',
  'adopt',
] as const;
const ALL_TIERS = [...OTHER_TIERS, 'strict-type-checked'] as const;

const NARROWING = 'declare const input: unknown;\n\nexport const name = input as string;\n';
const FROM_ANY = 'declare const loose: any;\n\nexport const text = loose as string;\n';
const CLEAN = [
  'declare const input: string;',
  '',
  'export const widened = input as unknown;',
  "export const literal = 'a' as const;",
  'export const checked = input satisfies string;',
  '',
].join('\n');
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

function allRuleIds(tier: string): readonly string[] {
  return entriesOf(tier).flatMap((entry) => Object.keys(entry.rules));
}

function inScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'be-lint-type-assertion-')));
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

function numberAt(value: unknown, key: string): number {
  const found = isRecord(value) ? value[key] : undefined;
  return typeof found === 'number' ? found : -1;
}

function rslintFound(tier: string, files: Readonly<Record<string, string>>): readonly Position[] {
  const config = [
    `export default [{ files: ${JSON.stringify(TYPESCRIPT_FILES)},`,
    " languageOptions: { parserOptions: { projectService: true } }, plugins: ['@typescript-eslint'],",
    ` rules: ${JSON.stringify(typescriptRules(tier))} }];`,
    '',
  ].join('');
  return inScratch(files, (folder) => {
    writeFileSync(path.join(folder, 'rslint.config.mjs'), config);
    const child = spawnSync(
      path.join(REPO_ROOT, 'node_modules/.bin/rslint'),
      ['--format', 'jsonline', ...Object.keys(files).map((name) => `src/${name}`)],
      { cwd: folder, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS },
    );
    expect(child.error, tier).toBeUndefined();
    return child.stdout
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line): unknown => JSON.parse(line))
      .flatMap((entry): readonly Position[] => {
        if (!isRecord(entry) || entry['ruleName'] !== RULE_ID) return [];
        const start = isRecord(entry['range']) ? entry['range']['start'] : undefined;
        const file = String(entry['filePath']).replace(/^src\//, '');
        return [[file, numberAt(start, 'line'), numberAt(start, 'column')]];
      });
  });
}

function oxlintFileText(name: string): string {
  return readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
}

describe('strict-type-checked no-unsafe-type-assertion', () => {
  it('[UA-01] borrowed.typed holds no-unsafe-type-assertion at error with no options and a note that names decode; borrowed.recommended does not', () => {
    const entry = borrowed.typed.find((rule) => rule.id === RULE_ID);
    expect(entry?.level).toBe('error');
    expect(entry?.options).toStrictEqual([]);
    expect(entry?.note).toContain('decode');
    expect(borrowed.recommended.some((rule) => rule.id === RULE_ID)).toBe(false);
    expect(borrowed.typed.filter((rule) => rule.id === RULE_ID)).toHaveLength(1);
  });

  it('[UA-02][regression] strict-type-checked enables it in its TypeScript-only entry; recommended-type-checked, strict, recommended, migrate-from-effect and adopt do not', () => {
    const strict = entriesOf('strict-type-checked').at(-1);
    expect(strict?.name).toBe('@better-effect/strict-type-checked/typescript');
    expect(strict?.files).toStrictEqual(TYPESCRIPT_FILES);
    expect(typescriptRules('strict-type-checked')[RULE_ID]).toBe('error');
    const others = Object.keys(typescriptRules('strict-type-checked')).filter(
      (id) => id !== STRICT_BOOLEAN_ID,
    );
    expect(others.at(-1)).toBe(RULE_ID);
    expect(allRuleIds('strict-type-checked').filter((id) => id === RULE_ID)).toHaveLength(1);
    for (const tier of OTHER_TIERS) {
      expect(allRuleIds(tier), tier).not.toContain(RULE_ID);
    }
  });

  it('[UA-03] the row is a built borrowed type-aware row with engine l2 and presets exactly strict-type-checked', () => {
    const row = rowOf(RULE_NAME);
    expect(row).toMatchObject({
      kind: 'borrowed',
      status: 'built',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'l2',
      presets: ['strict-type-checked'],
    });
    expect(row?.goal.startsWith('Borrowed:')).toBe(true);
    expect(Object.keys(row?.messages ?? {})).toStrictEqual(['found']);
    const message = row?.messages['found'];
    expect(message?.what.trim()).not.toBe('');
    expect(message?.what.trimEnd().endsWith('.')).toBe(false);
    expect(message?.fix).toContain('decode');
  });

  it(
    '[UA-04] rslint reports a narrowing assertion with strict-type-checked and not with recommended-type-checked',
    () => {
      const only = { 'narrowing-assertion.ts': NARROWING };
      expect(rslintFound('strict-type-checked', only)).toStrictEqual([
        ['narrowing-assertion.ts', 3, 21],
      ]);
      expect(rslintFound('recommended-type-checked', only)).toStrictEqual([]);
    },
    CASE_TIMEOUT_MS,
  );

  it('[UA-05] ESLint reports it at 3:21 with strict-type-checked and not with strict or recommended', () => {
    const only = { 'narrowing-assertion.ts': NARROWING };
    expect(eslintFound('strict-type-checked', only)).toStrictEqual([
      ['narrowing-assertion.ts', 3, 21],
    ]);
    expect(eslintFound('recommended-type-checked', only)).toStrictEqual([]);
    expect(eslintFound('strict', only)).toStrictEqual([]);
    expect(eslintFound('recommended', only)).toStrictEqual([]);
  });

  it('[UA-06][regression] widening, as const and satisfies are accepted (valid)', () => {
    expect(eslintFound('strict-type-checked', { 'clean.ts': CLEAN })).toStrictEqual([]);
  });

  it('[UA-07][regression] the oxlint JSON presets and the oxlint render of every tier name nothing of it', () => {
    for (const name of OXLINT_PRESET_FILES) {
      expect(oxlintFileText(name), name).not.toContain(RULE_NAME);
    }
    for (const tier of ALL_TIERS) {
      expect(renderOxlintPreset(tier), tier).not.toContain(RULE_NAME);
    }
  });

  it(
    '[UA-08] an assertion from any is reported by both hosts (invalid input of the typed host)',
    () => {
      const only = { 'any-assertion.ts': FROM_ANY };
      expect(eslintFound('strict-type-checked', only)).toStrictEqual([['any-assertion.ts', 3, 21]]);
      expect(rslintFound('strict-type-checked', only)).toStrictEqual([['any-assertion.ts', 3, 21]]);
    },
    CASE_TIMEOUT_MS,
  );

  it('[UA-09] the recommended-type-checked TypeScript-only entry does not hold it although borrowed.typed does (exceptional: the row, not the list, decides the tier)', () => {
    expect(borrowed.typed.some((rule) => rule.id === RULE_ID)).toBe(true);
    expect(Object.keys(typescriptRules('recommended-type-checked'))).not.toContain(RULE_ID);
    expect(Object.keys(typescriptRules('strict-type-checked'))).toContain(RULE_ID);
    expect(rowOf(RULE_NAME)?.presets).not.toContain('recommended-type-checked');
  });

  it('[UA-10] [regression] unsafeEffectTypeAssertion: a narrowing as on an unknown input is reported by strict-type-checked', () => {
    expect(
      eslintFound('strict-type-checked', { 'narrowing-assertion.ts': NARROWING }),
    ).toStrictEqual([['narrowing-assertion.ts', 3, 21]]);
  });
});
