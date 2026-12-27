import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const VOCABULARY_FILE = 'tools/scripts/vocabulary.json';

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function stringsOf(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function entriesOf(): readonly unknown[] {
  const parsed: unknown = JSON.parse(readFileSync(path.join(ROOT, VOCABULARY_FILE), 'utf8'));
  const entries = field(parsed, 'entries');
  return Array.isArray(entries) ? entries : [];
}

function scopeKinds(entry: unknown): readonly string[] {
  const where = field(entry, 'where');
  if (!Array.isArray(where)) return [];
  return where
    .map((place) => field(place, 'kind'))
    .filter((kind): kind is string => typeof kind === 'string');
}

describe('vocabulary', () => {
  it('[NO-01] the vocabulary list bans TagOf in favour of NameOf', () => {
    const banned = entriesOf().filter((entry) =>
      stringsOf(field(entry, 'banned')).includes('TagOf'),
    );
    expect(banned).toHaveLength(1);
    const [entry] = banned;
    expect(field(entry, 'name')).toBe('NameOf');
    expect(field(entry, 'decision')).toBe('DL-335');
    expect(scopeKinds(entry)).toContain('export');
  });
});
