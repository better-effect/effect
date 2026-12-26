import { describe, expect, it } from '@rstest/core';
import {
  CAP_DRAIN_CAUSE,
  DIRECTOR_SIDE_CAUSES,
  ITEM_FAILURE_WINDOW_MS,
  STOP_CAUSE,
  failureExpired,
  FAILURE_CLASSES,
  countsOf,
  clampCooldowns,
  directorExpired,
  directorFailuresAfter,
  isDirectorSideCause,
  isGateFaultCause,
  isDirectorState,
  isRunnerFaultCause,
  isRunnerFaultMessage,
  isTransientCause,
  TRANSIENT_CAUSES,
  TRANSIENT_PREFIXES,
  skipWhyOf,
} from '../src/index.ts';
import type { Cooldown } from '../src/index.ts';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const WINDOW = Object.freeze({ now: NOW, ms: ITEM_FAILURE_WINDOW_MS });
const HOUR = 3_600_000;
const FRESH = new Date(NOW - HOUR).toISOString();
const FRESH_PICKABLE = new Date(NOW - HOUR + ITEM_FAILURE_WINDOW_MS).toISOString();

function cooldown(patch: Partial<Cooldown> = {}): Cooldown {
  return {
    issue: 7,
    until: '2026-12-21T10:00:00.000Z',
    why: 'result-invalid',
    failures: 0,
    ...patch,
  };
}

