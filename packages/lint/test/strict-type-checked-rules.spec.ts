import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { configs, renderOxlintPreset } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';
import { STRICT_TYPE_CHECKED_EXPECTED } from './support/strict-type-checked-expected.ts';

const PREFIX = '@typescript-eslint/';
const TIER = 'strict-type-checked';
const OTHER_TIERS = [
  'recommended',
  'strict',
  'recommended-type-checked',
  'migrate-from-effect',
  'adopt',
] as const;
const NEW_RULE_COUNT = 65;
const NEW_NAMES = STRICT_TYPE_CHECKED_EXPECTED.map((rule) => rule.id);
const NEW_IDS = NEW_NAMES.map((name) => `${PREFIX}${name}`);
const IMPLIED_EVAL_ID = `${PREFIX}no-implied-eval`;
const NAMING_ID = `${PREFIX}naming-convention`;
const STRICT_BOOLEAN_ID = `${PREFIX}strict-boolean-expressions`;
const EXTRA_IDS = [
  'switch-exhaustiveness-check',
  'no-unsafe-type-assertion',
  'promise-function-async',
  'prefer-readonly',
  'no-shadow',
].map((name) => `${PREFIX}${name}`);
const DEVIATIONS: ReadonlyMap<string, readonly unknown[]> = new Map([
  [`${PREFIX}no-confusing-void-expression`, [{ ignoreArrowShorthand: true }]],
  [`${PREFIX}no-floating-promises`, [{ ignoreVoid: false, ignoreIIFE: false }]],
]);
const TYPESCRIPT_FILES = ['**/*.ts'];
const TSCONFIG = {
  compilerOptions: { strict: true, module: 'nodenext', noEmit: true },
  include: ['*.ts'],
};
const DECLARE_LOG = 'declare function log(n: number): void;\n';
const VOID_SOURCES = {
  'callback.ts': `${DECLARE_LOG}export const run = (): void => log(1);\n`,
  'value.ts': `${DECLARE_LOG}export const value = log(1);\n`,
};
const ANY_SOURCES = {
  'any.ts': 'export const x: any = 1;\n',
  'read.ts': 'declare const raw: any;\nexport function read(): string {\n  return raw;\n}\n',
};

type Found = readonly (readonly [rule: string, file: string, line: number])[];

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

function entryOf(value: unknown): readonly unknown[] {
  const entry: readonly unknown[] = Array.isArray(value) ? value : [value];
  return entry;
}

function stockRules(): ReadonlyMap<string, readonly unknown[]> {
  const out = new Map<string, readonly unknown[]>();
  for (const block of tseslint.configs.strictTypeChecked) {
    const found: unknown = block.rules;
    const rules: Readonly<Record<string, unknown>> = isRecord(found) ? found : {};
    for (const [id, value] of Object.entries(rules)) {
      if (!id.startsWith(PREFIX)) continue;
      const entry = entryOf(value);
      if (entry[0] === 'off' || entry[0] === 0) out.delete(id);
      else out.set(id, entry);
    }
  }
  return out;
}

function tierRules(): ReadonlyMap<string, readonly unknown[]> {
  const out = new Map<string, readonly unknown[]>();
  for (const { files, rules } of configs[TIER]) {
    if (files === undefined) continue;
    for (const [id, value] of Object.entries(rules)) out.set(id, entryOf(value));
  }
  return out;
}

function inScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'be-lint-strict-type-checked-')));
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

function eslintFound(files: Readonly<Record<string, string>>, names: readonly string[]): Found {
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
    const all: readonly unknown[] = [host, ...configs[TIER]];
    const config = all.filter(isLinterConfig);
    return Object.entries(files).flatMap(([file, text]) =>
      linter
        .verify(text, config, { filename: path.join(folder, file) })
        .flatMap((message): Found => {
          const rule = message.ruleId?.replace(PREFIX, '') ?? '';
          return names.includes(rule) ? [[rule, file, message.line]] : [];
        }),
    );
  });
}

