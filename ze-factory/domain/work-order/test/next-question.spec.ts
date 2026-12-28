import { fakeClock, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeGit, fakeTracker, SAMPLE_REPOSITORY, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { newQuestionRows } from '../src/question-rows.ts';
import {
  lateText,
  nextQuestionText,
  questionCacheOf,
  questionWaitOf,
  withQuestionId,
} from '../src/next-question.ts';
import { reservedNumbersOf } from '../src/question-reserve.ts';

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

async function sleeping(clock: ReturnType<typeof fakeClock>, count: number): Promise<void> {
  while (clock.pending().length < count) await Promise.resolve();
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

describe('next-question: unit tests generated from this BDD description: Given a tracker with a newest question number, When the next question number is read for an order with no cache or with a cache that has a time to live, Then no cache reads the tracker on every call, a cache reads it once in its time and hands out a free number to each order, an expired entry is read again, a failed read is shown as an error and is never kept, and the cache of one loop or queue is never used for another and is no property of the tracker (ADNQ-01 to ADNQ-07, ADNQ-11, ADNQ-12), and with a wait an order never stands longer than that time on a slow scan and says so, while a wait of 0 waits for the end (ADNQ-08 to ADNQ-10), and with decide.numberQuestions the order gets the place Q<n> and the runner takes each number once (ADNQ-20 to ADNQ-23)', () => {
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
    const cache = { ttlMs: TTL, now: () => 1000, rows: newQuestionRows() };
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
    const cache = { ttlMs: TTL, now: () => time.now, rows: newQuestionRows() };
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
    const cache = { ttlMs: TTL, now: () => 5, rows: newQuestionRows() };
    tracker.failNext('newestQuestion', 'outage');
    const failed = JSON.stringify(await textOf(tracker, cache));
    expect(failed).toContain('"newest":null');
    expect(failed).toContain('"next":null');
    expect(failed).toContain('outage');
    expect(await textOf(tracker, cache)).toStrictEqual({ newest: 41, next: 42 });
    expect(reads(tracker)).toBe(2);
  });

  it('[ADNQ-05] two loops with rows of their own over one tracker, and two queues of one loop, keep their own entries (invalid sharing)', async () => {
    const tracker = trackerOf(10);
    const now = (): number => 7;
    const one = { ttlMs: TTL, now, rows: newQuestionRows() };
    const two = { ttlMs: TTL, now, rows: newQuestionRows() };
    expect(await textOf(tracker, one)).toStrictEqual({ newest: 10, next: 11 });
    expect(await textOf(tracker, two)).toStrictEqual({ newest: 10, next: 11 });
    expect(await textOf(tracker, one, QUEUE + 1)).toStrictEqual({ newest: 10, next: 11 });
    expect(reads(tracker)).toBe(3);
    expect(await textOf(tracker, one)).toStrictEqual({ newest: 10, next: 12 });
    expect(reads(tracker)).toBe(3);
  });

  it('[ADNQ-06] questionCacheOf gives no cache for a missing section, a time of 0 or a time with no rows, and a cache with the given rows for a time above 0 (valid, invalid)', () => {
    const now = (): number => 3;
    const questionRows = newQuestionRows();
    const speedOf = (nextQuestionCacheMs: number) => ({
      nextQuestionCacheMs,
      upfrontScratch: true,
    });
    expect(questionCacheOf({ now, questionRows })).toStrictEqual({});
    expect(questionCacheOf({ now, questionRows, orderSpeed: speedOf(0) })).toStrictEqual({});
    expect(questionCacheOf({ now, orderSpeed: speedOf(9) })).toStrictEqual({});
    const made = questionCacheOf({ now, questionRows, orderSpeed: speedOf(9) });
    expect(made).toStrictEqual({ questionCache: { ttlMs: 9, now, rows: questionRows } });
    expect(made.questionCache?.rows).toBe(questionRows);
  });

  it('[ADNQ-07] a time to live with no ceiling is kept as it is (exceptional)', () => {
    const now = (): number => 0;
    const huge = Number.MAX_SAFE_INTEGER;
    const questionRows = newQuestionRows();
    expect(
      questionCacheOf({
        now,
        questionRows,
        orderSpeed: { nextQuestionCacheMs: huge, upfrontScratch: true },
      }),
    ).toStrictEqual({ questionCache: { ttlMs: huge, now, rows: questionRows } });
  });

  it('[ADNQ-11] a frozen tracker gets the cache too: one read, and the next free number for each call (exceptional)', async () => {
    const tracker = Object.freeze(trackerOf());
    const cache = { ttlMs: TTL, now: () => 11, rows: newQuestionRows() };
    expect(await textOf(tracker, cache)).toStrictEqual({ newest: 41, next: 42 });
    expect(await textOf(tracker, cache)).toStrictEqual({ newest: 41, next: 43 });
    expect(reads(tracker)).toBe(1);
  });

  it('[ADNQ-12] a cached read defines no property on the tracker (invalid)', async () => {
    const tracker = trackerOf();
    const before = Reflect.ownKeys(tracker);
    const cache = { ttlMs: TTL, now: () => 12, rows: newQuestionRows() };
    expect(await textOf(tracker, cache)).toStrictEqual({ newest: 41, next: 42 });
    expect(await textOf(tracker, cache)).toStrictEqual({ newest: 41, next: 43 });
    expect(reads(tracker)).toBe(1);
    expect(Reflect.ownKeys(tracker)).toStrictEqual(before);
  });

  it('[ADNQ-08] a read that ends inside the wait gives its number, and the wait comes from the config (valid)', async () => {
    const tracker = trackerOf();
    const text = valueOf(await run(nextQuestionText(tracker, QUEUE, undefined, 3000)));
    expect(JSON.parse(text)).toStrictEqual({ newest: 41, next: 42 });
    const speed = { nextQuestionCacheMs: 0, upfrontScratch: true };
    expect(questionWaitOf({ orderSpeed: { ...speed, nextQuestionWaitMs: 3000 } })).toStrictEqual({
      questionWaitMs: 3000,
    });
    expect(questionWaitOf({ orderSpeed: speed })).toStrictEqual({});
    expect(questionWaitOf({})).toStrictEqual({});
  });

  it('[ADNQ-09] a scan that is slower than the wait gives null numbers and says that the scan goes on (exceptional)', async () => {
    const slow = {
      ...trackerOf(),
      newestQuestion: () =>
        op('slow-scan')(async (ctx) => {
          await ctx.sleep(60_000);
          return 41;
        }),
    };
    const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
    const done = run(nextQuestionText(slow, QUEUE, undefined, 3000), {}, { clock });
    await sleeping(clock, 2);
    await clock.advance(3000);
    const text = valueOf(await done);
    expect(JSON.parse(text)).toStrictEqual({ newest: null, next: null, error: lateText(3000) });
  });

  it('[ADNQ-10] a wait of 0 waits for the end of a slow scan, as before (valid, regression)', async () => {
    const slow = {
      ...trackerOf(),
      newestQuestion: () =>
        op('slow-scan')(async (ctx) => {
          await ctx.sleep(60_000);
          return 41;
        }),
    };
    const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
    const done = run(nextQuestionText(slow, QUEUE, undefined, 0), {}, { clock });
    await sleeping(clock, 1);
    await clock.advance(60_000);
    const text = valueOf(await done);
    expect(JSON.parse(text)).toStrictEqual({ newest: 41, next: 42 });
  });

  it('[ADNQ-20] with numberQuestions the order gets the place and no number, and the tracker is not read (valid)', async () => {
    const tracker = trackerOf();
    const { questionCache } = questionCacheOf({ now: () => 1, numberQuestions: true });
    expect(await textOf(tracker, questionCache)).toMatchObject({ newest: null, next: 'Q<n>' });
    expect(reads(tracker)).toBe(0);
    expect(questionCacheOf({ now: () => 1 })).toStrictEqual({});
  });

  it('[ADNQ-21] each take gives a new number while the tracker still shows the old one, and a failed read gives none and loses none (valid, exceptional)', async () => {
    const tracker = trackerOf();
    const git = fakeGit({ remote: { main: 'a'.repeat(40) } });
    const numbers = reservedNumbersOf({ tracker, git, queue: QUEUE, waitMs: 0 });
    const take = async (): Promise<number | undefined> => valueOf(await run(numbers.take()));
    expect([await take(), await take()]).toStrictEqual([42, 43]);
    tracker.failNext('newestQuestion', 'outage');
    expect(await take()).toBeUndefined();
    expect(await take()).toBe(44);
  });

  it('[ADNQ-22] the id goes in the place, takes the place of a number that the worker chose, and marks a bare QUESTION line (valid)', () => {
    expect(withQuestionId('## Q<n>: Pick\n\nQ<n> A', 'Q515')).toBe('## Q515: Pick\n\nQ515 A');
    expect(withQuestionId('## Q52: Pick (Q521 is old)\n\nQ52 A', 'Q515')).toBe(
      '## Q515: Pick (Q521 is old)\n\nQ515 A',
    );
    expect(withQuestionId('QUESTION\n\nWhich one?', 'Q515')).toBe('QUESTION Q515\n\nWhich one?');
    expect(withQuestionId('## Q#??: Pick', 'Q515')).toBe('## Q515: Pick');
  });

  it('[ADNQ-23] a body that holds the id already, and a body with no title, stay as they are (invalid)', () => {
    for (const body of ['## Q515: Pick\n\nQ515 A', 'QUESTIONS of Q3', '']) {
      expect(withQuestionId(body, 'Q515')).toBe(body);
    }
  });
});
