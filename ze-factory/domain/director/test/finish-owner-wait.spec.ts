import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { LEASE_MS, TrackerError, isoOf } from '@better-effect/zf-model';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import { claimComment } from '@better-effect/zf-effects/testkit';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  fakeLog,
  sampleOrder,
} from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import {
  ownerWait,
  ownerWaitOfCause,
  readFailureOf,
  readWaitEnd,
  transientWaitEnd,
} from '../src/finish-owner-wait.ts';
import { finishWaitOver, settleFinishWait } from '../src/finish-retry.ts';
import type { ActInput } from '../src/finish-stage.ts';
import type { FinishResult } from '../src/finish-types.ts';
import { newMemory } from '../src/loop-context.ts';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BODY = 'bodies/0.md';
const PLAN_READY = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const LAPSED = '2026-12-18T09:00:00Z';
const OTHER_RUN = 'mbp-other@20261218T104000Z';
const RATE_LIMITED = 'ownership-unknown: rate-limited';
const READY: ResultEffect = { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: BODY };
const SWAP: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan',
  to: 'plan-review',
  row: 'plan-handoff',
};
const NOTE_BODY = 'bodies/note.md';
const NOTE: ResultEffect = { kind: 'comment', on: 'issue', marker: 'none', bodyFile: NOTE_BODY };
const NOTE_BODIES = Object.freeze({ [NOTE_BODY]: 'NOTE the plan follows.' });
const UNREADABLE_OUTAGE = 'snapshot-unreadable: outage';
const READS = new Set([
  'issue',
  'comments',
  'pull',
  'pullComments',
  'openPullOf',
  'queueState',
  'dependencies',
  'claimRefs',
  'search',
  'login',
]);

function handoff(comments: readonly TrackerComment[] = []): FinishSeed {
  return {
    state: 'plan',
    effects: [READY, SWAP],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    run: { leaseUntil: LAPSED },
    comments,
  };
}

async function started(
  seed: FinishSeed,
  bodies: Readonly<Record<string, string>> = {},
): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, { [BODY]: PLAN_READY, ...bodies });
  return bench;
}

function failSnapshotAfterComment(bench: FinishBench, cls: TrackerError['class']): void {
  let armed = true;
  bench.tracker.before('postComment', () => {
    if (!armed) return;
    armed = false;
    for (let each = 0; each < bench.deps.budgets[cls]; each += 1) {
      bench.tracker.failNext('dependencies', cls);
    }
  });
}

function writes(bench: FinishBench): readonly string[] {
  return bench.tracker.calls.map((call) => call.method).filter((name) => !READS.has(name));
}

function firstWords(bench: FinishBench): readonly string[] {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body.split(' ')[0] ?? '');
}

function failOwnerReads(bench: FinishBench, cls: TrackerError['class'], times: number): void {
  for (let each = 0; each < times; each += 1) bench.tracker.failNext('comments', cls);
}

function removed(bench: FinishBench): boolean {
  return bench.git.calls.some((call) => call.method === 'removeWorktree');
}

function endedDetail(bench: FinishBench): readonly unknown[] {
  return bench.log.events
    .filter((event) => event.event === 'run-ended')
    .map((event) => event.detail);
}

function newerClaim(holder: string): TrackerComment {
  return {
    ...claimComment(301, holder, 'plan'),
    createdAt: '2026-12-18T10:40:00Z',
    updatedAt: '2026-12-18T10:40:00Z',
  };
}

function limitedDeps(bench: FinishBench, retryAfterMs: number): FinishBench['deps'] {
  const error = new TrackerError({
    message: 'gh api: paused until the rate limit resets',
    class: 'rate-limited',
    status: undefined,
    write: false,
    retryAfterMs,
  });
  const comments = (): Op<readonly TrackerComment[], TrackerError> => async () =>
    Promise.resolve({ kind: 'failure', error });
  return { ...bench.deps, tracker: { ...bench.deps.tracker, comments } };
}

