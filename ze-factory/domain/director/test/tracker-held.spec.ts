import { describe, expect, it } from '@rstest/core';
import { ok, panic } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import { heldAtOf, heldOf, sharedOf } from '@better-effect/zf-ports';
import type { HeldItem, HeldItems, TrackerPort } from '@better-effect/zf-ports';
import { SAMPLE_REPOSITORY, fakeTracker, sampleIssue } from '@better-effect/zf-testkit';
import type { FakeTracker } from '@better-effect/zf-testkit';
import { heldNumbersOf, refreshHeld, shareTracker } from '../src/tracker-share.ts';
import type { TrackerShare } from '../src/tracker-share.ts';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);
const SHARE_MS = 15_000;
const HELD_MS = 60_000;

function comment(id: number, body: string): TrackerComment {
  const at = '2026-12-18T09:00:00Z';
  return { id, url: '', author: 'octo', createdAt: at, updatedAt: at, body, trusted: true };
}

interface Rig {
  readonly fake: FakeTracker;
  readonly share: TrackerShare;
  readonly time: { at: number };
  readonly snapshots: () => number;
  readonly count: (method: string) => number;
  readonly gate: { hold: Promise<void> | undefined; fail: boolean };
}

function snapshotOf(): HeldItems {
  const twelve: HeldItem = {
    issue: sampleIssue({ number: 12, title: 'from the snapshot' }),
    comments: [comment(501, 'CLAIM from the snapshot')],
  };
  const big: HeldItem = { issue: sampleIssue({ number: 13 }), comments: undefined };
  return new Map([
    [12, twelve],
    [13, big],
  ]);
}

function rigOf(heldEveryMs = HELD_MS): Rig {
  const time = { at: START };
  const clock: Clock = { now: () => time.at, sleep: async () => Promise.resolve() };
  const fake = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12 }), sampleIssue({ number: 13 })],
      comments: { 12: [comment(501, 'CLAIM')], 13: [comment(601, 'note')] },
    },
    clock,
  );
  let snapshots = 0;
  const gate: Rig['gate'] = { hold: undefined, fail: false };
  const port: TrackerPort = {
    ...fake,
    heldItems: (): Op<HeldItems, TrackerError> => async () => {
      snapshots += 1;
      await gate.hold;
      if (gate.fail) {
        return {
          kind: 'failure',
          error: new TrackerError({
            message: 'graphql down',
            class: 'outage',
            status: 502,
            write: false,
          }),
        };
      }
      return ok(snapshotOf());
    },
  };
  const share = shareTracker(port, { now: () => time.at, shareMs: SHARE_MS, heldEveryMs });
  const count = (method: string): number =>
    fake.calls.filter((call) => call.method === method).length;
  return { fake, share, time, snapshots: () => snapshots, count, gate };
}

async function value<A>(operation: Op<A, TrackerError>): Promise<A> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : panic(result);
}

async function refresh(rig: Rig, numbers: readonly number[] = [12, 13]): Promise<void> {
  await rig.share.refreshHeld(numbers)({});
}

