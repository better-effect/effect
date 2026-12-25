import { describe, expect, it } from '@rstest/core';
import { TRACKER_WAIT_MS, trackerWaitMs } from '../src/index.ts';
import { TrackerError } from '../src/errors.ts';

const CEILING = 300_000;

function failureOf(retryAfterMs?: number): TrackerError {
  return new TrackerError({
    message: 'x',
    class: 'rate-limited',
    status: 429,
    write: false,
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
  });
}

describe('tracker wait: unit tests generated from this BDD description: Given a tracker failure, an attempt number and a ceiling, When the wait before the next attempt is asked, Then it grows by 5 from 2 seconds, a named retry time wins, a ceiling caps both, and a bad retry time or attempt gives the first step', () => {
  it('[ADTW-01] the waits of attempts 1 to 4 are 2, 10, 50 and 250 seconds (valid)', () => {
    expect(TRACKER_WAIT_MS).toBe(2000);
    expect(
      [1, 2, 3, 4].map((attempt) => trackerWaitMs(failureOf(), attempt, CEILING)),
    ).toStrictEqual([2000, 10_000, 50_000, 250_000]);
  });

  it('[ADTW-02] the first three waits of a budget of four attempts are about one minute in all (valid)', () => {
    const waits = [1, 2, 3].map((attempt) => trackerWaitMs(failureOf(), attempt, CEILING));
    expect(waits.reduce((sum, wait) => sum + wait, 0)).toBe(62_000);
  });

  it('[ADTW-03] a named retry time wins over the curve (valid)', () => {
    expect(trackerWaitMs(failureOf(7000), 1, CEILING)).toBe(7000);
    expect(trackerWaitMs(failureOf(7000), 4, CEILING)).toBe(7000);
  });

  it('[ADTW-04] the ceiling caps the curve and the named retry time (exceptional)', () => {
    expect(trackerWaitMs(failureOf(), 5, CEILING)).toBe(CEILING);
    expect(trackerWaitMs(failureOf(), 2, 5000)).toBe(5000);
    expect(trackerWaitMs(failureOf(900_000), 1, CEILING)).toBe(CEILING);
  });

  it('[ADTW-05] a negative or zero retry time is ignored and the curve decides (invalid)', () => {
    expect(trackerWaitMs(failureOf(-5), 2, CEILING)).toBe(10_000);
    expect(trackerWaitMs(failureOf(0), 3, CEILING)).toBe(50_000);
  });

  it('[ADTW-06] an attempt of zero or less counts as the first attempt, and a ceiling under the first step cuts it (exceptional)', () => {
    expect(trackerWaitMs(failureOf(), 0, CEILING)).toBe(2000);
    expect(trackerWaitMs(failureOf(), -3, CEILING)).toBe(2000);
    expect(trackerWaitMs(failureOf(), 1, 1000)).toBe(1000);
  });
});
