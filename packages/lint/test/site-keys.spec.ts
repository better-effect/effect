/*
Feature: Mapping keys of report sites that name no Effect member (MESSAGE_KEYS, T-1272)
  As the upgrade report
  I want every migrate report that can sit off `Module.member` text to resolve to a mapping row through MESSAGE_KEYS
  So that no report site falls into the `unmapped` group

  Scenario: every MESSAGE_KEYS entry is live
    Given the MESSAGE_KEYS table
    Then every `<rule>/<messageId>` names a message id of that migrate rule's catalogue row
    And every value is the key of a MAPPING row

  Scenario Outline: every message that can report off member text has a key
    Given the message id <id> whose report can sit on text without `Module.member`
    Then MESSAGE_KEYS has an entry for it
    Examples:
      | id                          |
      | migrate-cache/autoMemo         |
      | migrate-cache/autoCacheGet     |
      | migrate-cache/autoCacheMember  |

  Scenario: the memo read maps to the construction row
    Given `const cache = yield* makeItemCache` reported as migrate-cache/autoMemo on the read
    Then MESSAGE_KEYS maps migrate-cache/autoMemo to Cache.makeWith

  Scenario: cache maintenance maps to rows of the memo handle (T-1292)
    Given `Cache.invalidate(cache, key)` and `Cache.invalidateAll(cache)` reported as migrate-cache/autoCacheMember
    Then MESSAGE_KEYS maps migrate-cache/autoCacheMember to Cache.invalidate
    And MAPPING has auto rows for Cache.invalidate and Cache.invalidateAll on the migrate-cache rule
    And each row cites a line of a conversion bundle that names its member

  Scenario: an unknown message id has no key
    Given the id migrate-cache/notAMessage
    Then MESSAGE_KEYS has no entry for it

Unit tests below are generated from this BDD description.
*/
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
    expect(stale).toEqual([]);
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
