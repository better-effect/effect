import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { BORROWED_ROWS } from '../src/catalogue/borrowed.ts';
import type { RuleRow } from '../src/repo/rule-blocks.ts';

const STRICT_BOOLEAN = '@typescript-eslint/strict-boolean-expressions';
const MODULE_STATE = 'local/no-module-state';
const EXPORT_ALL = 'local/no-export-all';
const FILE_WIDE = 'local/no-file-wide-disable';
const ABUSIVE = 'unicorn/no-abusive-eslint-disable';
const SRC: readonly string[] = ['packages/*/src/**/*.ts'];
const TOOL_PACKAGE_SRC: readonly string[] = ['packages/tools/*/src/**/*.ts'];
const KERNEL: readonly string[] = ['packages/kernel/**'];
const TOOL_SCRIPTS: readonly string[] = ['tools/scripts/**/*.ts'];
const TOOL_TESTS: readonly string[] = ['tools/scripts/test/**'];
const TOOLS: readonly string[] = ['tools/**/*.ts'];
const EVERY_TS: readonly string[] = ['**/*.ts'];
const STRICT_BOOLEAN_OPTIONS = {
  allowString: false,
  allowNumber: false,
  allowNullableObject: true,
  allowNullableBoolean: false,
  allowNullableString: false,
  allowNullableNumber: false,
  allowNullableEnum: false,
  allowAny: false,
};
const NINE_BORROWED: readonly (readonly [string, readonly unknown[]])[] = [
  ['no-empty', [{ allowEmptyCatch: false }]],
  ['consistent-type-imports', [{ prefer: 'type-imports', fixStyle: 'separate-type-imports' }]],
  ['no-eval', []],
  ['no-new-func', []],
  ['no-unsafe-finally', []],
  ['no-async-promise-executor', []],
  ['no-namespace', []],
  ['no-misused-promises', []],
  ['no-floating-promises', [{ ignoreVoid: false, ignoreIIFE: false }]],
];
const ROOT_OFF_RULES: readonly string[] = [
  'forward-signal',
  'name-your-ops',
  'no-effect-data-shape',
  'no-floating-op',
  'no-generic-error',
  'no-ignored-outcome',
  'no-instanceof-failure',
  'no-name-class-mismatch',
  'no-nonexhaustive-switch',
  'no-orphan-promise',
  'no-promise-all-in-op',
  'no-shared-op-state',
  'no-underscore-tag',
];
const rowOf = (id: string): RuleRow | undefined =>
  [...BORROWED_ROWS, ...CATALOGUE].find((candidate) => candidate.id === id);

describe('[repo-borrowed-rows][DL-224] the rows hold what changed-lint listed by hand', () => {
  it('[BR-1] local/no-module-state is an eslint-only row that is on for the sources and off for the kernel', () => {
    const found = rowOf(MODULE_STATE);
    expect(found?.host).toEqual(['eslint']);
    expect(found?.internal).toMatchObject([
      { gate: 'changed', level: 'error', files: [...SRC, ...TOOL_PACKAGE_SRC] },
      { gate: 'changed', level: 'off', files: KERNEL },
    ]);
    expect(found?.internal).toHaveLength(2);
  });

  it('[BR-2] strict-boolean-expressions carries the eight options of the gate and is off for tools/scripts/test', () => {
    const found = rowOf(STRICT_BOOLEAN);
    expect(found?.host).toEqual(['eslint']);
    expect(found?.internal).toMatchObject([
      {
        gate: 'changed',
        level: 'error',
        files: [...SRC, ...TOOL_PACKAGE_SRC, ...TOOL_SCRIPTS],
        options: [STRICT_BOOLEAN_OPTIONS],
      },
      { gate: 'changed', level: 'off', files: TOOL_TESTS },
    ]);
    expect(found?.internal).toHaveLength(2);
  });

  it('[BR-3] local/no-export-all has a root setting for oxlint and a changed setting for eslint', () => {
    const found = rowOf(EXPORT_ALL);
    expect([...(found?.host ?? [])].toSorted()).toEqual(['eslint', 'oxlint']);
    expect(found?.internal).toMatchObject([
      { gate: 'root', level: 'error', hosts: ['oxlint'] },
      { gate: 'changed', level: 'error' },
    ]);
  });

  it('[BR-4] each of the nine borrowed rules has a changed setting at error with its options', () => {
    const found = NINE_BORROWED.map(([id]) => [
      id,
      (rowOf(id)?.internal ?? [])
        .filter((setting) => setting.gate === 'changed')
        .map((setting) => [setting.level, setting.options ?? []]),
    ]);
    expect(found).toEqual(NINE_BORROWED.map(([id, options]) => [id, [['error', options]]]));
  });

  it('[BR-5][regression] the test-file offs and the generic-error offs are root settings only', () => {
    for (const id of ROOT_OFF_RULES) {
      const offs = (rowOf(id)?.internal ?? []).filter((setting) => setting.level === 'off');
      expect(offs.length, id).toBeGreaterThan(0);
      expect(
        offs.filter((setting) => setting.gate !== 'root'),
        id,
      ).toEqual([]);
    }
  });

  it('[BR-8] local/no-file-wide-disable is an oxlint-only row with one root setting for the sources and tools and no changed setting', () => {
    const found = rowOf(FILE_WIDE);
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([
      { gate: 'root', level: 'error', files: [...SRC, ...TOOLS] },
    ]);
    expect(found?.internal).toHaveLength(1);
  });

  it('[BR-9] unicorn/no-abusive-eslint-disable is an oxlint-only row at error for every ts file', () => {
    const found = rowOf(ABUSIVE);
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([{ gate: 'root', level: 'error', files: EVERY_TS }]);
    expect(found?.internal).toHaveLength(1);
  });
});
