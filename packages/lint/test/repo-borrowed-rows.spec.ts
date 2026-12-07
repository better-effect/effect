import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { BORROWED_ROWS } from '../src/catalogue/borrowed.ts';
import { changedBlocks } from '../src/repo/changed-blocks.ts';

const STRICT_BOOLEAN = '@typescript-eslint/strict-boolean-expressions';
const MODULE_STATE = 'local/no-module-state';
const EXPORT_ALL = 'local/no-export-all';
const SRC: readonly string[] = ['packages/*/src/**/*.ts'];
const KERNEL: readonly string[] = ['packages/kernel/**'];
const TOOL_SCRIPTS: readonly string[] = ['tools/scripts/**/*.ts'];
const TOOL_TESTS: readonly string[] = ['tools/scripts/test/**'];
const TEST: readonly string[] = ['**/test/**', '**/*.spec.ts'];
const GLOB_CHARACTERS: readonly string[] = ['*', '?', '{', '['];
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
const TEST_FILE_OFFS: readonly string[] = [
  'forward-signal',
  'name-your-ops',
  'no-effect-data-shape',
  'no-floating-op',
  'no-ignored-outcome',
  'no-instanceof-failure',
  'no-name-class-mismatch',
  'no-nonexhaustive-switch',
  'no-orphan-promise',
  'no-promise-all-in-op',
  'no-shared-op-state',
  'no-underscore-tag',
];

const fieldOf = (found: object | undefined, key: string): unknown =>
  found === undefined ? undefined : Reflect.get(found, key);

const listOf = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const settingsOf = (found: object | undefined): readonly object[] =>
  listOf(fieldOf(found, 'internal')).filter(
    (entry): entry is object => typeof entry === 'object' && entry !== null,
  );

const borrowedRow = (id: string): object | undefined =>
  BORROWED_ROWS.find((candidate) => candidate.id === id);

const filesOf = (setting: object): readonly unknown[] => listOf(fieldOf(setting, 'files'));

const ruleNames = (blocks: readonly { readonly rules: object }[]): readonly string[] =>
  blocks.flatMap((block) => Object.keys(block.rules));

describe('[repo-borrowed-rows][DL-224] the rows hold what changed-lint listed by hand', () => {
  it('[BR-1] local/no-module-state is an eslint-only row that is on for the sources and off for the kernel', () => {
    const found = borrowedRow(MODULE_STATE);
    expect(fieldOf(found, 'host')).toEqual(['eslint']);
    expect(settingsOf(found)).toEqual([
      { gate: 'changed', level: 'error', files: SRC },
      { gate: 'changed', level: 'off', files: KERNEL },
    ]);
  });

  it('[BR-2] strict-boolean-expressions carries the eight options of the gate and is off for tools/scripts/test', () => {
    const found = borrowedRow(STRICT_BOOLEAN);
    expect(fieldOf(found, 'host')).toEqual(['eslint']);
    const [first, second, ...rest] = settingsOf(found);
    expect(rest).toEqual([]);
    expect(first).toMatchObject({
      gate: 'changed',
      level: 'error',
      options: [STRICT_BOOLEAN_OPTIONS],
    });
    expect(filesOf(first ?? {})).toEqual([...SRC, ...TOOL_SCRIPTS]);
    expect(second).toMatchObject({ gate: 'changed', level: 'off', files: TOOL_TESTS });
  });

  it('[BR-3] the 12 test-file offs are both-gate off settings for the test globs with a reason', () => {
    const withOff = CATALOGUE.filter((candidate) =>
      settingsOf(candidate).some(
        (setting) =>
          fieldOf(setting, 'gate') === 'both' &&
          fieldOf(setting, 'level') === 'off' &&
          JSON.stringify(filesOf(setting)) === JSON.stringify(TEST),
      ),
    );
    expect(withOff.map((candidate) => candidate.id).sort()).toEqual(TEST_FILE_OFFS);
    for (const candidate of withOff) {
      const reasons = settingsOf(candidate)
        .filter((setting) => fieldOf(setting, 'gate') === 'both')
        .map((setting) => fieldOf(setting, 'reason'));
      for (const reason of reasons) {
        expect(typeof reason === 'string' && reason !== '', candidate.id).toBe(true);
      }
    }
  });

  it('[BR-4] [regression] the no-generic-error file offs stay root-only and name exact files', () => {
    const offs = settingsOf(
      CATALOGUE.find((candidate) => candidate.id === 'no-generic-error'),
    ).filter((setting) => fieldOf(setting, 'level') === 'off');
    expect(offs.length).toBeGreaterThan(0);
    for (const setting of offs) {
      expect(fieldOf(setting, 'gate')).toBe('root');
      const files = filesOf(setting);
      expect(files.length).toBeGreaterThan(20);
      for (const file of files) {
        expect(
          typeof file === 'string' && GLOB_CHARACTERS.every((mark) => !file.includes(mark)),
        ).toBe(true);
      }
    }
  });

  it('[BR-5] local/no-export-all has a root setting for oxlint and a changed setting for eslint', () => {
    const settings = settingsOf(borrowedRow(EXPORT_ALL));
    expect(settings).toContainEqual(
      expect.objectContaining({ gate: 'root', level: 'error', hosts: ['oxlint'] }),
    );
    expect(settings).toContainEqual(
      expect.objectContaining({ gate: 'changed', level: 'error', hosts: ['eslint'] }),
    );
  });

  it('[BR-6] changedBlocks returns blocks for eslint only and no setting of the root gate, also with no extra rows', () => {
    const names = ruleNames(changedBlocks([]));
    expect(names).toEqual(expect.arrayContaining([MODULE_STATE, STRICT_BOOLEAN, EXPORT_ALL]));
    expect(names.filter((name) => name.startsWith('typescript/'))).toEqual([]);
    expect(names).not.toContain('@typescript-eslint/no-explicit-any');
    expect(names).not.toContain('@better-effect/no-duplicate-error-name');
    expect(names.length).toBeGreaterThan(0);
  });
});