function actOf(stopping: ActInput['r']['stopping']): ActInput {
  const bench = finishBench(handoff());
  return {
    d: bench.deps,
    r: { slot: bench.input.slot, from: 'result', stopping },
    order: sampleOrder(),
    result: bench.input.result,
  };
}

describe('finish owner wait: unit tests generated from this BDD description: Given a run whose turn ended, When the read of its claim owner fails because the tracker is rate limited or down, Then the finish waits with the cause that names the class, writes nothing, ends nothing and keeps the result, the session and the worktree; When the tracker answers again and the claim is still the own one, Then the finish goes on and hands off; When another run holds the claim or a released marker ended it, Then the run ends as ownership-lost; When the class is a lost credential or a stop now is under way, Then the run ends failed as before; and the loop logs the wait once and the resume once; When the snapshot read of an effect fails with an outage, a rate limit, a lost answer or an unrecognized class, Then the finish waits with the cause snapshot-unreadable and the class, logs the text of the failure, and the resume applies only the open effects; When the class is permanent, a stop now is under way or the bound of an unrecognized class is over, Then the run ends as before', () => {
  it('[OWF-01] a rate-limited owner read past the lease gives wait with the class, no write, the run and its worktree kept (exceptional)', async () => {
    const bench = await started(handoff());
    failOwnerReads(bench, 'rate-limited', 3);
    const end = await runFinish(bench);
    expect(end).toStrictEqual({ kind: 'wait', why: RATE_LIMITED });
    expect(writes(bench)).toStrictEqual([]);
    const held = bench.cell.get().slots[0]?.run;
    expect(held?.outcome).toBeNull();
    expect(held?.worktree).not.toBeNull();
    expect(held?.effectsDone).toBe(0);
    expect(removed(bench)).toBe(false);
    expect(bench.ended).toStrictEqual([]);
    expect(endedDetail(bench)).toStrictEqual([]);
  });

  it('[OWF-02] a resume with the claim still held goes on with the same result and hands off once (valid)', async () => {
    const bench = await started(handoff());
    failOwnerReads(bench, 'outage', 3);
    expect(await runFinish(bench)).toMatchObject({
      kind: 'wait',
      why: 'ownership-unknown: outage',
    });
    const end = await runFinish(bench, { cause: 'resume' });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(firstWords(bench)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan-review']);
  });

  it('[OWF-03] a resume after another run claimed the item ends ownership-lost with no effect and no release (exceptional)', async () => {
    const bench = await started(handoff([newerClaim(OTHER_RUN)]));
    failOwnerReads(bench, 'rate-limited', 3);
    expect(await runFinish(bench)).toMatchObject({ kind: 'wait', why: RATE_LIMITED });
    const end = await runFinish(bench, { cause: 'resume' });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'ownership-lost' } });
    expect(firstWords(bench)).not.toContain('PLAN');
    expect(firstWords(bench)).not.toContain('RELEASED');
    expect(writes(bench)).not.toContain('swapLabel');
    expect(writes(bench)).not.toContain('deleteRef');
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan']);
  });

  it('[OWF-04] a resume after a lease-expired released marker of the own run ends ownership-lost and writes no effect (exceptional)', async () => {
    const released: TrackerComment = {
      ...claimComment(302, SAMPLE_RUN, 'plan'),
      createdAt: '2026-12-18T10:40:00Z',
      updatedAt: '2026-12-18T10:40:00Z',
      body: `RELEASED stage=plan worker=${SAMPLE_AGENT} lease-until=none reason=lease-expired run=${SAMPLE_RUN}`,
    };
    const bench = await started(handoff([released]));
    failOwnerReads(bench, 'outage', 3);
    expect(await runFinish(bench)).toMatchObject({ kind: 'wait' });
    const end = await runFinish(bench, { cause: 'resume' });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'ownership-lost' } });
    expect(firstWords(bench)).not.toContain('PLAN');
    expect(writes(bench)).not.toContain('swapLabel');
  });

  it('[OWF-05] a lost credential past the lease ends failed with ownership-unknown: credentials-lost and keeps the worktree, as before (invalid)', async () => {
    const bench = await started(handoff());
    failOwnerReads(bench, 'credentials-lost', 1);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(endedDetail(bench)).toMatchObject([
      { outcome: 'failed', cause: 'ownership-unknown: credentials-lost' },
    ]);
    expect(firstWords(bench)).not.toContain('RELEASED');
    expect(removed(bench)).toBe(false);
  });

  it('[OWF-06] a stop now while the owner is rate limited ends failed with the class, writes no effect and keeps the worktree (exceptional)', async () => {
    const bench = await started(handoff());
    failOwnerReads(bench, 'rate-limited', 3);
    const end = await runFinish(bench, { stopping: 'now' });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(endedDetail(bench)).toMatchObject([{ cause: RATE_LIMITED }]);
    expect(firstWords(bench)).not.toContain('PLAN');
    expect(firstWords(bench)).not.toContain('RELEASED');
    expect(removed(bench)).toBe(false);
  });

  it('[OWF-07] a rate limit with a reset time gives a wait until that time (valid)', async () => {
    const bench = await started(handoff());
    const deps = limitedDeps(bench, 600_000);
    const now = bench.deps.clock.now();
    const end = await run(
      finishRun(deps, { slot: bench.input.slot, from: 'result', stopping: 'none' }),
    );
    expect(end.kind === 'ok' ? end.value : undefined).toMatchObject({
      kind: 'wait',
      why: RATE_LIMITED,
    });
    const until = end.kind === 'ok' && end.value.kind === 'wait' ? end.value.until : 0;
    expect(until).toBeGreaterThanOrEqual(now + 600_000);
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[OWF-08] an owner read that fails in the effects phase waits, and the resume hands off with each write once (exceptional, valid)', async () => {
    const bench = await started(handoff());
    bench.tracker.before('comments', () => undefined);
    for (let each = 0; each < 3; each += 1) {
      bench.tracker.before('comments', () => {
        bench.tracker.failNext('comments', 'rate-limited');
      });
    }
    expect(await runFinish(bench)).toStrictEqual({ kind: 'wait', why: RATE_LIMITED });
    expect(writes(bench)).toStrictEqual([]);
    const end = await runFinish(bench, { cause: 'resume' });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(firstWords(bench)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
  });

  it('[OWF-09] ownerWait waits for outage and rate-limited unless a stop now is under way, and ownerWaitOfCause reads the class from the cause (valid, invalid)', () => {
    expect(ownerWait(actOf('none'), { cls: 'outage' })).toMatchObject({
      kind: 'out',
      value: { kind: 'wait', why: 'ownership-unknown: outage' },
    });
    expect(ownerWait(actOf('drain'), { cls: 'rate-limited' })).toMatchObject({ kind: 'out' });
    expect(ownerWait(actOf('now'), { cls: 'rate-limited' })).toBeUndefined();
    expect(ownerWait(actOf('none'), { cls: 'credentials-lost' })).toBeUndefined();
    expect(ownerWait(actOf('none'), { cls: 'permission-denied' })).toBeUndefined();
    expect(ownerWait(actOf('none'), { cls: 'unrecognized' })).toBeUndefined();
    expect(ownerWaitOfCause(actOf('none'), RATE_LIMITED)).toMatchObject({ kind: 'out' });
    expect(ownerWaitOfCause(actOf('none'), 'rate-limited')).toBeUndefined();
    expect(ownerWaitOfCause(actOf('none'), 'ownership-unknown: credentials-lost')).toBeUndefined();
  });

  it('[OWF-10] the loop logs one finish-wait with its reset time, one finish-resumed when the finish answers, ignores busy, and logs a later wait again (valid, exceptional)', () => {
    const log = fakeLog();
    const memory = newMemory();
    const slot = 'mbp-worker-1';
    const wait: FinishResult = { kind: 'wait', why: RATE_LIMITED, until: 900_000 };
    settleFinishWait(log, memory, slot, { result: wait, now: 0 });
    settleFinishWait(log, memory, slot, { result: wait, now: 1000 });
    expect(finishWaitOver(memory, slot, 899_999)).toBe(false);
    expect(finishWaitOver(memory, slot, 900_000)).toBe(true);
    settleFinishWait(log, memory, slot, { result: { kind: 'busy' }, now: 2000 });
    expect(memory.finishRetry.has(slot)).toBe(true);
    settleFinishWait(log, memory, slot, { result: { kind: 'no-run' }, now: 3000 });
    settleFinishWait(log, memory, slot, { result: { kind: 'no-run' }, now: 4000 });
    settleFinishWait(log, memory, slot, { result: wait, now: 5000 });
    expect(log.events.map((event) => [event.event, event.detail])).toStrictEqual([
      ['finish-wait', { why: RATE_LIMITED, until: '1970-01-01T00:15:00.000Z' }],
      ['finish-resumed', { next: 'no-run' }],
      ['finish-wait', { why: RATE_LIMITED, until: '1970-01-01T00:15:00.000Z' }],
    ]);
  });

  it('[OWF-11] [regression] an outage in the snapshot read of effect 2 of 3 gives wait with the run kept, and the resume hands off once with no second comment and no new session (exceptional, valid)', async () => {
    const bench = await started({ ...handoff(), effects: [NOTE, READY, SWAP] }, NOTE_BODIES);
    failSnapshotAfterComment(bench, 'outage');
    expect(await runFinish(bench)).toStrictEqual({ kind: 'wait', why: UNREADABLE_OUTAGE });
    expect(firstWords(bench)).toStrictEqual(['CLAIM', 'NOTE']);
    const held = bench.cell.get().slots[0]?.run;
    expect(held?.outcome).toBeNull();
    expect(held?.effectsDone).toBe(1);
    expect(held?.worktree).not.toBeNull();
    expect(bench.ended).toStrictEqual([]);
    expect(endedDetail(bench)).toStrictEqual([]);
    const said = bench.log.events.filter((event) => event.event === 'finish-read-failed');
    expect(said).toHaveLength(1);
    expect(said[0]?.detail).toMatchObject({ index: 1, cause: UNREADABLE_OUTAGE });
    expect(JSON.stringify(said[0]?.detail?.['reason'])).toMatch(/^"outage: \S/u);
    const end = await runFinish(bench, { cause: 'resume' });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(firstWords(bench)).toStrictEqual(['CLAIM', 'NOTE', 'PLAN', 'RELEASED', 'TRACE']);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan-review']);
    expect(endedDetail(bench)).toHaveLength(1);
  });

  it('[OWF-12] an unrecognized snapshot read failure waits inside the bound and ends failed with the class and the text after it (exceptional, invalid)', async () => {
    const fresh = await started({ ...handoff(), effects: [NOTE, READY, SWAP] }, NOTE_BODIES);
    await run(
      patchSlot(fresh.cell, fresh.input.slot, (slot) =>
        slot.run === null
          ? slot
          : { ...slot, run: { ...slot.run, lastActivityAt: isoOf(fresh.deps.clock.now()) } },
      ),
    );
    failSnapshotAfterComment(fresh, 'unrecognized');
    expect(await runFinish(fresh)).toStrictEqual({
      kind: 'wait',
      why: 'snapshot-unreadable: unrecognized',
    });
    expect(endedDetail(fresh)).toStrictEqual([]);
    const old = await started(
      {
        ...handoff(),
        effects: [NOTE, READY, SWAP],
        run: { leaseUntil: LAPSED, lastActivityAt: '2020-01-01T00:00:00Z' },
      },
      NOTE_BODIES,
    );
    failSnapshotAfterComment(old, 'unrecognized');
    const end = await runFinish(old);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(endedDetail(old)).toMatchObject([{ outcome: 'failed', cause: 'snapshot-unreadable' }]);
    expect(JSON.stringify(endedDetail(old))).toContain('unrecognized: ');
  });

  it('[OWF-13] a snapshot read that the tracker denies ends the run at once, and a stop now ends an outage wait (invalid, exceptional)', async () => {
    const denied = await started({ ...handoff(), effects: [NOTE, READY, SWAP] }, NOTE_BODIES);
    denied.tracker.before('postComment', () => {
      denied.tracker.failNext('dependencies', 'permission-denied');
    });
    expect(await runFinish(denied)).toMatchObject({ kind: 'finished' });
    expect(endedDetail(denied)).toMatchObject([{ cause: 'snapshot-unreadable' }]);
    const stopped = await started({ ...handoff(), effects: [NOTE, READY, SWAP] }, NOTE_BODIES);
    failSnapshotAfterComment(stopped, 'outage');
    expect(await runFinish(stopped, { stopping: 'now' })).toMatchObject({ kind: 'finished' });
    expect(endedDetail(stopped)).toMatchObject([{ cause: 'snapshot-unreadable' }]);
  });

  it('[OWF-14] readFailureOf reads the class only from an unreadable snapshot end, and readWaitEnd is one lease after the last activity (valid, invalid)', () => {
    const end = { index: 1, retry: undefined, stop: undefined };
    expect(
      readFailureOf({ ...end, kind: 'kept', cause: 'snapshot-unreadable', detail: 'outage: x' }),
    ).toBe('outage');
    expect(
      readFailureOf({ ...end, kind: 'failed', cause: 'snapshot-unreadable', detail: 'stale' }),
    ).toBe('stale');
    expect(
      readFailureOf({ ...end, kind: 'kept', cause: 'rate-limited', detail: 'outage: x' }),
    ).toBeUndefined();
    expect(readFailureOf({ ...end, kind: 'failed', cause: 'snapshot-unreadable' })).toBeUndefined();
    expect(readFailureOf({ kind: 'refused', index: 0, why: 'no' })).toBeUndefined();
    const waited = finishBench(handoff()).input.run;
    expect(readWaitEnd({ ...waited, lastActivityAt: '2026-12-18T10:00:00Z' })).toBe(
      Date.parse('2026-12-18T10:00:00Z') + LEASE_MS,
    );
    expect(readWaitEnd({ ...waited, lastActivityAt: null, phaseAt: 'no date' })).toBe(0);
  });

  it('[OWF-15] [regression] an outage in the snapshot read of one item waits for three leases after the last activity and then ends the run paused with the result kept, so the slot frees (exceptional, invalid)', async () => {
    const seedAt = (lastActivityAt: string): FinishSeed => ({
      ...handoff(),
      effects: [NOTE, READY, SWAP],
      run: { leaseUntil: LAPSED, lastActivityAt },
    });
    const clock = finishBench(handoff()).deps.clock.now();
    const inside = await started(seedAt(isoOf(clock - 3 * LEASE_MS + 60_000)), NOTE_BODIES);
    failSnapshotAfterComment(inside, 'outage');
    expect(await runFinish(inside)).toStrictEqual({ kind: 'wait', why: UNREADABLE_OUTAGE });
    expect(endedDetail(inside)).toStrictEqual([]);
    const over = await started(seedAt(isoOf(clock - 3 * LEASE_MS)), NOTE_BODIES);
    failSnapshotAfterComment(over, 'outage');
    const end = await runFinish(over);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'paused' } });
    expect(endedDetail(over)).toMatchObject([{ outcome: 'paused', cause: 'snapshot-unreadable' }]);
    expect(over.cell.get().slots[0]?.run).toBeNull();
    const waited = finishBench(handoff()).input.run;
    expect(transientWaitEnd({ ...waited, lastActivityAt: '2026-12-18T10:00:00Z' })).toBe(
      Date.parse('2026-12-18T10:00:00Z') + 3 * LEASE_MS,
    );
  });
});
