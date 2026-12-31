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
  'migrate-schema/fallbackFilterAsyncOrGenerator',
] as const;

describe('run provide site keys (T-1415)', () => {
  for (const id of PROVIDE_MESSAGES) {
    it(`[run-provide-site-key] ${id} resolves to an automatic migrate-run row`, () => {
      const key = MESSAGE_KEYS[id];
      expect(key).not.toBe('Effect.provide');
      const row = rowOf(key);
      expect(row).toBeDefined();
      expect([row?.rule, row?.fix]).toStrictEqual(['migrate-run', 'auto']);
      expect([row?.group, row?.outcome, row?.confidence]).toStrictEqual(['MG-01', 'exact', 'high']);
    });
  }

  it('[run-provide-site-key] no automatic message is keyed to a manual row', () => {
    const manual = Object.entries(MESSAGE_KEYS)
      .filter(([id]) => id.split('/')[1]?.startsWith('auto') === true)
      .filter(([, key]) => rowOf(key)?.fix === 'manual')
      .map(([id]) => id);
    expect(manual).toStrictEqual([]);
  });

  it('[run-provide-site-key] the Effect.provide row stays the manual migrate-imports row', () => {
    const row = rowOf('Effect.provide');
    expect([row?.rule, row?.fix, row?.group, row?.outcome, row?.confidence]).toStrictEqual([
      'migrate-imports',
      'manual',
      'il',
      'fallback',
      'low',
    ]);
  });

  it('[run-provide-site-key] MESSAGE_KEY_WINS holds the two provide messages and the four throwing-check messages', () => {
    expect([...MESSAGE_KEY_WINS].toSorted()).toStrictEqual(
      [...PROVIDE_MESSAGES, ...THROWING_CHECK_MESSAGES].toSorted(),
    );
  });

  it('[run-provide-site-key] every MESSAGE_KEY_WINS id is a live message with a key (exceptional)', () => {
    const messages = new Set(
      CATALOGUE.flatMap((row) => Object.keys(row.messages).map((id) => `${row.id}/${id}`)),
    );
    const keyed = new Set(Object.keys(MESSAGE_KEYS));
    expect([...MESSAGE_KEY_WINS].filter((id) => !messages.has(id) || !keyed.has(id))).toStrictEqual(
      [],
    );
    expect(MESSAGE_KEY_WINS.has('migrate-run/notAMessage')).toBe(false);
  });
});
