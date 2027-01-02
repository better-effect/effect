import { fakeClock } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { DirectorState, TrackerComment } from '@better-effect/zf-model';
import { parseStartLine } from '@better-effect/zf-process-rules';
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
import { START_BEAT_EVENT, START_BEAT_FAILED, beatStartLine } from '../src/start-beat.ts';
import type { StartBeatInput } from '../src/start-beat.ts';
import type { SweepDeps } from '../src/sweep-log.ts';

const BEAT_AT = Date.UTC(2026, 11, 21, 10, 4, 0);
const START_COMMENT = 777;

const FIELDS: StartLineFields = {
  at: '2026-12-21T09:00:00Z',
  startId: 'octo/mbp@20261221T090000Z',
  login: 'octo',
  machine: 'mbp',
  prefix: 'mbp',
  slots: [
    { slot: 'mbp-worker-1', harness: 'claude', model: 'claude-sonnet-5-5', suffix: '' },
    { slot: 'mbp-worker-2', harness: 'codex', model: 'gpt-6-luna', suffix: '' },
    { slot: 'mbp-worker-3', harness: 'opencode', model: 'openrouter/glm-5', suffix: 'not-started' },
    { slot: 'mbp-sweep', harness: 'claude', model: 'claude-opus-5-5', suffix: 'job' },
  ],
};

const LINES: readonly SlotLine[] = [
  {
    slot: 'mbp-worker-1',
    state: 'works',
    since: '2026-12-21T09:41:12Z',
    item: 3624,
    runs: 2,
    skips: new Map(),
  },
  {
    slot: 'mbp-worker-2',
    state: 'idle',
    since: '2026-12-21T09:20:00Z',
    item: undefined,
    runs: 1,
    skips: new Map([
      ['live-claim', 2],
      ['vendor-rule', 3],
      ['cooldown', 1],
    ]),
  },
  {
    slot: 'mbp-worker-3',
    state: 'not-started',
    since: '2026-12-21T09:00:00Z',
    item: undefined,
    runs: 0,
    skips: new Map(),
  },
  {
    slot: 'mbp-sweep',
    state: 'job',
    since: '2026-12-21T09:52:30Z',
    item: undefined,
    runs: 3,
    skips: new Map(),
  },
];

const EXPECTED = [
  'CONTRIBUTE START 2026-12-21T09:00:00Z start=octo/mbp@20261221T090000Z login=octo machine=mbp prefix=mbp slots=mbp-worker-1:claude:claude-sonnet-5-5,mbp-worker-2:codex:gpt-6-luna,mbp-worker-3:opencode:openrouter/glm-5:not-started,mbp-sweep:claude:claude-opus-5-5:job beat=2026-12-21T10:04:00Z',
  'SLOT mbp-worker-1 state=works since=2026-12-21T09:41:12Z item=3624 runs=2 skips=none',
  'SLOT mbp-worker-2 state=idle since=2026-12-21T09:20:00Z item=none runs=1 skips=live-claim:2,vendor-rule:3,cooldown:1',
  'SLOT mbp-worker-3 state=not-started since=2026-12-21T09:00:00Z item=none runs=0 skips=none',
  'SLOT mbp-sweep state=job since=2026-12-21T09:52:30Z item=none runs=3 skips=none',
].join('\n');

interface Rig {
  readonly deps: SweepDeps;
  readonly tracker: ReturnType<typeof fakeTracker>;
  readonly log: ReturnType<typeof fakeLog>;
}

function seededComment(): TrackerComment {
  return {
    id: START_COMMENT,
    url: 'https://example.test/777',
    author: 'octo',
    createdAt: '2026-12-21T09:00:00Z',
    updatedAt: '2026-12-21T09:00:00Z',
    body: 'CONTRIBUTE START 2026-12-21T09:00:00Z start=octo/mbp@20261221T090000Z login=octo machine=mbp prefix=mbp slots=mbp-worker-1:claude:claude-sonnet-5-5',
    trusted: true,
  };
}

function rigOf(patch: Partial<DirectorState['sweepLog']> = {}): Rig {
  const state = sampleState({
    sweepLog: {
      issue: SAMPLE_SWEEP_LOG,
      startCommentId: START_COMMENT,
      endCommentId: null,
      ...patch,
    },
  });
  const clock = fakeClock({ now: BEAT_AT, sleep: 'virtual' });
  const files = fakeFiles({ state });
  const log = fakeLog();
  const tracker = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', sweepLog: SAMPLE_SWEEP_LOG },
    clock,
  );
  tracker.addComment(SAMPLE_SWEEP_LOG, seededComment());
  return { deps: { tracker, book: stateCell(files.state, state), clock, log }, tracker, log };
}

const INPUT: StartBeatInput = { fields: FIELDS, lines: LINES, now: BEAT_AT, gone: false };

function edits(rig: Rig): readonly string[] {
  return rig.tracker.calls
    .filter((call) => call.method === 'editComment')
    .map((call) => call.method);
}

function bodyOf(rig: Rig): string {
  return rig.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.body ?? '';
}

