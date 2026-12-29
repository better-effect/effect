import { describe, expect, it } from '@rstest/core';
import { ok, panic } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { ItemReads, TrackerComment } from '@better-effect/zf-model';
import { freshComments, prefetchItems, sharedOf } from '@better-effect/zf-ports';
import type { HeldItem, HeldItems, ItemsOptions, TrackerPort } from '@better-effect/zf-ports';
import { SAMPLE_REPOSITORY, fakeTracker, sampleIssue } from '@better-effect/zf-testkit';
import type { FakeTracker } from '@better-effect/zf-testkit';
import { shareTracker } from '../src/tracker-share.ts';
import type { TrackerShare } from '../src/tracker-share.ts';

const START = Date.UTC(2026, 11, 24, 4, 0, 0);
const SHARE_MS = 15_000;

function comment(id: number, body: string): TrackerComment {
  const at = '2026-12-24T03:00:00Z';
  return { id, url: '', author: 'octo', createdAt: at, updatedAt: at, body, trusted: true };
}

interface Rig {
  readonly fake: FakeTracker;
  readonly share: TrackerShare;
  readonly time: { at: number };
  readonly queries: (readonly number[])[];
  readonly asked: (ItemsOptions | undefined)[];
  readonly count: (method: string) => number;
  readonly gate: { hold: Promise<void> | undefined; fail: boolean };
}

function itemOf(n: number, comments: readonly TrackerComment[] | undefined): HeldItem {
  return {
    issue: sampleIssue({ number: n, title: `graph ${String(n)}` }),
    comments,
    blockers: [{ number: 3, open: true, labels: [] }],
  };
}

function rigOf(shareMs = SHARE_MS, flush?: () => void, itemReads?: ItemReads): Rig {
  const time = { at: START };
  const clock: Clock = { now: () => time.at, sleep: async () => Promise.resolve() };
  const fake = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12 }), sampleIssue({ number: 13 })],
      comments: { 12: [comment(501, 'rest')], 13: [comment(601, 'rest')] },
    },
    clock,
  );
  const queries: (readonly number[])[] = [];
  const asked: (ItemsOptions | undefined)[] = [];
  const gate: Rig['gate'] = { hold: undefined, fail: false };
  const port: TrackerPort = {
    ...fake,
    ...(flush === undefined ? {} : { flush }),
    heldItems:
      (numbers, options): Op<HeldItems, TrackerError> =>
      async () => {
        queries.push(numbers);
        asked.push(options);
        await gate.hold;
        if (gate.fail) {
          const error = new TrackerError({
            message: 'down',
            class: 'outage',
            status: 502,
            write: false,
          });
          return { kind: 'failure', error };
        }
        const items = new Map<number, HeldItem>();
        for (const n of numbers) {
          items.set(n, itemOf(n, n === 13 ? undefined : [comment(501, 'CLAIM graph')]));
        }
        return ok(items);
      },
  };
  const share = shareTracker(port, {
    now: () => time.at,
    shareMs,
    ...(itemReads === undefined ? {} : { itemReads }),
  });
  const count = (method: string): number =>
    fake.calls.filter((call) => call.method === method).length;
  return { fake, share, time, queries, asked, count, gate };
}

async function value<A>(operation: Op<A, TrackerError>): Promise<A> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : panic(result);
}

