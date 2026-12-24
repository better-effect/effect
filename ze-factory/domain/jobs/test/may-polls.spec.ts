import { describe, expect, it } from '@rstest/core';
import { fakeClock } from '@better-effect/kernel';
import type { IssueSnapshot } from '@better-effect/zf-model';
import type { StartLineFields } from '@better-effect/zf-process-rules';
import { stateCell } from '@better-effect/zf-state';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  fakeFiles,
  fakeLog,
  fakeTracker,
  sampleIssue,
  sampleState,
} from '@better-effect/zf-testkit';
import type { FakeTracker } from '@better-effect/zf-testkit';
import { takeIntake } from '../src/intake-take.ts';
import { beatStartLine } from '../src/start-beat.ts';
import { followSweepLog } from '../src/sweep-follow.ts';
import { boardIssue, value } from '../src/testkit/index.ts';

const START_COMMENT = 777;
const FIELDS: StartLineFields = {
  at: '2026-12-21T09:00:00Z',
  startId: 'octo/mbp@20261221T090000Z',
  login: 'octo',
  machine: 'mbp',
  prefix: 'mbp',
  slots: [{ slot: 'mbp-worker-1', harness: 'claude', model: 'claude-sonnet-5-5', suffix: '' }],
};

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

function beatDeps(must: FakeTracker, may: FakeTracker) {
  const state = sampleState({
    sweepLog: { issue: SAMPLE_SWEEP_LOG, startCommentId: START_COMMENT, endCommentId: null },
  });
  const files = fakeFiles({ state });
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  return { tracker: { ...must, may }, book: stateCell(files.state, state), clock, log: fakeLog() };
}

const BEAT = { fields: FIELDS, lines: [], now: SAMPLE_TIME, gone: false };

describe('low-value polls of the jobs use the may view: unit tests generated from this BDD description: Given a tracker port with a may view that the adapter refuses while the REST budget is low, When the start beat edits its comment or the intake reads an issue before it takes it, Then those calls go through the may view, the write and the read-back of the intake stay on the must view, and a refused may call is a logged failure that throws nothing', () => {
  it('[GHJ-01] the start beat edits its comment through the may view and not the must view (valid)', async () => {
    const { must, may } = trackers([]);
    await beatStartLine(beatDeps(must, may), BEAT)({});
    expect(methods(may)).toStrictEqual(['editComment']);
    expect(methods(must)).toStrictEqual([]);
  });

  it('[GHJ-02] a refused beat edit is a failed beat with its class in the log, and nothing throws (invalid)', async () => {
    const { must, may } = trackers([]);
    may.failNext('editComment', 'rate-limited');
    const deps = beatDeps(must, may);
    const result = await beatStartLine(deps, BEAT)({});
    expect(result.kind === 'ok' ? result.value.kind : result.kind).toBe('failed');
    expect(deps.log.events.map((entry) => entry.detail?.['class'])).toStrictEqual(['rate-limited']);
  });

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

  it('[GHJ-05] the sweep log follow lists the open log through the may view, and a refused list is a logged failure (valid, invalid)', async () => {
    const { must, may } = trackers([]);
    const deps = beatDeps(must, may);
    const same = await followSweepLog(deps, { ...BEAT, lines: [] })({});
    expect(same).toStrictEqual({ kind: 'ok', value: { kind: 'same' } });
    expect(methods(may)).toStrictEqual(['sweepLog']);
    expect(methods(must)).toStrictEqual([]);
    may.failNext('sweepLog', 'rate-limited');
    const refused = await followSweepLog(deps, { ...BEAT, lines: [] })({});
    expect(refused.kind === 'ok' ? refused.value.kind : refused.kind).toBe('failed');
  });
});
