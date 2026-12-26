import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_GATE_TIMES,
  DEFAULT_TUNING,
  gateTimesOf,
  holdPolicyOf,
  trackerWaitMs,
} from '../src/index.ts';
import { TrackerError } from '../src/errors.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe('director tuning: unit tests generated from this BDD description: Given the tuning keys of the runner with today values as defaults, When a breaker asks for the back-off policy of a hold and a gate asks for its times, Then the runner scope, the vendor scope, the job park and the other slot parks each read their own keys, and a gate with no entry gets the default times', () => {
  it('[ADHO-13] the defaults are the values of today and no key limits the count of workers (valid)', () => {
    expect(Object.keys(DEFAULT_TUNING)).not.toContain('maxWorkers');
    expect(DEFAULT_TUNING.breakers).toStrictEqual({
      environmentFailures: { count: 6, windowMinutes: 30, scaleWithWorkers: false },
      gateFaultsInRow: 2,
      coreDownSeconds: 120,
      holdBaseSeconds: 60,
      holdMaxMinutes: 30,
      vendorBaseMinutes: 15,
      vendorMaxMinutes: 120,
      vendorAgentErrorSlots: 3,
      vendorAgentErrorWindowMinutes: 10,
      slotParkBaseMinutes: 15,
      slotParkMaxHours: 4,
      jobParkBaseMinutes: 60,
      holdEscalateHours: 4,
      probeQuietMinutes: 30,
    });
    expect(DEFAULT_TUNING.retention).toStrictEqual({
      runFolderDays: 14,
      failedRunFolderDays: 30,
      scratchKeepDays: 7,
      eventsRotateMb: 50,
      eventsKeep: 5,
    });
    expect(DEFAULT_TUNING.disk).toStrictEqual({ minFreeGb: 20 });
    expect(DEFAULT_TUNING.git).toStrictEqual({
      callSeconds: 60,
      fetchSeconds: 120,
      listSeconds: 20,
      listTries: 3,
      pushMinutes: 30,
    });
    expect(DEFAULT_TUNING.sessions).toStrictEqual({
      notReadySeconds: 300,
      startSeconds: 120,
      startTries: 2,
      endRounds: 2,
      submitTries: 2,
      submitWaitSeconds: 10,
    });
    expect(DEFAULT_TUNING.tracker).toStrictEqual({ callSeconds: 60 });
    expect(DEFAULT_TUNING.base).toStrictEqual({
      follow: true,
      maxLagHours: 12,
      installOnMove: true,
      selfUpdateStop: 'resume',
      selfUpdateWaitMinutes: 10,
    });
    expect(DEFAULT_TUNING.gates).toStrictEqual({});
  });

  it('[ADHO-14] the runner scope reads the hold keys, the vendor scope the vendor keys, a job park the job key and the cap of a slot park, and another slot park the slot keys (valid)', () => {
    const { breakers } = DEFAULT_TUNING;
    expect(holdPolicyOf(breakers, 'runner', 'tracker-down')).toStrictEqual({
      baseMs: 60_000,
      maxMs: 30 * MINUTE,
    });
    expect(holdPolicyOf(breakers, 'vendor:openai', 'provider-limited')).toStrictEqual({
      baseMs: 15 * MINUTE,
      maxMs: 120 * MINUTE,
    });
    expect(holdPolicyOf(breakers, 'slot:mbp-worker-1', 'job-passes')).toStrictEqual({
      baseMs: 60 * MINUTE,
      maxMs: 4 * HOUR,
    });
    expect(holdPolicyOf(breakers, 'slot:mbp-worker-1', 'start-screen')).toStrictEqual({
      baseMs: 15 * MINUTE,
      maxMs: 4 * HOUR,
    });
    const changed = { ...breakers, holdBaseSeconds: 5, slotParkMaxHours: 1 };
    expect(holdPolicyOf(changed, 'runner', 'credentials')).toStrictEqual({
      baseMs: 5000,
      maxMs: 30 * MINUTE,
    });
    expect(holdPolicyOf(changed, 'slot:a', 'run-defect').maxMs).toBe(HOUR);
  });

  it('[ADHO-15] a gate with an entry gets its times, and a gate with none or an empty name gets 120 and 5 minutes (valid, invalid)', () => {
    expect(DEFAULT_GATE_TIMES).toStrictEqual({ limitMinutes: 120, hangMinutes: 5 });
    const tuning = {
      ...DEFAULT_TUNING,
      gates: { preflight: { limitMinutes: 90, hangMinutes: 15 } },
    };
    expect(gateTimesOf(tuning, 'preflight')).toStrictEqual({ limitMinutes: 90, hangMinutes: 15 });
    expect(gateTimesOf(tuning, 'lint')).toStrictEqual(DEFAULT_GATE_TIMES);
    expect(gateTimesOf(tuning, '')).toStrictEqual(DEFAULT_GATE_TIMES);
    expect(gateTimesOf(tuning, 'toString')).toStrictEqual(DEFAULT_GATE_TIMES);
  });

  it('[ADHO-16] the tracker wait starts at 2000 ms, grows with the attempt, and a ceiling under it cuts it (valid, exceptional)', () => {
    const failure = new TrackerError({
      message: 'x',
      class: 'rate-limited',
      status: 429,
      write: false,
    });
    expect(trackerWaitMs(failure, 1, 300_000)).toBe(2000);
    expect(trackerWaitMs(failure, 2, 300_000)).toBe(10_000);
    expect(trackerWaitMs(failure, 9, 300_000)).toBe(300_000);
    expect(trackerWaitMs(failure, 0, 1000)).toBe(1000);
  });
});
