import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import {
  checkStateOf,
  readSnapshot,
  SnapshotUnreadable,
  unknownCheckWords,
} from '../src/snapshot.ts';
import type { SnapshotInput } from '../src/snapshot.ts';
import {
  fakeTracker,
  sampleIssue,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import {
  check,
  comment,
  failureOf,
  pullOf,
  review,
  valueOf,
} from '@better-effect/zf-process-rules/testkit';

const INPUT: SnapshotInput = {
  issue: 12,
  pull: 41,
  state: 'code-review',
  claimRefs: ['claim/code-review-12'],
  now: SAMPLE_TIME,
};

function ownPull(patch: Parameters<typeof pullOf>[0]) {
  return pullOf({ headRepository: SAMPLE_REPOSITORY, ...patch });
}

function trackerOf(withPull: boolean) {
  const reviews = [review(7, 'VERDICT: APPROVED', 7)];
  return fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12 })],
      pulls: withPull
        ? [
            pullOf({
              reviews,
              reviewComments: [comment(3, 'inline', 3)],
              checks: [check('lint', 'success')],
            }),
          ]
        : [],
      comments: { 12: [comment(9, 'late', 9), comment(1, 'early', 1), comment(5, 'middle', 5)] },
      blockers: { 12: [{ number: 30, open: true, labels: [] }] },
      queues: { 41: { state: 'OPEN', headSha: 'h', entry: 'queued', events: [] } },
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
}

const CALLS = (tracker: ReturnType<typeof trackerOf>): string[] =>
  tracker.calls.map((call) => call.method);

