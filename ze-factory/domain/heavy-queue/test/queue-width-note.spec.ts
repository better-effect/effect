import { describe, expect, it } from '@rstest/core';
import { widthNote } from '../src/queue-width-note.ts';
import type { ShortWidth } from '../src/queue-width.ts';

const VIEW = { running: 5, others: 4, load: 1.256, freeMemory: 0.614 };
const FIXED: ShortWidth = { lanes: 5, by: 'fixed' };
const OWN: ShortWidth = { lanes: 12, by: 'own-jobs' };

describe('the note of the short width: unit tests generated from this BDD description: Given the width of the short group and the facts it was made from, When the width or its bound changes, Then the note has both and the rounded facts (HVN-01), the same width and a change inside the time give no note, and the change is told after the time (HVN-02), and with no time and with facts that cannot be read the note is left out or has fewer fields (HVN-03)', () => {
  it('[HVN-01] the first width and each new bound are told with the rounded facts (valid)', () => {
    const { told } = widthNote(10);
    expect(told(FIXED, VIEW, { now: 0, waiting: 30 })).toStrictEqual({
      lanes: 5,
      by: 'fixed',
      running: 5,
      others: 4,
      waiting: 30,
      load: 1.26,
      freeMemoryPercent: 61,
    });
    const cores: ShortWidth = { lanes: 5, by: 'cores' };
    expect(told(cores, VIEW, { now: 10_000, waiting: 1 })).toMatchObject({ by: 'cores' });
  });

  it('[HVN-02] the same width is not told again, and a change inside the time is told after it (invalid)', () => {
    const { told } = widthNote(10);
    told(FIXED, VIEW, { now: 0, waiting: 0 });
    expect(told(FIXED, VIEW, { now: 60_000, waiting: 0 })).toBeUndefined();
    const other = widthNote(10);
    other.told(FIXED, VIEW, { now: 0, waiting: 0 });
    expect(other.told(OWN, VIEW, { now: 9999, waiting: 0 })).toBeUndefined();
    expect(other.told(OWN, VIEW, { now: 10_000, waiting: 0 })).toMatchObject({ lanes: 12 });
  });

  it('[HVN-03] no time gives no note, and a load that is missing or no number has no field (exceptional)', () => {
    expect(widthNote(undefined).told(FIXED, VIEW, { now: 0, waiting: 0 })).toBeUndefined();
    const bare = { lanes: 5, by: 'fixed', running: 5, others: 4, waiting: 0 };
    const at = { now: 0, waiting: 0 };
    expect(widthNote(1).told(FIXED, { running: 5, others: 4 }, at)).toStrictEqual(bare);
    expect(widthNote(1).told(FIXED, { running: 5, others: 4, load: Number.NaN }, at)).toStrictEqual(
      bare,
    );
  });
});
