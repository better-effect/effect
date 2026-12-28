import { describe, expect, it } from '@rstest/core';
import { causeNoted, causesCleared } from '../src/index.ts';
import type { FailedCauses } from '../src/index.ts';

const EMPTY: FailedCauses = {};

describe('failed causes: unit tests generated from this BDD description: Given a slot that keeps the causes of its failed runs since its last good run, When a run fails, Then a new cause is kept and a cause that came before is named as repeated, and When a run ends well, Then nothing is kept', () => {
  it('[FCA-01] the first failure and a failure of another cause name no repeat (valid)', () => {
    const two = causeNoted(causeNoted(EMPTY, 'gate-refused'), 'session-stuck');
    expect(two).toStrictEqual({ failedCauses: ['gate-refused', 'session-stuck'] });
  });

  it('[FCA-02] a cause that came before is the repeated cause, also with another cause between (invalid)', () => {
    const twice = causeNoted(causeNoted(EMPTY, 'gate-refused'), 'gate-refused');
    expect(twice.repeatedCause).toBe('gate-refused');
    const between = causeNoted(
      causeNoted(causeNoted(EMPTY, 'gate-refused'), 'session-stuck'),
      'gate-refused',
    );
    expect(between.repeatedCause).toBe('gate-refused');
  });

  it('[FCA-03] a good end clears both fields, and a record with no field stays the same object (exceptional)', () => {
    const twice = causeNoted(causeNoted(EMPTY, 'gate-refused'), 'gate-refused');
    const cleared = causesCleared(twice);
    expect(cleared).toStrictEqual({ failedCauses: [], repeatedCause: null });
    expect(causeNoted(cleared, 'gate-refused').repeatedCause).toBeNull();
    expect(causesCleared(EMPTY)).toBe(EMPTY);
  });
});
