import { describe, expect, it } from '@rstest/core';
import { isBefore } from '../src/line-time.ts';

const SINCE = Date.parse('2026-12-22T10:00:00Z');
const OLD = String(BigInt(SINCE - 60_000) * 1_000_000n);
const NEW = String(BigInt(SINCE + 60_000) * 1_000_000n);
const EDGE = String(BigInt(SINCE) * 1_000_000n);

function lineOf(...fields: readonly string[]): string {
  return `{"resourceLogs":[{"scopeLogs":[{"logRecords":[{${fields.join(',')},"body":{"stringValue":"x"}}]}]}]}`;
}

describe('line time: unit tests generated from this BDD description: Given one line of a log file of the collector and the start of the window, When isBefore reads the time fields of the line without parsing it, Then a line whose records are all older than the start is skipped (LNT-01), a line with a record at or after the start is read (LNT-02), a line with a text time attribute, a line with no time field and a line that is no JSON is read (LNT-03, LNT-04), and a line with an old and a new record is read (LNT-05)', () => {
  it('[LNT-01] a line with only old times, as text or as number, and with an old observed time is before the window (valid)', () => {
    expect(isBefore(lineOf(`"timeUnixNano":"${OLD}"`), SINCE)).toBe(true);
    expect(isBefore(lineOf(`"timeUnixNano":${OLD}`), SINCE)).toBe(true);
    expect(isBefore(lineOf('"timeUnixNano":"0"', `"observedTimeUnixNano":"${OLD}"`), SINCE)).toBe(
      true,
    );
  });

  it('[LNT-02] a time at the start or after it is not before the window (valid, exceptional)', () => {
    expect(isBefore(lineOf(`"timeUnixNano":"${NEW}"`), SINCE)).toBe(false);
    expect(isBefore(lineOf(`"timeUnixNano":"${EDGE}"`), SINCE)).toBe(false);
    expect(isBefore(lineOf('"timeUnixNano":"0"', `"observedTimeUnixNano":"${NEW}"`), SINCE)).toBe(
      false,
    );
  });

  it('[LNT-03] a line with the text time attribute is always read, because the record time may come from it (exceptional)', () => {
    const stamp =
      '"attributes":[{"key":"event.timestamp","value":{"stringValue":"2026-12-22T11:00:00Z"}}]';
    expect(isBefore(lineOf('"timeUnixNano":"0"', stamp), SINCE)).toBe(false);
    expect(isBefore(lineOf(`"timeUnixNano":"${OLD}"`, stamp), SINCE)).toBe(false);
  });

  it('[LNT-04] a line with no time field and a line that is no JSON is read (invalid)', () => {
    expect(isBefore('{"resourceLogs":[]}', SINCE)).toBe(false);
    expect(isBefore('not json at all', SINCE)).toBe(false);
    expect(isBefore('', SINCE)).toBe(false);
    expect(isBefore('{"timeUnixNano":"abc"}', SINCE)).toBe(false);
  });

  it('[LNT-05] a line with an old record and a new record is read (exceptional)', () => {
    const mixed = `${lineOf(`"timeUnixNano":"${OLD}"`)}${lineOf(`"timeUnixNano":"${NEW}"`)}`;
    expect(isBefore(mixed, SINCE)).toBe(false);
  });
});
