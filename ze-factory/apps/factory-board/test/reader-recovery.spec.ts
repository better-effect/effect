import { describe, expect, it } from '@rstest/core';
import { delayAfter, readKindOf, readOnce } from '../src/index.ts';
import type { BoardComment, ReadFailure, ReaderMemory } from '../src/index.ts';
import { FULL_READ_MS, GRAPH_FRESH_MS, LOW_BUDGET_MS, MAX_PAGES, POLL_MS } from '../src/config.ts';
import {
  API,
  C1,
  C2,
  C3,
  NOW,
  SECOND_MS,
  START,
  depsOf,
  empty,
  expectedPull,
  failureOf,
  fakeFetch,
  gql,
  gqlPull,
  held,
  json,
  kindOf,
  limits,
  make,
  partsOf,
  restOf,
  routed,
  urlAt,
} from './reader-rig.ts';

const MINUTE_MS = 60_000;
const OLD_OK = NOW - 10 * SECOND_MS;
const DELTA_URL = `${API}/repos/better-effect/effect/issues/comments?sort=updated&direction=asc&since=${encodeURIComponent(C2.updatedAt)}&per_page=100`;

function statusOf(
  failure: ReadFailure | undefined,
  failures: number,
  limit?: ReaderMemory['status']['limit'],
): ReaderMemory {
  const memory = held();
  return { ...memory, status: { ...memory.status, failure, failures, limit } };
}

function spent(remaining: number, limit: number, resetAt: number | undefined): ReaderMemory {
  return statusOf(undefined, 0, { remaining, limit, resetAt });
}

function repoCalls(calls: readonly { readonly url: string }[]): readonly string[] {
  return calls.filter((call) => kindOf(call.url) === 'repo').map((call) => call.url);
}

