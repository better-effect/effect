import { describe, expect, it } from '@rstest/core';
import {
  CAP_DRAIN_MS,
  HEAL_EVERY_MS,
  ITEM_COOLDOWN_MS,
  ITEM_FAILURE_WINDOW_MS,
  PICK_WAIT_MS,
  POLISH_EVERY_MS,
} from '@better-effect/zf-model';
import { DEFAULT_RETRY, limitOf, limitsOf, retryBudgets, TIME_KEYS } from '../src/limits.ts';

const LEASE_LINE = '- `lease`: A claim lease is 30 minutes. It starts again at each beat.';
const BEAT_LINE = '- `beat`: Beat at least every 5 minutes.';
const WATCH_LINE =
  '- `watch`: The watch runs every 15 minutes. The sweep note must be younger than 20 minutes. The watch note must be younger than 45 minutes.';
const WIP_LINES = [
  '- `wip-plan`: 15. The WIP limit of plan review.',
  '- `wip-code`: 10. The WIP limit of red review, green, code review and merge together.',
].join('\n');
const RETRY_LINE =
  '- `retry`: The total attempts of one operation on one item, across all runs, the first attempt included: outage 4, rate-limited 4, ambiguous-write 3, stale 3, credentials-lost 1, unrecognized 2, ownership-lost 1, permission-denied 1, invalid-transition 1. A count of 1 is no retry.';
const REAL_TEXT = [LEASE_LINE, BEAT_LINE, WATCH_LINE, WIP_LINES, RETRY_LINE].join('\n');

describe('limits: unit tests generated from this BDD description: Given the text of the limits file, When a key is read, Then it gives milliseconds or a count, a bad value is invalid with its line, and a missing key takes its default and is named', () => {
  it('[ADLI-01] the lease of 30 minutes is 1800000 milliseconds, and the first number of a line wins', () => {
    expect(limitOf(REAL_TEXT, 'lease')).toStrictEqual({ kind: 'valid', value: 1_800_000 });
    expect(limitOf(REAL_TEXT, 'beat')).toStrictEqual({ kind: 'valid', value: 300_000 });
    expect(limitOf(REAL_TEXT, 'watch')).toStrictEqual({ kind: 'valid', value: 900_000 });
    expect(limitOf('- `heal`: The heal runs every 2 hours.', 'heal')).toStrictEqual({
      kind: 'valid',
      value: 7_200_000,
    });
  });

  it('[ADLI-02] the retry budget reads each class and takes the default for a class it does not name', () => {
    const budgets = retryBudgets(REAL_TEXT);
    expect(budgets.outage).toBe(4);
    expect(budgets['credentials-lost']).toBe(1);
    expect(budgets['permission-denied']).toBe(1);
    expect(retryBudgets('')).toStrictEqual(DEFAULT_RETRY);
  });

  it('[ADLI-03] the WIP limits are counts', () => {
    expect(limitOf(REAL_TEXT, 'wip-plan')).toStrictEqual({ kind: 'valid', value: 15 });
    expect(limitOf(REAL_TEXT, 'wip-code')).toStrictEqual({ kind: 'valid', value: 10 });
    const { limits } = limitsOf(REAL_TEXT);
    expect([limits.wipPlan, limits.wipCode]).toStrictEqual([15, 10]);
  });

  it('[ADLI-04] a WIP count that is not a whole number is invalid and names its line', () => {
    const line = '- `wip-plan`: -1. The WIP limit of plan review.';
    expect(limitOf(line, 'wip-plan')).toStrictEqual({ kind: 'invalid', line });
    expect(limitOf('- `lease`: no number here.', 'lease')).toStrictEqual({
      kind: 'invalid',
      line: '- `lease`: no number here.',
    });
    expect(limitsOf(line).limits.wipPlan).toBeUndefined();
  });

  it('[ADLI-05] a missing heal takes its default and is named', () => {
    const { limits, missing } = limitsOf(REAL_TEXT);
    expect(limits.lease).toBe(1_800_000);
    expect(limits.heal).toBe(HEAL_EVERY_MS);
    expect(limits.polish).toBe(POLISH_EVERY_MS);
    expect(limits.itemCooldown).toBe(ITEM_COOLDOWN_MS);
    expect(limits.pickWait).toBe(PICK_WAIT_MS);
    expect(missing).toContain('heal');
    expect(missing).not.toContain('lease');
  });

  it('[ADLI-05B] a limits text without item-failure-window and cap-drain gives their defaults and names both as missing, like heal (invalid)', () => {
    const { limits, missing } = limitsOf(REAL_TEXT);
    expect(limits.itemFailureWindow).toBe(ITEM_FAILURE_WINDOW_MS);
    expect(limits.capDrain).toBe(CAP_DRAIN_MS);
    expect(ITEM_FAILURE_WINDOW_MS).toBe(86_400_000);
    expect(CAP_DRAIN_MS).toBe(3_600_000);
    expect(missing).toContain('item-failure-window');
    expect(missing).toContain('cap-drain');
  });

  it('[ADLI-05C] item-failure-window and cap-drain read the first duration of their line, and a line with no duration is named as missing with its default (valid, exceptional)', () => {
    const text = [
      REAL_TEXT,
      '- `item-failure-window`: An item with 2 failed runs within 12 hours is not claimed again.',
      '- `cap-drain`: The drain after a cap waits at most 45 minutes.',
    ].join('\n');
    const read = limitsOf(text);
    expect(read.limits.itemFailureWindow).toBe(43_200_000);
    expect(read.limits.capDrain).toBe(2_700_000);
    expect(read.missing).not.toContain('item-failure-window');
    expect(read.missing).not.toContain('cap-drain');
    const bad = limitsOf(`${REAL_TEXT}\n- \`cap-drain\`: no time here.`);
    expect(bad.limits.capDrain).toBe(CAP_DRAIN_MS);
    expect(bad.missing).toContain('cap-drain');
  });

  it('[ADLI-06] empty text gives every default and names every time key', () => {
    const { limits, missing } = limitsOf('');
    expect(missing).toStrictEqual(TIME_KEYS.map((entry) => entry.key));
    expect(limits.retry).toStrictEqual(DEFAULT_RETRY);
    expect(limits.wipPlan).toBeUndefined();
    expect(limitOf('', 'lease')).toStrictEqual({ kind: 'invalid', line: undefined });
  });
});
