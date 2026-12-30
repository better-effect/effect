import { describe, expect, it } from '@rstest/core';
import { GENERATED_NAMES, MAPPING, MAPPING_HASH, RETIRED_NAMES } from '../src/mapping.ts';
import { EFFECT_ROWS } from '../src/mapping/entries-effect.ts';
import { MODULE_FATES_TABLE } from '../src/mapping/module-fates.ts';
import { SEED_ENTRIES } from '../src/mapping/seed.ts';
import { MESSAGE_KEYS } from '../src/mapping/site-keys.ts';

const MAPPING_HASH_ON_MAIN = '0e1c3436116865530b4466986ce9b497539d1ed1bef6dcb3caf6cc4e7397f59a';

function nestedObjects(value: unknown): readonly object[] {
  if (typeof value !== 'object' || value === null) return [];
  return [value, ...Object.values(value).flatMap((child) => nestedObjects(child))];
}

function expectDeeplyFrozen(table: object): void {
  const objects = nestedObjects(table);
  expect(objects.filter((item) => !Object.isFrozen(item))).toHaveLength(0);
  for (const item of objects) {
    expect(() => {
      Object.defineProperty(item, 'extra', { value: 1 });
    }).toThrow(TypeError);
  }
}

describe('mapping tables are deeply frozen', () => {
  it('[FM-01] SEED_ENTRIES is deeply frozen and a write throws a TypeError', () => {
    expectDeeplyFrozen(SEED_ENTRIES);
  });

  it('[FM-02] MAPPING is deeply frozen and a write throws a TypeError', () => {
    expectDeeplyFrozen(MAPPING);
  });

  it('[FM-03][regression] RETIRED_NAMES is deeply frozen and a write throws a TypeError', () => {
    expectDeeplyFrozen(RETIRED_NAMES);
  });

  it('[FM-04][regression] GENERATED_NAMES is deeply frozen and a write throws a TypeError', () => {
    expectDeeplyFrozen(GENERATED_NAMES);
  });

  it('[FM-05][regression] EFFECT_ROWS is deeply frozen and a write throws a TypeError', () => {
    expectDeeplyFrozen(EFFECT_ROWS);
  });

  it('[FM-06][regression] MODULE_FATES_TABLE is deeply frozen and a write throws a TypeError', () => {
    expectDeeplyFrozen(MODULE_FATES_TABLE);
  });

  it('[FM-07][regression] MESSAGE_KEYS is deeply frozen and a write throws a TypeError', () => {
    expectDeeplyFrozen(MESSAGE_KEYS);
  });

  it('[FM-08] [regression] MAPPING_HASH is the hash of the entries on main', () => {
    expect(MAPPING_HASH).toBe(MAPPING_HASH_ON_MAIN);
  });
});
