import { describe, expect, it } from '@rstest/core';
import { DEFAULT_FINISH_POOL, inFinishPool } from '../src/finish-pool-config.ts';
import type { RunRecord, SlotRecord } from '../src/model.ts';
import { isDirectorState, stateProblems } from '../src/state-schema.ts';

const AT = '2026-12-24T22:00:00.000Z';
const RUN: RunRecord = {
  runId: 'l/mac/p-worker-1@20261224T210000Z',
  issue: 7,
  state: 'green',
  pull: null,
  claimRef: 'claim/issue-7',
  claimCommentId: 1,
  leaseUntil: AT,
  step: 's',
  head: 'a',
  worktree: null,
  runDir: '/runs/1',
  entry: null,
  promptSentAt: AT,
  promptAttempts: 1,
  rounds: 0,
  nudges: 0,
  gateRounds: 0,
  pausedRounds: 0,
  dialogAnswers: 0,
  lastActivityAt: null,
  outcome: null,
  effectsDone: 0,
  finish: { released: false, worktreeRemoved: false, tracePosted: false, cleared: false },
  cause: null,
  releaseReason: null,
  phaseAt: AT,
  blockedSince: null,
  screenHash: null,
  lastWorkingAt: null,
  unknownSince: null,
};

function sampleRun(patch: Partial<RunRecord> = {}): RunRecord {
  return { ...RUN, ...patch };
}

function sampleSlot(patch: Pick<SlotRecord, 'phase' | 'run'>): SlotRecord {
  return {
    slot: 'p-worker-1',
    agentId: 'l/mac/p-worker-1',
    role: 'worker',
    harness: 'claude',
    model: 'm',
    vendor: 'v',
    terminal: null,
    session: { state: 'used', clearedAt: null, startedIn: null, lastTryAt: null },
    nextPickAt: null,
    runsDone: 0,
    failedInRow: 0,
    stuckInRow: 0,
    ...patch,
  };
}

function sampleState(patch: { readonly slots: readonly unknown[] }) {
  return {
    version: 4,
    repository: 'o/r',
    mainClone: '/m',
    baseRef: 'main',
    login: 'l',
    machine: 'mac',
    prefix: 'p',
    startId: 's',
    startedAt: AT,
    startSha: 'a',
    coreId: null,
    caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
    counters: { runs: 0, prsOpened: 0, failedAt: [] },
    cooldowns: [],
    hold: null,
    sweepLog: { issue: 0, startCommentId: null, endCommentId: null },
    ...patch,
  };
}

describe('finish pool of the model: unit tests generated from this BDD description: Given the record of a slot, When a reader asks whether its run is in the finishing pool, Then only a run in the phase finishing with a pool time is in it (FPM-01, FPM-02); When the state file is read, Then a run with, without or with an empty pool time decodes and another type is refused (FPM-03, FPM-04); and the code default holds the slot (FPM-05)', () => {
  it('[FPM-01] a finishing run with a pool time is in the pool (valid)', () => {
    const record = sampleSlot({ phase: 'finishing', run: sampleRun({ pooledAt: AT }) });
    expect(inFinishPool(record)).toBe(true);
  });

  it('[FPM-02] a run with no pool time, a run back in its session and a free slot are not in the pool (invalid)', () => {
    const records = [
      sampleSlot({ phase: 'finishing', run: sampleRun() }),
      sampleSlot({ phase: 'finishing', run: sampleRun({ pooledAt: null }) }),
      sampleSlot({ phase: 'running', run: sampleRun({ pooledAt: AT }) }),
      sampleSlot({ phase: 'free', run: null }),
    ];
    expect(records.map(inFinishPool)).toStrictEqual([false, false, false, false]);
  });

  it('[FPM-03] a state file with a pool time, an empty one or none decodes (valid)', () => {
    for (const run of [sampleRun(), sampleRun({ pooledAt: null }), sampleRun({ pooledAt: AT })]) {
      const state = sampleState({ slots: [sampleSlot({ phase: 'finishing', run })] });
      expect(isDirectorState(state)).toBe(true);
    }
  });

  it('[FPM-04] a pool time that is no text is refused (exceptional)', () => {
    const slot = sampleSlot({ phase: 'finishing', run: sampleRun() });
    const broken = sampleState({ slots: [{ ...slot, run: { ...slot.run, pooledAt: 7 } }] });
    expect(stateProblems(broken).join(' ')).toContain('pooledAt');
  });

  it('[FPM-05] the code default holds the slot until the run ends (valid)', () => {
    expect(DEFAULT_FINISH_POOL).toStrictEqual({ holdSlot: true, poolSize: 12 });
  });
});
