import { describe, expect, it } from '@rstest/core';
import { spanBudget } from '../src/span-budget.ts';

describe('the bounds of the spans: unit tests generated from this BDD description: Given a queue with a limit and a limit for each second, When spans come, Then they are taken up to both limits and the rest is dropped and counted; When a batch ends, Then its room is free again and it counts as sent or as failed', () => {
  it('[TRBG-01] a sent batch frees its room (valid)', () => {
    const budget = spanBudget({ queueMax: 2, perSecond: 10, tick: () => 0 });
    expect([budget.take(), budget.take(), budget.take()]).toStrictEqual([true, true, false]);
    budget.done(2, true);
    expect(budget.take()).toBe(true);
    expect(budget.counts()).toStrictEqual({ made: 3, sent: 2, failed: 0, dropped: 1, queued: 1 });
  });

  it('[TRBG-02] over the limit of a second a span is dropped, and the next second takes again (invalid)', () => {
    let now = 0;
    const budget = spanBudget({ perSecond: 1, tick: () => now });
    expect([budget.take(), budget.take()]).toStrictEqual([true, false]);
    now = 1000;
    expect(budget.take()).toBe(true);
    expect(budget.counts().dropped).toBe(1);
  });

  it('[TRBG-03] a failed batch is counted, and an end that comes twice gives no negative queue (exceptional)', () => {
    const budget = spanBudget({ perSecond: 10, tick: () => 0 });
    budget.take();
    budget.done(1, false);
    budget.done(1, false);
    expect(budget.counts()).toMatchObject({ failed: 2, queued: 0 });
  });
});
