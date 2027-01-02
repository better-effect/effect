import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Board } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import { restoreMissingStages } from '../src/restore-stage.ts';
import { hasStageHistory } from '../src/stage-history.ts';
import { comment } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const AT = '2026-12-18T08:30:00Z';
const PLAN_READY = 'PLAN READY round=1 planner=octo/mbp/other model=claude-opus-5-5';

interface Metered {
  readonly r: CandidateRig;
  readonly peak: () => number;
  readonly calls: (method: string) => number;
}

function metered(numbers: readonly number[], history: Readonly<Record<number, string>>): Metered {
  const r = candidateRig({
    numbers,
    issues: numbers.map((n) => redIssue(n, [])),
    comments: Object.fromEntries(
      Object.entries(history).map(([n, body]) => [n, [comment(Number(n), AT, body)]]),
    ),
  });
  let inflight = 0;
  let peak = 0;
  const slow = (n: number): Op<readonly TrackerComment[], TrackerError> =>
    op<{ errors: TrackerError }>('slow-comments')(async (ctx) => {
      inflight += 1;
      peak = Math.max(peak, inflight);
      await ctx.sleep(5);
      inflight -= 1;
      return ctx.use(r.tracker.comments(n));
    });
  const ports = { ...r.ports, tracker: { ...r.tracker, comments: slow } };
  return {
    r: { ...r, ports },
    peak: () => peak,
    calls: (method) => r.tracker.calls.filter((call) => call.method === method).length,
  };
}

async function restored(m: Metered): Promise<Board> {
  const read = await m.r.ports.source.board(m.r.clock.now())({});
  if (read.kind !== 'ok') return panic(new Error(`board did not return: ${read.kind}`));
  const done = await restoreMissingStages(m.r.ports, read.value.board)({});
  if (done.kind !== 'ok') return panic(new Error(`restore did not return: ${done.kind}`));
  return done.value;
}

async function valueOf<T>(work: Op<T, unknown>): Promise<T> {
  const done = await work({});
  return done.kind === 'ok' ? done.value : panic(new Error(done.kind));
}

function labelsOf(board: Board, n: number): readonly string[] {
  return board.issues.find((issue) => issue.number === n)?.labels ?? [];
}

