import { describe, expect, it } from '@rstest/core';
import { oldestFirst } from '../src/oldest-first.ts';

const EARLY = '2026-12-18T10:00:00Z';
const LATE = '2026-12-18T10:01:00Z';
const HALF_AFTER = '2026-12-18T10:00:00.500Z';
const MINUTE_MS = 60_000;

describe('oldestFirst orders two rows from old to new', () => {
  it('[OFM-01] the earlier date comes first, in both argument orders, also with the higher id', () => {
    const early = { createdAt: EARLY, id: 9 };
    const late = { createdAt: LATE, id: 2 };
    expect(oldestFirst(early, late)).toBe(-MINUTE_MS);
    expect(oldestFirst(late, early)).toBe(MINUTE_MS);
    expect([late, early].toSorted(oldestFirst)).toStrictEqual([early, late]);
  });

  it('[OFM-02] at the same time the lower id comes first, and equal rows give 0', () => {
    const low = { createdAt: EARLY, id: 3 };
    const high = { createdAt: EARLY, id: 8 };
    expect(oldestFirst(low, high)).toBe(-5);
    expect(oldestFirst(high, low)).toBe(5);
    expect(oldestFirst(low, { ...low })).toBe(0);
    expect([high, low].toSorted(oldestFirst)).toStrictEqual([low, high]);
  });

  it('[OFM-03] a date that cannot be read or is empty counts as the oldest, and two of them order by id', () => {
    const real = { createdAt: EARLY, id: 1 };
    const broken = { createdAt: 'broken', id: 7 };
    const empty = { createdAt: '', id: 4 };
    expect(oldestFirst(broken, real)).toBe(-Date.parse(EARLY));
    expect(oldestFirst(real, broken)).toBe(Date.parse(EARLY));
    expect(oldestFirst(broken, empty)).toBe(3);
    expect(oldestFirst(empty, broken)).toBe(-3);
    expect([real, broken, empty].toSorted(oldestFirst)).toStrictEqual([empty, broken, real]);
  });

  it('[OFM-04] dates with and without milliseconds order by time, not by text', () => {
    const whole = { createdAt: EARLY, id: 6 };
    const half = { createdAt: HALF_AFTER, id: 5 };
    expect(oldestFirst(whole, half)).toBe(-500);
    expect(oldestFirst(half, whole)).toBe(500);
    expect([half, whole].toSorted(oldestFirst)).toStrictEqual([whole, half]);
  });
});
