import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { rowOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { configs, renderOxlintPreset } from '../src/presets.ts';
import type { FlatConfigEntry, RuleEntry } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';
import { STRICT_TYPE_CHECKED_EXPECTED } from './support/strict-type-checked-expected.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const TYPE_CHECKED_TIERS = ['recommended-type-checked', 'strict-type-checked'] as const;
const TYPESCRIPT_FILES = ['**/*.ts'];
const PREFIX = '@typescript-eslint/';
const OTHER_TIERS = ['recommended', 'strict', 'migrate-from-effect', 'adopt'] as const;
const OXLINT_PRESET_FILES = ['recommended', 'migrate-from-effect'] as const;
const PROMISE_IDS = [`${PREFIX}no-floating-promises`, `${PREFIX}no-misused-promises`];
const SWITCH_OPTIONS = {
  considerDefaultExhaustiveForUnions: false,
  requireDefaultForNonUnion: false,
};

const SEVEN: readonly (readonly [string, readonly unknown[]])[] = [
  ['await-thenable', []],
  ['return-await', ['error-handling-correctness-only']],
  ['only-throw-error', []],
  ['prefer-promise-reject-errors', []],
  ['use-unknown-in-catch-callback-variable', []],
  ['switch-exhaustiveness-check', [SWITCH_OPTIONS]],
  ['no-implied-eval', []],
];
const SEVEN_IDS = SEVEN.map(([name]) => `${PREFIX}${name}`);
const STRICT_IDS = STRICT_TYPE_CHECKED_EXPECTED.map((rule) => `${PREFIX}${rule.id}`);
const NAMING_ID = `${PREFIX}naming-convention`;
const ASSERTION_ID = `${PREFIX}no-unsafe-type-assertion`;
const STRICT_BOOLEAN_ID = `${PREFIX}strict-boolean-expressions`;

const SWITCH_HEAD =
  "type Kind = 'a' | 'b';\n\nexport function size(kind: Kind): number {\n  switch (kind) {\n    case 'a':\n      return 1;\n";
const VIOLATIONS: Readonly<Record<string, string>> = {
  'await-op.ts':
    'declare const someOp: () => string;\n\nexport async function run(): Promise<void> {\n  await someOp;\n}\n',
  'return-await.ts':
    'export async function load(): Promise<number> {\n  try {\n    return Promise.resolve(1);\n  } catch {\n    return 0;\n  }\n}\n',
  'only-throw-error.ts': "export function broken(): never {\n  throw 'broken';\n}\n",
  'reject-error.ts': "export const rejected = Promise.reject('broken');\n",
  'catch-unknown.ts': 'export const handled = Promise.resolve(1).catch((error) => error);\n',
  'switch-union.ts': `${SWITCH_HEAD}    default:\n      return 0;\n  }\n}\n`,
  'implied-eval.ts': "export const timer = setTimeout('work()', 1);\n",
};
const SWITCH_OPEN = `${SWITCH_HEAD}  }\n  return 0;\n}\n`;
const CLEAN = [
  "type Kind = 'a' | 'b';",
  '',
  'export async function load(): Promise<number> {',
  '  try {',
  '    return await Promise.resolve(1);',
  '  } catch {',
  '    return 0;',
  '  }',
  '}',
  '',
  'export async function plain(): Promise<number> {',
  '  return Promise.resolve(1);',
  '}',
  '',
  "export function problem(): never {\n  throw new Error('problem');\n}",
  "export const rejected = Promise.reject(new Error('rejected'));",
  'export const handled = Promise.resolve(1).catch((error: unknown) => error);',
  'export const timer = setTimeout(() => undefined, 1);',
  '',
  'export function size(kind: Kind): number {',
  '  switch (kind) {',
  "    case 'a':",
  '      return 1;',
  "    case 'b':",
  '      return 2;',
  '    default:',
  '      return kind satisfies never;',
  '  }',
  '}',
  '',
  'export async function waits(): Promise<void> {',
  '  await Promise.resolve();',
  '}',
  '',
].join('\n');
const PLAIN_RETURN =
  'export async function plain(): Promise<number> {\n  return Promise.resolve(1);\n}\n';
const RETHROW = [
  'declare function run(): void;',
  '',
  'export function work(): void {',
  '  try {',
  '    run();',
  '  } catch (error: unknown) {',
  '    throw error;',
  '  }',
  '}',
  '',
].join('\n');
const STRING_SWITCH = [
  'export function size(name: string): number {',
  '  switch (name) {',
  "    case 'a':",
  '      return 1;',
  '  }',
  '  return 0;',
  '}',
  '',
].join('\n');
const TSCONFIG = {
  compilerOptions: { strict: true, module: 'nodenext', noEmit: true },
  include: ['*.ts'],
};

type Found = readonly (readonly [string, string, number, number])[];

const EXPECTED: Found = [
  ['await-thenable', 'await-op.ts', 4, 3],
  ['only-throw-error', 'only-throw-error.ts', 2, 9],
  ['no-implied-eval', 'implied-eval.ts', 1, 33],
  ['prefer-promise-reject-errors', 'reject-error.ts', 1, 25],
  ['return-await', 'return-await.ts', 3, 12],
  ['switch-exhaustiveness-check', 'switch-union.ts', 4, 11],
  ['use-unknown-in-catch-callback-variable', 'catch-unknown.ts', 1, 50],
];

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

function inScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'be-lint-typed-errors-')));
  try {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(folder, name), text);
    }
    writeFileSync(path.join(folder, 'tsconfig.json'), `${JSON.stringify(TSCONFIG)}\n`);
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function eslintFound(files: Readonly<Record<string, string>>): Found {
  return inScratch(files, (folder) => {
    const linter = new Linter({ configType: 'flat', cwd: folder });
    const host: Linter.Config = {
      files: TYPESCRIPT_FILES,
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: {
          project: path.join(folder, 'tsconfig.json'),
          tsconfigRootDir: folder,
        },
      },
      plugins: { '@typescript-eslint': tseslint.plugin },
    };
    const all: readonly unknown[] = [host, ...entriesOf('strict-type-checked')];
    const config = all.filter(isLinterConfig);
    return Object.entries(files).flatMap(([name, text]) =>
      linter
        .verify(text, config, { filename: path.join(folder, name) })
        .flatMap((message): Found => {
          const rule = message.ruleId?.replace(PREFIX, '');
          return rule === undefined ? [] : [[rule, name, message.line, message.column]];
        }),
    );
  });
}

