import { ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sampleOrder, sampleSlot, SAMPLE_MODEL, SAMPLE_SLOT } from './fixtures.ts';
import type { Steps, StopSignal } from '../../../agent-director/src/steps.ts';

export const NO_SIGNAL: StopSignal = Object.freeze({
  kind: 'none',
  by: undefined,
  reason: undefined,
  why: '',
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
    clearSession: () => done('skipped'),
    postStartLine: () => done(1),
    postEndLine: () => done({ kind: 'posted', id: 1 }),
    sendOrder: () => done({ kind: 'started', beat: true }),
    sendFollowUp: () => done({ kind: 'started', beat: true }),
    answerDialog: () => done({ kind: 'released' }),
    recoverAll: () => done([]),
    claimForFreeSlots: () =>
      done({ claimed: [], idle: [], boardFailure: undefined, fatal: undefined }),
    startBeat: () => ({
      beatNow: () => done({ kind: 'stopped' }),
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
    prepareOrder: () => done({ kind: 'ordered', order: sampleOrder() }),
    followUpOf: () => done({ kind: 'nudge', runId: 'run', nudge: 1, resultFile: 'result.json' }),
    serveRequests: () => done({ kind: 'inputs', runId: 'run', round: 1, file: 'inputs.md' }),
    readWatchFacts: () =>
      done({
        agent: undefined,
        herdrAnswered: true,
        screenHash: 'h',
        resultRunId: undefined,
        telemetry: 'not-read',
        now: 0,
        lastCommitAt: undefined,
        lastRunFileAt: undefined,
      }),
    observe: (input) => ({ verdict: { kind: 'working', minutes: 1 }, run: input.run }),
    stopStuck: () => done(undefined),
    usageOf: () => done({ tokens: 'unknown', cost: 'unknown' }),
    parseTransitions: () => ({ rows: [], problems: [] }),
    finishRun: () => done({ kind: 'freed', summary: undefined }),
    dueJobs: () => [],
    runJob: () => done(undefined),
  };
}
