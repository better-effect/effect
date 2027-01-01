import { describe, expect, it } from '@rstest/core';
import { ok, panic } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type { TrackerComment, TrackerError } from '@better-effect/zf-model';
import { heldOf, mayOf, sharedOf } from '@better-effect/zf-ports';
import type { CiRunsPort, CiTextsPort, HeldItem, TrackerPort } from '@better-effect/zf-ports';
import { SAMPLE_REPOSITORY, fakeTracker, sampleIssue } from '@better-effect/zf-testkit';
import type { FakeTracker } from '@better-effect/zf-testkit';
import { shareTracker } from '../src/tracker-share.ts';
import type { TrackerShare } from '../src/tracker-share.ts';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);
const SHARE_MS = 15_000;

function comment(id: number, updatedAt: string): TrackerComment {
  return {
    id,
    url: `https://example.test/c/${String(id)}`,
    author: 'octo',
    createdAt: '2026-12-18T09:00:00Z',
    updatedAt,
    body: `note ${String(id)}`,
    trusted: true,
  };
}

interface Rig {
  readonly fake: FakeTracker;
  readonly share: TrackerShare;
  readonly time: { at: number };
  readonly count: (method: string) => number;
}

function rigOf(shareMs = SHARE_MS): Rig {
  const time = { at: START };
  const clock: Clock = { now: () => time.at, sleep: async () => Promise.resolve() };
  const fake = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12 }), sampleIssue({ number: 13 })],
      comments: {
        12: [comment(501, '2026-12-18T09:00:00Z'), comment(502, '2026-12-18T09:30:00Z')],
        13: [comment(601, '2026-12-18T09:00:00Z')],
      },
    },
    clock,
  );
  const share = shareTracker(fake, { now: () => time.at, shareMs });
  const count = (method: string): number =>
    fake.calls.filter((call) => call.method === method).length;
  return { fake, share, time, count };
}

async function value<A>(operation: Op<A, TrackerError>): Promise<A> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : panic(result);
}

