import { describe, expect, it } from '@rstest/core';
import { fakeClock } from '@better-effect/kernel';
import type { StartLineFields } from '@better-effect/zf-process-rules';
import { stateCell } from '@better-effect/zf-state';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  fakeFiles,
  fakeLog,
  fakeTracker,
  sampleState,
} from '@better-effect/zf-testkit';
import type { FakeTracker } from '@better-effect/zf-testkit';
import { beatStartLine } from '../src/start-beat.ts';
import { followSweepLog } from '../src/sweep-follow.ts';

const START_COMMENT = 777;
const FIELDS: StartLineFields = {
  at: '2026-12-21T09:00:00Z',
  startId: 'octo/mbp@20261221T090000Z',
  login: 'octo',
  machine: 'mbp',
  prefix: 'mbp',
  slots: [{ slot: 'mbp-worker-1', harness: 'claude', model: 'claude-sonnet-5-5', suffix: '' }],
};

function trackers(): {
  readonly must: FakeTracker;
  readonly may: FakeTracker;
} {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const seed = { repository: SAMPLE_REPOSITORY, login: 'octo', sweepLog: SAMPLE_SWEEP_LOG };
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

describe('low-value polls of the team log use the may view: unit tests generated from this BDD description: Given a tracker port with a may view that the adapter refuses while the REST budget is low, When the start beat edits its comment or the follow lists the open sweep log, Then those calls go through the may view and not the must view, and a refused may call is a logged failure that throws nothing', () => {
  it('[GHJ-01] the start beat edits its comment through the may view and not the must view (valid)', async () => {
    const { must, may } = trackers();
    await beatStartLine(beatDeps(must, may), BEAT)({});
    expect(methods(may)).toStrictEqual(['editComment']);
    expect(methods(must)).toStrictEqual([]);
  });

  it('[GHJ-02] a refused beat edit is a failed beat with its class in the log, and nothing throws (invalid)', async () => {
    const { must, may } = trackers();
    may.failNext('editComment', 'rate-limited');
    const deps = beatDeps(must, may);
    const result = await beatStartLine(deps, BEAT)({});
    expect(result.kind === 'ok' ? result.value.kind : result.kind).toBe('failed');
    expect(deps.log.events.map((entry) => entry.detail?.['class'])).toStrictEqual(['rate-limited']);
  });

  it('[GHJ-05] the sweep log follow lists the open log through the may view, and a refused list is a logged failure (valid, invalid)', async () => {
    const { must, may } = trackers();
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
