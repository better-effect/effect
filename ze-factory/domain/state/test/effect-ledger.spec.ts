import { describe, expect, it } from '@rstest/core';
import { entryFor, ledgerOf } from '../src/effect-ledger.ts';

const AT = '2026-12-18T10:00:00Z';

function line(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({
    index: 0,
    phase: 'intent',
    kind: 'comment',
    at: AT,
    receipt: {},
    ...fields,
  });
}

describe('effect ledger: unit tests generated from this BDD description: Given the text of an effects.jsonl file, When the ledger is read, Then an intent line keeps its signature and the signature of the body that the runner wrote, a line with no body signature reads as before, and a line with a wrong shape is left out', () => {
  it('[LDG-01] an intent line keeps sig and bodySig (valid)', () => {
    const [entry] = ledgerOf(line({ sig: 'a'.repeat(64), bodySig: 'b'.repeat(64) }));
    expect(entry).toStrictEqual({
      index: 0,
      phase: 'intent',
      kind: 'comment',
      at: AT,
      receipt: {},
      sig: 'a'.repeat(64),
      bodySig: 'b'.repeat(64),
    });
  });

  it('[LDG-02] a line of an old ledger with no bodySig reads with no bodySig (valid)', () => {
    const [entry] = ledgerOf(line({ sig: 'a'.repeat(64) }));
    expect(entry).toStrictEqual({
      index: 0,
      phase: 'intent',
      kind: 'comment',
      at: AT,
      receipt: {},
      sig: 'a'.repeat(64),
    });
  });

  it('[LDG-03] a bodySig that is no string is left out and the line stays (invalid)', () => {
    const [entry] = ledgerOf(line({ bodySig: 5 }));
    expect(entry?.bodySig).toBeUndefined();
    expect(entry?.index).toBe(0);
  });

  it('[LDG-04] a line with no phase or with broken JSON is left out (exceptional)', () => {
    const text = [line({ phase: 'later' }), '{ nope', line({ index: 2, phase: 'done' })].join('\n');
    expect(ledgerOf(text).map((entry) => entry.index)).toStrictEqual([2]);
    expect(ledgerOf(undefined)).toStrictEqual([]);
  });

  it('[LDG-05] an effect with an intent line and no done line is an intent (valid)', () => {
    const ledger = ledgerOf(line({ bodySig: 'b'.repeat(64) }));
    expect(entryFor(ledger, 0)).toStrictEqual({ intent: true, done: undefined });
    expect(entryFor(ledger, 1)).toStrictEqual({ intent: false, done: undefined });
  });
});