function sevenOnly(found: Found): Found {
  return found.filter(([rule]) => SEVEN_IDS.includes(`${PREFIX}${rule}`));
}

function byFile(found: Found): Found {
  return found.toSorted((left, right) => left[1].localeCompare(right[1]));
}

describe('typed error rules', () => {
  it('[TE-01] borrowed.typed lists the seven rules after the two promise rules, then the strict-type-checked rules, then naming-convention, then no-unsafe-type-assertion, then strict-boolean-expressions, with levels, options and a note that gives the library reason', () => {
    const ids = borrowed.typed.map((rule) => rule.id);
    expect(ids).toStrictEqual([
      ...PROMISE_IDS,
      ...SEVEN_IDS,
      ...STRICT_IDS,
      NAMING_ID,
      ASSERTION_ID,
      STRICT_BOOLEAN_ID,
    ]);
    for (const [name, options] of SEVEN) {
      const entry = borrowed.typed.find((rule) => rule.id === `${PREFIX}${name}`);
      expect(entry?.level, name).toBe('error');
      expect(entry?.options, name).toStrictEqual(options);
      expect((entry?.note ?? '').length, name).toBeGreaterThan(20);
    }
    const awaitThenable = borrowed.typed.find((rule) => rule.id === `${PREFIX}await-thenable`);
    expect(awaitThenable?.note).toContain('use');
  });

  it('[TE-02] each type-checked tier enables the nine rules with exact options in its TypeScript-only entry, and only strict-type-checked adds the strict rules after them', () => {
    for (const tier of TYPE_CHECKED_TIERS) {
      const entry = entriesOf(tier).at(-1);
      expect(entry?.name, tier).toBe(`@better-effect/${tier}/typescript`);
      expect(entry?.files, tier).toStrictEqual(TYPESCRIPT_FILES);
      const rules = typescriptRules(tier);
      const allKeys = Object.keys(rules);
      expect(allKeys.includes(ASSERTION_ID), tier).toBe(tier === 'strict-type-checked');
      expect(allKeys.includes(STRICT_BOOLEAN_ID), tier).toBe(tier === 'strict-type-checked');
      if (tier === 'strict-type-checked') {
        expect(allKeys.at(-1), tier).toBe(STRICT_BOOLEAN_ID);
        expect(allKeys.at(-2), tier).toBe(ASSERTION_ID);
      }
      const keys = allKeys.filter(
        (key) => key !== NAMING_ID && key !== ASSERTION_ID && key !== STRICT_BOOLEAN_ID,
      );
      const nine = PROMISE_IDS.length + SEVEN_IDS.length;
      const added = tier === 'strict-type-checked' ? STRICT_IDS.length : 0;
      expect(keys, tier).toHaveLength(nine + added);
      expect(keys.slice(PROMISE_IDS.length, nine), tier).toStrictEqual(SEVEN_IDS);
      for (const id of PROMISE_IDS) {
        expect(keys.indexOf(id), `${tier}: ${id}`).toBeGreaterThanOrEqual(0);
        expect(keys.indexOf(id), `${tier}: ${id}`).toBeLessThan(keys.indexOf(SEVEN_IDS[0] ?? ''));
      }
      for (const [name, options] of SEVEN) {
        const expected = options.length === 0 ? 'error' : ['error', ...options];
        expect(rules[`${PREFIX}${name}`], `${tier}: ${name}`).toStrictEqual(expected);
      }
    }
  });

  it('[TE-03][regression] recommended, strict, migrate-from-effect, adopt, the oxlint render of both type-checked tiers and both oxlint JSON presets name none of them', () => {
    for (const tier of OTHER_TIERS) {
      const keys = entriesOf(tier).flatMap((entry) => Object.keys(entry.rules));
      for (const id of SEVEN_IDS) expect(keys, `${tier}: ${id}`).not.toContain(id);
    }
    const rendered = [
      ...TYPE_CHECKED_TIERS.map((tier) => renderOxlintPreset(tier)),
      ...OXLINT_PRESET_FILES.map((name) =>
        readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8'),
      ),
    ];
    for (const text of rendered) {
      for (const [name] of SEVEN) expect(text, name).not.toContain(name);
    }
  });

  it('[TE-04] the seven rows are built borrowed type-aware rows listed in both type-checked tiers only', () => {
    for (const [name] of SEVEN) {
      const row = rowOf(name);
      expect(row, name).toMatchObject({
        kind: 'borrowed',
        status: 'built',
        severity: 'error',
        needs: 'types',
        fix: 'none',
        engine: 'L2',
        presets: ['recommended-type-checked', 'strict-type-checked'],
      });
      expect(row?.goal.startsWith('Borrowed:'), name).toBe(true);
      expect(Object.keys(row?.messages ?? {}), name).toStrictEqual(['found']);
      const what = row?.messages['found']?.what ?? '';
      expect(what.trim(), name).not.toBe('');
      expect(what.trimEnd().endsWith('.'), name).toBe(false);
    }
  });

  it('[TE-05] ESLint reports each of the seven violating sources at its position and passes the clean source', () => {
    const found = sevenOnly(eslintFound({ ...VIOLATIONS, 'clean.ts': CLEAN }));
    expect(byFile(found)).toStrictEqual(byFile(EXPECTED));
  });

  it('[TE-06] a union switch that omits a member is reported with a default and without one (DL-340)', () => {
    const found = sevenOnly(eslintFound({ ...VIOLATIONS, 'switch-open.ts': SWITCH_OPEN }));
    const switches = found.filter(([rule]) => rule === 'switch-exhaustiveness-check');
    expect(byFile(switches)).toStrictEqual([
      ['switch-exhaustiveness-check', 'switch-open.ts', 4, 11],
      ['switch-exhaustiveness-check', 'switch-union.ts', 4, 11],
    ]);
  });

  it('[TE-07][regression] return await outside try, a throw of a caught unknown, and a switch over string with no default are accepted (valid)', () => {
    const found = sevenOnly(
      eslintFound({
        'plain.ts': PLAIN_RETURN,
        'rethrow.ts': RETHROW,
        'string-switch.ts': STRING_SWITCH,
      }),
    );
    expect(found).toStrictEqual([]);
  });

  it('[TE-08][regression] an await of a real promise and a union switch that ends in default satisfies never are accepted (valid)', () => {
    expect(CLEAN).toContain('await Promise.resolve()');
    expect(CLEAN).toContain('return kind satisfies never;');
    expect(sevenOnly(eslintFound({ 'clean.ts': CLEAN }))).toStrictEqual([]);
  });

  it('[TE-09] each of the seven ids has exactly one entry in borrowed.typed and in each tier TypeScript-only entry (invalid: a duplicate would fail)', () => {
    const listed = borrowed.typed.map((rule) => rule.id);
    for (const tier of TYPE_CHECKED_TIERS) {
      const enabled = Object.keys(typescriptRules(tier));
      for (const id of SEVEN_IDS) {
        expect(
          listed.filter((candidate) => candidate === id),
          id,
        ).toHaveLength(1);
        expect(
          enabled.filter((candidate) => candidate === id),
          `${tier}: ${id}`,
        ).toHaveLength(1);
      }
    }
  });

  it('[TE-771-1] [regression] unknownInEffectCatch: use-unknown-in-catch-callback-variable reports an untyped .catch parameter', () => {
    const source = VIOLATIONS['catch-unknown.ts'] ?? '';
    expect(source).toBe('export const handled = Promise.resolve(1).catch((error) => error);\n');
    expect(sevenOnly(eslintFound({ 'catch-unknown.ts': source }))).toStrictEqual([
      ['use-unknown-in-catch-callback-variable', 'catch-unknown.ts', 1, 50],
    ]);
  });
});
