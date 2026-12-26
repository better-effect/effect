import { fakeClock } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { TrackerComment, DirectorState } from '@better-effect/zf-model';
import { CheckFailed } from '@better-effect/zf-model';
import { parseEndLine, parseStartLine } from '@better-effect/zf-process-rules';
import { stateCell } from '@better-effect/zf-state';
import type { SlotReport, SlotPlan } from '@better-effect/zf-sessions';
import { postEndLine, postStartLine } from '../src/sweep-lines.ts';
import {
  checkSlotNames,
  SWEEP_LOG_FIX,
  SWEEP_LOG_LIMIT_FIX,
  takenNames,
} from '../src/sweep-log.ts';
import type { SweepDeps } from '../src/sweep-log.ts';
import {
  fakeFiles,
  fakeLog,
  fakeTracker,
  SAMPLE_REPOSITORY,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  SAMPLE_SWEEP_LOG,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';

const SELF = { login: 'octo', machine: 'mbp' };
const DAY = 86_400_000;
const MINUTE = 60_000;
const ANN_START = 'octo/mbp@20261217T100000Z';
const ANN_ID = 'ann/box@20261217T100000Z';

interface Rig {
  readonly deps: SweepDeps;
  readonly tracker: ReturnType<typeof fakeTracker>;
  readonly files: ReturnType<typeof fakeFiles>;
  readonly log: ReturnType<typeof fakeLog>;
  readonly cell: ReturnType<typeof stateCell>;
}

function rigOf(state: DirectorState, withLog = true): Rig {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const files = fakeFiles({ state });
  const log = fakeLog();
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: state.login,
      ...(withLog ? { sweepLog: SAMPLE_SWEEP_LOG } : {}),
    },
    clock,
  );
  const cell = stateCell(files.state, state);
  return { deps: { tracker, book: cell, clock, log }, tracker, files, log, cell };
}

function commentOf(author: string, body: string, ago: number, id: number): TrackerComment {
  const at = new Date(SAMPLE_TIME - ago).toISOString();
  return {
    id,
    url: `https://example.test/${String(id)}`,
    author,
    createdAt: at,
    updatedAt: at,
    body,
    trusted: true,
  };
}

function annStart(slot: string, ago: number, id: number): TrackerComment {
  const body = `CONTRIBUTE START 2026-12-17T10:00:00Z start=${ANN_ID} login=ann machine=box prefix=mbp slots=${slot}:claude:claude-sonnet-5-5`;
  return commentOf('ann', body, ago, id);
}

function annEnd(ago: number, id: number): TrackerComment {
  const body = `CONTRIBUTE END 2026-12-17T12:00:00Z start=${ANN_ID} login=ann machine=box reason=drain runs=1 outcomes=none live-claims=none`;
  return commentOf('ann', body, ago, id);
}

function planOf(slot: string): SlotPlan {
  return {
    slot,
    agentId: `octo/mbp/${slot}`,
    role: 'worker',
    harness: 'claude',
    model: 'claude-sonnet-5-5',
    vendor: 'claude',
  };
}

function reportOf(
  slot: string,
  start: SlotReport['start'],
  harness: SlotReport['harness'] = 'claude',
  model = 'claude-sonnet-5-5',
): SlotReport {
  return { slot, harness, model, start, why: undefined };
}

function bodies(rig: Rig): readonly string[] {
  return rig.tracker.commentsOf(SAMPLE_SWEEP_LOG).map((comment) => comment.body);
}

function seeded(rig: Rig, comments: readonly TrackerComment[]): void {
  for (const comment of comments) rig.tracker.addComment(SAMPLE_SWEEP_LOG, comment);
}

function failedCheck(result: Awaited<ReturnType<ReturnType<typeof checkSlotNames>>>): CheckFailed {
  if (result.kind === 'failure' && result.error instanceof CheckFailed) return result.error;
  return new CheckFailed({ message: 'no check failure', check: 'none', fix: 'none' });
}