describe('the held snapshot of the director: unit tests generated from this BDD description: Given the share of the tracker port and a port that reads all held items in one GraphQL query, When the loop refreshes the snapshot and slots read their held items, Then one query answers the issue and the comments of each held item through the held and the shared views, an item with more than 100 comments or a failed query falls back to REST, an own write drops the snapshot of its item also while the query is in flight, the plain view never takes the snapshot, and the query runs again only when it is due', () => {
  it('[THD-01] one query answers the issue and the comments of a held item through the held and the shared views (valid)', async () => {
    const rig = rigOf();
    await refresh(rig);
    const held = heldOf(rig.share.port);
    expect((await value(held.issue(12))).title).toBe('from the snapshot');
    expect((await value(held.comments(12))).map((each) => each.body)).toStrictEqual([
      'CLAIM from the snapshot',
    ]);
    await value(sharedOf(rig.share.port).comments(12));
    expect(rig.snapshots()).toBe(1);
    expect(rig.count('issue') + rig.count('comments')).toBe(0);
  });

  it('[THD-02] the plain view never takes the snapshot, so the ownership gate reads the tracker (valid)', async () => {
    const rig = rigOf();
    await refresh(rig);
    const plain = await value(rig.share.port.comments(12));
    expect(plain.map((each) => each.body)).toStrictEqual(['CLAIM']);
    expect(rig.count('comments')).toBe(1);
  });

  it('[THD-03] an own edit of a comment of the snapshot drops it, so the next held read is fresh (valid)', async () => {
    const rig = rigOf();
    await refresh(rig);
    await value(rig.share.port.editComment(501, 'CLAIM lease moved'));
    const after = await value(heldOf(rig.share.port).comments(12));
    expect(after.map((each) => each.body)).toStrictEqual(['CLAIM lease moved']);
    expect(rig.count('comments')).toBe(1);
  });

  it('[THD-04] the query runs again only when it is due, and the held view stops using it after its age (valid)', async () => {
    const rig = rigOf();
    await refresh(rig);
    rig.time.at += HELD_MS - SHARE_MS - 1;
    await refresh(rig);
    expect(rig.snapshots()).toBe(1);
    rig.time.at += 1;
    await refresh(rig);
    expect(rig.snapshots()).toBe(2);
    rig.time.at += HELD_MS;
    await value(heldOf(rig.share.port).issue(12));
    expect(rig.count('issue')).toBe(1);
  });

  it('[THD-10] the time of the held comments is the time of the query or of the newer read, and none after an own write or after its age (valid, exceptional)', async () => {
    const rig = rigOf();
    const at = (): number | undefined => heldAtOf(rig.share.port, 12);
    expect(at()).toBeUndefined();
    await refresh(rig);
    rig.time.at += SHARE_MS;
    expect(at()).toBe(START);
    await value(rig.share.port.comments(12));
    expect(at()).toBe(START + SHARE_MS);
    await value(rig.share.port.editComment(501, 'CLAIM lease moved'));
    expect(at()).toBeUndefined();
    rig.time.at = START + 10 * HELD_MS;
    await refresh(rig);
    rig.time.at += HELD_MS;
    expect(at()).toBeUndefined();
  });

  it('[THD-05] an item with more than 100 comments reads its comments from REST and its issue from the snapshot (invalid)', async () => {
    const rig = rigOf();
    await refresh(rig);
    await value(heldOf(rig.share.port).issue(13));
    await value(heldOf(rig.share.port).comments(13));
    expect(rig.count('issue')).toBe(0);
    expect(rig.count('comments')).toBe(1);
  });

  it('[THD-06] a failed query keeps no snapshot, so the reads go to REST, and it waits a whole interval before it tries again (invalid)', async () => {
    const rig = rigOf();
    rig.gate.fail = true;
    await refresh(rig);
    await value(heldOf(rig.share.port).comments(12));
    expect(rig.count('comments')).toBe(1);
    rig.time.at += HELD_MS - SHARE_MS;
    await refresh(rig);
    expect(rig.snapshots()).toBe(1);
    rig.time.at += SHARE_MS;
    await refresh(rig);
    expect(rig.snapshots()).toBe(2);
  });

  it('[THD-07] a write that ends while the query is in flight keeps its item out of the snapshot (exceptional)', async () => {
    const rig = rigOf();
    let release: () => void = () => undefined;
    rig.gate.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = refresh(rig);
    rig.time.at += 1;
    await value(rig.share.port.addLabel(12, 'stage:code'));
    release();
    await pending;
    await value(heldOf(rig.share.port).issue(12));
    await value(heldOf(rig.share.port).issue(13));
    expect(rig.count('issue')).toBe(1);
  });

  it('[THD-08] the held numbers come once from the slots that hold a run, and an interval of 0 or no share is a no-op (exceptional)', async () => {
    expect(
      heldNumbersOf([{ run: { issue: 12 } }, { run: null }, { run: { issue: 12 } }]),
    ).toStrictEqual([12]);
    const off = rigOf(0);
    await refresh(off);
    expect(off.snapshots()).toBe(0);
    const none = await refreshHeld({ cell: { get: () => ({ slots: [{ run: { issue: 12 } }] }) } })(
      {},
    );
    expect(none.kind).toBe('ok');
    const rig = rigOf();
    await refresh(rig, []);
    expect(rig.snapshots()).toBe(0);
    const wired = await refreshHeld({
      share: rig.share,
      cell: { get: () => ({ slots: [{ run: { issue: 12 } }] }) },
    })({});
    expect(wired.kind).toBe('ok');
    expect(rig.snapshots()).toBe(1);
  });
});
