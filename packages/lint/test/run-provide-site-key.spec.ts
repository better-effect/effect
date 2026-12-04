/*
# Feature: an automatic migrate-run provide rewrite is keyed to a row that describes the rewrite (T-1415)

Router upgrade run 9 listed the two automatic `provide(op, factoryMap)` -> `wire(map).deps` rewrites as `IL fallback low`, because the message ids `migrate-run/autoRunProvide` and `migrate-run/autoRunFactoryDeps` were keyed to `Effect.provide`, the manual migrate-imports row.

Background
  Given the MAPPING table, MESSAGE_KEYS and the set MESSAGE_KEY_WINS of `@better-effect/lint`

Scenario: the two provide messages resolve to an automatic migrate-run row
  When `migrate-run/autoRunProvide` and `migrate-run/autoRunFactoryDeps` are looked up in MESSAGE_KEYS
  Then both name a MAPPING row owned by `migrate-run` with fix `auto`
  And that row has group MG-01, outcome `exact` and confidence `high` (the migrate-run rule default)
  And the row is not the `Effect.provide` row

Scenario: no automatic message is keyed to a manual row
  Given every MESSAGE_KEYS entry whose message id starts with `auto`
  Then the row it names has a fix other than `manual`

Scenario: the manual provide row stays as the guide describes it
  When the `Effect.provide` row is read
  Then it is still the manual migrate-imports row with group IL, outcome `fallback`, confidence `low`

Scenario: the message key wins where a report sits on `Effect.provide` text
  Given a data-first `Effect.provide(op, deps)` that the rule rewrites reports on text that names `Effect.provide`
  When the site key is chosen
  Then the key of the message is taken, not the key of the source text
  And the source text still decides for every message id outside MESSAGE_KEY_WINS

Scenario: MESSAGE_KEY_WINS holds only live message ids (exceptional)
  Given an id of MESSAGE_KEY_WINS
  Then it is a key of MESSAGE_KEYS and names a message of the catalogue
  And an id that names no message is not in the set

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { MAPPING } from '../src/mapping.ts';
import { MESSAGE_KEYS, MESSAGE_KEY_WINS } from '../src/mapping/site-keys.ts';

const rowOf = (key: string | undefined) => MAPPING.find((entry) => entry.key === key);

const PROVIDE_MESSAGES = ['migrate-run/autoRunProvide', 'migrate-run/autoRunFactoryDeps'] as const;
const THROWING_CHECK_MESSAGES = [
  'migrate-schema/autoFilterThrows',
  'migrate-schema/autoFilterCheckThrows',
  'migrate-schema/fallbackFilterThrows',
] as const;

describe('run provide site keys (T-1415)', () => {
  for (const id of PROVIDE_MESSAGES) {
    it(`[run-provide-site-key] ${id} resolves to an automatic migrate-run row`, () => {
      const key = MESSAGE_KEYS[id];
      expect(key).not.toBe('Effect.provide');
      const row = rowOf(key);
      expect(row).toBeDefined();
      expect([row?.rule, row?.fix]).toEqual(['migrate-run', 'auto']);
      expect([row?.group, row?.outcome, row?.confidence]).toEqual(['MG-01', 'exact', 'high']);
    });
  }

  it('[run-provide-site-key] no automatic message is keyed to a manual row', () => {
    const manual = Object.entries(MESSAGE_KEYS)
      .filter(([id]) => id.split('/')[1]?.startsWith('auto') === true)
      .filter(([, key]) => rowOf(key)?.fix === 'manual')
      .map(([id]) => id);
    expect(manual).toEqual([]);
  });

  it('[run-provide-site-key] the Effect.provide row stays the manual migrate-imports row', () => {
    const row = rowOf('Effect.provide');
    expect([row?.rule, row?.fix, row?.group, row?.outcome, row?.confidence]).toEqual([
      'migrate-imports',
      'manual',
      'IL',
      'fallback',
      'low',
    ]);
  });

  it('[run-provide-site-key] MESSAGE_KEY_WINS holds the two provide messages and the three throwing-check messages', () => {
    expect([...MESSAGE_KEY_WINS].sort()).toEqual(
      [...PROVIDE_MESSAGES, ...THROWING_CHECK_MESSAGES].sort(),
    );
  });

  it('[run-provide-site-key] every MESSAGE_KEY_WINS id is a live message with a key (exceptional)', () => {
    const messages = new Set(
      CATALOGUE.flatMap((row) => Object.keys(row.messages).map((id) => `${row.id}/${id}`)),
    );
    const keyed = new Set(Object.keys(MESSAGE_KEYS));
    expect([...MESSAGE_KEY_WINS].filter((id) => !messages.has(id) || !keyed.has(id))).toEqual([]);
    expect(MESSAGE_KEY_WINS.has('migrate-run/notAMessage')).toBe(false);
  });
});
