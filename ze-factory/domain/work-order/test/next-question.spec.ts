import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeTracker, SAMPLE_REPOSITORY, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { nextQuestionText, questionCacheOf } from '../src/next-question.ts';

const QUEUE = 730;
const TTL = 600_000;

function trackerOf(newest = 41): ReturnType<typeof fakeTracker> {
  return fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', issues: [], newestQuestion: newest },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
}

function reads(tracker: ReturnType<typeof fakeTracker>): number {
  return tracker.calls.filter((call) => call.method === 'newestQuestion').length;
}

async function textOf(
  tracker: ReturnType<typeof fakeTracker>,
  cache?: Parameters<typeof nextQuestionText>[2],
  queue = QUEUE,
): Promise<unknown> {
  const text = valueOf(await run(nextQuestionText(tracker, queue, cache)));
  const parsed: unknown = JSON.parse(text);
  return parsed;
}

describe('next-question: unit tests generated from this BDD description: Given a tracker with a newest question number, When the next question number is read for an order with no cache or with a cache that has a time to live, Then no cache reads the tracker on every call, a cache reads it once in its time and hands out a free number to each order, an expired entry is read again, a failed read is shown as an error and is never kept, and the cache of one tracker or queue is never used for another (ADNQ-01 to ADNQ-07)', () => {
  it('[ADNQ-01] with no cache, or a time to live of 0, every call reads the tracker and gives newest and newest plus one (valid, regression)', async () => {
    const tracker = trackerOf();
    expect(await textOf(tracker)).toStrictEqual({ newest: 41, next: 42 });
    expect(await textOf(tracker, { ttlMs: 0, now: () => 1 })).toStrictEqual({
      newest: 41,
      next: 42,
    });
    expect(reads(tracker)).toBe(2);
  });

  it('[ADNQ-02] with a time to live the tracker is read once and each call gets the next free number (valid)', async () => {
    const tracker = trackerOf();
    const cache = { ttlMs: TTL, now: () => 1000 };
    const found = [
      await textOf(tracker, cache),
      await textOf(tracker, cache),
      await textOf(tracker, cache),
    ];
    expect(found).toStrictEqual([
      { newest: 41, next: 42 },
      { newest: 41, next: 43 },
      { newest: 41, next: 44 },
    ]);
    expect(reads(tracker)).toBe(1);
  });

  it('[ADNQ-03] an entry older than the time to live is read again (valid)', async () => {
    const tracker = trackerOf();
    const time = { now: 0 };
    const cache = { ttlMs: TTL, now: () => time.now };
    await textOf(tracker, cache);
    time.now = TTL - 1;
    await textOf(tracker, cache);
    expect(reads(tracker)).toBe(1);
    time.now = TTL;
    expect(await textOf(tracker, cache)).toStrictEqual({ newest: 41, next: 42 });
    expect(reads(tracker)).toBe(2);
  });

  it('[ADNQ-04] a failed read is shown as an error with null numbers and is not kept, so the next call reads again (exceptional)', async () => {
    const tracker = trackerOf();
    const cache = { ttlMs: TTL, now: () => 5 };
    tracker.failNext('newestQuestion', 'outage');
    const failed = JSON.stringify(await textOf(tracker, cache));
    expect(failed).toContain('"newest":null');
    expect(failed).toContain('"next":null');
    expect(failed).toContain('outage');
    expect(await textOf(tracker, cache)).toStrictEqual({ newest: 41, next: 42 });
    expect(reads(tracker)).toBe(2);
  });

  it('[ADNQ-05] two trackers and two queues keep their own entries (invalid sharing)', async () => {
    const one = trackerOf(10);
    const two = trackerOf(20);
    const cache = { ttlMs: TTL, now: () => 7 };
    expect(await textOf(one, cache)).toStrictEqual({ newest: 10, next: 11 });
    expect(await textOf(two, cache)).toStrictEqual({ newest: 20, next: 21 });
    expect(await textOf(one, cache, QUEUE + 1)).toStrictEqual({ newest: 10, next: 11 });
    expect(reads(one)).toBe(2);
  });

  it('[ADNQ-06] questionCacheOf gives no cache for a missing section or a time of 0, and a cache for a time above 0 (valid)', () => {
    const now = (): number => 3;
    expect(questionCacheOf({ now })).toStrictEqual({});
    expect(
      questionCacheOf({ now, orderSpeed: { nextQuestionCacheMs: 0, upfrontScratch: true } }),
    ).toStrictEqual({});
    expect(
      questionCacheOf({ now, orderSpeed: { nextQuestionCacheMs: 9, upfrontScratch: true } }),
    ).toStrictEqual({ questionCache: { ttlMs: 9, now } });
  });

  it('[ADNQ-07] a time to live with no ceiling is kept as it is (exceptional)', () => {
    const now = (): number => 0;
    const huge = Number.MAX_SAFE_INTEGER;
    expect(
      questionCacheOf({ now, orderSpeed: { nextQuestionCacheMs: huge, upfrontScratch: true } }),
    ).toStrictEqual({ questionCache: { ttlMs: huge, now } });
  });
});
