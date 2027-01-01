import { describe, expect, it } from '@rstest/core';
import { fakeClock } from '@better-effect/kernel';
import type { BoardIssue, IssueSnapshot, TrackerComment } from '@better-effect/zf-model';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeLog,
  fakeTracker,
  sampleIssue,
} from '@better-effect/zf-testkit';
import { takeIntake } from '../src/intake-take.ts';
import { boardIssue, value } from '@better-effect/zf-jobs/testkit';

const MARKER = 'PLAN READY round=1 planner=octo/mbp/w1 model=claude-opus-5-6';

function issueOf(number: number, labels: readonly string[], body = ''): IssueSnapshot {
  return sampleIssue({ number, labels, body, title: `Issue ${String(number)}` });
}

function poolOf(snapshots: readonly IssueSnapshot[]): readonly BoardIssue[] {
  return snapshots.map((snapshot) =>
    boardIssue(snapshot.number, snapshot.labels, { body: snapshot.body, title: snapshot.title }),
  );
}

function commentOf(body: string, trusted = true): TrackerComment {
  return {
    id: 1,
    url: 'https://github.com/octo/repo/issues/1#issuecomment-1',
    author: trusted ? 'octo' : 'stranger',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    body,
    trusted,
  };
}

function rig(
  snapshots: readonly IssueSnapshot[],
  seed: {
    readonly comments?: Readonly<Record<number, readonly TrackerComment[]>>;
    readonly blockers?: Readonly<
      Record<number, readonly { number: number; open: boolean; labels: readonly string[] }[]>
    >;
  } = {},
) {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const tracker = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', issues: snapshots, ...seed },
    clock,
  );
  const log = fakeLog();
  return { tracker, log, ports: { tracker, log } };
}

function writes(tracker: ReturnType<typeof rig>['tracker']): readonly number[] {
  return tracker.calls
    .filter((call) => call.method === 'addLabel')
    .map((call) => Number(call.args[0]));
}

