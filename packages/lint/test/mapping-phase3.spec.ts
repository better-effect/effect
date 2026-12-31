import { describe, expect, it } from '@rstest/core';
import { GENERATED_NAMES, KNOWN_NAMES, MAPPING, generatedModuleOf } from '../src/mapping.ts';
import type { GeneratedModuleID, MappingEntry } from '../src/mapping/entry-types.ts';
import { entryOf } from './support/mapping-fixtures.ts';

function numberedID(prefix: string, ordinal: number): string {
  return `${prefix}-${String(ordinal).padStart(2, '0')}`;
}

function numberedIDs(prefix: string, lastOrdinal: number): readonly string[] {
  return Array.from({ length: lastOrdinal }, (_unused, index) => numberedID(prefix, index + 1));
}

const GROUP_IDS: ReadonlySet<string> = new Set([
  ...numberedIDs('MG', 31),
  ...[
    2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 21, 22, 23, 24, 25, 26, 27, 28, 33, 34, 35, 38, 40,
    41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 52, 53, 54, 55, 56, 57, 58, 59, 60,
  ].map((ordinal) => numberedID('OQ:D', ordinal)),
  ...numberedIDs('OS', 23),
  ...numberedIDs('TL', 4),
]);
const IMPORT_LEVEL = 'IL';
const RETIRED_NAMES: readonly string[] = ['runOrThrow', 'fromPromise'];

const EXPECTED_GENERATED: Readonly<Record<string, GeneratedModuleID>> = {
  UnknownFailure: 'airlocks/unknown.ts',
  flip: 'src/migrated/flip.ts',
  parseDurationMs: 'src/migrated/duration.ts',
  consoleLogger: 'src/migrated/log.ts',
  MigratedLogger: 'src/migrated/log.ts',
  Fraction: 'src/migrated/rational.ts',
  makeFraction: 'src/migrated/rational.ts',
  fractionFromBigInt: 'src/migrated/rational.ts',
  addFractions: 'src/migrated/rational.ts',
  subtractFractions: 'src/migrated/rational.ts',
  multiplyFractions: 'src/migrated/rational.ts',
  divideFractions: 'src/migrated/rational.ts',
  negateFraction: 'src/migrated/rational.ts',
  absFraction: 'src/migrated/rational.ts',
  signOfFraction: 'src/migrated/rational.ts',
  areFractionsEqual: 'src/migrated/rational.ts',
  isFractionZero: 'src/migrated/rational.ts',
  isFractionLessThan: 'src/migrated/rational.ts',
  isFractionLessThanOrEqualTo: 'src/migrated/rational.ts',
  isFractionGreaterThan: 'src/migrated/rational.ts',
  isFractionGreaterThanOrEqualTo: 'src/migrated/rational.ts',
  powFraction: 'src/migrated/rational.ts',
  nthRootOfFraction: 'src/migrated/rational.ts',
};

function isGenericRow(entry: MappingEntry): boolean {
  return entry.rule === 'migrate-imports' && entry.source.startsWith('C08:');
}

function nonAutoMigrateKeys(entries: readonly MappingEntry[]): readonly string[] {
  return entries
    .filter((entry) => !isGenericRow(entry) && entry.fix !== 'auto')
    .map((entry) => entry.key);
}

function duplicates(names: readonly string[]): readonly string[] {
  return names.filter((name, index) => names.indexOf(name) !== index);
}

function mentionsName(entry: MappingEntry, name: string): boolean {
  const word = new RegExp(`\\b${name}\\b`);
  return word.test(entry.replacement) || entry.introduces.includes(name);
}

