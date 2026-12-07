import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { CATALOGUE } from '../src/catalogue.ts';
import { BORROWED_ROWS } from '../src/catalogue/borrowed.ts';
import { changedBlocks } from '../src/repo/changed-blocks.ts';
import type { RuleRow } from '../src/repo/rule-blocks.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const STRICT_BOOLEAN = '@typescript-eslint/strict-boolean-expressions';
const MODULE_STATE = 'local/no-module-state';
const EXPORT_ALL = 'local/no-export-all';
const SRC: readonly string[] = ['packages/*/src/**/*.ts'];
const KERNEL: readonly string[] = ['packages/kernel/**'];
const TOOL_SCRIPTS: readonly string[] = ['tools/scripts/**/*.ts'];
const TOOL_TESTS: readonly string[] = ['tools/scripts/test/**'];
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
const ROOT_ONLY: readonly string[] = [
  '@typescript-eslint/no-explicit-any',
  'complexity',
  'max-depth',
];
const SCOPED_RULE = 'x/scoped';
const SCOPED_OPTIONS = { depth: 2 };
const SCOPED_ROW: RuleRow = {
  id: SCOPED_RULE,
  host: ['eslint'],
  internal: [
    { gate: 'changed', level: 'error', files: SRC, options: [SCOPED_OPTIONS] },
    { gate: 'changed', level: 'off', files: KERNEL },
    { gate: 'root', level: 'warn', files: TOOL_SCRIPTS },
  ],
};
const ERROR = 2;
const OFF = 0;

const rowOf = (id: string): RuleRow | undefined =>
  [...BORROWED_ROWS, ...CATALOGUE].find((candidate) => candidate.id === id);

const namesIn = (blocks: readonly { readonly rules: object }[]): readonly string[] =>
  blocks.flatMap((block) => Object.keys(block.rules));

async function scopedEntryAt(file: string): Promise<unknown> {
  const blocks: readonly Linter.Config[] = changedBlocks([SCOPED_ROW]).flatMap((block) => {
    const entry = block.rules[SCOPED_RULE];
    if (entry === undefined) return [];
    const rules: Linter.RulesRecord = {};
    Object.assign(rules, { [SCOPED_RULE]: entry });
    return [{ ...(block.files === undefined ? {} : { files: [...block.files] }), rules }];
  });
  const host: Linter.Config = {
    files: ['**/*.ts'],
    plugins: {
      x: {
        rules: {
          scoped: {
            meta: { schema: [{ type: 'object', properties: { depth: { type: 'number' } } }] },
            create: () => ({}),
          },
        },
      },
    },
  };
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [host, ...blocks],
  });
  const config: unknown = await eslint.calculateConfigForFile(path.join(ROOT, file));
  const rules: unknown = Reflect.get(Object(config), 'rules');
  const found: unknown = Reflect.get(Object(rules), SCOPED_RULE);
  return found;
}

describe('[repo-borrowed-rows][DL-224] the rows hold what changed-lint listed by hand', () => {
  it('[BR-1] local/no-module-state is an eslint-only row that is on for the sources and off for the kernel', () => {
    const found = rowOf(MODULE_STATE);
    expect(found?.host).toEqual(['eslint']);
    expect(found?.internal).toMatchObject([
      { gate: 'changed', level: 'error', files: SRC },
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
        files: [...SRC, ...TOOL_SCRIPTS],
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

  it('[BR-6] changedBlocks gives the eslint blocks of the changed gate, also with no extra rows', () => {
    const names = namesIn(changedBlocks([]));
    expect(names).toEqual(expect.arrayContaining([MODULE_STATE, STRICT_BOOLEAN, EXPORT_ALL]));
    expect(names.filter((name) => name.startsWith('typescript/'))).toEqual([]);
    expect(names.filter((name) => ROOT_ONLY.includes(name))).toEqual([]);
    expect(names).not.toContain(SCOPED_RULE);
  });

  it('[BR-6] an extra row is on for its files with its options, and a later changed setting wins', async () => {
    const severityAt = async (file: string): Promise<unknown> => {
      const entry = await scopedEntryAt(file);
      return Array.isArray(entry) ? Reflect.get(entry, 0) : entry;
    };
    expect(await scopedEntryAt('packages/core/src/a.ts')).toEqual([ERROR, SCOPED_OPTIONS]);
    expect(await severityAt('packages/kernel/src/a.ts')).toBe(OFF);
    expect(await severityAt('tools/scripts/a.ts')).toBeUndefined();
  });

  it('[BR-7] an extra row with an unknown gate is refused with a message that names the row', () => {
    const bad = { id: 'x/bad', host: ['eslint'], internal: [{ gate: 'both', level: 'error' }] };
    expect(() => {
      Reflect.apply(changedBlocks, undefined, [[bad]]);
    }).toThrow(/x\/bad.*unknown gate/u);
  });
});
