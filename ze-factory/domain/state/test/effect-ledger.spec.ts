import { describe, expect, it } from '@rstest/core';
import { entryFor, ledgerOf, unlinkedOf } from '../src/effect-ledger.ts';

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

describe('effect ledger: unit tests generated from this BDD description: Given the text of an effects.jsonl file, When the ledger is read, Then an intent line keeps its signature and the signature of the body that the runner wrote, a line with no body signature reads as before, a line with a wrong shape is left out, and a made issue whose parent link has no linked line is unlinked', () => {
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

  it('[LDG-06] a done line with a parent is unlinked until a linked line of the same index follows, and a done line with no parent never is (valid, invalid)', () => {
    const made = line({ phase: 'done', kind: 'file-issue', receipt: { issue: 9, parent: 7 } });
    const other = line({ index: 1, phase: 'done', kind: 'file-issue', receipt: { issue: 10 } });
    const linked = line({ phase: 'linked', kind: 'file-issue' });
    expect(unlinkedOf(ledgerOf([made, other].join('\n')))).toMatchObject([
      { index: 0, receipt: { issue: 9, parent: 7 } },
    ]);
    expect(unlinkedOf(ledgerOf([made, other, linked].join('\n')))).toStrictEqual([]);
    expect(entryFor(ledgerOf([made, linked].join('\n')), 0).done?.receipt.issue).toBe(9);
  });

  it('[LDG-05] an effect with an intent line and no done line is an intent (valid)', () => {
    const ledger = ledgerOf(line({ bodySig: 'b'.repeat(64) }));
    expect(entryFor(ledger, 0)).toStrictEqual({ intent: true, done: undefined });
    expect(entryFor(ledger, 1)).toStrictEqual({ intent: false, done: undefined });
  });
});
