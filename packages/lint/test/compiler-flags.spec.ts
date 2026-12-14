import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import type { CatalogueRow, CompilerFlag, CompilerFlagNeed } from '../src/catalogue/row-types.ts';
import { SRC, TS } from '../src/catalogue/globs.ts';
import { rootOff } from '../src/catalogue/internal-settings.ts';
import { filterByCompilerFlags } from '../src/compiler-flags.ts';
import type { LeftOutRule } from '../src/compiler-flags.ts';
import { configs, presets } from '../src/presets.ts';
import type { FlatConfigEntry, PresetRules, RuleEntry } from '../src/presets.ts';

const NULL_RULES: readonly string[] = [
  'no-unnecessary-condition',
  'strict-boolean-expressions',
  'prefer-nullish-coalescing',
];
const NEEDS_NULL_CHECKS: CompilerFlagNeed = { flag: 'strictNullChecks', value: true };
const NEEDS_NO_DECLARATIONS: CompilerFlagNeed = { flag: 'isolatedDeclarations', value: false };
const RETURN_TYPE = '@better-effect/explicit-return-type';

const BASE_ROW: CatalogueRow = {
  id: 'base',
  kind: 'borrowed',
  goal: 'a synthetic row for flag cases',
  severity: 'error',
  needs: 'types',
  fix: 'none',
  engine: 'L2',
  presets: ['strict'],
  host: ['eslint', 'oxlint'],
  internal: [],
  messages: {},
  status: 'built',
  docRow: 'test',
};

type TierMap = Readonly<Record<string, readonly FlatConfigEntry[] | undefined>>;
type RuleMap = Readonly<Record<string, PresetRules | undefined>>;

const tierMap: TierMap = configs;
const presetMap: RuleMap = presets;

function rowNeeding(id: string, requires: readonly CompilerFlagNeed[]): CatalogueRow {
  return Object.assign({}, BASE_ROW, { id, requires });
}

function entryOf(rules: Readonly<Record<string, RuleEntry>>, name = 'entry'): FlatConfigEntry {
  return { name, plugins: {}, rules };
}

function nullRows(): readonly CatalogueRow[] {
  return NULL_RULES.map((id) => rowNeeding(id, [NEEDS_NULL_CHECKS]));
}

function nullEntry(): FlatConfigEntry {
  return entryOf({
    '@typescript-eslint/no-unnecessary-condition': 'error',
    '@typescript-eslint/strict-boolean-expressions': 'warn',
    '@typescript-eslint/prefer-nullish-coalescing': ['error', { ignoreTernaryTests: false }],
    '@better-effect/no-pipe-chains': 'warn',
  });
}

function ruleKeys(entries: readonly FlatConfigEntry[]): readonly string[] {
  return entries.flatMap((entry) => Object.keys(entry.rules));
}

function leftOutBy(flag: CompilerFlag, list: readonly LeftOutRule[]): readonly LeftOutRule[] {
  return list.filter((item) => item.flag === flag);
}

function namesItsFlag(item: LeftOutRule): boolean {
  return item.line.includes(item.flag);
}

function requiresOf(row: CatalogueRow | undefined): unknown {
  const asRecord: Readonly<Record<string, unknown>> = { ...row };
  return asRecord['requires'];
}