describe('factory board reader recovery: unit tests generated from this BDD description: Given a fake fetch, an input clock and the memory of the reader, When a later step of a read fails, a read fails again and again, the budget of GitHub runs low, a full read is capped or a delta read finds nothing new, Then a failing GraphQL or sweep log step keeps the new comments, the etag and the last good pulls and moves the time of the last full read, so the next poll is a delta read and never walks all the comment pages again, also after a failing sweep log step and for a delta read (FBR-24, FBR-29, FBR-30); a failure that is not a limit waits 30 seconds, then 60, then 120 and so on up to the full read period, a limit with a known reset waits for the reset, and a good read resets the count (FBR-25, FBR-31); when less than a fifth of the requests is left the next read waits 5 minutes or until the reset if that is sooner, and never less than 30 seconds (FBR-26); a full read asks the newest comments first and a delta read the oldest first, so the cap of the pages drops the oldest comments of a full read (FBR-27); a delta read that gets a 304 within 2 minutes of the last GraphQL read sends no GraphQL call and keeps the pulls, and every other read sends it (FBR-28, FBR-32)', () => {
  it('[FBR-24] a full read whose GraphQL call fails keeps the new comments next to the held ones including the sweep log, keeps the etag and the last pulls, moves the time of the last full read and leaves the last good time, so the next read is a delta read with one comment page (invalid and exceptional)', async () => {
    const memory = held({
      comments: [START, C1, C2],
      lastFullAt: NOW - FULL_READ_MS,
      status: { ...held().status, lastOkAt: OLD_OK },
    });
    const bad = fakeFetch(
      routed({
        repo: () => json([restOf(C3)], { ...limits(), ETag: 'W/"full"' }),
        graphql: () => empty(502),
      }),
    );
    const failed = await readOnce(depsOf(bad.fetch), memory);
    expect(bad.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql']);
    expect(failureOf(failed)).toStrictEqual({ kind: 'http', status: 502 });
    expect(failed.comments).toStrictEqual([START, C1, C2, C3]);
    expect(failed.pulls).toStrictEqual([expectedPull(1)]);
    expect(failed.questionsWaiting).toBe(4);
    expect(failed.lastFullAt).toBe(NOW);
    expect(failed.lastGraphAt).toBeUndefined();
    expect(failed.etag?.etag).toBe('W/"full"');
    expect(failed.status.lastOkAt).toBe(OLD_OK);
    expect(failed.status.failures).toBe(1);
    expect(readKindOf(failed, NOW + POLL_MS)).toBe('delta');
    const next = fakeFetch(routed({ repo: () => json([]) }));
    const later = await readOnce(depsOf(next.fetch, NOW + POLL_MS), failed);
    expect(repoCalls(next.calls)).toHaveLength(1);
    expect(partsOf(urlAt(next.calls, 0)).params['direction']).toBe('asc');
    expect(next.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql']);
    expect(later.status.failure).toBeUndefined();
    expect(later.status.failures).toBe(0);
  });

  it('[FBR-29] a read whose sweep log call fails keeps the new comments and the new pulls of its good steps, moves the time of the last full read and the last GraphQL read, and reports the failure of the sweep log with the last good time unchanged (invalid)', async () => {
    const memory = held({
      lastFullAt: NOW - FULL_READ_MS,
      status: { ...held().status, lastOkAt: OLD_OK },
    });
    const bad = fakeFetch(
      routed({
        repo: () => json([restOf(C3)]),
        graphql: () => json(gql({ pulls: [gqlPull(2)], sweepLog: 3050, waiting: 9 })),
        sweep: () => empty(500),
      }),
    );
    const failed = await readOnce(depsOf(bad.fetch), memory);
    expect(bad.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql', 'sweep']);
    expect(failureOf(failed)).toStrictEqual({ kind: 'http', status: 500 });
    expect(failed.comments).toStrictEqual([C1, C2, C3]);
    expect(failed.pulls).toStrictEqual([expectedPull(2)]);
    expect(failed.questionsWaiting).toBe(9);
    expect(failed.lastFullAt).toBe(NOW);
    expect(failed.lastGraphAt).toBe(NOW);
    expect(failed.status.lastOkAt).toBe(OLD_OK);
  });

  it('[FBR-30] a delta read whose GraphQL call fails keeps the new etag and the time of the last full read, and a failure of the comment pages keeps everything and counts the failure (valid and exceptional)', async () => {
    const bad = fakeFetch(
      routed({
        repo: () => json([restOf(C3)], { ...limits(), ETag: 'W/"delta"' }),
        graphql: () => new Error('socket hang up'),
      }),
    );
    const partial = await readOnce(depsOf(bad.fetch), held());
    expect(partial.etag).toStrictEqual({ url: DELTA_URL, etag: 'W/"delta"' });
    expect(partial.lastFullAt).toBe(NOW - POLL_MS);
    const down = fakeFetch(() => new Error('connect ECONNRESET'));
    const once = await readOnce(depsOf(down.fetch), held());
    const twice = await readOnce(depsOf(down.fetch), once);
    expect(twice.comments).toStrictEqual([C1, C2]);
    expect(twice.pulls).toStrictEqual([expectedPull(1)]);
    expect([once.status.failures, twice.status.failures]).toStrictEqual([1, 2]);
  });

  it('[FBR-25] a failure that is no limit waits 30 seconds, then 60, 120 and so on up to the period of the full read, whatever its kind and however large the count is, a count of zero waits 30 seconds, and a good read sets the count to zero (valid and exceptional)', async () => {
    const kinds: readonly ReadFailure[] = [
      { kind: 'network', message: 'down' },
      { kind: 'token' },
      { kind: 'http', status: 500 },
      { kind: 'answer', message: 'bad' },
    ];
    const waits = [
      [0, POLL_MS],
      [1, POLL_MS],
      [2, 2 * POLL_MS],
      [3, 4 * POLL_MS],
      [4, 8 * POLL_MS],
      [5, 16 * POLL_MS],
      [6, FULL_READ_MS],
      [60, FULL_READ_MS],
      [100_000, FULL_READ_MS],
    ] as const;
    for (const failure of kinds) {
      for (const [failures, wait] of waits) {
        expect(
          delayAfter(statusOf(failure, failures), NOW),
          `${failure.kind} ${String(failures)}`,
        ).toBe(wait);
      }
    }
    const down = fakeFetch(routed({ repo: () => empty(500) }));
    let memory = held();
    const nextWaits: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      memory = await readOnce(depsOf(down.fetch), memory);
      nextWaits.push((memory.status.nextAt ?? 0) - NOW);
    }
    expect(nextWaits).toStrictEqual([POLL_MS, 2 * POLL_MS, 4 * POLL_MS]);
    const good = fakeFetch(routed());
    const healed = await readOnce(depsOf(good.fetch), memory);
    expect(healed.status.failures).toBe(0);
    expect(healed.status.failure).toBeUndefined();
    expect(healed.status.nextAt).toBe(NOW + POLL_MS);
  });

  it('[FBR-31] a limit failure waits until its reset but never less than 30 seconds, and a limit with no known reset backs off like any other failure (valid and exceptional)', () => {
    const reset = (resetAt: number | undefined, failures: number): ReaderMemory =>
      statusOf({ kind: 'limit', status: 403, resetAt }, failures);
    expect(delayAfter(reset(NOW + 5 * MINUTE_MS, 1), NOW)).toBe(5 * MINUTE_MS);
    expect(delayAfter(reset(NOW + 5 * MINUTE_MS, 9), NOW)).toBe(5 * MINUTE_MS);
    expect(delayAfter(reset(NOW + 20 * MINUTE_MS, 1), NOW)).toBe(20 * MINUTE_MS);
    expect(delayAfter(reset(NOW - MINUTE_MS, 1), NOW)).toBe(POLL_MS);
    expect(delayAfter(reset(undefined, 1), NOW)).toBe(POLL_MS);
    expect(delayAfter(reset(undefined, 3), NOW)).toBe(4 * POLL_MS);
  });

  it('[FBR-26] with less than a fifth of the requests left the next read waits 5 minutes or until the reset when that is sooner but never less than 30 seconds, with a fifth or more, an unknown budget or a limit of zero it waits 30 seconds (valid, invalid and exceptional)', async () => {
    expect(delayAfter(spent(999, 5000, undefined), NOW)).toBe(LOW_BUDGET_MS);
    expect(delayAfter(spent(0, 5000, undefined), NOW)).toBe(LOW_BUDGET_MS);
    expect(delayAfter(spent(100, 5000, NOW + MINUTE_MS), NOW)).toBe(MINUTE_MS);
    expect(delayAfter(spent(100, 5000, NOW + 3_600_000), NOW)).toBe(LOW_BUDGET_MS);
    expect(delayAfter(spent(100, 5000, NOW + 5 * SECOND_MS), NOW)).toBe(POLL_MS);
    expect(delayAfter(spent(100, 5000, NOW - MINUTE_MS), NOW)).toBe(POLL_MS);
    expect(delayAfter(spent(1000, 5000, undefined), NOW)).toBe(POLL_MS);
    expect(delayAfter(spent(4711, 5000, undefined), NOW)).toBe(POLL_MS);
    expect(delayAfter(spent(10, 0, undefined), NOW)).toBe(POLL_MS);
    expect(delayAfter(statusOf(undefined, 0, undefined), NOW)).toBe(POLL_MS);
    const low = {
      ...limits(),
      'x-ratelimit-remaining': '100',
      'x-ratelimit-reset': String((NOW + 3_000_000) / SECOND_MS),
    };
    const { fetch } = fakeFetch(
      routed({ repo: () => json([], low), graphql: () => json(gql({ sweepLog: 3050 }), low) }),
    );
    const memory = await readOnce(depsOf(fetch), held());
    expect(memory.status.limit?.remaining).toBe(100);
    expect(memory.status.nextAt).toBe(NOW + LOW_BUDGET_MS);
  });

  it('[FBR-27] a full read asks the comments newest first and a delta read oldest first, and a full read that reaches the cap of the pages keeps the newest comments and not the oldest (valid and exceptional)', async () => {
    const pages = fakeFetch(
      routed({
        repo: (_call, index) => {
          const updatedAt = new Date(NOW - (index + 1) * MINUTE_MS).toISOString();
          const link = `<${API}/repositories/1/issues/comments?page=${String(index + 2)}>; rel="next"`;
          return json([restOf(make(100 + index, 384, 'a note', updatedAt))], {
            ...limits(),
            Link: link,
          });
        },
      }),
    );
    const capped = await readOnce(depsOf(pages.fetch), held({ lastFullAt: NOW - FULL_READ_MS }));
    expect(partsOf(urlAt(pages.calls, 0)).params['direction']).toBe('desc');
    expect(repoCalls(pages.calls)).toHaveLength(MAX_PAGES);
    expect(capped.status.failure).toBeUndefined();
    const ids = capped.comments.map((comment: BoardComment) => comment.id);
    expect(ids).toContain(100);
    expect(ids).toContain(100 + MAX_PAGES - 1);
    expect(ids).not.toContain(100 + MAX_PAGES);
    const delta = fakeFetch(routed());
    await readOnce(depsOf(delta.fetch), held());
    expect(partsOf(urlAt(delta.calls, 0)).params['direction']).toBe('asc');
  });

  it('[FBR-28] a delta read that gets a 304 less than 2 minutes after the last GraphQL read sends no GraphQL call, keeps the pulls, the issues and the waiting count and keeps the time of that GraphQL read (valid)', async () => {
    const memory = held({
      lastGraphAt: NOW - GRAPH_FRESH_MS + 1,
      etag: { url: DELTA_URL, etag: 'W/"same"' },
    });
    const fake = fakeFetch(routed({ repo: () => empty(304) }));
    const skipped = await readOnce(depsOf(fake.fetch), memory);
    expect(fake.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo']);
    expect(fake.calls.at(0)?.init.headers['If-None-Match']).toBe('W/"same"');
    expect(skipped.pulls).toStrictEqual([expectedPull(1)]);
    expect(skipped.questionsWaiting).toBe(4);
    expect(skipped.lastGraphAt).toBe(NOW - GRAPH_FRESH_MS + 1);
    expect(skipped.status.lastOkAt).toBe(NOW);
    expect(skipped.status.failure).toBeUndefined();
  });

  it('[FBR-32] a 304 with a GraphQL read of 2 minutes or more ago or with no GraphQL read, a 200 answer with a fresh GraphQL read, and a full read with a fresh GraphQL read all send the GraphQL call (invalid and exceptional)', async () => {
    const etag = { url: DELTA_URL, etag: 'W/"same"' };
    const cases: readonly (readonly [string, ReaderMemory, boolean])[] = [
      ['stale', held({ lastGraphAt: NOW - GRAPH_FRESH_MS, etag }), true],
      ['never', held({ lastGraphAt: undefined, etag }), true],
      ['changed', held({ lastGraphAt: NOW - SECOND_MS, etag }), false],
      ['full', held({ lastGraphAt: NOW - SECOND_MS, lastFullAt: NOW - FULL_READ_MS, etag }), false],
    ];
    for (const [name, memory, notModified] of cases) {
      const fake = fakeFetch(
        routed({
          repo: () => (notModified ? empty(304) : json([restOf(C3)])),
          graphql: () => json(gql({ pulls: [gqlPull(7)], sweepLog: 3050 })),
        }),
      );
      const read = await readOnce(depsOf(fake.fetch), memory);
      expect(
        fake.calls.some((call) => kindOf(call.url) === 'graphql'),
        name,
      ).toBe(true);
      expect(read.pulls, name).toStrictEqual([expectedPull(7)]);
      expect(read.lastGraphAt, name).toBe(NOW);
    }
  });
});