describe('director-fault: unit tests generated from this BDD description: Given the cause of a failed run and the cooldown record of an item, When the runner classifies the cause and counts the failures, Then the model failures and the failures of the agent-director or the machine count apart, either count at 2 skips the item, and the skip line names who failed', () => {
  it('[ADDF-01] every cause that the director or the machine makes is director-side (valid)', () => {
    const causes = [
      'prepare-failed: pnpm nx run website:sync',
      'session-not-ready',
      'start-exited',
      'start-needs-person',
      'blocked-dialog',
      'snapshot-unreadable',
      'release-unknown',
      'self-check-failed',
      'outage',
      'rate-limited',
      'ambiguous-write',
      'credentials-lost',
      'permission-denied',
      'stale',
      'unrecognized',
      'not-eligible',
      'session-lost',
      'died',
      'base-unavailable: no ref',
      'ownership-unknown: outage',
      'defect: boom',
      'order-invalid',
      'run-folder-unwritable',
      'worktree-add-failed',
    ];
    expect(causes.filter((cause) => !isDirectorSideCause(cause))).toStrictEqual([]);
  });

  it('[ADDF-02] every cause that the model can make or reach is model-side (invalid)', () => {
    const causes = [
      'effect-refused',
      'effect-refused-after-release',
      'invalid-transition',
      'blocked-dialog-running',
      'release-not-clean',
      'session-pushed',
      'no-result',
      'result-invalid',
      'result-missing',
      'paused-too-often',
      'stopped-by-a-person',
      'gate-failed: red-scope',
      'gate-failed: foreign-commits: abc',
      'hung-model',
      'silent-run',
      'The worktree has no in-scope repair.',
    ];
    expect(causes.filter(isDirectorSideCause)).toStrictEqual([]);
  });

  it('[ADDF-03] a gate failure that the gate tool made is director-side, whatever the git word after gate-failed (valid)', () => {
    const causes = [
      'gate-failed: git: no head',
      'gate-failed: git status: fatal',
      'gate-failed: git fetch: timeout',
      'gate-failed: gate-token: expired',
      'gate-failed: gate-output: preflight printed no group line',
    ];
    expect(causes.filter((cause) => !isDirectorSideCause(cause))).toStrictEqual([]);
  });

  it('[ADDF-04] no cause is no director-side cause, and each failure class but invalid-transition is listed (exceptional)', () => {
    expect(isDirectorSideCause(undefined)).toBe(false);
    expect(isDirectorSideCause('')).toBe(false);
    expect(FAILURE_CLASSES.filter((cls) => !DIRECTOR_SIDE_CAUSES.includes(cls))).toStrictEqual([
      'invalid-transition',
    ]);
  });

  it('[ADDF-05] the counts are the stored model count and the stored director count, with no fingerprint and no forgiveness (valid)', () => {
    expect(countsOf(cooldown({ failures: 2 }), WINDOW)).toStrictEqual({
      model: 2,
      director: 0,
      directorCause: undefined,
    });
    const old = cooldown({
      why: 'prepare-failed: pnpm nx run website:sync',
      failures: 2,
      director: { count: 1, cause: 'start-exited', at: FRESH },
    });
    expect(countsOf(old, WINDOW)).toStrictEqual({
      model: 2,
      director: 1,
      directorCause: 'start-exited',
    });
  });

  it('[ADDF-06] each director failure adds one and keeps the last cause, the time and the stage (valid)', () => {
    const moment = { now: NOW, ms: ITEM_FAILURE_WINDOW_MS, stage: 'red' };
    const first = directorFailuresAfter(undefined, 'start-exited', moment);
    expect(first).toStrictEqual({
      count: 1,
      cause: 'start-exited',
      at: new Date(NOW).toISOString(),
      stage: 'red',
    });
    expect(
      directorFailuresAfter(first, 'session-not-ready', { ...moment, now: NOW + HOUR }),
    ).toStrictEqual({
      count: 2,
      cause: 'session-not-ready',
      at: new Date(NOW + HOUR).toISOString(),
      stage: 'red',
    });
  });

  it('[ADDF-07] the skip line says failed N times for the model, and a director count of 2 skips nothing (valid)', () => {
    expect(skipWhyOf(cooldown({ failures: 2, failedAt: FRESH }), WINDOW)).toBe(
      `failed 2 runs in 24 hours, pickable again at ${FRESH_PICKABLE}`,
    );
    const director = cooldown({
      why: 'start-exited',
      director: { count: 2, cause: 'start-exited', at: FRESH },
    });
    expect(skipWhyOf(director, WINDOW)).toBeUndefined();
  });

  it('[ADDF-08] the model count at 2 skips and is named, whatever the director count is (exceptional)', () => {
    const both = cooldown({
      failures: 2,
      failedAt: FRESH,
      director: { count: 2, cause: 'start-exited', at: FRESH },
    });
    expect(skipWhyOf(both, WINDOW)).toBe(
      `failed 2 runs in 24 hours, pickable again at ${FRESH_PICKABLE}`,
    );
  });

  it('[ADDF-09] one model failure and any director count give no skip, and the third model failure skips (invalid)', () => {
    expect(skipWhyOf(cooldown({ failures: 1 }), WINDOW)).toBeUndefined();
    const mixed = cooldown({
      failures: 1,
      director: { count: 1, cause: 'start-exited', at: FRESH },
    });
    expect(skipWhyOf(mixed, WINDOW)).toBeUndefined();
    const three = cooldown({
      failures: 3,
      failedAt: FRESH,
      director: { count: 0, cause: 'start-exited', at: FRESH },
    });
    expect(skipWhyOf(three, WINDOW)).toBe(
      `failed 3 runs in 24 hours, pickable again at ${FRESH_PICKABLE}`,
    );
    const total = cooldown({ failures: 1, director: { count: 2, cause: 'x', at: FRESH } });
    expect(skipWhyOf(total, WINDOW)).toBeUndefined();
  });

  it('[ADDF-10] the state schema accepts a cooldown with and with no director record, and refuses a bad one and an older version (invalid)', () => {
    const base = {
      version: 4,
      repository: 'o/r',
      mainClone: '/m',
      baseRef: 'main',
      login: 'l',
      machine: 'mac',
      prefix: 'p',
      startId: 's',
      startedAt: '2026-12-21T10:00:00Z',
      startSha: 'a',
      coreId: null,
      caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
      counters: { runs: 0, prsOpened: 0, failedAt: [] },
      hold: null,
      sweepLog: { issue: 0, startCommentId: null, endCommentId: null },
      slots: [],
    };
    const plain = { ...base, cooldowns: [cooldown()] };
    const stored = {
      ...base,
      cooldowns: [cooldown({ director: { count: 1, cause: 'x', at: FRESH } })],
    };
    const bad = { ...base, cooldowns: [{ ...cooldown(), director: { count: 'one' } }] };
    const older = { ...plain, version: 2 };
    expect([plain, stored, bad, older].map((state) => isDirectorState(state))).toStrictEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it('[ADDF-11] a model count of 2 inside the window skips the item and names the count, the window and the time it becomes pickable (valid)', () => {
    const failedAt = new Date(NOW - 2 * HOUR).toISOString();
    const pickable = new Date(NOW - 2 * HOUR + ITEM_FAILURE_WINDOW_MS).toISOString();
    expect(skipWhyOf(cooldown({ failures: 2, failedAt }), WINDOW)).toBe(
      `failed 2 runs in 24 hours, pickable again at ${pickable}`,
    );
    expect(skipWhyOf(cooldown({ failures: 3, failedAt }), WINDOW)).toBe(
      `failed 3 runs in 24 hours, pickable again at ${pickable}`,
    );
  });

  it('[ADDF-12] a newest failure that is as old as the window or older ends the skip, and a window in minutes is named in minutes (valid)', () => {
    const edge = new Date(NOW - ITEM_FAILURE_WINDOW_MS).toISOString();
    const old = new Date(NOW - 30 * HOUR).toISOString();
    expect(skipWhyOf(cooldown({ failures: 2, failedAt: edge }), WINDOW)).toBeUndefined();
    expect(skipWhyOf(cooldown({ failures: 5, failedAt: old }), WINDOW)).toBeUndefined();
    const short = { now: NOW, ms: 90 * 60_000 };
    const fresh = new Date(NOW - 60_000).toISOString();
    expect(skipWhyOf(cooldown({ failures: 2, failedAt: fresh }), short)).toBe(
      `failed 2 runs in 90 minutes, pickable again at ${new Date(NOW - 60_000 + 90 * 60_000).toISOString()}`,
    );
  });

  it('[ADDF-13] an old model failure with a director count at 2 skips nothing, and a failedAt that is no date counts as old (exceptional)', () => {
    const old = new Date(NOW - 30 * HOUR).toISOString();
    const both = cooldown({
      failures: 2,
      failedAt: old,
      director: { count: 2, cause: 'start-exited', at: FRESH },
    });
    expect(skipWhyOf(both, WINDOW)).toBeUndefined();
    const total = cooldown({
      failures: 1,
      failedAt: old,
      director: { count: 1, cause: 'start-exited', at: FRESH },
    });
    expect(skipWhyOf(total, WINDOW)).toBeUndefined();
    expect(skipWhyOf(cooldown({ failures: 4, failedAt: 'yesterday' }), WINDOW)).toBeUndefined();
  });

  it('[ADDF-15] a failedAt later than now counts as now, so the lock never grows past the window, and a count with no failedAt is expired (exceptional)', () => {
    const future = new Date(NOW + 10 * 24 * HOUR).toISOString();
    expect(skipWhyOf(cooldown({ failures: 2, failedAt: future }), WINDOW)).toBe(
      `failed 2 runs in 24 hours, pickable again at ${new Date(NOW + ITEM_FAILURE_WINDOW_MS).toISOString()}`,
    );
    const edge = { now: NOW + ITEM_FAILURE_WINDOW_MS, ms: ITEM_FAILURE_WINDOW_MS };
    const written = new Date(NOW).toISOString();
    expect(skipWhyOf(cooldown({ failures: 2, failedAt: written }), edge)).toBeUndefined();
    expect(skipWhyOf(cooldown({ failures: 3 }), WINDOW)).toBeUndefined();
    expect(failureExpired(cooldown({ failures: 3 }), WINDOW)).toBe(true);
    expect(failureExpired(cooldown({ failures: 3, failedAt: FRESH }), WINDOW)).toBe(false);
  });

  it('[ADDF-16] the cause of a run that the cap bound cut is its own cause, no cause of a person and no cause of the agent-director (invalid)', () => {
    expect(CAP_DRAIN_CAUSE).toBe('cap-drain-timeout');
    expect(CAP_DRAIN_CAUSE).not.toBe(STOP_CAUSE);
    expect(isDirectorSideCause(CAP_DRAIN_CAUSE)).toBe(false);
  });

  it('[ADDF-17] the state schema accepts a cooldown with a stage and refuses a stage that is not a string (invalid)', () => {
    const base = {
      version: 4,
      repository: 'o/r',
      mainClone: '/m',
      baseRef: 'main',
      login: 'l',
      machine: 'mac',
      prefix: 'p',
      startId: 's',
      startedAt: '2026-12-21T10:00:00Z',
      startSha: 'a',
      coreId: null,
      caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
      counters: { runs: 0, prsOpened: 0, failedAt: [] },
      hold: null,
      sweepLog: { issue: 0, startCommentId: null, endCommentId: null },
      slots: [],
    };
    const staged = {
      ...base,
      cooldowns: [cooldown({ failures: 2, failedAt: FRESH, stage: 'red' })],
    };
    const number = { ...base, cooldowns: [{ ...cooldown({ failures: 2 }), stage: 4 }] };
    expect([staged, number].map((state) => isDirectorState(state))).toStrictEqual([true, false]);
  });

  it('[ADDF-14] the state schema accepts a cooldown with and with no failedAt and refuses a failedAt that is not a string (invalid)', () => {
    const base = {
      version: 4,
      repository: 'o/r',
      mainClone: '/m',
      baseRef: 'main',
      login: 'l',
      machine: 'mac',
      prefix: 'p',
      startId: 's',
      startedAt: '2026-12-21T10:00:00Z',
      startSha: 'a',
      coreId: null,
      caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
      counters: { runs: 0, prsOpened: 0, failedAt: [] },
      hold: null,
      sweepLog: { issue: 0, startCommentId: null, endCommentId: null },
      slots: [],
    };
    const old = { ...base, cooldowns: [cooldown({ failures: 2 })] };
    const stamped = {
      ...base,
      cooldowns: [cooldown({ failures: 2, failedAt: '2026-12-21T09:00:00.000Z' })],
    };
    const number = { ...base, cooldowns: [{ ...cooldown({ failures: 2 }), failedAt: 12 }] };
    const nothing = { ...base, cooldowns: [{ ...cooldown({ failures: 2 }), failedAt: null }] };
    expect([old, stamped, number, nothing].map((state) => isDirectorState(state))).toStrictEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('transient causes: unit tests generated from this BDD description: Given the cause of a failed run, When the runner asks whether the cause is transient, Then the causes of an outage, a lost session or a provider wait and the prefixes ownership-unknown and continue-refused are transient, a tool fault of a gate and a model cause are not, and the new causes are director-side', () => {
  it('[ADDF-30] isTransientCause names outage, rate-limited, died, session-lost, stale, provider-wait and agent-error, and the prefixes ownership-unknown and continue-refused (valid)', () => {
    expect(TRANSIENT_CAUSES).toEqual([
      'outage',
      'rate-limited',
      'died',
      'session-lost',
      'stale',
      'provider-wait',
      'agent-error',
    ]);
    expect(TRANSIENT_PREFIXES).toEqual([
      'ownership-unknown',
      'continue-refused',
      'environment:',
      'gate-remote-unreachable',
    ]);
    for (const cause of TRANSIENT_CAUSES) expect(isTransientCause(cause)).toBe(true);
    expect(isTransientCause('ownership-unknown: outage')).toBe(true);
    expect(isTransientCause('continue-refused: no run')).toBe(true);
  });

  it('[ADDF-36] a cause that starts with environment: is transient and is no cause of the agent-director, and a cause that only contains the word is neither (valid, invalid)', () => {
    expect(isTransientCause('environment: EPERM on ::1:3000')).toBe(true);
    expect(isDirectorSideCause('environment: EPERM on ::1:3000')).toBe(false);
    expect(isTransientCause('environmental problem')).toBe(false);
    expect(isTransientCause('see environment: x')).toBe(false);
  });

  it('[ADDF-44] a cause that starts with gate-remote-unreachable is transient, is a cause of the agent-director and is no gate tool fault, and a cause that only contains the words is none of these (valid, invalid)', () => {
    const cause = 'gate-remote-unreachable: main-merge: git fetch: Could not resolve host';
    expect(isTransientCause(cause)).toBe(true);
    expect(isDirectorSideCause(cause)).toBe(true);
    expect(isGateFaultCause(cause)).toBe(false);
    expect(isTransientCause('see gate-remote-unreachable: x')).toBe(false);
    expect(isDirectorSideCause('see gate-remote-unreachable: x')).toBe(false);
  });

  it('[ADDF-34] isTransientCause is false for gate-tool-fault, a model cause, an empty text and undefined (invalid)', () => {
    expect(isTransientCause('gate-tool-fault: preflight: crashed')).toBe(false);
    expect(isTransientCause('result-invalid')).toBe(false);
    expect(isTransientCause('')).toBe(false);
    expect(isTransientCause(undefined)).toBe(false);
  });

  it('[ADDF-35] isDirectorSideCause is true for continue-refused: x, gate-tool-fault: preflight: x and provider-wait, and false for a cause that only contains those words later (exceptional)', () => {
    expect(isDirectorSideCause('continue-refused: x')).toBe(true);
    expect(isDirectorSideCause('gate-tool-fault: preflight: x')).toBe(true);
    expect(isDirectorSideCause('provider-wait')).toBe(true);
    expect(isDirectorSideCause('agent-error')).toBe(true);
    expect(isDirectorSideCause('the model said agent-error')).toBe(false);
    expect(isDirectorSideCause('the model said provider-wait')).toBe(false);
    expect(isDirectorSideCause('see gate-tool-fault: x')).toBe(false);
    expect(isDirectorSideCause('see continue-refused: x')).toBe(false);
  });
});

describe('director record time: unit tests generated from this BDD description: Given a director count with or without a time and a stage, When the runner reads the skip line or the state schema, Then a count with no time or an old time reads as 0, and the schema accepts the time and the stage as text only', () => {
  it('[ADDF-40] the state schema accepts a director record with at and stage, and refuses an at that is not a string (invalid)', () => {
    const state = (director: unknown) => ({
      version: 4,
      repository: 'o/r',
      mainClone: '/m',
      baseRef: 'main',
      login: 'l',
      machine: 'mac',
      prefix: 'p',
      startId: 's',
      startedAt: '2026-12-21T10:00:00Z',
      startSha: 'a',
      coreId: null,
      caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
      counters: { runs: 0, prsOpened: 0, failedAt: [] },
      hold: null,
      sweepLog: { issue: 0, startCommentId: null, endCommentId: null },
      slots: [],
      cooldowns: [{ ...cooldown(), director }],
    });
    const good = { count: 1, cause: 'x', at: FRESH, stage: 'red' };
    expect(isDirectorState(state(good))).toBe(true);
    expect(isDirectorState(state({ ...good, at: 12 }))).toBe(false);
    expect(isDirectorState(state({ count: 1, cause: 'x' }))).toBe(true);
  });

  it('[ADDF-41] a director count with no time, an invalid time or a time older than the window reads as 0 in the skip line (exceptional)', () => {
    const old = new Date(NOW - 2 * ITEM_FAILURE_WINDOW_MS).toISOString();
    for (const at of [undefined, 'never', old]) {
      const record = cooldown({
        failures: 0,
        director: at === undefined ? { count: 2, cause: 'x' } : { count: 2, cause: 'x', at },
      });
      expect(skipWhyOf(record, WINDOW)).toBeUndefined();
      expect(directorExpired(record, WINDOW)).toBe(true);
    }
    const fresh = cooldown({ director: { count: 2, cause: 'x', at: FRESH } });
    expect(directorExpired(fresh, WINDOW)).toBe(false);
  });
});

describe('clamp of the cooldowns: unit tests generated from this BDD description: Given cooldown records with times in the future, or with every cooldown and count ended, When the runner clamps the list at a time, Then a future time is set to the time now or to now plus the cooldown, and a record with nothing left is dropped', () => {
  const TIMES = { cooldownMs: 1_800_000, failureWindowMs: ITEM_FAILURE_WINDOW_MS };

  it('[ADDF-32] clampCooldowns sets a future failedAt and director.at to now and caps until at now plus the cooldown (exceptional)', () => {
    const future = new Date(NOW + 10 * HOUR).toISOString();
    const clamped = clampCooldowns(
      [
        cooldown({
          until: future,
          failures: 1,
          failedAt: future,
          director: { count: 1, cause: 'x', at: future },
        }),
      ],
      NOW,
      TIMES,
    );
    expect(clamped).toStrictEqual([
      cooldown({
        until: new Date(NOW + 1_800_000).toISOString(),
        failures: 1,
        failedAt: new Date(NOW).toISOString(),
        director: { count: 1, cause: 'x', at: new Date(NOW).toISOString() },
      }),
    ]);
  });

  it('[ADDF-33] clampCooldowns drops a record whose cooldown, model count and director count all ended, and keeps one that has any left (valid)', () => {
    const ended = cooldown({ until: new Date(NOW - HOUR).toISOString() });
    const model = cooldown({ issue: 8, failures: 1, failedAt: FRESH });
    const director = cooldown({
      issue: 9,
      director: { count: 1, cause: 'x', at: FRESH },
    });
    const running = cooldown({ issue: 10, until: new Date(NOW + 60_000).toISOString() });
    expect(clampCooldowns([ended, model, director, running], NOW, TIMES)).toStrictEqual([
      model,
      director,
      running,
    ]);
  });

  it('[ADDF-42] a runner fault is a main clone config refusal or a remote url refusal, as a message or as a defect cause, and no other text (valid, invalid, exceptional)', () => {
    expect(isRunnerFaultMessage('git-config-refused: main-clone: credential.helper')).toBe(true);
    expect(isRunnerFaultMessage('remote-refused-url: https://example.com/x.git')).toBe(true);
    expect(isRunnerFaultMessage('git-config-refused: worktree core.fsmonitor in /wt')).toBe(false);
    expect(isRunnerFaultMessage('push-failed')).toBe(false);
    expect(isRunnerFaultCause('defect: remote-refused-url: https://example.com/x.git')).toBe(true);
    expect(isRunnerFaultCause('defect: git-config-refused: main-clone: include.path')).toBe(true);
    expect(isRunnerFaultCause('remote-refused-url: https://example.com/x.git')).toBe(false);
    expect(isRunnerFaultCause('defect: push-input-invalid')).toBe(false);
    expect(isRunnerFaultCause(undefined)).toBe(false);
  });

  it('[ADDF-43] the state schema accepts a counter of gate faults in a row that is a whole number and refuses one that is not (valid, invalid)', () => {
    const base = {
      version: 4,
      repository: 'o/r',
      mainClone: '/m',
      baseRef: 'main',
      login: 'l',
      machine: 'mac',
      prefix: 'p',
      startId: 's',
      startedAt: '2026-12-21T10:00:00Z',
      startSha: 'a',
      coreId: null,
      caps: { only: null, maxItems: null, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null },
      cooldowns: [],
      hold: null,
      sweepLog: { issue: 0, startCommentId: null, endCommentId: null },
      slots: [],
    };
    const withCount = (gateFaultsInRow: unknown) => ({
      ...base,
      counters: { runs: 0, prsOpened: 0, failedAt: [], gateFaultsInRow },
    });
    expect([withCount(2), withCount('2')].map((state) => isDirectorState(state))).toStrictEqual([
      true,
      false,
    ]);
  });

  it('[ADDF-44] skipWhyOf ignores the director count however high it is and skips on the model count only (valid)', () => {
    const high = cooldown({ director: { count: 9, cause: 'outage', at: FRESH } });
    expect(skipWhyOf(high, WINDOW)).toBeUndefined();
    const both = cooldown({
      failures: 2,
      failedAt: FRESH,
      director: { count: 9, cause: 'outage', at: FRESH },
    });
    expect(skipWhyOf(both, WINDOW)).toBe(
      `failed 2 runs in 24 hours, pickable again at ${FRESH_PICKABLE}`,
    );
  });

  it('[ADDF-45] one model failure and four director failures do not add up to a skip (invalid)', () => {
    const mixed = cooldown({
      failures: 1,
      failedAt: FRESH,
      director: { count: 4, cause: 'x', at: FRESH },
    });
    expect(skipWhyOf(mixed, WINDOW)).toBeUndefined();
  });

  it('[ADDF-46] an expired director count and a count with no time skip nothing (exceptional)', () => {
    const old = new Date(NOW - 30 * HOUR).toISOString();
    expect(
      skipWhyOf(cooldown({ director: { count: 5, cause: 'x', at: old } }), WINDOW),
    ).toBeUndefined();
    expect(skipWhyOf(cooldown({ director: { count: 5, cause: 'x' } }), WINDOW)).toBeUndefined();
  });
});