describe('the shared reads of one tick: unit tests generated from this BDD description: Given the tracker port of the director wrapped by the share, When slots and stages read the same issue, comments, dependencies or pull in one tick, Then readers of the shared view get one call per request, a default read always calls and refreshes the share, a write to an item drops its entries, a failed read is not kept, and the next tick or an old entry reads again', () => {
  it('[TSH-01] N shared readers of one issue and its comments in one tick cause one call each (valid)', async () => {
    const rig = rigOf();
    const shared = sharedOf(rig.share.port);
    const reads = await Promise.all([
      value(shared.issue(12)),
      value(shared.issue(12)),
      value(shared.comments(12)),
      value(shared.comments(12)),
    ]);
    await value(shared.issue(12));
    await value(shared.comments(12));
    expect(reads).toHaveLength(4);
    expect(rig.count('issue')).toBe(1);
    expect(rig.count('comments')).toBe(1);
  });

  it('[TSH-02] a default read always calls, and a shared read after it uses its answer (valid)', async () => {
    const rig = rigOf();
    await value(rig.share.port.comments(12));
    await value(rig.share.port.comments(12));
    expect(rig.count('comments')).toBe(2);
    await value(sharedOf(rig.share.port).comments(12));
    expect(rig.count('comments')).toBe(2);
  });

  it('[TSH-03] a write to an item drops its entries, and a write to another item keeps them (valid)', async () => {
    const rig = rigOf();
    const shared = sharedOf(rig.share.port);
    await value(shared.comments(12));
    await value(shared.issue(13));
    await value(rig.share.port.postComment(12, 'a new note'));
    const after = await value(shared.comments(12));
    await value(shared.issue(13));
    expect(rig.count('comments')).toBe(2);
    expect(rig.count('issue')).toBe(1);
    expect(after.map((each) => each.body)).toContain('a new note');
  });

  it('[TSH-04] an edit of a known comment drops only its item, an unknown comment drops all (valid)', async () => {
    const rig = rigOf();
    const shared = sharedOf(rig.share.port);
    await value(shared.comments(12));
    await value(shared.comments(13));
    await value(rig.share.port.editComment(601, 'edited'));
    await value(shared.comments(12));
    await value(shared.comments(13));
    expect(rig.count('comments')).toBe(3);
    await rig.share.port.editComment(999, 'gone')({});
    await value(shared.comments(12));
    expect(rig.count('comments')).toBe(4);
  });

  it('[TSH-05] the next tick and an entry older than the share time read again (valid)', async () => {
    const rig = rigOf();
    const shared = sharedOf(rig.share.port);
    await value(shared.issue(12));
    rig.share.newTick();
    await value(shared.issue(12));
    expect(rig.count('issue')).toBe(2);
    rig.time.at += SHARE_MS;
    await value(shared.issue(12));
    expect(rig.count('issue')).toBe(3);
  });

  it('[TSH-06] a failed read is not kept, so the next shared read calls again (invalid)', async () => {
    const rig = rigOf();
    const shared = sharedOf(rig.share.port);
    rig.fake.failNext('issue', 'outage');
    const failed = await shared.issue(12)({});
    expect(failed.kind).toBe('failure');
    await value(shared.issue(12));
    expect(rig.count('issue')).toBe(2);
    expect(rig.share.size()).toBe(1);
  });

  it('[TSH-07] a share time of 0 turns the share off (invalid)', async () => {
    const rig = rigOf(0);
    const shared = sharedOf(rig.share.port);
    await value(shared.issue(12));
    await value(shared.issue(12));
    expect(rig.count('issue')).toBe(2);
  });

  it('[TSH-08] a shared read with a since time takes the rows of the whole list that is kept (valid)', async () => {
    const rig = rigOf();
    const shared = sharedOf(rig.share.port);
    await value(shared.comments(12));
    const since = await value(shared.comments(12, '2026-12-18T09:15:00Z'));
    expect(since.map((each) => each.id)).toStrictEqual([502]);
    expect(rig.count('comments')).toBe(1);
    const odd = await value(shared.comments(12, 'not a time'));
    expect(odd).toStrictEqual([]);
    expect(rig.count('comments')).toBe(2);
  });

  it('[TSH-09] a create of a claim ref drops the item it names, so the read after it is fresh (valid)', async () => {
    const rig = rigOf();
    const shared = sharedOf(rig.share.port);
    await value(shared.comments(12));
    await value(shared.comments(13));
    await value(rig.share.port.createRef('claim/code-12', 'abc'));
    await value(shared.comments(12));
    await value(shared.comments(13));
    expect(rig.count('comments')).toBe(3);
  });

  it('[TSH-10] a read in flight while a write ends is not used after the write (exceptional)', async () => {
    const rig = rigOf();
    const shared = sharedOf(rig.share.port);
    const pending = Promise.withResolvers<undefined>();
    rig.fake.before('comments', async () => pending.promise);
    const early = value(shared.comments(12));
    await value(rig.share.port.addLabel(12, 'stage:code'));
    pending.resolve(undefined);
    await early;
    await value(shared.comments(12));
    expect(rig.count('comments')).toBe(2);
  });

  it('[TSH-11] the may view shares the same store, and its writes drop entries too (exceptional)', async () => {
    const fake = fakeTracker(
      { repository: SAMPLE_REPOSITORY, login: 'octo' },
      {
        now: () => START,
        sleep: async () => Promise.resolve(),
      },
    );
    const laneReport = () => ({
      writes: 0,
      waited: 0,
      waitedMs: 0,
      longestMs: 0,
      refused: 0,
      createsInHour: 0,
    });
    const port = { ...fake, may: fake, budget: () => undefined, laneReport };
    const share = shareTracker(port, { now: () => START, shareMs: SHARE_MS });
    await value(mayOf(share.port).comments(7));
    await value(sharedOf(share.port).comments(7));
    expect(fake.calls.filter((call) => call.method === 'comments')).toHaveLength(1);
    await value(mayOf(share.port).postComment(7, 'start line'));
    await value(sharedOf(share.port).comments(7));
    expect(fake.calls.filter((call) => call.method === 'comments')).toHaveLength(2);
    expect(share.port.budget?.()).toBeUndefined();
    expect(share.port.laneReport).toBe(laneReport);
    expect(mayOf(share.port)).not.toBe(share.port);
  });

  it('[TSH-12] the outer ports keep flush and a prefetch that reads through the share, and no inner view has a pacing member (valid, invalid)', async () => {
    const { fake } = rigOf();
    const ran: string[] = [];
    const flush = (): void => undefined;
    const prefetch: NonNullable<TrackerPort['prefetch']> = (numbers) => async () => {
      ran.push(`raw ${numbers.join()}`);
      return Promise.resolve(ok(undefined));
    };
    const unread = (): never => panic(new Error('no read of the change feed is expected'));
    const paced = { ...fake, flush, prefetch };
    const port: TrackerPort = {
      ...paced,
      heldItems: (numbers) => async () => {
        ran.push(`held ${numbers.join()}`);
        return Promise.resolve(ok(new Map<number, HeldItem>()));
      },
      changes: { itemsSince: unread, newestEvents: unread, threadStates: unread },
      first: paced,
      may: paced,
    };
    const share = shareTracker(port, {
      now: () => START,
      shareMs: SHARE_MS,
      feed: { enabled: true, everySeconds: 15, maxAgeSeconds: 600 },
    });
    const outer = [share.port, share.urgent];
    for (const [index, each] of outer.entries()) {
      expect(each.changes?.threadStates).toBe(unread);
      expect(each.flush).toBe(flush);
      expect(each.prefetch).toBeTypeOf('function');
      expect(each.prefetch).not.toBe(prefetch);
      await each.prefetch?.([12 + index])({});
    }
    expect(ran).toStrictEqual(['held 12', 'held 13']);
    const added = outer
      .flatMap((each) => [each.shared, each.watched, each.held, each.may])
      .map((view) =>
        view === undefined
          ? 'no view'
          : Object.keys(view).filter((name) => !Object.hasOwn(fake, name)),
      );
    expect(added).toStrictEqual([[], [], [], [], [], [], [], []]);
  });

  it('[TSH-13] a prefetch of a port with no held read passes through to both outer ports unchanged, and a port with none has no such key (exceptional)', () => {
    const { fake } = rigOf();
    const options = { now: () => START, shareMs: SHARE_MS };
    const prefetch: NonNullable<TrackerPort['prefetch']> = () => async () =>
      Promise.resolve(ok(undefined));
    const share = shareTracker({ ...fake, prefetch }, options);
    expect(share.port.prefetch).toBe(prefetch);
    expect(share.urgent.prefetch).toBe(prefetch);
    expect(Object.hasOwn(shareTracker(fake, options).port, 'prefetch')).toBe(false);
  });
});