describe('snapshot: unit tests generated from this BDD description: Given a fake tracker with an issue, its comments, a pull and blockers, When readSnapshot runs, Then every list is in the snapshot oldest first, the queue is read only in merge, and a failed read stops with the read and the failure class instead of an empty list', () => {
  it('[ADSN-01] every list is filled, comments are oldest first, no queue, one read of the issue comments', async () => {
    const tracker = trackerOf(true);
    const view = valueOf(await run(readSnapshot(tracker, INPUT)));
    expect(view.snapshot.issueComments.map((c) => c.id)).toStrictEqual([1, 5, 9]);
    expect(view.snapshot.pull?.reviews.map((r) => r.id)).toStrictEqual([7]);
    expect(view.snapshot.pullComments.map((c) => c.id)).toStrictEqual([3]);
    expect(view.snapshot.blockers).toStrictEqual([{ number: 30, open: true, labels: [] }]);
    expect(view.snapshot.claimRefs).toStrictEqual(['claim/code-review-12']);
    expect(view.queue).toBeUndefined();
    expect(CALLS(tracker).filter((method) => method === 'comments')).toHaveLength(1);
    expect(CALLS(tracker)).not.toContain('queueState');
  });

  it('[ADSN-02] in merge the queue state is read too', async () => {
    const view = valueOf(await run(readSnapshot(trackerOf(true), { ...INPUT, state: 'merge' })));
    expect(view.queue?.entry).toBe('queued');
  });

  it('[ADSN-03] with no pull there is no pull read and the pull lists are empty', async () => {
    const tracker = trackerOf(false);
    const view = valueOf(await run(readSnapshot(tracker, { ...INPUT, pull: undefined })));
    expect(view.snapshot.pull).toBeUndefined();
    expect(view.snapshot.pullComments).toStrictEqual([]);
    expect(CALLS(tracker)).not.toContain('pull');
    expect(CALLS(tracker)).not.toContain('pullComments');
  });

  it('[ADSN-09] with no known pull, a state from red to merge reads the newest ended pull of the branch as a separate fact, and snapshot.pull stays empty (valid)', async () => {
    const closed = fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [sampleIssue({ number: 12 })],
        pulls: [
          ownPull({ number: 40, state: 'closed', closedAt: '2026-12-01T10:00:00Z' }),
          ownPull({ number: 41, state: 'closed', closedAt: '2026-12-02T10:00:00Z' }),
        ],
        comments: { 12: [] },
      },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    );
    const view = valueOf(await run(readSnapshot(closed, { ...INPUT, pull: undefined })));
    expect(view.snapshot.pull).toBeUndefined();
    expect(view.snapshot.pullComments).toStrictEqual([]);
    expect(view.snapshot.endedPull).toStrictEqual({
      number: 41,
      state: 'closed',
      closedAt: '2026-12-02T10:00:00Z',
      headRepository: SAMPLE_REPOSITORY,
      crossRepository: false,
    });
    const early = valueOf(
      await run(readSnapshot(closed, { ...INPUT, pull: undefined, state: 'plan' })),
    );
    expect(early.snapshot.endedPull).toBeUndefined();
    expect(CALLS(closed).filter((method) => method === 'endedPullOf')).toHaveLength(1);
    expect(CALLS(closed)).not.toContain('pull');
    expect(CALLS(closed)).not.toContain('pullComments');
  });

  it('[ADSN-10] an old merged pull of the branch never becomes snapshot.pull, and a known open pull reads no ended fact (exceptional)', async () => {
    const merged = fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [sampleIssue({ number: 12 })],
        pulls: [ownPull({ number: 40, state: 'merged', mergedAt: '2026-12-01T10:00:00Z' })],
        comments: { 12: [], 40: [comment(2, 'RED READY round=1 worker=a model=m sha=abc')] },
      },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    );
    const old = valueOf(
      await run(readSnapshot(merged, { ...INPUT, pull: undefined, state: 'red' })),
    );
    expect(old.snapshot.pull).toBeUndefined();
    expect(old.snapshot.pullComments).toStrictEqual([]);
    expect(old.snapshot.endedPull?.state).toBe('merged');
    expect(old.snapshot.endedPull?.mergedAt).toBe('2026-12-01T10:00:00Z');
    const open = trackerOf(true);
    const known = valueOf(await run(readSnapshot(open, INPUT)));
    expect(known.snapshot.endedPull).toBeUndefined();
    expect(CALLS(open)).not.toContain('endedPullOf');
  });

  it('[ADSN-11] a pull of another repository is read as an ended pull of a fork, and an open pull of the repository leaves no ended fact (invalid)', async () => {
    const fork = fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [sampleIssue({ number: 12 })],
        pulls: [pullOf({ number: 40, state: 'closed', headRepository: 'eve/repo' })],
        comments: { 12: [] },
      },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    );
    const view = valueOf(await run(readSnapshot(fork, { ...INPUT, pull: undefined })));
    expect(view.snapshot.endedPull?.crossRepository).toBe(true);
    const beside = fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [sampleIssue({ number: 12 })],
        pulls: [ownPull({ number: 40, state: 'closed' }), ownPull({ number: 41, state: 'open' })],
        comments: { 12: [] },
      },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    );
    const open = valueOf(await run(readSnapshot(beside, { ...INPUT, pull: undefined })));
    expect(open.snapshot.endedPull).toBeUndefined();
  });

  it('[ADSN-04] checkStateOf maps each check conclusion and status to one of four states', () => {
    const state = (status: string) => checkStateOf({ status });
    for (const word of [
      'failure',
      'timed_out',
      'cancelled',
      'action_required',
      'startup_failure',
      'FAILURE',
      'error',
      'stale',
    ]) {
      expect(state(word)).toBe('failure');
    }
    for (const word of ['success', 'neutral', 'SUCCESS']) expect(state(word)).toBe('success');
    expect(state('skipped')).toBe('skipped');
    for (const word of [
      'queued',
      'in_progress',
      'pending',
      'waiting',
      'requested',
      'expected',
      '',
      'a-word-github-adds-later',
    ]) {
      expect(state(word)).toBe('pending');
    }
  });

  it('[ADSN-08] unknownCheckWords names each word of a check that no list knows, once, and no known word', () => {
    expect(
      unknownCheckWords(
        pullOf({
          checks: [
            check('a', 'success'),
            check('b', 'stale'),
            check('c', 'blocked'),
            check('d', 'BLOCKED'),
            check('e', ''),
            check('f', 'brand-new'),
          ],
        }),
      ),
    ).toStrictEqual(['blocked', 'brand-new']);
    expect(unknownCheckWords(undefined)).toStrictEqual([]);
  });

  it('[ADSN-05] the run id of a check comes with the check from the tracker, so a list of failed runs needs no link parsing', async () => {
    const tracker = fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [sampleIssue({ number: 12 })],
        pulls: [pullOf({ checks: [check('lint', 'failure', 123)] })],
      },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    );
    const view = valueOf(await run(readSnapshot(tracker, INPUT)));
    expect(view.snapshot.pull?.checks[0]?.runId).toBe(123);
  });

  it('[ADSN-06] a pull read that fails with an outage names the read and the class', async () => {
    const tracker = trackerOf(true);
    tracker.failNext('pull', 'outage');
    const error = failureOf(await run(readSnapshot(tracker, INPUT)));
    expect(error).toBeInstanceOf(SnapshotUnreadable);
    expect([error.read, error.failure]).toStrictEqual(['pull', 'outage']);
  });

  it('[ADSN-07] a dependencies read that fails with lost credentials keeps that class for the breaker', async () => {
    const tracker = trackerOf(true);
    tracker.failNext('dependencies', 'credentials-lost');
    const error = failureOf(await run(readSnapshot(tracker, INPUT)));
    expect([error.read, error.failure]).toStrictEqual(['dependencies', 'credentials-lost']);
  });
});
