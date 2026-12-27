import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { GENERATED_NAMES, MAPPING, MAPPING_HASH, RETIRED_NAMES } from '../src/mapping.ts';
import type { MappingEntry } from '../src/mapping/entry-types.ts';
import { EFFECT_ROWS } from '../src/mapping/entries-effect.ts';
import { MODULE_FATES_TABLE } from '../src/mapping/module-fates.ts';
import { SEED_ENTRIES } from '../src/mapping/seed.ts';
import { MESSAGE_KEYS } from '../src/mapping/site-keys.ts';

const PINNED_FILE = path.join(import.meta.dirname, 'fixtures/mapping-entries.txt');
const PINNED_DIGITS = 16;

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

function pinOf(entry: Pick<MappingEntry, 'key' | 'replacement'>): string {
  return `${entry.key} ${sha256(JSON.stringify(entry)).slice(0, PINNED_DIGITS)}`;
}

const pinnedLines = (text: string): readonly string[] =>
  text.split('\n').filter((line) => line !== '');

function pinChanges(
  pinned: readonly string[],
  current: readonly string[],
): { readonly remove: readonly string[]; readonly add: readonly string[] } {
  return {
    remove: pinned.filter((line) => !current.includes(line)),
    add: current.filter((line) => !pinned.includes(line)),
  };
}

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

  it('[FM-08][regression] each mapping entry has the hash that its line in fixtures/mapping-entries.txt pins', () => {
    const pinned = pinnedLines(readFileSync(PINNED_FILE, 'utf8'));
    const current = MAPPING.map(pinOf);
    expect(pinChanges(pinned, current)).toStrictEqual({ remove: [], add: [] });
    expect(current).toStrictEqual(pinned);
  });

  it('[FM-09][regression] MAPPING_HASH is the hash of the whole table', () => {
    expect(MAPPING_HASH).toBe(sha256(JSON.stringify(MAPPING)));
  });

  it('[FM-10] a changed entry names its old and its new line only (invalid)', () => {
    const map = pinOf({ key: 'Effect.map', replacement: 'map(op, f)' });
    const tap = pinOf({ key: 'Effect.tap', replacement: 'tap(op, f)' });
    const changed = pinOf({ key: 'Effect.tap', replacement: 'tap(sub, f)' });
    expect(pinChanges([map, tap], [map, changed])).toStrictEqual({ remove: [tap], add: [changed] });
  });

  it('[FM-11] an empty pin file asks for every entry (exceptional)', () => {
    expect(pinChanges(pinnedLines('\n'), ['Effect.map 0123456789abcdef'])).toStrictEqual({
      remove: [],
      add: ['Effect.map 0123456789abcdef'],
    });
  });
});