describe('the priority of the held view: unit tests generated from this BDD description: Given a tracker port with a first view for the calls that go before all others, When a beat reads through the held view, Then a read that the snapshot does not answer goes through the first view, every other read stays on the normal view, and a port with no first view serves both; the reader of CI runs is passed on unchanged (TSF-04)', () => {
  it('[TSF-01] a held read goes through the first view and a normal read does not (valid)', async () => {
    const plain = rigOf();
    const fast = rigOf();
    const share = shareTracker(
      { ...plain.fake, first: fast.fake },
      { now: () => START, shareMs: 0 },
    );
    await value(heldOf(share.port).comments(12));
    expect([plain.count('comments'), fast.count('comments')]).toStrictEqual([0, 1]);
    await value(share.port.comments(12));
    expect([plain.count('comments'), fast.count('comments')]).toStrictEqual([1, 1]);
    expect('first' in share.port).toBe(false);
  });

  it('[TSF-02] a port with no first view serves the held read itself (invalid)', async () => {
    const rig = rigOf();
    await value(heldOf(rig.share.port).comments(12));
    expect(rig.count('comments')).toBe(1);
  });

  it('[TSF-03] a failure of the first view is the failure of the held read (exceptional)', async () => {
    const plain = rigOf();
    const fast = rigOf();
    fast.fake.failNext('comments', 'rate-limited');
    const share = shareTracker(
      { ...plain.fake, first: fast.fake },
      { now: () => START, shareMs: 0 },
    );
    const result = await heldOf(share.port).comments(12)({});
    expect(result.kind).toBe('failure');
    expect(plain.count('comments')).toBe(0);
  });

  it('[TSF-04] the shared port passes the readers of CI runs and of job logs on unchanged, and a port with none has no such keys (valid, invalid)', () => {
    const { fake } = rigOf();
    const unread = (): never => panic(new Error('no CI read is expected'));
    const ciRuns: CiRunsPort = { runsOf: unread, jobsOf: unread, jobLog: unread };
    const options = { now: () => START, shareMs: 0 };
    expect(shareTracker({ ...fake, ciRuns }, options).port.ciRuns).toBe(ciRuns);
    const ciTexts: CiTextsPort = { jobText: unread };
    expect(shareTracker({ ...fake, ciTexts }, options).port.ciTexts).toBe(ciTexts);
    const names = Object.keys(shareTracker(fake, options).port);
    expect(names.filter((name) => name.startsWith('ci'))).toStrictEqual([]);
  });
});

describe('the urgent view: unit tests generated from this BDD description: Given a tracker with a first view, When the finish of a run reads and writes through the urgent port, Then every call uses the first view, the shared answers are the same shelves as those of the plain port, and a tracker with no first view gives the plain methods', () => {
  it('[TSHU-01] a read of the urgent port uses the first view and fills the common share (valid)', async () => {
    const plain = rigOf();
    const first = rigOf();
    const share = shareTracker(
      { ...plain.fake, first: first.fake },
      { now: () => START, shareMs: SHARE_MS },
    );
    await value(share.urgent.issue(12));
    await value(sharedOf(share.port).issue(12));
    expect([first.count('issue'), plain.count('issue')]).toStrictEqual([1, 0]);
  });

  it('[TSHU-02] a write through the urgent port drops the shared answer (invalid)', async () => {
    const rig = rigOf();
    await value(sharedOf(rig.share.port).issue(12));
    await value(rig.share.urgent.addLabel(12, 'stage:code'));
    await value(sharedOf(rig.share.port).issue(12));
    expect(rig.count('issue')).toBe(2);
  });

  it('[TSHU-03] a tracker with no first view serves the urgent port itself (exceptional)', async () => {
    const rig = rigOf();
    await value(rig.share.urgent.comments(12));
    expect(rig.count('comments')).toBe(1);
  });
});