describe('mapping table [phase3]', () => {
  it('[mapping-phase3] every entry has a group id from the migration-automatic list', () => {
    expect(GROUP_IDS.size).toBe(103);
    for (const entry of MAPPING) {
      expect(GROUP_IDS.has(entry.group) || entry.group === IMPORT_LEVEL, entry.key).toBe(true);
      if (entry.rule !== 'migrate-imports') {
        expect(entry.group, `${entry.key} needs a real group`).not.toBe(IMPORT_LEVEL);
      }
    }
  });

  it('[mapping-phase3] every entry owned by a migrate rule is auto', () => {
    expect(nonAutoMigrateKeys(MAPPING)).toStrictEqual([]);
  });

  it('[mapping-phase3] the table property rejects a migrate entry with suggest or manual', () => {
    const base = entryOf('Effect', 'gen');
    expect(nonAutoMigrateKeys([{ ...base, fix: 'suggest' }])).toStrictEqual(['Effect.gen']);
    expect(nonAutoMigrateKeys([{ ...base, fix: 'manual' }])).toStrictEqual(['Effect.gen']);
    expect(nonAutoMigrateKeys([base])).toStrictEqual([]);
  });

  it('[mapping-phase3] the generic C08 rows stay manual with outcome fallback', () => {
    const generic = MAPPING.filter(isGenericRow);
    expect(generic.length).toBeGreaterThan(100);
    for (const entry of generic) {
      expect(entry.fix, entry.key).toBe('manual');
      expect(entry.outcome, entry.key).toBe('fallback');
    }
  });

  it('[mapping-phase3] runOrThrow and fromPromise are retired everywhere', () => {
    expect(MAPPING.length).toBeGreaterThan(0);
    for (const retired of RETIRED_NAMES) {
      expect(
        KNOWN_NAMES.some((known) => known.name === retired),
        `KNOWN_NAMES has ${retired}`,
      ).toBe(false);
      for (const entry of MAPPING) {
        expect(mentionsName(entry, retired), `${entry.key} mentions ${retired}`).toBe(false);
      }
    }
  });

  it('[mapping-phase3] airlock, any, assertOk, assertFailure and fakeDeps are known names', () => {
    const known = new Set(KNOWN_NAMES.map((entry) => entry.name));
    for (const name of ['airlock', 'any', 'assertOk', 'assertFailure', 'fakeDeps']) {
      expect(known.has(name), name).toBe(true);
    }
  });

  it('[mapping-phase3] race and raceAll name any and carry SP-02 and DV-11', () => {
    for (const member of ['race', 'raceAll']) {
      const entry = entryOf('Effect', member);
      expect(entry.replacement, member).toMatch(/\bany\b/);
      expect(entry.semantics, member).toContain('SP-02');
      expect(entry.deviations, member).toContain('DV-11');
    }
  });

  it('[mapping-phase3] forEach and all carry SP-01 and DV-10', () => {
    for (const member of ['forEach', 'all']) {
      const entry = entryOf('Effect', member);
      expect(entry.semantics, member).toContain('SP-01');
      expect(entry.deviations, member).toContain('DV-10');
    }
  });

  it('[mapping-phase3] timeoutOrElse and timeout introduce core timeout and carry SP-04 and D-03', () => {
    for (const member of ['timeoutOrElse', 'timeout']) {
      const entry = entryOf('Effect', member);
      expect(entry.introduces, member).toContain('timeout');
      expect(entry.target, member).toBe('@better-effect/core');
      expect(entry.semantics, member).toContain('SP-04');
      expect(entry.decisions, member).toContain('D-03');
      expect(entry.replacement, member).not.toMatch(/timeoutAfterCleanup/);
    }
  });

  it('[mapping-phase3] tryPromise, try, promise and callback introduce airlock and carry DL-29, DV-14, SP-09', () => {
    for (const member of ['tryPromise', 'try', 'promise', 'callback']) {
      const entry = entryOf('Effect', member);
      expect(entry.introduces, member).toContain('airlock');
      expect(entry.decisions, member).toContain('DL-29');
      expect(entry.deviations, member).toContain('DV-14');
      expect(entry.semantics, member).toContain('SP-09');
    }
  });

  it('[mapping-phase3] runPromise and runPromiseExit introduce run, assertOk only in tests', () => {
    for (const member of ['runPromise', 'runPromiseExit']) {
      const entry = entryOf('Effect', member);
      expect(entry.introduces, member).toContain('run');
      expect(entry.introduces, member).not.toContain('assertOk');
      expect(entry.testOnlyIntroduces, member).toContain('assertOk');
      expect(entry.deviations, member).toContain('DV-01');
      expect(entry.deviations, member).toContain('DV-03');
    }
  });

  it('[mapping-phase3] ManagedRuntime.make introduces wire and run, not lazy', () => {
    const entry = entryOf('ManagedRuntime', 'make');
    expect(entry.introduces).toContain('wire');
    expect(entry.introduces).toContain('run');
    expect(entry.introduces).not.toContain('lazy');
    expect(entry.decisions).toContain('DL-32');
  });

  it('[mapping-phase3] retry carries SP-05 and DV-15; exponential uses the options form', () => {
    const retry = entryOf('Effect', 'retry');
    expect(retry.semantics).toContain('SP-05');
    expect(retry.deviations).toContain('DV-15');
    expect(entryOf('Schedule', 'exponential').replacement).toMatch(/exponential\(\{/);
  });

  it('[mapping-phase3] five keys carry DV-34 to DV-38 and keep the deviations of their rule', () => {
    const expected: readonly (readonly [string, string, readonly string[]])[] = [
      ['ManagedRuntime', 'make', ['DV-18', 'DV-19', 'DV-34']],
      ['Data', 'TaggedError', ['DV-19', 'DV-35']],
      ['Effect', 'runPromise', ['DV-01', 'DV-03', 'DV-36']],
      ['Effect', 'fn', ['DV-12', 'DV-13', 'DV-37']],
      ['Effect', 'retry', ['DV-15', 'DV-17', 'DV-38']],
    ];
    for (const [module, member, deviations] of expected) {
      expect(entryOf(module, member).deviations, `${module}.${member}`).toStrictEqual(deviations);
    }
  });

  it('[mapping-phase3] logging and resources are owned by separate rules', () => {
    for (const member of ['log', 'logInfo', 'logWarning', 'logError', 'logDebug']) {
      expect(entryOf('Effect', member).rule, member).toBe('migrate-logging');
    }
    for (const member of ['make', 'layer']) {
      expect(entryOf('Logger', member).rule, member).toBe('migrate-logging');
    }
    for (const member of [
      'acquireUseRelease',
      'acquireRelease',
      'ensuring',
      'addFinalizer',
      'scoped',
    ]) {
      expect(entryOf('Effect', member).rule, member).toBe('migrate-resources');
    }
  });

  it('[mapping-phase3] every generated name maps to exactly one generated module', () => {
    const names = GENERATED_NAMES.map((entry) => entry.name);
    expect([...names].toSorted()).toStrictEqual(Object.keys(EXPECTED_GENERATED).toSorted());
    expect(duplicates(names)).toStrictEqual([]);
    for (const [name, module] of Object.entries(EXPECTED_GENERATED)) {
      expect(generatedModuleOf(name), name).toBe(module);
    }
  });

  it('[mapping-phase3] no generated name clashes with a known name', () => {
    const known = new Set(KNOWN_NAMES.map((entry) => entry.name));
    expect(GENERATED_NAMES.length).toBeGreaterThan(0);
    for (const entry of GENERATED_NAMES) {
      expect(known.has(entry.name), entry.name).toBe(false);
    }
  });

  it('[mapping-phase3] a duplicate name is detected and an unknown name has no module', () => {
    expect(duplicates(['a', 'b', 'a'])).toStrictEqual(['a']);
    expect(generatedModuleOf('noSuchGeneratedName')).toBeUndefined();
  });
});