const PLANS = [planOf('mbp-worker-1'), planOf('mbp-worker-2')];

describe('sweep log: unit tests generated from this BDD description: Given the sweep log of the team and the state file of this machine, When slot names are checked and the start line and the end line are posted, Then a name that another machine holds is refused before any herdr-core call, one start line names the slots, each start line gets exactly one end line, a crash end line closes an earlier start of this machine only, a live start of another machine under the same machine name is refused and never closed, and a refused or lost post never loses a line and never posts an end line twice', () => {
  it('[ADSW-01] a free name passes and the number of the sweep log is written to the state', async () => {
    const rig = rigOf(
      sampleState({ sweepLog: { issue: 0, startCommentId: null, endCommentId: null } }),
    );
    const result = await checkSlotNames(rig.deps, { plans: PLANS, self: SELF })({});
    expect(result).toStrictEqual({ kind: 'ok', value: { log: SAMPLE_SWEEP_LOG } });
    expect(rig.cell.get().sweepLog.issue).toBe(SAMPLE_SWEEP_LOG);
  });

  it('[ADSW-02] a start line of another machine that has its end line does not block', async () => {
    const rig = rigOf(sampleState());
    seeded(rig, [annStart('mbp-worker-1', DAY, 1), annEnd(DAY / 2, 2)]);
    const result = await checkSlotNames(rig.deps, { plans: PLANS, self: SELF })({});
    expect(result.kind).toBe('ok');
  });

  it('[ADSW-03] the start line names each slot and the post is recorded in the state', async () => {
    const hold = { at: '2026-12-18T09:00:00Z', by: 'sigint' } as const;
    const rig = rigOf(sampleState({ hold }));
    const reports = [
      reportOf('mbp-worker-1', 'ready'),
      reportOf('mbp-worker-2', 'reused', 'codex', 'gpt-6-luna'),
      reportOf('mbp-worker-3', 'not-started', 'opencode', 'openrouter/glm-5'),
    ];
    const result = await postStartLine(rig.deps, { reports, previous: undefined, liftHold: true })(
      {},
    );
    expect(result.kind).toBe('ok');
    const [only] = bodies(rig);
    expect(bodies(rig)).toHaveLength(1);
    expect(only).toContain('CONTRIBUTE START');
    const parsed = parseStartLine(only ?? '');
    expect(parsed?.slots).toStrictEqual([
      { slot: 'mbp-worker-1', harness: 'claude', model: 'claude-sonnet-5-5', suffix: '' },
      { slot: 'mbp-worker-2', harness: 'codex', model: 'gpt-6-luna', suffix: '' },
      {
        slot: 'mbp-worker-3',
        harness: 'opencode',
        model: 'openrouter/glm-5',
        suffix: 'not-started',
      },
    ]);
    const state = rig.cell.get();
    expect(state.sweepLog.startCommentId).toBe(rig.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.id);
    expect(state.hold).toBeNull();
  });

  it('[ADSW-04] the end line is posted once, also when asked twice', async () => {
    const rig = rigOf(sampleState({ counters: { runs: 3, prsOpened: 0, failedAt: [] } }));
    await postStartLine(rig.deps, { reports: [], previous: undefined, liftHold: false })({});
    const outcomes = new Map([
      ['completed', 2],
      ['failed', 1],
    ]);
    const first = await postEndLine(rig.deps, {
      reason: 'drain',
      outcomes,
      liveClaims: [],
      usageUnknown: 0,
    })({});
    const second = await postEndLine(rig.deps, {
      reason: 'drain',
      outcomes,
      liveClaims: [],
      usageUnknown: 0,
    })({});
    const ends = bodies(rig).filter((body) => body.startsWith('CONTRIBUTE END'));
    expect(ends).toStrictEqual([
      'CONTRIBUTE END 2026-12-18T10:00:00Z start=octo/mbp@20261218T100000Z login=octo machine=mbp reason=drain runs=3 outcomes=completed:2,failed:1 live-claims=none usage-unknown=0',
    ]);
    expect(first.kind === 'ok' ? first.value.kind : undefined).toBe('posted');
    expect(second).toStrictEqual(first);
    expect(rig.cell.get().sweepLog.endCommentId).not.toBeNull();
  });

  it('[ADSW-05] a name that another machine holds is refused with who and how to fix it', async () => {
    const rig = rigOf(sampleState());
    seeded(rig, [annStart('mbp-worker-1', 2 * DAY, 1)]);
    const result = await checkSlotNames(rig.deps, { plans: PLANS, self: SELF })({});
    const failure = failedCheck(result);
    expect(failure.check).toBe('slot-taken');
    expect(failure.message).toBe(`mbp-worker-1 is taken by ann on box (start ${ANN_ID})`);
    expect(failure.fix).toBe('choose another prefix: pnpm contribute --setup');
  });

  it('[ADSW-06] a start line in the name of another person is ignored', async () => {
    const rig = rigOf(sampleState());
    const forged = annStart('mbp-worker-1', DAY, 1);
    seeded(rig, [{ ...forged, author: 'eve' }]);
    const result = await checkSlotNames(rig.deps, { plans: PLANS, self: SELF })({});
    expect(result.kind).toBe('ok');
  });

  it('[ADSW-07] a start line older than 7 days does not block', () => {
    const old = annStart('mbp-worker-1', 8 * DAY, 1);
    const recent = annStart('mbp-worker-2', 6 * DAY, 2);
    expect(takenNames([old, recent], SELF, SAMPLE_TIME).map((taken) => taken.slot)).toStrictEqual([
      'mbp-worker-2',
    ]);
  });

  it('[ADSW-08] no open sweep log fails with a check named sweep-log', async () => {
    const rig = rigOf(sampleState(), false);
    const result = await checkSlotNames(rig.deps, { plans: PLANS, self: SELF })({});
    expect(result.kind === 'failure' ? result.error.message : undefined).toBe('no open sweep log');
    expect(failedCheck(result).check).toBe('sweep-log');
  });

  it('[ADSW-09] a sweep log that does not load fails, for the number and for the comments', async () => {
    const first = rigOf(sampleState());
    first.tracker.failNext('comments', 'outage');
    const comments = await checkSlotNames(first.deps, { plans: PLANS, self: SELF })({});
    expect(comments.kind === 'failure' ? comments.error.message : undefined).toMatch(
      new RegExp(
        `^the comments of the sweep log #${String(SAMPLE_SWEEP_LOG)} do not load: .+`,
        'u',
      ),
    );
    const second = rigOf(sampleState());
    second.tracker.failNext('sweepLog', 'outage');
    const number = await checkSlotNames(second.deps, { plans: PLANS, self: SELF })({});
    expect(number.kind === 'failure' ? number.error.message : undefined).toMatch(
      /^the sweep log does not load: .+/u,
    );
    expect(failedCheck(number).fix).toBe(SWEEP_LOG_FIX);
  });

  it('[ADSW-61] a comment read that the GitHub budget holds back says to wait and asks no person (exceptional)', async () => {
    const rig = rigOf(sampleState());
    rig.tracker.failNext('comments', 'rate-limited');
    const result = await checkSlotNames(rig.deps, { plans: PLANS, self: SELF })({});
    expect(failedCheck(result)).toMatchObject({ check: 'sweep-log', fix: SWEEP_LOG_LIMIT_FIX });
  });

  it('[ADSW-10] the crash end line of the earlier start comes before the new start line', async () => {
    const previous = sampleState({
      startId: ANN_START,
      counters: { runs: 2, prsOpened: 0, failedAt: [] },
      sweepLog: { issue: SAMPLE_SWEEP_LOG, startCommentId: 777, endCommentId: null },
      slots: [sampleSlot({ slot: SAMPLE_SLOT, run: sampleRun({ issue: 33 }) })],
    });
    const rig = rigOf(sampleState());
    const result = await postStartLine(rig.deps, { reports: [], previous, liftHold: false })({});
    expect(result.kind).toBe('ok');
    const all = bodies(rig);
    expect(all).toHaveLength(2);
    expect(all[0]).toBe(
      `CONTRIBUTE END 2026-12-18T10:00:00Z start=${ANN_START} login=octo machine=mbp reason=crash runs=2 outcomes=none live-claims=33`,
    );
    expect(all[1]?.startsWith('CONTRIBUTE START')).toBe(true);
  });

  it('[ADSW-29] a start that crashed before its START line posted none has no crash END, and a start with a START line and no END gets exactly one (exceptional)', async () => {
    const posted = sampleState({
      startId: ANN_START,
      sweepLog: { issue: SAMPLE_SWEEP_LOG, startCommentId: 777, endCommentId: null },
    });
    const before = sampleState({
      startId: ANN_START,
      sweepLog: { issue: SAMPLE_SWEEP_LOG, startCommentId: null, endCommentId: null },
    });
    const cleared = (): DirectorState =>
      sampleState({
        sweepLog: { issue: SAMPLE_SWEEP_LOG, startCommentId: null, endCommentId: null },
      });
    const crashed = rigOf(cleared());
    await postStartLine(crashed.deps, { reports: [], previous: before, liftHold: false })({});
    expect(bodies(crashed)).toHaveLength(1);
    expect(bodies(crashed)[0]?.startsWith('CONTRIBUTE START')).toBe(true);
    const ended = rigOf(cleared());
    await postStartLine(ended.deps, { reports: [], previous: posted, liftHold: false })({});
    expect(bodies(ended).filter((body) => body.startsWith('CONTRIBUTE END'))).toHaveLength(1);
  });

  it('[ADSW-11] a refused start line fails with the tracker error and writes no comment id', async () => {
    const rig = rigOf(sampleState());
    rig.tracker.failNext('postComment', 'permission-denied');
    const result = await postStartLine(rig.deps, {
      reports: [],
      previous: undefined,
      liftHold: false,
    })({});
    expect(result.kind === 'failure' ? result.error.name : undefined).toBe('TrackerError');
    expect(rig.cell.get().sweepLog.startCommentId).toBeNull();
    expect(bodies(rig)).toHaveLength(0);
  });

  it('[ADSW-12] a lost response is read back and no second line is posted', async () => {
    const rig = rigOf(sampleState());
    rig.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    const result = await postStartLine(rig.deps, {
      reports: [],
      previous: undefined,
      liftHold: false,
    })({});
    expect(result.kind).toBe('ok');
    expect(bodies(rig)).toHaveLength(1);
    expect(rig.cell.get().sweepLog.startCommentId).toBe(
      rig.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.id,
    );
  });

  it('[ADSW-13] a refused end line gives refused, prints the line and writes the event', async () => {
    const rig = rigOf(sampleState());
    await postStartLine(rig.deps, { reports: [], previous: undefined, liftHold: false })({});
    rig.tracker.failNext('postComment', 'outage');
    const result = await postEndLine(rig.deps, {
      reason: 'error',
      outcomes: new Map<string, number>(),
      liveClaims: [5],
      usageUnknown: 0,
    })({});
    const line =
      'CONTRIBUTE END 2026-12-18T10:00:00Z start=octo/mbp@20261218T100000Z login=octo machine=mbp reason=error runs=0 outcomes=none live-claims=5 usage-unknown=0';
    expect(result).toStrictEqual({ kind: 'ok', value: { kind: 'refused', line } });
    expect(rig.log.said).toStrictEqual([line]);
    expect(rig.log.events.map((event) => event.event)).toStrictEqual(['end-line-not-posted']);
    expect(rig.cell.get().sweepLog.endCommentId).toBeNull();
  });

  it('[ADSW-14] no start line means no end line, and the line is printed', async () => {
    const rig = rigOf(sampleState());
    const result = await postEndLine(rig.deps, {
      reason: 'no-slot',
      outcomes: new Map<string, number>(),
      liveClaims: [],
      usageUnknown: 0,
    })({});
    expect(result.kind === 'ok' ? result.value.kind : undefined).toBe('refused');
    expect(bodies(rig)).toHaveLength(0);
    expect(rig.log.said).toHaveLength(1);
  });

  it('[ADSW-15] an open start of this machine that the state file lost gets a crash end with unknown claims', async () => {
    const rig = rigOf(sampleState());
    const lost = `CONTRIBUTE START 2026-12-17T10:00:00Z start=${ANN_START} login=octo machine=mbp prefix=mbp slots=mbp-worker-1:claude:claude-sonnet-5-5`;
    seeded(rig, [commentOf('octo', lost, DAY, 1)]);
    await postStartLine(rig.deps, { reports: [], previous: undefined, liftHold: false })({});
    const ends = bodies(rig).filter((body) => body.startsWith('CONTRIBUTE END'));
    expect(ends).toHaveLength(1);
    const parsed = parseEndLine(ends[0] ?? '');
    expect(parsed?.liveClaims).toBe('unknown');
    expect(parsed?.reason).toBe('crash');
    expect(parsed?.startId).toBe(ANN_START);
  });

  it('[ADSW-16] a start line that was posted before a crash is found and not posted again', async () => {
    const rig = rigOf(sampleState());
    const mine = `CONTRIBUTE START 2026-12-18T10:00:00Z start=octo/mbp@20261218T100000Z login=octo machine=mbp prefix=mbp slots=mbp-worker-1:claude:claude-sonnet-5-5`;
    seeded(rig, [commentOf('octo', mine, 1000, 55)]);
    const result = await postStartLine(rig.deps, {
      reports: [],
      previous: undefined,
      liftHold: false,
    })({});
    expect(result.kind === 'ok' && result.value.id).toBe(55);
    expect(bodies(rig)).toHaveLength(1);
    expect(rig.cell.get().sweepLog.startCommentId).toBe(55);
  });

  it('[ADSW-17] the state file cannot be written before the post: no line goes out', async () => {
    const rig = rigOf(sampleState());
    rig.files.failNextWrite();
    const result = await postStartLine(rig.deps, {
      reports: [],
      previous: undefined,
      liftHold: false,
    })({});
    expect(result.kind === 'failure' ? result.error.name : undefined).toBe('StateError');
    expect(bodies(rig)).toHaveLength(0);
  });

  it('[ADSW-18] an end line that was posted before a crash is found and not posted again', async () => {
    const state = sampleState({
      sweepLog: { issue: SAMPLE_SWEEP_LOG, startCommentId: 5, endCommentId: null },
    });
    const rig = rigOf(state);
    const mine =
      'CONTRIBUTE END 2026-12-18T10:00:00Z start=octo/mbp@20261218T100000Z login=octo machine=mbp reason=drain runs=0 outcomes=none live-claims=none usage-unknown=0';
    seeded(rig, [commentOf('octo', mine, -2000, 66)]);
    const result = await postEndLine(rig.deps, {
      reason: 'drain',
      outcomes: new Map<string, number>(),
      liveClaims: [],
      usageUnknown: 0,
    })({});
    expect(result).toStrictEqual({ kind: 'ok', value: { kind: 'posted', id: 66 } });
    expect(bodies(rig)).toHaveLength(1);
  });

  it('[ADSW-19] a start of this login and machine never blocks its own names', () => {
    const own = commentOf(
      'octo',
      `CONTRIBUTE START 2026-12-17T10:00:00Z start=${ANN_START} login=octo machine=mbp prefix=mbp slots=mbp-worker-1:claude:claude-sonnet-5-5`,
      DAY,
      1,
    );
    expect(takenNames([own], SELF, SAMPLE_TIME)).toStrictEqual([]);
    expect(takenNames([own], { login: 'octo', machine: 'other' }, SAMPLE_TIME)).toHaveLength(1);
  });

  function twinStart(
    slot: string,
    ago: number,
    id: number,
    start = 'octo/mbp@20261218T093000Z',
  ): TrackerComment {
    const body = `CONTRIBUTE START 2026-12-18T09:30:00Z start=${start} login=octo machine=mbp prefix=mbp slots=${slot}:claude:claude-sonnet-5-5`;
    return commentOf('octo', body, ago, id);
  }

  it('[ADSW-20] a live start of another machine under the same login and machine name is refused with the fix', async () => {
    const rig = rigOf(sampleState());
    seeded(rig, [twinStart('mbp-worker-1', 10 * MINUTE, 1)]);
    const result = await checkSlotNames(rig.deps, { plans: PLANS, self: SELF })({});
    const failure = failedCheck(result);
    expect(failure.check).toBe('machine-name');
    expect(failure.message).toBe(
      'another machine uses the machine name mbp: octo/mbp@20261218T093000Z (mbp-worker-1)',
    );
    expect(failure.fix).toBe('pnpm contribute --setup with another machine name');
    expect(rig.cell.get().sweepLog.issue).toBe(SAMPLE_SWEEP_LOG);
  });

  it('[ADSW-21] the earlier start of this very state file, an ended start, an old start and a start with other slots are no clash', async () => {
    const own = sampleState({
      sweepLog: { issue: SAMPLE_SWEEP_LOG, startCommentId: 1, endCommentId: null },
    });
    const first = rigOf(own);
    seeded(first, [twinStart('mbp-worker-1', 10 * MINUTE, 1)]);
    expect((await checkSlotNames(first.deps, { plans: PLANS, self: SELF })({})).kind).toBe('ok');
    const ended = rigOf(sampleState());
    const finish =
      'CONTRIBUTE END 2026-12-18T09:40:00Z start=octo/mbp@20261218T093000Z login=octo machine=mbp reason=drain runs=0 outcomes=none live-claims=none';
    seeded(ended, [
      twinStart('mbp-worker-1', 20 * MINUTE, 1),
      commentOf('octo', finish, 5 * MINUTE, 2),
    ]);
    expect((await checkSlotNames(ended.deps, { plans: PLANS, self: SELF })({})).kind).toBe('ok');
    const old = rigOf(sampleState());
    seeded(old, [twinStart('mbp-worker-1', 31 * MINUTE, 1)]);
    expect((await checkSlotNames(old.deps, { plans: PLANS, self: SELF })({})).kind).toBe('ok');
    const other = rigOf(sampleState());
    seeded(other, [twinStart('other-worker-1', 10 * MINUTE, 1)]);
    expect((await checkSlotNames(other.deps, { plans: PLANS, self: SELF })({})).kind).toBe('ok');
  });

  it('[ADSW-30] the start line of the earlier start of this machine, which the new state no longer names, is no clash when the check is given that earlier start, and another live start still is (valid, invalid)', async () => {
    const rig = rigOf(sampleState());
    seeded(rig, [twinStart('mbp-worker-1', 10 * MINUTE, 41)]);
    const earlier = { startId: 'octo/mbp@20261218T093000Z', startCommentId: 41 };
    const input = { plans: PLANS, self: SELF };
    expect((await checkSlotNames(rig.deps, input, earlier)({})).kind).toBe('ok');
    const byComment = { startId: 'octo/mbp@20261218T080000Z', startCommentId: 41 };
    expect((await checkSlotNames(rig.deps, input, byComment)({})).kind).toBe('ok');
    const other = { startId: 'octo/mbp@20261218T080000Z', startCommentId: 40 };
    expect(failedCheck(await checkSlotNames(rig.deps, input, other)({})).check).toBe(
      'machine-name',
    );
    expect(failedCheck(await checkSlotNames(rig.deps, input)({})).check).toBe('machine-name');
  });

  it('[ADSW-22] a crash end line is posted for an unknown open start of this machine only when it is older than the lease', async () => {
    const young = rigOf(sampleState());
    seeded(young, [twinStart('mbp-worker-1', 10 * MINUTE, 1)]);
    await postStartLine(young.deps, { reports: [], previous: undefined, liftHold: false })({});
    expect(bodies(young).filter((body) => body.startsWith('CONTRIBUTE END'))).toHaveLength(0);
    const old = rigOf(sampleState());
    seeded(old, [twinStart('mbp-worker-1', 31 * MINUTE, 1)]);
    await postStartLine(old.deps, { reports: [], previous: undefined, liftHold: false })({});
    expect(bodies(old).filter((body) => body.startsWith('CONTRIBUTE END'))).toHaveLength(1);
  });

  it('[ADSW-23] a comment read that fails after the start line posts no end line and prints it', async () => {
    const rig = rigOf(sampleState());
    await postStartLine(rig.deps, { reports: [], previous: undefined, liftHold: false })({});
    rig.tracker.failNext('comments', 'outage');
    const result = await postEndLine(rig.deps, {
      reason: 'drain',
      outcomes: new Map<string, number>(),
      liveClaims: [],
      usageUnknown: 0,
    })({});
    expect(result.kind === 'ok' ? result.value.kind : undefined).toBe('refused');
    expect(bodies(rig).filter((body) => body.startsWith('CONTRIBUTE END'))).toHaveLength(0);
    expect(rig.log.said).toHaveLength(1);
    expect(rig.log.events.map((event) => event.event)).toStrictEqual(['end-line-not-posted']);
    expect(rig.cell.get().sweepLog.endCommentId).toBeNull();
    const again = await postEndLine(rig.deps, {
      reason: 'drain',
      outcomes: new Map<string, number>(),
      liveClaims: [],
      usageUnknown: 0,
    })({});
    expect(again.kind === 'ok' ? again.value.kind : undefined).toBe('posted');
    expect(bodies(rig).filter((body) => body.startsWith('CONTRIBUTE END'))).toHaveLength(1);
  });

  it('[ADSW-24] postStartLine returns the id and the fields of the posted line (valid)', async () => {
    const rig = rigOf(sampleState());
    const reports = [
      reportOf('mbp-worker-1', 'ready'),
      reportOf('mbp-worker-2', 'not-started', 'codex', 'gpt-6-luna'),
    ];
    const result = await postStartLine(rig.deps, { reports, previous: undefined, liftHold: false })(
      {},
    );
    const [only] = rig.tracker.commentsOf(SAMPLE_SWEEP_LOG);
    expect(result.kind === 'ok' && result.value).toStrictEqual({
      id: only?.id,
      fields: parseStartLine(only?.body ?? ''),
    });
    expect(
      result.kind === 'ok' && result.value.fields.slots.map((slot) => slot.suffix),
    ).toStrictEqual(['', 'not-started']);
  });

  it('[ADSW-25] a start line that is already on the log, or that an ambiguous write posted, returns its parsed fields (exceptional)', async () => {
    const found = rigOf(sampleState());
    await postStartLine(found.deps, { reports: [], previous: undefined, liftHold: false })({});
    const again = await postStartLine(found.deps, {
      reports: [reportOf('mbp-worker-9', 'ready')],
      previous: undefined,
      liftHold: false,
    })({});
    const [first] = found.tracker.commentsOf(SAMPLE_SWEEP_LOG);
    expect(found.tracker.commentsOf(SAMPLE_SWEEP_LOG)).toHaveLength(1);
    expect(again.kind === 'ok' && again.value).toStrictEqual({
      id: first?.id,
      fields: parseStartLine(first?.body ?? ''),
    });
    const lost = rigOf(sampleState());
    lost.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    const result = await postStartLine(lost.deps, {
      reports: [reportOf('mbp-worker-1', 'ready')],
      previous: undefined,
      liftHold: false,
    })({});
    const [posted] = lost.tracker.commentsOf(SAMPLE_SWEEP_LOG);
    expect(result.kind === 'ok' && result.value).toStrictEqual({
      id: posted?.id,
      fields: parseStartLine(posted?.body ?? ''),
    });
  });
});
