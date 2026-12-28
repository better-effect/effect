import { describe, expect, it } from '@rstest/core';
import { FRESH_RECORD, admit, afterEnding, recordOf, waitLeft } from '../src/breaker-record.ts';
import type { BreakerRecord, Limits } from '../src/breaker-record.ts';

function limitsOf(open: number): Limits {
  return { failureThreshold: 1, open, halfOpenTrials: 1, trialLimit: Math.max(open, 30_000) };
}

function openedAt(at: number): BreakerRecord {
  return { ...FRESH_RECORD, state: 'open', period: 1, openedAt: at };
}

describe('temporary breaker timing', () => {
  it('[TMP-01] large clock values keep the exact wait', () => {
    const big = 2 ** 55;
    const huge = 2 ** 1023;
    for (const [start, open, now, hint] of [
      [2, big, big, 2],
      [3, big, big, 3],
      [5.5, big, big, 6],
      [6.5, big, big, 7],
      [-big, big, -2, 2],
      [-big, big, -3, 3],
      [1234.5, huge, huge, 1235],
      [2 ** -40, 30_000, 30_000, 1],
      [2 ** -40, 30_000, 29_999, 2],
      [-30_000, 30_000, -(2 ** -40), 1],
      [0, 0.0001, 0, 1],
      [0, 30_000, 30_000, 0],
    ] as const) {
      expect(waitLeft(openedAt(start), limitsOf(open), now)).toBe(hint);
    }
  });

  it('[TMP-02] a pending trial keeps its slot at the end of the clock range', () => {
    const max = Number.MAX_VALUE;
    for (const [open, now] of [
      [2 ** 971 + 2 ** 920, max - 2 ** 971],
      [0, max],
      [max, max],
      [2 ** 1023, 2 ** 1023],
    ] as const) {
      const limits = limitsOf(open);
      const first = admit(openedAt(0), limits, now);
      const stored = recordOf(first.record);
      expect(admit(stored, limits, now).retryAfter).toBe(0);
      expect(first.ticket).toBeDefined();
      if (first.ticket === undefined) continue;
      expect(afterEnding(stored, first.ticket, 'abort', limits, now).trials).toStrictEqual([]);
    }
  });

  it('[TMP-03] a deadline that rounds down keeps the slot for the full limit', () => {
    const limits = limitsOf(30_000 + 2 ** -14);
    const now = -1_700_000_000_000;
    const first = admit(openedAt(now - 30_001), limits, now);
    expect(admit(first.record, limits, now + 30_000).retryAfter).toBe(0);
  });
});