describe('the GraphQL item reads of the share: unit tests generated from this BDD description: Given the share of the tracker port and a port that reads items in one GraphQL query, When a safety read or a prefetch asks for items, Then the fresh read always queries, its answer feeds the shared view of this tick for the issue, the comments and the blockers, an item with more than 100 comments keeps no comment list, an item written while the query was in flight is not kept, a prefetch skips the items that the share already has, and a share time of 0 turns the prefetch off, and with itemReads at graphql the shared view asks the batched query first and REST after a miss (SHI-20 to SHI-22)', () => {
  it('[SHI-01] a fresh read queries each time, and the shared view then reads issue, comments and blockers with no REST call (valid)', async () => {
    const rig = rigOf();
    const port = rig.share.port;
    expect((await value(freshComments(port, 12))).map((each) => each.body)).toStrictEqual([
      'CLAIM graph',
    ]);
    await value(freshComments(port, 12));
    expect(rig.queries).toHaveLength(2);
    const shared = sharedOf(port);
    expect((await value(shared.issue(12))).title).toBe('graph 12');
    expect(await value(shared.dependencies(12))).toHaveLength(1);
    await value(shared.comments(12));
    expect(rig.count('issue') + rig.count('comments') + rig.count('dependencies')).toBe(0);
  });

  it('[SHI-02] an item with more than 100 comments keeps only its issue, so its comments come from REST (invalid)', async () => {
    const rig = rigOf();
    await value(freshComments(rig.share.port, 13));
    expect(rig.count('comments')).toBe(1);
    const shared = sharedOf(rig.share.port);
    expect((await value(shared.issue(13))).title).toBe('graph 13');
    expect((await value(shared.comments(13))).map((each) => each.body)).toStrictEqual(['rest']);
  });

  it('[SHI-03] an item written while the query was in flight is not kept in the share (exceptional)', async () => {
    const rig = rigOf();
    let release: () => void = () => undefined;
    rig.gate.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reading = freshComments(rig.share.port, 12)({});
    await Promise.resolve();
    rig.time.at += 1;
    await value(rig.share.port.addLabel(12, 'stage:green'));
    release();
    await reading;
    await value(sharedOf(rig.share.port).issue(12));
    expect(rig.count('issue')).toBe(1);
  });

  it('[SHI-04] a prefetch skips items that the share has and asks blockers only of the items it reads (valid)', async () => {
    const rig = rigOf();
    await value(freshComments(rig.share.port, 12));
    await prefetchItems(rig.share.port, [12, 14], [12, 14])({});
    expect(rig.queries).toStrictEqual([[12], [14]]);
    expect(rig.asked.at(-1)).toStrictEqual({ blockers: [14] });
    await prefetchItems(rig.share.port, [12, 14], [12, 14])({});
    expect(rig.queries).toHaveLength(2);
    rig.time.at += SHARE_MS;
    await prefetchItems(rig.share.port, [12])({});
    expect(rig.queries).toHaveLength(3);
  });

  it('[SHI-05] a failed prefetch keeps nothing and does not fail, and a share time of 0 sends no prefetch (invalid)', async () => {
    const rig = rigOf();
    rig.gate.fail = true;
    expect((await prefetchItems(rig.share.port, [12])({})).kind).toBe('ok');
    await value(sharedOf(rig.share.port).issue(12));
    expect(rig.count('issue')).toBe(1);
    const off = rigOf(0);
    await prefetchItems(off.share.port, [12])({});
    expect(off.queries).toHaveLength(0);
  });

  it('[SHI-06] the share passes the flush of the port through (valid)', () => {
    let flushed = 0;
    const rig = rigOf(SHARE_MS, () => {
      flushed += 1;
    });
    rig.share.port.flush?.();
    expect(flushed).toBe(1);
    expect(rigOf().share.port.flush).toBeUndefined();
  });

  it('[SHI-20] with itemReads at graphql the shared view reads the issue, the comments and the blockers through the batched query, and the plain view stays on REST (valid)', async () => {
    const rig = rigOf(SHARE_MS, undefined, 'graphql');
    const shared = sharedOf(rig.share.port);
    expect((await value(shared.issue(12))).title).toBe('graph 12');
    expect((await value(shared.comments(12))).map((each) => each.body)).toStrictEqual([
      'CLAIM graph',
    ]);
    expect(await value(shared.dependencies(12))).toHaveLength(1);
    expect(rig.count('issue') + rig.count('comments') + rig.count('dependencies')).toBe(0);
    expect(rig.queries.length).toBeGreaterThan(0);
    expect((await value(rig.share.port.issue(12))).title).not.toBe('graph 12');
    expect(rig.count('issue')).toBe(1);
  });

  it('[SHI-21] an item with too many comments and a query that fails both fall back to REST (invalid, exceptional)', async () => {
    const rig = rigOf(SHARE_MS, undefined, 'graphql');
    const shared = sharedOf(rig.share.port);
    expect((await value(shared.comments(13))).map((each) => each.body)).toStrictEqual(['rest']);
    expect(rig.count('comments')).toBe(1);
    rig.gate.fail = true;
    await value(shared.issue(12));
    expect(rig.count('issue')).toBe(1);
  });

  it('[SHI-22] with itemReads at rest the shared view asks no batched query (invalid)', async () => {
    const rig = rigOf(SHARE_MS, undefined, 'rest');
    await value(sharedOf(rig.share.port).issue(12));
    expect([rig.queries.length, rig.count('issue')]).toStrictEqual([0, 1]);
  });
});
