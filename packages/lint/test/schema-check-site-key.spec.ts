import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { MAPPING } from '../src/mapping.ts';
import { MESSAGE_KEYS, MESSAGE_KEY_WINS } from '../src/mapping/site-keys.ts';

const THROWING = ['autoFilterThrows', 'autoFilterCheckThrows', 'fallbackFilterThrows'] as const;
const THROWING_IDS = THROWING.map((messageId) => `migrate-schema/${messageId}` as const);
const CHECK_KEY = 'Checks.canThrow';

const rowOf = (key: string) => MAPPING.find((entry) => entry.key === key);

function resolvedKey(text: string, id: `migrate-schema/${string}`): string | undefined {
  const named = MESSAGE_KEYS[id];
  const byMessage = named !== undefined && rowOf(named) !== undefined ? named : undefined;
  if (byMessage !== undefined && MESSAGE_KEY_WINS.has(id)) return byMessage;
  const member = /^[A-Za-z_$][\w$]*\.[A-Za-z_$][\w$]*/.exec(text)?.[0];
  return member !== undefined && rowOf(member) !== undefined ? member : byMessage;
}

describe('site keys of a schema check that can throw', () => {
  it('[CT-16] the three throwing messages are keyed to an automatic row that carries SP-35', () => {
    expect(THROWING_IDS.map((id) => MESSAGE_KEYS[id])).toStrictEqual([
      CHECK_KEY,
      CHECK_KEY,
      CHECK_KEY,
    ]);
    const row = rowOf(CHECK_KEY);
    expect([row?.rule, row?.fix, row?.group, row?.outcome, row?.confidence]).toStrictEqual([
      'migrate-schema',
      'auto',
      'MG-09',
      'inferred',
      'medium',
    ]);
    expect(row?.semantics).toStrictEqual(['SP-35']);
    expect(row?.decisions).toStrictEqual(['DL-132', 'D-32']);
    expect(rowOf('Schema.makeFilter')?.semantics).toStrictEqual([]);
  });

  it('[CT-1235-1] the row of a check that can throw names the deviation DV-47 @DL-132', () => {
    expect(rowOf(CHECK_KEY)?.deviations).toStrictEqual(['DV-47']);
  });

  it('[CT-17] a throwing message wins over the member named by the source text', () => {
    expect(THROWING_IDS.filter((id) => !MESSAGE_KEY_WINS.has(id))).toStrictEqual([]);
    const text = 'Schema.makeFilter<string>(isEmail);';
    expect(resolvedKey(text, 'migrate-schema/fallbackFilterThrows')).toBe(CHECK_KEY);
    expect(resolvedKey(text, 'migrate-schema/fallbackFilter')).toBe('Schema.makeFilter');
  });

  it('[CT-18] every throwing message names the defect and never advises catching it', () => {
    const messages = CATALOGUE.find((row) => row.id === 'migrate-schema')?.messages ?? {};
    const texts = THROWING.map((messageId) => {
      const message = messages[messageId];
      return message === undefined ? '' : `${message.what} ${message.fix}`;
    });
    expect(texts.filter((text) => !text.includes('defect'))).toStrictEqual([]);
    expect(texts.filter((text) => /\bcatch/i.test(text))).toStrictEqual([]);
  });
});
