import { ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sampleOrder, sampleSlot, SAMPLE_MODEL, SAMPLE_SLOT } from '@better-effect/zf-testkit';
import type { HousekeepingReport } from '../../src/housekeeping.ts';
import type { Steps, StopSignal } from '../../src/steps.ts';

export const NO_SIGNAL: StopSignal = Object.freeze({
  kind: 'none',
  by: undefined,
  reason: undefined,
  why: '',
});

export const QUIET_REPORT: HousekeepingReport = Object.freeze({
  full: false,
  diskLow: false,
  runFoldersRemoved: 0,
  worktreesRemoved: 0,
  scratchRemoved: 0,
  branches: undefined,
  freeGb: undefined,
  failed: [],
  ms: 0,
  steps: Object.freeze({}),
});

export function done<A>(value: A): Op<A> {
  return async () => Promise.resolve(ok(value));
}

export function stopOfSignals(input: Parameters<Steps['stopKind']>[0]): StopSignal {
  const { sigint, sigterm } = input.signals;
  if (sigint + sigterm >= 2) {
    return { kind: 'now', by: 'sigint', reason: 'now', why: 'second signal' };
  }
  if (sigint + sigterm === 1) {
    return { kind: 'drain', by: 'sigint', reason: 'drain', why: 'first signal' };
  }
  return input.previous;
}

export function quietSteps(): Steps {
  return {
    ensureSlots: () =>
      done({
        reports: [
          {
            slot: SAMPLE_SLOT,
            harness: sampleSlot().harness,
            model: SAMPLE_MODEL,
            start: 'ready',
            why: undefined,
          },
        ],
        warnings: [],
        pendingChange: new Map(),
        retiring: [],
      }),
    retryStart: () => done({ start: 'ready' }),
    endSession: () => done('skipped'),
    postStartLine: () => done(1),
    postEndLine: () => done({ kind: 'posted', id: 1 }),
    beatStartLine: () => done({ kind: 'skipped', why: 'no-start-comment' }),
    followSweepLog: () => done({ kind: 'same' }),
    sendOrder: () => done({ kind: 'started', beat: true }),
    sendFollowUp: () => done({ kind: 'started', beat: true }),
    answerDialog: () => done({ kind: 'released' }),
    holdAll: () => done(new Set<string>()),
    recoverAll: () => done([]),
    claimForFreeSlots: () =>
      done({ claimed: [], idle: [], resumed: [], boardFailure: undefined, fatal: undefined }),
    startBeat: () => ({
      beatNow: () => done({ kind: 'stopped' }),
      hold: (work) => work,
      ownership: () => 'verified',
      stop: () => undefined,
    }),
    readTeamStop: () => done(undefined),
    stopKind: stopOfSignals,
    capsReached: () => undefined,
    applyStop: () => done(undefined),
    checkBreakers: () => done([]),
    mayLiftHold: () => false,
    drain: () => done('empty'),
    stopNow: () => done({ exit: undefined, live: [] }),
    endAll: () => done({ exit: 0, endPosted: true, lines: ['ended'] }),
    standOnBase: () => done({ mainSha: 'a', dirty: [], newerSelf: false }),
    healMainClone: () => done({ kind: 'clean' }),
    prepareOrder: () =>
      done({
        kind: 'ordered',
        targetBranch: 'issue-12',
        order: sampleOrder(),
        step: 'read',
        note: undefined,
        stageSince: null,
      }),
    answerRequests: () => done({ kind: 'stopped' }),
    watchSlot: () =>
      done({
        kind: 'keep',
        memory: {
          screen: undefined,
          screenChangedAt: 0,
          status: undefined,
          statusSince: 0,
          head: undefined,
          progressAt: 0,
          nudgedAt: undefined,
          providerSaid: undefined,
          providerSince: undefined,
          tickAt: undefined,
          missedTicks: 0,
          transcriptLines: undefined,
        },
        lastActivityAt: 0,
      }),
    readTelemetry: () => done(new Map()),
    finishRun: () => done({ kind: 'no-run' }),
    tickJobs: () => done(undefined),
    selfUpdateDue: () => done(undefined),
    checkNewCode: () => done({ sha: 'b'.repeat(40), problems: [] }),
    probeHold: () => done({ kind: 'passed' }),
    postHoldEscalation: () => done(true),
    housekeeping: () => done(QUIET_REPORT),
    clearIfUsed: () => done('kept' as const),
    warmStart: () => done('skipped' as const),
  };
}