describe('start beat: unit tests generated from this BDD description: Given the start comment of this runner on the sweep log, When a beat is due, Then one edit writes the first line of the start with a beat time and one slot line for each slot, a runner with no start comment or with an end line edits nothing, and an edit that fails is logged and fails nothing', () => {
  it('[ADJB-01] the beat edits the start comment once with the first line of the start, the beat time and the four slot lines of the sample (valid)', async () => {
    const rig = rigOf();
    const result = await beatStartLine(rig.deps, INPUT)({});
    expect(result).toStrictEqual({ kind: 'ok', value: { kind: 'edited', id: START_COMMENT } });
    expect(edits(rig)).toHaveLength(1);
    expect(bodyOf(rig)).toBe(EXPECTED);
    expect(rig.log.events).toStrictEqual([
      { event: START_BEAT_EVENT, detail: { comment: START_COMMENT, slots: 4 } },
    ]);
  });

  it('[ADJB-02] the fields of the start are kept: a slot with not-started and a job slot keep their suffix in slots, and a second beat replaces the first (valid)', async () => {
    const rig = rigOf();
    await beatStartLine(rig.deps, INPUT)({});
    const parsed = parseStartLine(bodyOf(rig));
    expect(parsed?.slots).toStrictEqual(FIELDS.slots);
    expect(parsed?.startId).toBe(FIELDS.startId);
    await beatStartLine(rig.deps, {
      ...INPUT,
      lines: LINES.slice(0, 1),
      now: BEAT_AT + 240_000,
    })({});
    expect(bodyOf(rig).split('\n')).toHaveLength(2);
    expect(parseStartLine(bodyOf(rig))?.beat).toBe('2026-12-21T10:08:00Z');
    expect(rig.tracker.commentsOf(SAMPLE_SWEEP_LOG)).toHaveLength(1);
  });

  it('[ADJB-03] no start comment id, an end line already posted, or no kept fields: no tracker call and a skipped result with its reason (invalid)', async () => {
    const none = rigOf({ startCommentId: null });
    expect(await beatStartLine(none.deps, INPUT)({})).toStrictEqual({
      kind: 'ok',
      value: { kind: 'skipped', why: 'no-start-comment' },
    });
    const ended = rigOf({ endCommentId: 778 });
    expect(await beatStartLine(ended.deps, INPUT)({})).toStrictEqual({
      kind: 'ok',
      value: { kind: 'skipped', why: 'ended' },
    });
    const bare = rigOf();
    expect(await beatStartLine(bare.deps, { ...INPUT, fields: undefined })({})).toStrictEqual({
      kind: 'ok',
      value: { kind: 'skipped', why: 'no-start-fields' },
    });
    for (const rig of [none, ended, bare]) {
      expect(edits(rig)).toStrictEqual([]);
      expect(bodyOf(rig)).toBe(seededComment().body);
    }
  });

  it('[ADJB-04] an edit that fails, also an ambiguous write, logs start-beat-failed with the class and the message, returns failed and never fails the op (exceptional)', async () => {
    const refused = rigOf();
    refused.tracker.failNext('editComment', 'permission-denied');
    const first = await beatStartLine(refused.deps, INPUT)({});
    expect(first.kind).toBe('ok');
    expect(first.kind === 'ok' && first.value.kind).toBe('failed');
    expect(refused.log.events).toHaveLength(1);
    expect(refused.log.events[0]?.event).toBe(START_BEAT_FAILED);
    expect(refused.log.events[0]?.detail).toMatchObject({
      comment: START_COMMENT,
      class: 'permission-denied',
    });
    expect(bodyOf(refused)).toBe(seededComment().body);
    const again = await beatStartLine(refused.deps, INPUT)({});
    expect(again.kind === 'ok' && again.value.kind).toBe('edited');
    expect(bodyOf(refused)).toBe(EXPECTED);
    const unclear = rigOf();
    unclear.tracker.failNext('editComment', 'ambiguous-write');
    const second = await beatStartLine(unclear.deps, INPUT)({});
    expect(second.kind === 'ok' && second.value.kind).toBe('failed');
    expect(unclear.log.events[0]?.detail).toMatchObject({ class: 'ambiguous-write' });
  });

  it('[ADJB-05] an edit that finds no comment says so with gone true and logs the event once, and a later beat that is told gone makes no tracker call and logs nothing (exceptional, invalid)', async () => {
    const rig = rigOf({ startCommentId: 999 });
    const first = await beatStartLine(rig.deps, INPUT)({});
    expect(first).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'failed',
        id: 999,
        why: 'comment 999 not found',
        gone: true,
      },
    });
    expect(rig.log.events).toHaveLength(1);
    expect(rig.log.events[0]?.event).toBe(START_BEAT_FAILED);
    expect(rig.log.events[0]?.detail).toMatchObject({ comment: 999, status: 404 });
    const later = await beatStartLine(rig.deps, { ...INPUT, gone: true })({});
    expect(later).toStrictEqual({ kind: 'ok', value: { kind: 'skipped', why: 'comment-gone' } });
    expect(edits(rig)).toHaveLength(1);
    expect(rig.log.events).toHaveLength(1);
    const other = rigOf();
    other.tracker.failNext('editComment', 'outage');
    const outage = await beatStartLine(other.deps, INPUT)({});
    expect(outage.kind === 'ok' && outage.value.kind === 'failed' && outage.value.gone).toBe(false);
  });
});
