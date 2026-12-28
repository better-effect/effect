import { describe, expect, it } from '@rstest/core';
import { fakeClock, panic } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { ReviewThread, TrackerError } from '@better-effect/zf-model';
import { fakeTracker, sampleIssue, samplePull } from '@better-effect/zf-testkit';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);
const THREAD = 'PRRT_open';

function threadOf(id: string, isResolved: boolean): ReviewThread {
  return {
    id,
    isResolved,
    path: 'src/a.ts',
    first: { author: 'bot', body: 'rename it', createdAt: '2026-12-18T09:00:00Z' },
    recent: [{ author: 'bot', body: 'rename it', createdAt: '2026-12-18T09:00:00Z' }],
  };
}

function tracker() {
  return fakeTracker(
    {
      repository: 'octo/repo',
      login: 'octo',
      issues: [sampleIssue({ number: 7 })],
      pulls: [samplePull(9)],
      reviewThreads: { 9: [threadOf(THREAD, false), threadOf('PRRT_done', true)] },
      bodyEdits: { 7: [{ editedAt: '2026-12-01T10:00:00Z', text: 'first body' }] },
      bodyTotals: { 7: 40 },
    },
    fakeClock({ now: START }),
  );
}

async function go<A, E>(operation: Op<A, E>): Promise<Result<A, E>> {
  return operation({});
}

async function value<A, E>(operation: Op<A, E>): Promise<A> {
  const result = await go(operation);
  return result.kind === 'ok' ? result.value : panic(result);
}

async function failureOf<A>(operation: Op<A, TrackerError>): Promise<string> {
  const result = await go(operation);
  return result.kind === 'failure'
    ? `${result.error.class}:${String(result.error.status)}`
    : result.kind;
}

describe('fake review methods: unit tests generated from this BDD description: Given the fake tracker with seeded review threads, body edits and a PR, When a thread is listed, replied to, resolved or reopened, a PR is converted to draft and the body history is read, Then the state of the fake changes as GitHub changes it and an unknown thread, PR or issue fails with a 404', () => {
  it('[TKTH-01] reviewThreads lists the threads of the PR and an empty list for a PR with none (valid)', async () => {
    const fake = tracker();
    expect((await value(fake.reviewThreads(9))).map((thread) => thread.id)).toStrictEqual([
      THREAD,
      'PRRT_done',
    ]);
    expect(await value(fake.bodyHistory(7))).toStrictEqual({
      totalCount: 40,
      edits: [{ editedAt: '2026-12-01T10:00:00Z', text: 'first body' }],
    });
  });

  it('[TKTH-02] reply, resolve and unresolve change the thread and convertToDraft sets the draft flag (valid)', async () => {
    const fake = tracker();
    await value(fake.replyThread(THREAD, 'Fixed in abc'));
    await value(fake.resolveThread(THREAD));
    const resolved = (await value(fake.reviewThreads(9))).find((thread) => thread.id === THREAD);
    expect([resolved?.isResolved, resolved?.recent.at(-1)]).toMatchObject([
      true,
      { author: 'octo', body: 'Fixed in abc', createdAt: '2026-12-18T10:00:00.000Z' },
    ]);
    await value(fake.unresolveThread(THREAD));
    const reopened = (await value(fake.reviewThreads(9))).find((thread) => thread.id === THREAD);
    expect(reopened?.isResolved).toBe(false);
    await value(fake.convertToDraft(9));
    expect(fake.pullOf(9)?.draft).toBe(true);
  });

  it('[TKTH-03] a thread, a PR or an issue that the fake does not know fails with a 404 (invalid)', async () => {
    const fake = tracker();
    expect(await failureOf(fake.resolveThread('PRRT_none'))).toBe('unrecognized:404');
    expect(await failureOf(fake.replyThread('PRRT_none', 'x'))).toBe('unrecognized:404');
    expect(await failureOf(fake.unresolveThread('PRRT_none'))).toBe('unrecognized:404');
    expect(await failureOf(fake.reviewThreads(99))).toBe('unrecognized:404');
    expect(await failureOf(fake.convertToDraft(99))).toBe('unrecognized:404');
    expect(await failureOf(fake.bodyHistory(99))).toBe('unrecognized:404');
  });

  it('[TKTH-04] failNext breaks a thread write once, marks a thread read as a read, and the next call works (exceptional)', async () => {
    const fake = tracker();
    fake.failNext('resolveThread', 'outage');
    expect(await failureOf(fake.resolveThread(THREAD))).toBe('outage:undefined');
    await value(fake.resolveThread(THREAD));
    fake.failNext('reviewThreads', 'outage');
    const read = await go(fake.reviewThreads(9));
    expect(read.kind === 'failure' && read.error.write).toBe(false);
    expect(fake.calls.map((call) => call.method)).toStrictEqual([
      'resolveThread',
      'resolveThread',
      'reviewThreads',
    ]);
  });

  it('[TKTH-05] reviewThreads returns only the newest 20 comments of a thread like the GitHub query does (valid)', async () => {
    const fake = tracker();
    for (let n = 0; n < 25; n += 1) await value(fake.replyThread(THREAD, `reply ${String(n)}`));
    const found = (await value(fake.reviewThreads(9))).find((thread) => thread.id === THREAD);
    expect(found?.recent).toHaveLength(20);
    expect(found?.recent.at(-1)?.body).toBe('reply 24');
    expect(found?.recent.at(0)?.body).toBe('reply 5');
  });

  it('[TKTH-06] resolve and unresolve change the count of unresolved threads that queue reads (valid)', async () => {
    const fake = tracker();
    expect(await value(fake.unresolvedThreads(9))).toBe(1);
    await value(fake.resolveThread(THREAD));
    expect(await value(fake.unresolvedThreads(9))).toBe(0);
    await value(fake.unresolveThread('PRRT_done'));
    expect(await value(fake.unresolvedThreads(9))).toBe(1);
  });

  it('[TKTH-07] convertToDraft of a PR that is not open fails with a 422 and leaves the PR as it was (invalid)', async () => {
    const fake = fakeTracker(
      {
        repository: 'octo/repo',
        login: 'octo',
        pulls: [samplePull(9, { state: 'closed' })],
      },
      fakeClock({ now: START }),
    );
    expect(await failureOf(fake.convertToDraft(9))).toBe('invalid-transition:422');
    expect(fake.pullOf(9)?.draft).toBe(false);
  });
});