describe('intake take: unit tests generated from this BDD description: Given the sorted pool of candidates and the room of one triage pass, When the runner takes the mechanical candidates into plan itself, Then it walks the pool one issue at a time and stops at the room, an issue with no priority or a body that says a person builds it or that it is release work is deferred to the model and gets no write, a fresh read that shows a changed issue, an open dependency or a trusted stage marker in the history skips the issue, the label stage:plan is added and read back and a second stage label is logged and never removed, a tracker error stops the walk with one line of the error, deferred issues never pass what the room leaves, a second run over the same pool writes nothing, and a candidate that blocks another issue is taken outside the room, so a full plan cannot hold the work that other items wait for; the tries of the other candidates never use up the tries of such a candidate, and the deferred list is cut by every taken issue (JIT-01 to JIT-16)', () => {
  it('[JIT-01] three prioritized candidates with room 2 get 2 writes in pool order, and the third is neither taken nor deferred (valid)', async () => {
    const snapshots = [
      issueOf(1, ['priority:P1']),
      issueOf(2, ['priority:P2']),
      issueOf(3, ['priority:P2']),
    ];
    const { tracker, log, ports } = rig(snapshots);
    const result = await value(takeIntake(ports, { pool: poolOf(snapshots), room: 2 }));
    expect(result.taken).toStrictEqual([{ number: 1 }, { number: 2 }]);
    expect(result.deferred).toStrictEqual([]);
    expect(result.skipped).toStrictEqual([]);
    expect(writes(tracker)).toStrictEqual([1, 2]);
    expect(tracker.labelsOf(1)).toStrictEqual(['priority:P1', 'stage:plan']);
    expect(tracker.labelsOf(3)).toStrictEqual(['priority:P2']);
    expect(log.events.map((event) => event.event)).toStrictEqual(['intake-taken']);
  });

  it('[JIT-02] a candidate with no priority is deferred as no-priority and gets no write (valid)', async () => {
    const snapshots = [issueOf(1, []), issueOf(2, ['priority:P1'])];
    const { tracker, ports } = rig(snapshots);
    const result = await value(takeIntake(ports, { pool: poolOf(snapshots), room: 5 }));
    expect(result.deferred).toStrictEqual([
      { number: 1, title: 'Issue 1', labels: [], why: 'no-priority' },
    ]);
    expect(result.taken).toStrictEqual([{ number: 2 }]);
    expect(writes(tracker)).toStrictEqual([2]);
  });

  it('[JIT-03] a body that says a person builds it, an owner who builds it, and a title of release work are deferred with their reason and get no write (valid)', async () => {
    const snapshots = [
      issueOf(1, ['priority:P1'], 'A person builds this one.'),
      sampleIssue({ number: 2, labels: ['priority:P1'], title: 'Release work for 0.2', body: '' }),
      issueOf(3, ['priority:P1'], 'The owner builds it.'),
      issueOf(4, ['priority:P1'], 'This epic tracks the work.'),
    ];
    const { tracker, ports } = rig(snapshots);
    const result = await value(takeIntake(ports, { pool: poolOf(snapshots), room: 9 }));
    expect(result.deferred.map((entry) => [entry.number, entry.why])).toStrictEqual([
      [1, 'body-says-person'],
      [2, 'body-says-kind'],
      [3, 'body-says-person'],
      [4, 'body-says-kind'],
    ]);
    expect(result.taken).toStrictEqual([]);
    expect(writes(tracker)).toStrictEqual([]);
  });

  it('[JIT-04] a fresh read with a stage label, a closed issue, a new person-built body or a lost priority skips the issue as changed with no write (invalid)', async () => {
    const pool = [
      boardIssue(1, ['priority:P1']),
      boardIssue(2, ['priority:P1']),
      boardIssue(3, ['priority:P1']),
      boardIssue(4, ['priority:P1']),
      boardIssue(5, ['priority:P1']),
    ];
    const fresh = [
      issueOf(1, ['priority:P1', 'stage:red']),
      sampleIssue({ number: 2, labels: ['priority:P1'], state: 'closed' }),
      issueOf(3, ['priority:P1'], 'Human built only.'),
      issueOf(4, ['stage-less']),
      issueOf(5, ['priority:P1', 'wait:owner']),
    ];
    const { tracker, ports } = rig(fresh);
    const result = await value(takeIntake(ports, { pool, room: 9 }));
    expect(result.skipped.map((entry) => [entry.number, entry.why])).toStrictEqual([
      [1, 'changed'],
      [2, 'changed'],
      [3, 'changed'],
      [4, 'changed'],
      [5, 'changed'],
    ]);
    expect(result.taken).toStrictEqual([]);
    expect(writes(tracker)).toStrictEqual([]);
  });

  it('[JIT-05] an open blocker skips the issue as open-dependency, and a closed blocker lets it in (invalid, valid)', async () => {
    const snapshots = [issueOf(1, ['priority:P1']), issueOf(2, ['priority:P1'])];
    const { tracker, ports } = rig(snapshots, {
      blockers: {
        1: [{ number: 90, open: true, labels: [] }],
        2: [{ number: 91, open: false, labels: [] }],
      },
    });
    const result = await value(takeIntake(ports, { pool: poolOf(snapshots), room: 5 }));
    expect(result.skipped).toStrictEqual([{ number: 1, why: 'open-dependency' }]);
    expect(result.taken).toStrictEqual([{ number: 2 }]);
    expect(writes(tracker)).toStrictEqual([2]);
  });

  it('[JIT-06] a trusted plan marker in the history skips the issue as stage-history, and the same marker of an untrusted author does not (invalid, valid)', async () => {
    const snapshots = [issueOf(1, ['priority:P1']), issueOf(2, ['priority:P1'])];
    const { tracker, ports } = rig(snapshots, {
      comments: { 1: [commentOf(MARKER)], 2: [commentOf(MARKER, false)] },
    });
    const result = await value(takeIntake(ports, { pool: poolOf(snapshots), room: 5 }));
    expect(result.skipped).toStrictEqual([{ number: 1, why: 'stage-history' }]);
    expect(result.taken).toStrictEqual([{ number: 2 }]);
    expect(writes(tracker)).toStrictEqual([2]);
  });

  it('[JIT-07] a read back with a second stage label skips the issue as read-back, logs the conflict and removes no label (exceptional)', async () => {
    const snapshots = [issueOf(1, ['priority:P1']), issueOf(2, ['priority:P1'])];
    const { tracker, log, ports } = rig(snapshots);
    tracker.before('issue', () => undefined);
    tracker.before('issue', async () => {
      await value(tracker.addLabel(1, 'stage:red'));
    });
    const result = await value(takeIntake(ports, { pool: poolOf(snapshots), room: 1 }));
    expect(result.skipped).toStrictEqual([{ number: 1, why: 'read-back' }]);
    expect(result.taken).toStrictEqual([{ number: 2 }]);
    expect(log.events.map((event) => event.event)).toContain('intake-take-conflict');
    expect(tracker.calls.filter((call) => call.method === 'removeLabel')).toHaveLength(0);
    expect(tracker.labelsOf(1)).toContain('stage:red');
  });

  it('[JIT-08] a failed write stops the walk with one event that holds the first line of the error, and no later candidate is touched (exceptional)', async () => {
    const snapshots = [
      issueOf(1, ['priority:P1']),
      issueOf(2, ['priority:P1']),
      issueOf(3, ['priority:P1']),
    ];
    const { tracker, log, ports } = rig(snapshots);
    tracker.failNext('addLabel', 'outage');
    const result = await value(takeIntake(ports, { pool: poolOf(snapshots), room: 5 }));
    expect(result.taken).toStrictEqual([]);
    expect(result.skipped).toStrictEqual([{ number: 1, why: 'write-failed' }]);
    const failed = log.events.filter((event) => event.event === 'intake-take-failed');
    expect(failed).toHaveLength(1);
    expect(JSON.stringify(failed[0]?.detail)).not.toContain('\n');
    expect(tracker.calls.filter((call) => call.args[0] === 2 || call.args[0] === 3)).toHaveLength(
      0,
    );
  });

  it('[JIT-09] a room of 0 makes no tracker call, and an empty pool gives empty lists (exceptional)', async () => {
    const snapshots = [issueOf(1, ['priority:P1'])];
    const { tracker, log, ports } = rig(snapshots);
    const none = await value(takeIntake(ports, { pool: poolOf(snapshots), room: 0 }));
    expect(none).toStrictEqual({ taken: [], deferred: [], skipped: [] });
    const empty = await value(takeIntake(ports, { pool: [], room: 5 }));
    expect(empty).toStrictEqual({ taken: [], deferred: [], skipped: [] });
    expect(tracker.calls).toHaveLength(0);
    expect(log.events).toHaveLength(0);
  });

  it('[JIT-10] the deferred list holds at most what the room leaves after the taken issues (valid)', async () => {
    const snapshots = [
      issueOf(1, []),
      issueOf(2, []),
      issueOf(3, []),
      issueOf(4, []),
      issueOf(5, []),
      issueOf(6, ['priority:P1']),
    ];
    const { ports } = rig(snapshots);
    const result = await value(takeIntake(ports, { pool: poolOf(snapshots), room: 3 }));
    expect(result.taken).toStrictEqual([{ number: 6 }]);
    expect(result.deferred.map((entry) => entry.number)).toStrictEqual([1, 2]);
  });

  it('[JIT-11] a second run over the same pool writes nothing, because the issues now hold a stage (valid)', async () => {
    const snapshots = [issueOf(1, ['priority:P1']), issueOf(2, ['priority:P1'])];
    const { tracker, ports } = rig(snapshots);
    const pool = poolOf(snapshots);
    await value(takeIntake(ports, { pool, room: 5 }));
    expect(writes(tracker)).toStrictEqual([1, 2]);
    const again = await value(takeIntake(ports, { pool, room: 5 }));
    expect(again.taken).toStrictEqual([]);
    expect(again.skipped.map((entry) => entry.why)).toStrictEqual(['changed', 'changed']);
    expect(writes(tracker)).toStrictEqual([1, 2]);
  });
  it('[JIT-12] with room 0 a candidate that blocks another issue is taken, and one that blocks nothing gets no write (valid)', async () => {
    const snapshots = [issueOf(1, ['priority:P1']), issueOf(2, ['priority:P2'])];
    const { tracker, ports } = rig(snapshots);
    const pool = [
      boardIssue(1, ['priority:P1'], { title: 'Issue 1' }),
      boardIssue(2, ['priority:P2'], { title: 'Issue 2', blocking: 1 }),
    ];
    const result = await value(takeIntake(ports, { pool, room: 0 }));
    expect(result.taken).toStrictEqual([{ number: 2 }]);
    expect(writes(tracker)).toStrictEqual([2]);
  });

  it('[JIT-13] a candidate that blocks another issue uses no room: room 1 still takes one issue that blocks nothing, and the next one is left (invalid)', async () => {
    const snapshots = [
      issueOf(1, ['priority:P1']),
      issueOf(2, ['priority:P1']),
      issueOf(3, ['priority:P2']),
      issueOf(4, ['priority:P2']),
    ];
    const { tracker, ports } = rig(snapshots);
    const pool = [
      boardIssue(1, ['priority:P1'], { title: 'Issue 1', blocking: 2 }),
      boardIssue(2, ['priority:P1'], { title: 'Issue 2' }),
      boardIssue(3, ['priority:P2'], { title: 'Issue 3' }),
      boardIssue(4, ['priority:P2'], { title: 'Issue 4', blocking: 1 }),
    ];
    const result = await value(takeIntake(ports, { pool, room: 1 }));
    expect(result.taken).toStrictEqual([{ number: 1 }, { number: 2 }, { number: 4 }]);
    expect(writes(tracker)).toStrictEqual([1, 2, 4]);
  });

  it('[JIT-14] with room 0 a blocking candidate with no priority is not taken and not deferred, and one with an open dependency on a fresh read is skipped (exceptional)', async () => {
    const snapshots = [issueOf(1, []), issueOf(2, ['priority:P2'])];
    const { tracker, ports } = rig(snapshots, {
      blockers: { 2: [{ number: 9, open: true, labels: [] }] },
    });
    const pool = [
      boardIssue(1, [], { title: 'Issue 1', blocking: 1 }),
      boardIssue(2, ['priority:P2'], { title: 'Issue 2', blocking: 1 }),
    ];
    const result = await value(takeIntake(ports, { pool, room: 0 }));
    expect(result.taken).toStrictEqual([]);
    expect(result.deferred).toStrictEqual([]);
    expect(result.skipped.map((entry) => entry.number)).toStrictEqual([2]);
    expect(writes(tracker)).toStrictEqual([]);
  });
  it('[JIT-15] candidates that block nothing and fail their fresh read do not stop a later candidate that blocks another issue (exceptional)', async () => {
    const stale = [1, 2, 3, 4, 5, 6, 7, 8].map((number) =>
      issueOf(number, ['priority:P1', 'stage:red']),
    );
    const snapshots = [...stale, issueOf(9, ['priority:P2'])];
    const { tracker, ports } = rig(snapshots);
    const pool = [
      ...stale.map((snapshot) =>
        boardIssue(snapshot.number, ['priority:P1'], { title: snapshot.title }),
      ),
      boardIssue(9, ['priority:P2'], { title: 'Issue 9', blocking: 1 }),
    ];
    const result = await value(takeIntake(ports, { pool, room: 1 }));
    expect(result.taken).toStrictEqual([{ number: 9 }]);
    expect(writes(tracker)).toStrictEqual([9]);
  });

  it('[JIT-16] a taken candidate that blocks another issue also cuts the deferred list, as the room of the model is cut (valid)', async () => {
    const snapshots = [issueOf(1, ['priority:P1']), issueOf(2, [])];
    const { ports } = rig(snapshots);
    const pool = [
      boardIssue(1, ['priority:P1'], { title: 'Issue 1', blocking: 1 }),
      boardIssue(2, [], { title: 'Issue 2' }),
    ];
    const result = await value(takeIntake(ports, { pool, room: 1 }));
    expect(result.taken).toStrictEqual([{ number: 1 }]);
    expect(result.deferred).toStrictEqual([]);
  });

  it('[JIT-17] a room with no limit takes the whole pool, and a walk whose time is over stops before the next issue and writes no more (valid, exceptional)', async () => {
    const snapshots = Array.from({ length: 60 }, (_, at) => issueOf(at + 1, ['priority:P2']));
    const all = rig(snapshots);
    const room = Number.MAX_SAFE_INTEGER;
    const taken = await value(takeIntake(all.ports, { pool: poolOf(snapshots), room }));
    expect(taken.taken).toHaveLength(60);
    const timed = rig(snapshots);
    const mayGoOn = (): boolean => writes(timed.tracker).length < 7;
    const cut = await value(takeIntake(timed.ports, { pool: poolOf(snapshots), room, mayGoOn }));
    expect(cut.taken).toHaveLength(7);
    expect(writes(timed.tracker)).toHaveLength(7);
  });
});

