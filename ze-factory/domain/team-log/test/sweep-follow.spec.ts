import { fakeClock } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { parseEndLine, parseStartLine } from '@better-effect/zf-process-rules';
import type { SlotLine, StartLineFields } from '@better-effect/zf-process-rules';
import { stateCell } from '@better-effect/zf-state';
import {
  fakeFiles,
  fakeLog,
  fakeTracker,
  SAMPLE_REPOSITORY,
  SAMPLE_SWEEP_LOG,
  sampleState,
} from '@better-effect/zf-testkit';
import { postEndLine } from '../src/sweep-lines.ts';
import { followSweepLog } from '../src/sweep-follow.ts';
import type { SweepDeps } from '../src/sweep-log.ts';

const NOW = Date.UTC(2026, 11, 21, 10, 4, 0);
const OPEN_LOG = SAMPLE_SWEEP_LOG + 100;
const START_ID = 555;

const FIELDS: StartLineFields = {
  at: '2026-12-21T09:00:00Z',
  startId: 'octo/mbp@20261221T090000Z',
  login: 'octo',
  machine: 'mbp',
  prefix: 'mbp',
  slots: [{ slot: 'mbp-worker-1', harness: 'claude', model: 'claude-sonnet-5-5', suffix: '' }],
};

const LINES: readonly SlotLine[] = [
  {
    slot: 'mbp-worker-1',
    state: 'idle',
    since: '2026-12-21T09:00:00Z',
    item: undefined,
    runs: 0,
    skips: new Map(),
  },
];

interface Rig {
  readonly deps: SweepDeps;
  readonly tracker: ReturnType<typeof fakeTracker>;
  readonly log: ReturnType<typeof fakeLog>;
  readonly book: ReturnType<typeof stateCell>;
}

function rigOf(open: number | undefined, over: { readonly ended?: boolean } = {}): Rig {
  const state = sampleState({
    startId: FIELDS.startId,
    startedAt: FIELDS.at,
    sweepLog: {
      issue: SAMPLE_SWEEP_LOG,
      startCommentId: START_ID,
      endCommentId: over.ended === true ? 9 : null,
    },
  });
  const clock = fakeClock({ now: NOW, sleep: 'virtual' });
  const files = fakeFiles({ state });
  const log = fakeLog();
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      ...(open === undefined ? {} : { sweepLog: open }),
    },
    clock,
  );
  const book = stateCell(files.state, state);
  return { deps: { tracker, book, clock, log }, tracker, log, book };
}

const INPUT = { fields: FIELDS, lines: LINES, now: NOW };

describe('sweep follow: unit tests generated from this BDD description: Given the sweep log that the START was posted on, When the open sweep log is another issue, Then the START goes on the open log, the state names it and the END goes there; when the log is the same, absent or the post fails, nothing changes and the cause is logged', () => {
  it('[ADSW-26] a closed sweep log is followed: the START goes on the open log, the state names it, and the END then goes there (exceptional)', async () => {
    const rig = rigOf(OPEN_LOG);
    const result = await followSweepLog(rig.deps, INPUT)({});
    expect(result.kind).toBe('ok');
    const posted = rig.tracker.commentsOf(OPEN_LOG);
    expect(posted).toHaveLength(1);
    const start = parseStartLine(posted[0]?.body ?? '');
    expect(start?.startId).toBe(FIELDS.startId);
    expect(start?.beat).toBe('2026-12-21T10:04:00Z');
    expect(result).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'moved',
        from: SAMPLE_SWEEP_LOG,
        to: OPEN_LOG,
        startCommentId: posted[0]?.id,
      },
    });
    expect(rig.book.get().sweepLog).toStrictEqual({
      issue: OPEN_LOG,
      startCommentId: posted[0]?.id,
      endCommentId: null,
    });
    const ended = await postEndLine(rig.deps, {
      reason: 'drain',
      outcomes: new Map(),
      liveClaims: [],
      usageUnknown: 0,
    })({});
    expect(ended.kind).toBe('ok');
    const after = rig.tracker.commentsOf(OPEN_LOG);
    expect(after).toHaveLength(2);
    expect(parseEndLine(after[1]?.body ?? '')?.startId).toBe(FIELDS.startId);
    expect(rig.tracker.commentsOf(SAMPLE_SWEEP_LOG)).toHaveLength(0);
  });

  it('[ADSW-27] an open sweep log that is the logged one changes nothing, and a runner that ended or knows no fields changes nothing (valid)', async () => {
    const same = rigOf(SAMPLE_SWEEP_LOG);
    expect(await followSweepLog(same.deps, INPUT)({})).toStrictEqual({
      kind: 'ok',
      value: { kind: 'same' },
    });
    expect(same.tracker.calls.filter((call) => call.method === 'postComment')).toHaveLength(0);
    const ended = rigOf(OPEN_LOG, { ended: true });
    expect(await followSweepLog(ended.deps, INPUT)({})).toStrictEqual({
      kind: 'ok',
      value: { kind: 'same' },
    });
    const unknown = rigOf(OPEN_LOG);
    expect(await followSweepLog(unknown.deps, { ...INPUT, fields: undefined })({})).toStrictEqual({
      kind: 'ok',
      value: { kind: 'same' },
    });
    expect(unknown.tracker.calls.filter((call) => call.method === 'postComment')).toHaveLength(0);
  });

  it('[ADSW-28] no open log, or a failed post, changes nothing and logs the cause, and the next beat tries again (invalid, exceptional)', async () => {
    const none = rigOf(undefined);
    expect(await followSweepLog(none.deps, INPUT)({})).toStrictEqual({
      kind: 'ok',
      value: { kind: 'no-open-log' },
    });
    expect(none.book.get().sweepLog.issue).toBe(SAMPLE_SWEEP_LOG);
    const failing = rigOf(OPEN_LOG);
    failing.tracker.failNext('postComment', 'permission-denied');
    const failed = await followSweepLog(failing.deps, INPUT)({});
    expect(failed).toMatchObject({ kind: 'ok', value: { kind: 'failed' } });
    expect(failing.book.get().sweepLog.issue).toBe(SAMPLE_SWEEP_LOG);
    expect(failing.log.events.map((event) => event.event)).toStrictEqual([
      'sweep-log-follow-failed',
    ]);
    const again = await followSweepLog(failing.deps, INPUT)({});
    expect(again).toMatchObject({ kind: 'ok', value: { kind: 'moved' } });
  });
});
