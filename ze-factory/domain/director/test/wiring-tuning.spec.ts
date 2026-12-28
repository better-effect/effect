import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { DEFAULT_DECIDE, DEFAULT_TUNING, TrackerError, serialLock } from '@better-effect/zf-model';
import {
  SAMPLE_ISSUE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleLimits,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import {
  candidatePortsOf,
  claimPortsOf,
  prepareContextOf,
  sessionDepsOf,
  stopPortsOf,
} from '../src/wiring-deps.ts';
import { finishDepsOf } from '../src/wiring-finish.ts';
import { reportMissingKeys, tuningOf } from '../src/wiring-tuning.ts';
import { testDeps, testHeavy } from './support/context.ts';
import type { TestOverrides } from './support/context.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function contextOf(over: TestOverrides = {}, knowledge = sampleKnowledge()): WiringContext {
  const base = testDeps(over);
  return {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge,
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
}

function loggedOf(missing: readonly string[]): {
  readonly c: WiringContext;
  readonly base: ReturnType<typeof testDeps>;
} {
  const base = testDeps();
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge({ missing }),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  return { c, base };
}

const FAILURE = new TrackerError({
  class: 'outage',
  message: 'down',
  status: undefined,
  write: false,
});

describe('wiring tuning: unit tests generated from this BDD description: Given the config and the knowledge of a start, When the wiring builds the times and the park policies, Then the defaults map to the numbers that the code used before, and a changed key reaches the deps that read it, and the order reads the lease of the run of its slot', () => {
  it('[ADWF-01] the default config and limits give the session times, the park policies, the gate times, the tracker wait, the measure time and the failed passes of today (valid)', () => {
    const tuning = tuningOf(contextOf());
    expect(tuning.sessions).toStrictEqual({
      notReadySeconds: 300,
      startSeconds: 120,
      startTries: 2,
      endRounds: 2,
      submitTries: 2,
      submitWaitSeconds: 10,
    });
    expect(tuning.slotPark).toStrictEqual({ baseMs: 15 * MINUTE, maxMs: 4 * HOUR });
    expect(tuning.jobPark).toStrictEqual({ baseMs: 60 * MINUTE, maxMs: 4 * HOUR });
    expect(tuning.gate('preflight')).toStrictEqual({ limitMinutes: 120, hangMinutes: 5 });
    expect(tuning.waitOf(FAILURE, 1)).toBe(2000);
    expect(tuning.waitOf(FAILURE, 4)).toBe(250_000);
    expect(tuning.measureMs).toBe(600_000);
    expect(tuning.failedPasses).toBe(3);
  });

  it('[ADWF-02] a changed config reaches the session deps, the prepare context, the stop ports and the gate times (valid)', () => {
    const config = sampleConfig({
      sessions: {
        notReadySeconds: 10,
        startSeconds: 20,
        startTries: 5,
        endRounds: 4,
        submitTries: 7,
        submitWaitSeconds: 45,
      },
      measureMinutes: 3,
      gates: { preflight: { limitMinutes: 90, hangMinutes: 15 } },
      breakers: { ...DEFAULT_TUNING.breakers, slotParkBaseMinutes: 1, jobParkBaseMinutes: 2 },
    });
    const limits = sampleLimits({
      failedPasses: 7,
      failedRuns: { slotInRow: 9, runnerCount: 6, runnerWindowMs: 1_800_000 },
    });
    const c = contextOf({ plan: { config } }, sampleKnowledge({ limits }));
    const tuning = tuningOf(c);
    expect(sessionDepsOf(c, new Set()).times).toStrictEqual(config.sessions);
    expect(sessionDepsOf(c, new Set()).parkPolicy).toStrictEqual({
      baseMs: MINUTE,
      maxMs: 4 * HOUR,
    });
    expect(tuning.jobPark.baseMs).toBe(2 * MINUTE);
    expect(tuning.gate('preflight')).toStrictEqual({ limitMinutes: 90, hangMinutes: 15 });
    expect(tuning.gate('other')).toStrictEqual({ limitMinutes: 120, hangMinutes: 5 });
    expect(tuning.failedPasses).toBe(7);
    const prepared = prepareContextOf(c, {
      claimed: sampleClaimed({ slot: SAMPLE_SLOT, issue: SAMPLE_ISSUE }),
      base: { mainSha: 'abc', dirty: [], newerSelf: false },
      signal: { aborted: false },
    });
    expect(prepared.measureMs).toBe(3 * MINUTE);
    const session = sessionDepsOf(c, new Set());
    const finish = finishDepsOf(c, { commonDir: '/clone/.git', session });
    const stop = stopPortsOf(c, { session, finish });
    expect(stop.slotInRow).toBe(9);
    expect(stop.breakers).toBe(config.breakers);
    expect(finish.breakers).toBe(config.breakers);
    expect(finish.windows).toStrictEqual({
      runnerWindowMs: 1_800_000,
      environmentByCause: false,
      environmentWindowMs: 30 * MINUTE,
    });
    expect(finish.times('preflight')).toStrictEqual({ limitMinutes: 90, hangMinutes: 15 });
    expect(finish.wait(FAILURE, 2)).toBe(10_000);
  });

  it('[ADWF-03] the claim ports wait 50000 ms for the third attempt through waitOf, and the start finding of the candidate ports keeps and clears its time (exceptional)', () => {
    const c = contextOf();
    expect(claimPortsOf(c).waitOf(FAILURE, 3)).toBe(50_000);
    const { startFinding } = candidatePortsOf(c);
    expect(startFinding.at()).toBeUndefined();
    startFinding.set(1234);
    expect(startFinding.at()).toBe(1234);
    expect(c.memory.startCheckFailedAt).toBe(1234);
    startFinding.set(undefined);
    expect(startFinding.at()).toBeUndefined();
  });

  it('[ADWF-04] the rounds and the prepare times of the limits reach the tuning, the order contexts and the finish deps (valid)', () => {
    const limits = sampleLimits({
      inputRounds: 7,
      gateRounds: 4,
      prepareStepMs: { install: 60_000 },
      prepareAttempts: 4,
    });
    const c = contextOf({}, sampleKnowledge({ limits }));
    expect(tuningOf(c).rounds).toStrictEqual({ inputRounds: 7, gateRounds: 4 });
    expect(tuningOf(c).prepare).toStrictEqual({ stepMs: { install: 60_000 }, attempts: 4 });
    const prepared = prepareContextOf(c, {
      claimed: sampleClaimed({ slot: SAMPLE_SLOT, issue: SAMPLE_ISSUE }),
      base: { mainSha: 'abc', dirty: [], newerSelf: false },
      signal: { aborted: false },
    });
    expect(prepared.limits).toStrictEqual({ inputRounds: 7, gateRounds: 4 });
    expect(prepared.prepare).toStrictEqual({ stepMs: { install: 60_000 }, attempts: 4 });
    const session = sessionDepsOf(c, new Set());
    expect(finishDepsOf(c, { commonDir: '/clone/.git', session }).rounds).toStrictEqual({
      inputRounds: 7,
      gateRounds: 4,
    });
  });

  it('[ADWF-05] one limit-missing event for each key that limits.md lacks, and none when no key is missing (valid)', () => {
    const lacking = loggedOf(['failed-runs', 'prepare-step']);
    reportMissingKeys(lacking.c);
    expect(lacking.base.log.events).toStrictEqual([
      { event: 'limit-missing', detail: { key: 'failed-runs' } },
      { event: 'limit-missing', detail: { key: 'prepare-step' } },
    ]);
    const complete = loggedOf([]);
    reportMissingKeys(complete.c);
    expect(complete.base.log.events).toStrictEqual([]);
  });

  it('[ADWF-06] the order reads the lease that the run of its slot holds now, and none for a slot with no run (valid, invalid)', () => {
    const claimed = sampleClaimed({ slot: SAMPLE_SLOT, issue: SAMPLE_ISSUE });
    const base = { mainSha: 'abc', dirty: [], newerSelf: false };
    const leases: (string | undefined)[] = [];
    for (const kept of [sampleRun({ leaseUntil: '2026-07-23T10:30:00Z' }), null]) {
      const state = sampleState({ slots: [sampleSlot({ run: kept })] });
      const prepared = prepareContextOf(contextOf({ state }), {
        claimed,
        base,
        signal: { aborted: false },
      });
      leases.push(prepared.leaseUntil?.());
    }
    expect(leases).toStrictEqual(['2026-07-23T10:30:00Z', undefined]);
  });

  it('[QNR-07] two runners that number a question at the same moment take two numbers (valid)', async () => {
    const config = sampleConfig({ decide: { ...DEFAULT_DECIDE, numberQuestions: true } });
    const over = { plan: { config }, git: { remote: { main: 'a'.repeat(40) } } };
    const first = contextOf(over);
    const second: WiringContext = { ...contextOf(over), tracker: first.tracker };
    const taken = await Promise.all(
      [first, second].map(async (c) => {
        const session = sessionDepsOf(c, new Set());
        const { questionNumbers } = finishDepsOf(c, { commonDir: '/clone/.git', session });
        return questionNumbers === undefined ? undefined : run(questionNumbers.take());
      }),
    );
    expect(taken.map((end) => (end?.kind === 'ok' ? end.value : undefined))).toStrictEqual([1, 2]);
  });
});
