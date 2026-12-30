import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { parseJson, recordOfJSON } from '../src/index.ts';

const NOT_JSON: readonly string[] = ['', ' ', '{', '{"a":', 'undefined', '{} {}'];
const NOT_RECORDS: readonly string[] = ['[]', '[{"a":1}]', '"text"', '7', 'true', 'null'];
const RECORDS: readonly string[] = ['{}', '{"a":1}', ' {"a":{"b":[1]}} ', '{"kind":"failure"}'];

function parsedThenChecked(text: string): unknown {
  const parsed = parseJson(text);
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : undefined;
}

describe('recordOfJSON', () => {
  it('[ROJ-01] a text that is not JSON gives undefined and never throws (invalid)', () => {
    expect(NOT_JSON.filter((text) => recordOfJSON(text) !== undefined)).toStrictEqual([]);
  });

  it('[ROJ-02] JSON that is a list, a text, a number, a boolean or null gives undefined (invalid)', () => {
    expect(NOT_RECORDS.filter((text) => recordOfJSON(text) !== undefined)).toStrictEqual([]);
  });

  it('[ROJ-03] a JSON object gives that object (valid)', () => {
    expect(RECORDS.map((text) => recordOfJSON(text))).toStrictEqual([
      {},
      { a: 1 },
      { a: { b: [1] } },
      { kind: 'failure' },
    ]);
  });

  it('[ROJ-04] each input gives the same value as a parse and then a check for a record (valid)', () => {
    const texts = [...NOT_JSON, ...NOT_RECORDS, ...RECORDS];
    expect(texts.map((text) => recordOfJSON(text))).toStrictEqual(
      texts.map((text) => parsedThenChecked(text)),
    );
  });
});
