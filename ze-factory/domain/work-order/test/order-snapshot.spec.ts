import { describe, expect, it } from '@rstest/core';
import { fakeClock, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import type { ItemsOptions } from '@better-effect/zf-ports';
import type { FailureClass, RetryBudget } from '@better-effect/zf-model';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeLog,
  fakeTracker,
  sampleIssue,
  sampleSnapshot,
  stopper,
} from '@better-effect/zf-testkit';
import type { FakeTracker } from '@better-effect/zf-testkit';
import { linkedIssuesText } from '../src/linked-issues.ts';
import { snapshotOf, unreadCauseOf } from '../src/order-snapshot.ts';
import type { SnapshotContext } from '../src/order-snapshot.ts';

const BUDGETS: RetryBudget = {
  outage: 3,
  'rate-limited': 3,
  'ambiguous-write': 3,
  stale: 3,
  'credentials-lost': 2,
  'permission-denied': 1,
  'invalid-transition': 1,
  unrecognized: 2,
};

interface Prefetched {
  readonly numbers: readonly number[];
  readonly options: ItemsOptions | undefined;
}

function trackerOf(): FakeTracker {
  return fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12 }), sampleIssue({ number: 30 })],
      comments: {},
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
}

function contextOf(tracker: FakeTracker, waits: number[], prefetched: Prefetched[] = []) {
  const log = fakeLog();
  const prefetch = (numbers: readonly number[], options?: ItemsOptions): Op<void> => {
    prefetched.push({ numbers, options });
    return async () => Promise.resolve(ok(undefined));
  };
  const context: SnapshotContext = {
    tracker: Object.assign(tracker, { prefetch }),
    now: () => SAMPLE_TIME,
    signal: stopper().signal,
    log,
    snapshotRetry: {
      budgets: BUDGETS,
      wait: (_failure, attempt) => {
        waits.push(attempt);
        return 0;
      },
    },
  };
  return { context, log };
}

const CLAIMED = sampleClaimed({ issue: 12, pull: undefined, state: 'plan' });

async function read(context: SnapshotContext): Promise<string> {
  const got = valueOf(await run(snapshotOf(context, CLAIMED)));
  return got.kind === 'read' ? 'read' : got.detail;
}

function failTimes(tracker: FakeTracker, cls: FailureClass, times: number): void {
  for (let at = 0; at < times; at += 1) tracker.failNext('issue', cls);
}

describe('the snapshot of a work order: unit tests generated from this BDD description: Given a claimed item whose snapshot read may fail, When the order reads the snapshot, Then the issue, its comments and its blockers are first fetched in one GraphQL query, a transient failure (outage or rate limit) waits and reads again within the retry budget of its class with one event per retry, so the run does not end as failed for a lost call, and a failure that is not transient or that uses up the budget still ends the order as snapshot-unreadable, or as rate-limited when the tracker refused for its limit', () => {
  it('[OSR-01] one outage of the issue read waits and reads again, and the order goes on (valid)', async () => {
    const tracker = trackerOf();
    const waits: number[] = [];
    const prefetched: Prefetched[] = [];
    const { context, log } = contextOf(tracker, waits, prefetched);
    failTimes(tracker, 'outage', 1);
    expect(await read(context)).toBe('read');
    expect(waits).toStrictEqual([1]);
    expect(log.events.map((event) => event.event)).toStrictEqual(['order-snapshot-retry']);
    expect(prefetched[0]).toStrictEqual({ numbers: [12], options: { blockers: [12] } });
  });

  it('[OSR-02] an outage that outlasts the budget of its class ends as unreadable after the budget (invalid)', async () => {
    const tracker = trackerOf();
    const waits: number[] = [];
    const { context } = contextOf(tracker, waits);
    failTimes(tracker, 'outage', BUDGETS.outage);
    expect(await read(context)).toBe('issue: outage');
    expect(waits).toStrictEqual([1, 2]);
  });

  it('[OSR-03] a failure that is not transient, no retry setting or a stop does not wait (exceptional)', async () => {
    const tracker = trackerOf();
    const waits: number[] = [];
    const { context } = contextOf(tracker, waits);
    failTimes(tracker, 'permission-denied', 1);
    expect(await read(context)).toBe('issue: permission-denied');
    failTimes(tracker, 'outage', 1);
    const bare: SnapshotContext = {
      tracker: context.tracker,
      now: context.now,
      signal: context.signal,
    };
    expect(await read(bare)).toBe('issue: outage');
    const stopped = stopper();
    stopped.abort();
    failTimes(tracker, 'rate-limited', 1);
    expect(await read({ ...context, signal: stopped.signal })).toBe('issue: rate-limited');
    expect(waits).toStrictEqual([]);
  });

  it('[OSR-05] only a rate limit names itself as the cause of an unread snapshot (valid, invalid)', () => {
    expect(unreadCauseOf('rate-limited')).toBe('rate-limited');
    expect(unreadCauseOf('outage')).toBe('snapshot-unreadable');
    expect(unreadCauseOf('unrecognized')).toBe('snapshot-unreadable');
  });

  it('[OSR-04] the linked issues are fetched in one query, and a missing linked issue gives an error row, not a failed order (valid)', async () => {
    const tracker = trackerOf();
    const prefetched: Prefetched[] = [];
    const { context } = contextOf(tracker, [], prefetched);
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: 12, body: 'See #30 and #31.' }),
    });
    const text = valueOf(await run(linkedIssuesText(context.tracker, [], snapshot)));
    expect(prefetched).toStrictEqual([{ numbers: [30, 31], options: { blockers: [] } }]);
    expect(text).toContain('"number": 30');
    expect(text).toContain('"number": 31');
    expect(text).toContain('"error"');
  });
});
