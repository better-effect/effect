import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from '@rstest/core';
import { ruleOf, runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTaggedErrorRule } from '../../src/rules/migrate-tagged-error.ts';
import { noNonexhaustiveSwitchRule } from '../../src/rules/no-nonexhaustive-switch.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const TWO_CLASSES = lines(
  "class A extends NamedError('A')<{ readonly message: string }> {}",
  "class B extends NamedError('B')<{ readonly message: string }> {}",
);

const hiddenBy = (declaration: string): string =>
  lines(
    TWO_CLASSES,
    'type Failure = A | B;',
    'export const outer = () => {',
    `  ${declaration}`,
    "  return (error: Failure) => error._tag === 'A';",
    '};',
  );

const valid: ValidCase[] = [
  {
    name: '[TAL-01][regression] a local type alias hides the top-level failure alias',
    code: hiddenBy('type Failure = { readonly _tag: string };'),
  },
  {
    name: '[TAL-02][regression] a local interface hides the top-level failure alias',
    code: hiddenBy('interface Failure { readonly _tag: string }'),
  },
  {
    name: '[TAL-03][regression] a type parameter hides the top-level failure alias',
    code: lines(
      TWO_CLASSES,
      'type Failure = A | B;',
      'export const read = <Failure extends { readonly _tag: string }>(error: Failure) =>',
      "  error._tag === 'A';",
    ),
  },
  {
    name: '[TAL-04][regression] a failure union with undefined is left alone',
    code: lines(
      TWO_CLASSES,
      'type Failure = A | B | undefined;',
      "export const read = (error: Failure) => error?._tag === 'A';",
    ),
  },
  {
    name: '[TAL-05][regression] an alias cycle ends and is left alone',
    code: lines(
      TWO_CLASSES,
      'type Left = A | Right;',
      'type Right = Left;',
      "export const read = (error: Left) => error._tag === 'A';",
    ),
  },
];

const readers = (key: string): string =>
  lines(
    TWO_CLASSES,
    'export type Failure = A | B;',
    `export const isA = (error: Failure) => error.${key} === 'A';`,
    `export const isB = (error: Failure) => error.${key} === 'B';`,
  );

const invalid: InvalidCase[] = [
  {
    name: '[TAL-06][regression] an exported alias is read in two functions of the file',
    code: readers('_tag'),
    errors: [report('autoErrorTagRead'), report('autoErrorTagRead')],
    output: readers('name'),
  },
];

runRuleCases(
  'migrate-tagged-error',
  migrateTaggedErrorRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

const statusSwitch = (key: string, fallback: readonly string[]): string =>
  lines(
    TWO_CLASSES,
    'export type Failure = A | B;',
    'export const status = (error: Failure): number => {',
    `  switch (error.${key}) {`,
    "    case 'A':",
    '      return 400;',
    "    case 'B':",
    '      return 500;',
    ...fallback,
    '  }',
    '};',
  );

const BEFORE = statusSwitch('_tag', []);
const AFTER = statusSwitch('name', ['    default:', '      return error satisfies never;']);

const compat = eslintCompatPlugin({
  meta: { name: 'better-effect-lint-alias-scope' },
  rules: {
    'migrate-tagged-error': migrateTaggedErrorRule,
    'no-nonexhaustive-switch': noNonexhaustiveSwitchRule,
  },
});

const configOf = (rules: Linter.RulesRecord): Linter.Config[] => [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: {
      h: {
        rules: {
          'migrate-tagged-error': ruleOf(compat, 'migrate-tagged-error'),
          'no-nonexhaustive-switch': ruleOf(compat, 'no-nonexhaustive-switch'),
        },
      },
    },
    rules,
  },
];

const FILE = { filename: 'src/failure.ts' };

describe('migrated tag switch over a union alias', () => {
  it('[TAL-07][regression] the default chain ends the switch in an exhaustive default', () => {
    const result = new Linter().verifyAndFix(
      BEFORE,
      configOf({ 'h/migrate-tagged-error': 'error', 'h/no-nonexhaustive-switch': 'error' }),
      FILE,
    );

    expect(result.output).toBe(AFTER);
    expect(result.messages).toStrictEqual([]);
  });

  it('[TAL-08][regression] closeTagSwitch writes the exhaustive default without the other rule', () => {
    const result = new Linter().verifyAndFix(
      BEFORE,
      configOf({ 'h/migrate-tagged-error': ['error', { closeTagSwitch: true }] }),
      FILE,
    );
    const left = new Linter().verify(
      result.output,
      configOf({ 'h/no-nonexhaustive-switch': 'error' }),
      FILE,
    );

    expect(result.output).toBe(AFTER);
    expect(left).toStrictEqual([]);
  });
});