describe('compiler flag filter', () => {
  it('[RQ-01] three strictNullChecks rows are left out and listed when the flag is off or missing', () => {
    for (const flags of [{ strictNullChecks: false }, {}]) {
      const result = filterByCompilerFlags([nullEntry()], flags, nullRows());
      expect(ruleKeys(result.entries), JSON.stringify(flags)).toEqual([
        '@better-effect/no-pipe-chains',
      ]);
      expect(result.leftOut.map((item) => item.flag)).toEqual(
        NULL_RULES.map(() => 'strictNullChecks'),
      );
      expect(result.leftOut.map((item) => item.rule)).toEqual([
        '@typescript-eslint/no-unnecessary-condition',
        '@typescript-eslint/strict-boolean-expressions',
        '@typescript-eslint/prefer-nullish-coalescing',
      ]);
      for (const item of result.leftOut) {
        expect(item.line, item.rule).toBe(
          `${item.rule} is left out: it needs strictNullChecks on; set "strictNullChecks": true in compilerOptions to turn it on`,
        );
      }
    }
  });

  it('[RQ-02] they are kept and nothing is listed when the flag is on', () => {
    const entry = nullEntry();
    const result = filterByCompilerFlags([entry], { strictNullChecks: true }, nullRows());
    expect(result.entries).toEqual([entry]);
    expect(result.leftOut).toEqual([]);
  });

  it('[RQ-03] explicit-return-type is kept in strict while isolatedDeclarations is off', () => {
    const result = filterByCompilerFlags(tierMap['strict'] ?? [], { isolatedDeclarations: false });
    expect(ruleKeys(result.entries)).toContain(RETURN_TYPE);
    expect(result.leftOut).toEqual([]);
  });

  it('[RQ-04] it is left out and explained when isolatedDeclarations is on', () => {
    const result = filterByCompilerFlags(tierMap['strict'] ?? [], { isolatedDeclarations: true });
    expect(ruleKeys(result.entries)).not.toContain(RETURN_TYPE);
    expect(result.leftOut).toHaveLength(1);
    const [item] = result.leftOut;
    expect(item?.rule).toBe(RETURN_TYPE);
    expect(item?.flag).toBe('isolatedDeclarations');
    expect(item?.line).toBe(
      `${RETURN_TYPE} is left out: isolatedDeclarations is on, so the compiler already requires what this rule checks`,
    );
  });

  it('[RQ-05] a rule without a row is kept', () => {
    const entry = entryOf({ '@better-effect/no-such-row': 'error', 'no-such-core-rule': 'warn' });
    const result = filterByCompilerFlags([entry], { strictNullChecks: false }, nullRows());
    expect(result.entries).toEqual([entry]);
    expect(result.leftOut).toEqual([]);
  });

  it('[RQ-06] a row with two needs is listed once per unmet flag', () => {
    const rows = [rowNeeding('both-flags', [NEEDS_NULL_CHECKS, NEEDS_NO_DECLARATIONS])];
    const entry = entryOf({ '@better-effect/both-flags': 'error' });
    const both = filterByCompilerFlags(
      [entry],
      { strictNullChecks: false, isolatedDeclarations: true },
      rows,
    );
    expect(both.leftOut.map((item) => item.flag)).toEqual([
      'strictNullChecks',
      'isolatedDeclarations',
    ]);
    expect(both.entries).toEqual([]);
    const one = filterByCompilerFlags(
      [entry],
      { strictNullChecks: true, isolatedDeclarations: true },
      rows,
    );
    expect(one.leftOut.map((item) => item.flag)).toEqual(['isolatedDeclarations']);
    const none = filterByCompilerFlags(
      [entry],
      { strictNullChecks: true, isolatedDeclarations: false },
      rows,
    );
    expect(none.leftOut).toEqual([]);
    expect(none.entries).toEqual([entry]);
  });

  it('[RQ-07] the three spellings of a rule id (plugin, typescript-eslint, bare) find the same row', () => {
    const rows = [rowNeeding('spelled', [NEEDS_NULL_CHECKS])];
    for (const id of ['@better-effect/spelled', '@typescript-eslint/spelled', 'spelled']) {
      const result = filterByCompilerFlags([entryOf({ [id]: 'error' })], {}, rows);
      expect(
        result.leftOut.map((item) => item.rule),
        id,
      ).toEqual([id]);
      expect(result.entries, id).toEqual([]);
    }
  });

  it('[RQ-08] an entry whose rules are all left out is dropped, and the input is not changed', () => {
    const dropped = entryOf({ '@typescript-eslint/no-unnecessary-condition': 'error' }, 'dropped');
    const kept = entryOf({ '@better-effect/no-pipe-chains': 'warn' }, 'kept');
    const before = JSON.stringify([dropped, kept]);
    const result = filterByCompilerFlags([dropped, kept], {}, nullRows());
    expect(result.entries.map((entry) => entry.name)).toEqual(['kept']);
    expect(JSON.stringify([dropped, kept])).toBe(before);
  });

  it('[RQ-09] explicit-return-type has presets strict only and the requires of option A, and no other row has requires', () => {
    const row = rowOf('explicit-return-type');
    expect(row?.presets).toEqual(['strict']);
    expect(requiresOf(row)).toEqual([NEEDS_NO_DECLARATIONS]);
    const withRequires = CATALOGUE.filter((candidate) => requiresOf(candidate) !== undefined);
    expect(withRequires.map((candidate) => candidate.id)).toEqual(['explicit-return-type']);
  });

  it("[RQ-10] presets.strict holds explicit-return-type at error, presets.adopt at warn, configs.strict and configs['strict-type-checked'] carry it, and recommended, recommended-type-checked, strict-type-checked (rows map) and migrate-from-effect do not hold it", () => {
    expect(presets.strict[RETURN_TYPE]).toBe('error');
    expect(presets.adopt[RETURN_TYPE]).toBe('warn');
    for (const name of ['strict', 'strict-type-checked']) {
      expect(ruleKeys(tierMap[name] ?? []), name).toContain(RETURN_TYPE);
    }
    for (const name of [
      'recommended',
      'recommended-type-checked',
      'strict-type-checked',
      'migrate-from-effect',
    ]) {
      expect(Object.keys(presetMap[name] ?? {}), name).not.toContain(RETURN_TYPE);
    }
  });

  it('[RQ-11] every printed line names its flag (invalid input: a line without the flag name fails)', () => {
    const lines = [
      ...filterByCompilerFlags([nullEntry()], {}, nullRows()).leftOut,
      ...filterByCompilerFlags(tierMap['strict'] ?? [], { isolatedDeclarations: true }).leftOut,
    ];
    expect(lines.length).toBeGreaterThan(0);
    for (const item of lines) expect(namesItsFlag(item), item.line).toBe(true);
    expect(leftOutBy('strictNullChecks', lines)).toHaveLength(NULL_RULES.length);
    expect(namesItsFlag({ rule: 'r', flag: 'strictNullChecks', line: 'r is left out' })).toBe(
      false,
    );
  });

  it('[RQ-12] an empty entry list gives an empty result (exceptional)', () => {
    expect(filterByCompilerFlags([], {})).toEqual({ entries: [], leftOut: [] });
    expect(filterByCompilerFlags([], { strictNullChecks: true }, nullRows())).toEqual({
      entries: [],
      leftOut: [],
    });
  });

  it('[RQ-13] [regression] the row internal settings keep the root error on source files (DL-379)', () => {
    const settings = rowOf('explicit-return-type')?.internal ?? [];
    const onSource = settings.find(
      (setting) => setting.gate === 'root' && setting.files?.join() === SRC.join(),
    );
    expect(onSource?.level).toBe('error');
    expect(settings).toContainEqual(rootOff(TS, 'DL-379'));
    expect(settings).toContainEqual({ gate: 'changed', level: 'error' });
    expect(settings.some((setting) => setting.gate === 'changed' && setting.level === 'off')).toBe(
      false,
    );
  });
});
