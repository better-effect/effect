import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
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
import { limitWait, ownerWait, ownerWaitOfCause } from '../src/finish-owner-wait.ts';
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

const CLOSING: FinishSeed = {
  state: 'plan',
  effects: [],
  result: { outcome: 'completed', releaseReason: 'done' },
  run: { leaseUntil: LAPSED },
};

function handoff(comments: readonly TrackerComment[] = []): FinishSeed {
  return {
    state: 'plan',
    effects: [READY, SWAP],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    run: { leaseUntil: LAPSED },
    comments,
  };
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, { [BODY]: PLAN_READY });
  return bench;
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

function limitRelease(bench: FinishBench, method: 'deleteRef' | 'postComment'): void {
  bench.tracker.before('deleteRef', () => {
    bench.tracker.failNext(method, 'rate-limited');
  });
}

type ReleaseWrite = 'deleteRef' | 'postComment';
type Fault = Pick<TrackerError, 'class' | 'refused'>;

const HOUR = 3_600_000;
const LIVE = '2999-01-01T00:00:00Z';
const REFUSED: Fault = { class: 'rate-limited', refused: 'lane' };

function faultyDeps(
  bench: FinishBench,
  method: ReleaseWrite,
  fault: Fault,
): { readonly deps: FinishBench['deps']; readonly waits: string[]; readonly tries: () => number } {
  const waits: string[] = [];
  let tries = 0;
  const { tracker } = bench.deps;
  const error = new TrackerError({
    message: 'no release',
    status: undefined,
    write: true,
    ...fault,
    ...(fault.class === 'rate-limited' ? { retryAfterMs: HOUR } : {}),
  });
  const failed = (): Op<never, TrackerError> => async () => {
    tries += 1;
    return Promise.resolve({ kind: 'failure', error });
  };
  const deps: FinishBench['deps'] = {
    ...bench.deps,
    wait: (failure) => {
      waits.push(failure.class);
      return 0;
    },
    tracker: {
      ...tracker,
      ...(method === 'deleteRef' ? { deleteRef: failed } : {}),
      postComment: (n, body) =>
        method === 'postComment' && body.startsWith('RELEASED')
          ? failed()
          : tracker.postComment(n, body),
    },
  };
  return { deps, waits, tries: () => tries };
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

describe('finish owner wait: unit tests generated from this BDD description: Given a run whose turn ended, When the read of its claim owner fails because the tracker is rate limited or down, Then the finish waits with the cause that names the class, writes nothing, ends nothing and keeps the result, the session and the worktree; When an effect write or read uses up its tries on a rate limit, Then the finish waits in the same way; When the release meets a rate limit, Then the finish waits with the beat alive and the resume posts one RELEASED; When the tracker answers again and the claim is still the own one, Then the finish goes on and hands off; When another run holds the claim or a released marker ended it, Then the run ends as ownership-lost; When the class is a lost credential or a stop now is under way, Then the run ends failed as before; and the loop logs the wait once and the resume once', () => {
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

  it('[OWF-17] a finish that runs again at the named time and is refused again waits again until the new time, and writes nothing (exceptional)', async () => {
    const bench = await started(handoff());
    const deps = limitedDeps(bench, HOUR);
    const again = { slot: bench.input.slot, from: 'result', stopping: 'none' } as const;
    const first = await run(finishRun(deps, again));
    const later = bench.deps.clock.now() + HOUR;
    const second = await run(
      finishRun({ ...deps, clock: { ...deps.clock, now: () => later } }, again),
    );
    expect(first.kind === 'ok' ? first.value.kind : first.kind).toBe('wait');
    expect(second.kind === 'ok' ? second.value : undefined).toMatchObject({
      kind: 'wait',
      why: RATE_LIMITED,
      until: later + HOUR,
    });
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

  it('[OWF-11] an effect write that uses up the rate-limit budget waits, keeps the run and the worktree, and the resume writes only what is open (exceptional, valid)', async () => {
    for (const [method, before] of [
      ['postComment', ['CLAIM']],
      ['swapLabel', ['CLAIM', 'PLAN', 'RELEASED']],
    ] as const) {
      const bench = await started(handoff());
      const times = bench.deps.budgets['rate-limited'];
      for (let each = 0; each < times; each += 1) bench.tracker.failNext(method, 'rate-limited');
      expect(await runFinish(bench)).toMatchObject({ kind: 'wait', why: 'rate-limited' });
      expect(firstWords(bench)).toStrictEqual(before);
      expect(bench.cell.get().slots[0]?.run?.outcome).toBeNull();
      expect(removed(bench)).toBe(false);
      expect(endedDetail(bench)).toStrictEqual([]);
      const end = await runFinish(bench, { cause: 'resume' });
      expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
      expect(firstWords(bench)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
      expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan-review']);
    }
  });

  it('[OWF-13] a release write that uses up the rate-limit budget waits with the beat alive, and the resume posts one RELEASED (exceptional, valid)', async () => {
    for (const [seed, words, outcome] of [
      [handoff(), ['CLAIM', 'PLAN'], 'handed-off'],
      [CLOSING, ['CLAIM'], 'completed'],
    ] as const) {
      for (const method of ['deleteRef', 'postComment'] as const) {
        const bench = await started(seed);
        bench.tracker.before('deleteRef', () => {
          bench.tracker.failNext('deleteRef', 'outage');
        });
        limitRelease(bench, method);
        expect(await runFinish(bench)).toMatchObject({ kind: 'wait', why: 'rate-limited' });
        expect(firstWords(bench)).toStrictEqual(words);
        expect(bench.beatLog).toContain('hold');
        expect(bench.beatLog).not.toContain('stop');
        expect(bench.cell.get().slots[0]?.run?.finish.released).toBe(false);
        expect(removed(bench)).toBe(false);
        const end = await runFinish(bench, { cause: 'resume' });
        expect(end).toMatchObject({ kind: 'finished', summary: { outcome } });
        expect(firstWords(bench)).toStrictEqual([...words, 'RELEASED', 'TRACE']);
        expect(bench.beatLog).toContain('stop');
      }
    }
  });

  it('[OWF-14] a stop now does not wait for a release that is rate limited, and posts no RELEASED (exceptional)', async () => {
    const bench = await started(CLOSING);
    limitRelease(bench, 'postComment');
    const end = await runFinish(bench, { stopping: 'now' });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(firstWords(bench)).not.toContain('RELEASED');
  });

  it('[OWF-15] a lost answer of the RELEASED line with a read back that fails and then a rate limit waits with the beat on, and the resume ends with one RELEASED, landed or not (exceptional)', async () => {
    for (const applied of [true, false]) {
      const bench = await started(CLOSING);
      bench.tracker.before('deleteRef', () => {
        bench.tracker.failNext('postComment', 'ambiguous-write', { applied });
        bench.tracker.failNext('comments', 'outage');
        bench.tracker.failNext('comments', 'rate-limited');
      });
      expect(await runFinish(bench)).toMatchObject({ kind: 'wait', why: 'rate-limited' });
      expect(bench.beatLog).not.toContain('stop');
      const end = await runFinish(bench, { cause: 'resume' });
      expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'completed' } });
      expect(firstWords(bench)).toStrictEqual(['CLAIM', 'RELEASED', 'TRACE']);
      expect(bench.beatLog).toContain('stop');
    }
  });

  it('[OWF-16] each failure of each release write waits with the beat on, never sleeps on a rate limit, and a stop now ends at once with no RELEASED (exceptional)', async () => {
    for (const method of ['deleteRef', 'postComment'] as const) {
      for (const [fault, why, tries] of [
        [REFUSED, 'rate-limited', 1],
        [{ class: 'rate-limited' }, 'rate-limited', 1],
        [{ class: 'ambiguous-write' }, 'the owner is unknown', 3],
        [{ class: 'permission-denied' }, 'the owner is unknown', 1],
      ] as const) {
        const waiting = await started({ ...CLOSING, run: { leaseUntil: LIVE } });
        const faulty = faultyDeps(waiting, method, fault);
        const request = { slot: waiting.input.slot, from: 'result' } as const;
        const end = await run(finishRun(faulty.deps, { ...request, stopping: 'none' }));
        const value = end.kind === 'ok' && end.value.kind === 'wait' ? end.value : undefined;
        expect(value?.why).toContain(why);
        expect(waiting.beatLog).not.toContain('stop');
        expect([faulty.tries(), faulty.waits]).toStrictEqual([
          tries,
          Array.from({ length: tries - 1 }, () => fault.class),
        ]);
        const stopping = await started({ ...CLOSING, run: { leaseUntil: LIVE } });
        const stopped = faultyDeps(stopping, method, fault);
        const ended = await run(finishRun(stopped.deps, { ...request, stopping: 'now' }));
        expect(ended).toMatchObject({ kind: 'ok', value: { kind: 'finished' } });
        expect(stopped.waits).not.toContain('rate-limited');
        expect(firstWords(stopping)).not.toContain('RELEASED');
      }
    }
  });

  it('[OWF-12] limitWait waits until the time that the tracker named, and not for another cause or a stop now (valid, invalid)', () => {
    const act = actOf('none');
    const until = act.d.clock.now() + 5000;
    expect(limitWait(act, { cause: 'rate-limited', retryAfterMs: 5000 })).toStrictEqual({
      kind: 'out',
      value: { kind: 'wait', why: 'rate-limited', until },
    });
    expect(limitWait(act, { cause: 'rate-limited' })).toStrictEqual({
      kind: 'out',
      value: { kind: 'wait', why: 'rate-limited' },
    });
    expect(limitWait(act, { cause: 'outage' })).toBeUndefined();
    expect(limitWait(actOf('now'), { cause: 'rate-limited' })).toBeUndefined();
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
});