describe('strict-type-checked rules', () => {
  it('[STC-01] borrowed.typed holds each new rule once, in table order between no-implied-eval and naming-convention, at error and with a note', () => {
    const ids = borrowed.typed.map((rule) => rule.id);
    expect(NEW_IDS).toHaveLength(NEW_RULE_COUNT);
    expect(ids.slice(ids.indexOf(IMPLIED_EVAL_ID) + 1, ids.indexOf(NAMING_ID))).toStrictEqual(
      NEW_IDS,
    );
    for (const id of NEW_IDS) {
      const found = borrowed.typed.filter((rule) => rule.id === id);
      expect(found, id).toHaveLength(1);
      expect(found[0]?.level, id).toBe('error');
      expect((found[0]?.note ?? '').length, id).toBeGreaterThan(20);
    }
  });

  it('[STC-02] the TypeScript-only entries enable every rule of the installed typescript-eslint strictTypeChecked, and the own entry adds only the named extras', () => {
    const stock = [...stockRules().keys()];
    const held = tierRules();
    expect(stock.length).toBeGreaterThan(0);
    expect(stock.filter((id) => !held.has(id))).toStrictEqual([]);
    const own = configs[TIER].at(-1);
    expect(own?.name).toBe('@better-effect/strict-type-checked/typescript');
    const ownKeys = Object.keys(own?.rules ?? {});
    const known = new Set([...stock, ...EXTRA_IDS, NAMING_ID, STRICT_BOOLEAN_ID]);
    expect(ownKeys.filter((id) => !known.has(id))).toStrictEqual([]);
    expect(EXTRA_IDS.filter((id) => !ownKeys.includes(id))).toStrictEqual([]);
  });

  it('[STC-03] each rule of strictTypeChecked is at error with the stock options, except the two deviations', () => {
    const stock = stockRules();
    const held = tierRules();
    expect([...DEVIATIONS.keys()].filter((id) => !stock.has(id))).toStrictEqual([]);
    const expected = Object.fromEntries(
      [...stock].map(([id, entry]) => [id, ['error', ...(DEVIATIONS.get(id) ?? entry.slice(1))]]),
    );
    const found = Object.fromEntries([...stock.keys()].map((id) => [id, held.get(id)]));
    expect(found).toStrictEqual(expected);
  });

  it('[STC-04] ESLint accepts an arrow function that returns a void call and reports a void call used as a value', () => {
    expect(eslintFound(VOID_SOURCES, ['no-confusing-void-expression'])).toStrictEqual([
      ['no-confusing-void-expression', 'value.ts', 2],
    ]);
  });

  it('[STC-05] each new rule has one built borrowed catalogue row that lists only strict-type-checked', () => {
    for (const { id, types } of STRICT_TYPE_CHECKED_EXPECTED) {
      expect(
        CATALOGUE.filter((row) => row.id === id),
        id,
      ).toHaveLength(1);
      const row = rowOf(id);
      expect(row, id).toMatchObject({
        kind: 'borrowed',
        status: 'built',
        severity: 'error',
        fix: 'none',
        needs: types ? 'types' : 'syntax',
        engine: types ? 'l2' : 'l1',
      });
      expect(row?.presets, id).toStrictEqual([TIER]);
      expect(Object.keys(row?.messages ?? {}), id).toStrictEqual(['found']);
      const what = row?.messages['found']?.what ?? '';
      expect(what.trim(), id).not.toBe('');
      expect(what.trimEnd().endsWith('.'), id).toBe(false);
    }
  });

  it('[STC-06][regression] no other preset and no oxlint render holds a new rule', () => {
    expect(NEW_NAMES).toHaveLength(NEW_RULE_COUNT);
    for (const tier of OTHER_TIERS) {
      const held = new Set(configs[tier].flatMap((entry) => Object.keys(entry.rules)));
      expect(
        NEW_IDS.filter((id) => held.has(id)),
        tier,
      ).toStrictEqual([]);
    }
    for (const tier of [...OTHER_TIERS, TIER] as const) {
      const text = renderOxlintPreset(tier);
      const rendered = NEW_NAMES.filter(
        (name) => text.includes(`"${PREFIX}${name}"`) || text.includes(`"typescript/${name}"`),
      );
      expect(rendered, tier).toStrictEqual([]);
    }
  });

  it('[STC-07] ESLint reports an explicit any and the return of an any value', () => {
    expect(eslintFound(ANY_SOURCES, ['no-explicit-any', 'no-unsafe-return'])).toStrictEqual([
      ['no-explicit-any', 'any.ts', 1],
      ['no-explicit-any', 'read.ts', 1],
      ['no-unsafe-return', 'read.ts', 3],
    ]);
  });
});
