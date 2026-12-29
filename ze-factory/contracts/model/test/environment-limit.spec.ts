import { describe, expect, it } from '@rstest/core';
import { DEFAULT_TUNING, environmentCountOf, isVendorScopedCause } from '../src/index.ts';

const OFF = DEFAULT_TUNING.breakers.environmentFailures;
const ON = { ...OFF, scaleWithWorkers: true };

describe('environment limit: unit tests generated from this BDD description: Given the environment breaker config and the number of worker slots, When the runner asks for the count of environment ends that trips the runner hold, Then the count stays at its key until the scale key is on, then it grows by one step for each 4 worker slots with no upper ceiling, and the vendor-scoped causes are named so they stay out of the count', () => {
  it('[ADEW-01] with the scale key off or absent the count is the key whatever the workers (valid)', () => {
    expect(OFF.scaleWithWorkers).toBe(false);
    for (const workers of [0, 1, 4, 21, 400]) {
      expect([workers, environmentCountOf(OFF, workers)]).toStrictEqual([workers, 6]);
      expect([workers, environmentCountOf({ count: 6, windowMinutes: 30 }, workers)]).toStrictEqual(
        [workers, 6],
      );
    }
  });

  it('[ADEW-02] with the scale key on the count is the key up to 4 workers and grows by the key for each further 4 workers, rounded up (valid)', () => {
    const rows: readonly (readonly [number, number])[] = [
      [0, 6],
      [1, 6],
      [4, 6],
      [5, 12],
      [8, 12],
      [9, 18],
      [21, 36],
    ];
    expect(rows.map(([workers]) => environmentCountOf(ON, workers))).toStrictEqual(
      rows.map(([, count]) => count),
    );
  });

  it('[ADEW-03] there is no ceiling: 4000 workers give 6000 and a changed count scales too (exceptional)', () => {
    expect(environmentCountOf(ON, 4000)).toBe(6000);
    expect(environmentCountOf({ ...ON, count: 3 }, 21)).toBe(18);
  });

  it('[ADEW-04] a worker count that is not a finite number gives the plain count (invalid)', () => {
    expect(environmentCountOf(ON, Number.NaN)).toBe(6);
    expect(environmentCountOf(ON, Number.POSITIVE_INFINITY)).toBe(6);
    expect(environmentCountOf(ON, -3)).toBe(6);
  });

  it('[ADEW-05] provider-wait and agent-error are the only vendor-scoped causes, and no other cause, no text around it and no cause at all is (valid, invalid)', () => {
    expect(isVendorScopedCause('provider-wait')).toBe(true);
    expect(isVendorScopedCause('agent-error')).toBe(true);
    for (const cause of ['outage', 'died', 'provider-wait: x', 'Provider-wait', '', undefined]) {
      expect([cause, isVendorScopedCause(cause)]).toStrictEqual([cause, false]);
    }
  });
});
