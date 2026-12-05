import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { MAPPING } from '../src/mapping.ts';
import { MESSAGE_KEYS } from '../src/mapping/site-keys.ts';

/** Message ids whose report can sit on text that names no `Module.member` (a read of a construction, an aliased receiver). */
const OFF_MEMBER_MESSAGES: readonly string[] = [
  'migrate-cache/autoMemo',
  'migrate-cache/autoCacheGet',
  'migrate-cache/autoCacheMember',
];

const keyOf = (id: string): string | undefined =>
  Object.entries(MESSAGE_KEYS).find(([messageKey]) => messageKey === id)?.[1];

describe('MESSAGE_KEYS (T-1272)', () => {
  it('[site-keys] every entry names a catalogue message id and a MAPPING row', () => {
    const rows = new Set(MAPPING.map((entry) => entry.key));
    const messages = new Set(
      CATALOGUE.flatMap((row) => Object.keys(row.messages).map((id) => `${row.id}/${id}`)),
    );
    const stale = Object.entries(MESSAGE_KEYS).filter(
      ([id, key]) => !id.startsWith('migrate-') || !messages.has(id) || !rows.has(key),
    );
    expect(stale).toStrictEqual([]);
  });

  for (const id of OFF_MEMBER_MESSAGES) {
    it(`[site-keys] ${id} reports off member text and has a key`, () => {
      expect(keyOf(id)).toBeDefined();
    });
  }

  it('[site-keys] the memo read maps to Cache.makeWith', () => {
    expect(keyOf('migrate-cache/autoMemo')).toBe('Cache.makeWith');
  });

  it('[site-keys] cache maintenance maps to Cache.invalidate (T-1292)', () => {
    expect(keyOf('migrate-cache/autoCacheMember')).toBe('Cache.invalidate');
  });

  for (const key of ['Cache.invalidate', 'Cache.invalidateAll']) {
    it(`[site-keys] ${key} is an auto migrate-cache row with a bundle line (T-1292)`, () => {
      const row = MAPPING.find((entry) => entry.key === key);
      expect(row?.fix).toBe('auto');
      expect(row?.rule).toBe('migrate-cache');
      expect(row?.source).toMatch(/^C08:\d+/);
    });
  }

  it('[site-keys] an unknown message id has no key', () => {
    expect(keyOf('migrate-cache/notAMessage')).toBeUndefined();
  });
});
