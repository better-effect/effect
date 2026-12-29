import { describe, expect, it } from '@rstest/core';
import { fakeClock } from '@better-effect/kernel';
import type { IssueSnapshot } from '@better-effect/zf-model';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  fakeLog,
  fakeTracker,
  sampleIssue,
} from '@better-effect/zf-testkit';
import type { FakeTracker } from '@better-effect/zf-testkit';
import { boardIssue, value } from '@better-effect/zf-jobs/testkit';
import { takeIntake } from '../src/intake-take.ts';

function trackers(issues: readonly IssueSnapshot[]): {
  readonly must: FakeTracker;
  readonly may: FakeTracker;
} {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const seed = { repository: SAMPLE_REPOSITORY, login: 'octo', sweepLog: SAMPLE_SWEEP_LOG, issues };
  return { must: fakeTracker(seed, clock), may: fakeTracker(seed, clock) };
}

function methods(tracker: FakeTracker): readonly string[] {
  return tracker.calls.map((call) => call.method);
}

describe('low-value polls of the intake use the may view: unit tests generated from this BDD description: Given a tracker port with a may view that the adapter refuses while the REST budget is low, When the intake reads an issue before it takes it, Then those calls go through the may view, the write and the read-back of the intake stay on the must view, and a refused may call is a logged failure that throws nothing', () => {
  it('[GHJ-03] the intake reads through the may view and writes and reads back through the must view (valid)', async () => {
    const issue = sampleIssue({ number: 1, labels: ['priority:P1'], title: 'Issue 1' });
    const { must, may } = trackers([issue]);
    const tracker = { ...must, may };
    const ports = { tracker, log: fakeLog() };
    const result = await value(
      takeIntake(ports, { pool: [boardIssue(1, ['priority:P1'])], room: 1 }),
    );
    expect(result.taken).toStrictEqual([{ number: 1 }]);
    expect(methods(may)).toStrictEqual(['issue', 'dependencies', 'comments']);
    expect(methods(must)).toStrictEqual(['addLabel', 'issue']);
  });

  it('[GHJ-04] a refused intake read stops the walk with one failed line and no write (exceptional)', async () => {
    const issue = sampleIssue({ number: 1, labels: ['priority:P1'], title: 'Issue 1' });
    const { must, may } = trackers([issue]);
    may.failNext('issue', 'rate-limited');
    const log = fakeLog();
    const tracker = { ...must, may };
    const result = await value(
      takeIntake({ tracker, log }, { pool: [boardIssue(1, ['priority:P1'])], room: 1 }),
    );
    expect(result.taken).toStrictEqual([]);
    expect(methods(must)).toStrictEqual([]);
    expect(log.events.map((entry) => entry.event)).toStrictEqual(['intake-take-failed']);
  });
});