describe('restore of missing stages: unit tests generated from this BDD description: Given issues on the board with no stage label, When the restore pass runs in a claim tick, Then an issue with no stage history costs one comments read and no snapshot, the reads of the issues run at the same time up to the budget of five, an issue with a marker history gets its stage label, and a failed read or a label write that meets a rate limit changes nothing', () => {
  it('[ADRQ-01] a plain discussed intake issue costs one comments read and no snapshot read (valid)', async () => {
    const m = metered([7], { 7: 'thanks, I will look at this later' });
    const board = await restored(m);
    expect(labelsOf(board, 7)).toStrictEqual([]);
    expect(m.calls('comments')).toBe(1);
    expect(m.calls('pull')).toBe(0);
    expect(m.calls('dependencies')).toBe(0);
    expect(m.calls('addLabel')).toBe(0);
  });

  it('[ADRQ-02] an issue with a plan ready marker gets the stage label plan-review (valid)', async () => {
    const m = metered([7], { 7: PLAN_READY });
    const board = await restored(m);
    expect(labelsOf(board, 7)).toContain('stage:plan-review');
    expect(m.calls('addLabel')).toBe(1);
  });

  it('[ADRQ-03] six unstaged issues: five are read at once and the sixth waits for the next tick (valid)', async () => {
    const numbers = [1, 2, 3, 4, 5, 6];
    const m = metered(numbers, Object.fromEntries(numbers.map((n) => [n, 'just a note'])));
    await restored(m);
    expect(m.peak()).toBe(5);
    expect(m.calls('comments')).toBe(5);
  });

  it('[ADRQ-04] an issue with no comment is left alone with one read (invalid)', async () => {
    const m = metered([7], {});
    const board = await restored(m);
    expect(labelsOf(board, 7)).toStrictEqual([]);
    expect(m.calls('comments')).toBe(1);
    expect(m.calls('addLabel')).toBe(0);
  });

  it('[ADRQ-05] a failed comments read leaves the issue alone and adds no label (exceptional)', async () => {
    const m = metered([7], { 7: PLAN_READY });
    m.r.tracker.failNext('comments', 'permission-denied');
    const board = await restored(m);
    expect(labelsOf(board, 7)).toStrictEqual([]);
    expect(m.calls('addLabel')).toBe(0);
  });

  it('[ADRQ-05L] a label write that meets a rate limit is not sent again in the same pass, for the stage can move in the wait (exceptional)', async () => {
    const m = metered([7], { 7: PLAN_READY });
    m.r.tracker.failNext('addLabel', 'rate-limited');
    expect(labelsOf(await restored(m), 7)).toStrictEqual([]);
    expect(m.calls('addLabel')).toBe(1);
  });

  it('[ADRQ-06] an issue checked in this period is not read again in the next tick (valid)', async () => {
    const m = metered([7], { 7: 'just a note' });
    await restored(m);
    await restored(m);
    expect(m.calls('comments')).toBe(1);
  });

  it('[ADRQ-07] hasStageHistory is true for a marker, an ANSWER and a SETTLED line, and false for plain text and an empty list (valid, invalid)', () => {
    const of = (body: string): TrackerComment => comment(1, AT, body);
    expect(hasStageHistory([of(PLAN_READY)])).toBe(true);
    expect(hasStageHistory([of('ANSWER (owner): stage=plan-review')])).toBe(true);
    expect(hasStageHistory([of('SETTLED by the quorum')])).toBe(true);
    expect(hasStageHistory([of('hello there'), of('see #9')])).toBe(false);
    expect(hasStageHistory([])).toBe(false);
  });

  it('[ADRQ-21] the claim ref of a job whose name ends in the number of the issue is no claim of the issue, and a claim ref of the issue is one (invalid, valid)', async () => {
    const m = metered([7], { 7: PLAN_READY });
    await valueOf(m.r.tracker.createRef('claim/job-x-7', 'a'.repeat(40)));
    expect(labelsOf(await restored(m), 7)).toContain('stage:plan-review');
    for (const ref of ['claim/plan-7', 'claim/sync-7']) {
      const held = metered([7], { 7: PLAN_READY });
      await valueOf(held.r.tracker.createRef(ref, 'a'.repeat(40)));
      expect(labelsOf(await restored(held), 7)).toStrictEqual([]);
    }
  });

  it('[ADRQ-20] a restore that was never sent is not remembered as checked, for a refused read and a refused label, and an outage is (valid, invalid, exceptional)', async () => {
    for (const [refused, left] of [
      ['paused', 0],
      [undefined, 1],
    ] as const) {
      const error = new TrackerError({
        message: 'limit',
        class: 'permission-denied',
        status: undefined,
        write: true,
        refused,
      });
      const fail: Op<never, TrackerError> = async () => Promise.resolve({ kind: 'failure', error });
      for (const patch of [{ comments: () => fail }, { addLabel: () => fail }]) {
        const m = metered([7], { 7: PLAN_READY });
        const ports = { ...m.r.ports, tracker: { ...m.r.ports.tracker, ...patch } };
        await restored({ ...m, r: { ...m.r, ports } });
        expect(m.r.memory.issueStageChecks.size).toBe(left);
      }
    }
  });
});

it('keeps P3 parked when only a closed dependent remains, and restores a live blocker', async () => {
  const r = candidateRig({
    numbers: [1, 2],
    issues: [
      redIssue(1, ['priority:P3']),
      redIssue(2, ['priority:P3']),
      { ...redIssue(3), state: 'closed' },
      redIssue(4),
    ],
    comments: { 1: [comment(1, AT, PLAN_READY)], 2: [comment(2, AT, PLAN_READY)] },
    blockers: {
      3: [{ number: 1, open: true, labels: [] }],
      4: [{ number: 2, open: true, labels: [] }],
    },
  });
  const read = await valueOf(r.ports.source.board(r.clock.now()));
  const board = {
    ...read.board,
    issues: read.board.issues.map((issue) => ({ ...issue, blocking: 1 })),
  };
  const restoredBoard = await valueOf(restoreMissingStages(r.ports, board));
  expect(labelsOf(restoredBoard, 1)).toEqual(['priority:P3']);
  expect(labelsOf(restoredBoard, 2)).toContain('stage:plan-review');
});