describe('P3 intake', () => {
  const edge = (number: number) => ({ number, open: true, labels: [] });
  const parked = ['priority:P3'];
  it('only a currently open dependent admits a parked issue, even with misleading board counts', async () => {
    const snapshots = [
      issueOf(1, parked),
      issueOf(2, parked),
      issueOf(3, parked),
      issueOf(4, parked),
      sampleIssue({ number: 5, state: 'closed' }),
      issueOf(6, ['priority:P2']),
    ];
    const { tracker, ports } = rig(snapshots, {
      blockers: { 3: [edge(99)], 5: [edge(2)], 6: [edge(4)] },
    });
    const pool = [1, 2, 3, 4].map((number) => boardIssue(number, parked, { blocking: 1 }));
    await value(takeIntake(ports, { pool, room: 0 }));
    expect(writes(tracker)).toEqual([4]);
  });

  it('ignores a stale P2 label and fails closed on a dependency read failure', async () => {
    const { tracker, ports } = rig([issueOf(1, parked), issueOf(2, ['priority:P2'])]);
    tracker.failNext('dependents', 'outage');
    const pool = [1, 2].map((number) => boardIssue(number, ['priority:P2']));
    await value(takeIntake(ports, { pool, room: 1 }));
    expect(writes(tracker)).toEqual([2]);
  });

  it('keeps parked work out of the model handoff and attempt budget', async () => {
    const snapshots = [
      issueOf(1, parked, 'The owner builds it.'),
      issueOf(2, parked),
      issueOf(3, parked),
      issueOf(4, ['priority:P2']),
    ];
    const { tracker, ports } = rig(snapshots);
    const result = await value(takeIntake(ports, { pool: poolOf(snapshots), room: 1 }));
    expect(writes(tracker)).toEqual([4]);
    expect(result.deferred).toEqual([]);
    expect(tracker.calls.some((call) => call.method === 'dependents')).toBe(false);
  });
});

it('checks reverse links before deferring a P3 issue to the model', async () => {
  const snapshots = [issueOf(1, ['priority:P3'], 'The owner builds it.')];
  const { ports } = rig(snapshots);
  const result = await value(
    takeIntake(ports, {
      pool: [boardIssue(1, ['priority:P3'], { blocking: 1, body: 'The owner builds it.' })],
      room: 1,
    }),
  );
  expect(result.deferred).toEqual([]);
});
