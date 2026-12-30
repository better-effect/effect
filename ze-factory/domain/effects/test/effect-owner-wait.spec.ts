import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { unknownCauseOf } from '../src/effect-own.ts';
import { BUDGETS, runBench, seedBench } from '../src/testkit/effects-bench.ts';

const READS = new Set([
  'issue',
  'comments',
  'pull',
  'pullComments',
  'pullLabels',
  'openPullOf',
  'queueState',
  'dependencies',
  'claimRefs',
  'search',
  'login',
]);

function waitOwner(): readonly ResultEffect[] {
  return [{ kind: 'add-label', label: 'wait:owner' }];
}

function decide(): ReturnType<typeof seedBench> {
  return seedBench({ state: 'decide', labels: ['stage:decide'], effects: waitOwner() });
}

function writes(bench: ReturnType<typeof seedBench>): readonly string[] {
  return bench.tracker.calls.map((call) => call.method).filter((name) => !READS.has(name));
}

describe('effect owner wait: unit tests generated from this BDD description: Given an effect whose owner read stays unknown for its whole budget, When the class of the failure is outage or rate-limited, Then the effects end failed-no-write with the cause ownership-unknown and the class, so that the finish waits; When the class is another one, Then the cause stays the class as before; and no write lands in any case', () => {
  it('[OWE-01] a rate-limited owner read before the effect ends with the cause ownership-unknown: rate-limited and no write (exceptional)', async () => {
    const bench = decide();
    for (let n = 0; n < BUDGETS['rate-limited']; n += 1) {
      bench.tracker.failNext('comments', 'rate-limited');
    }
    const end = await runBench(bench);
    expect(end).toMatchObject({
      kind: 'failed-no-write',
      index: 0,
      cause: 'ownership-unknown: rate-limited',
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[OWE-02] a lost credential on the owner read keeps the class as the cause (invalid)', async () => {
    const bench = decide();
    bench.tracker.failNext('comments', 'credentials-lost');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'failed-no-write', index: 0, cause: 'credentials-lost' });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[OWE-03] a write used up by an outage whose owner read then fails by an outage ends with ownership-unknown: outage (exceptional)', async () => {
    const bench = decide();
    for (let n = 0; n < BUDGETS.outage; n += 1) bench.tracker.failNext('addLabel', 'outage');
    for (let n = 1; n < BUDGETS.outage; n += 1) bench.tracker.before('addLabel', () => undefined);
    bench.tracker.before('addLabel', () => {
      for (let n = 0; n < BUDGETS.outage; n += 1) bench.tracker.failNext('comments', 'outage');
    });
    const end = await runBench(bench);
    expect(end).toMatchObject({
      kind: 'failed-no-write',
      index: 0,
      cause: 'ownership-unknown: outage',
    });
    expect(bench.tracker.labelsOf(bench.input.order.issue.number)).not.toContain('wait:owner');
  });

  it('[OWE-04] unknownCauseOf names the class only for an unknown gate of a waiting class (valid, invalid)', () => {
    expect(unknownCauseOf({ kind: 'unknown-used-up', cls: 'outage' }, 'x')).toBe(
      'ownership-unknown: outage',
    );
    expect(
      unknownCauseOf({ kind: 'unknown-used-up', cls: 'rate-limited', retryAfterMs: 5 }, 'x'),
    ).toBe('ownership-unknown: rate-limited');
    expect(unknownCauseOf({ kind: 'unknown-used-up', cls: 'permission-denied' }, 'y')).toBe('y');
    expect(unknownCauseOf({ kind: 'verified' }, 'z')).toBe('z');
    expect(unknownCauseOf({ kind: 'lost', holderState: undefined }, 'w')).toBe('w');
  });
});
