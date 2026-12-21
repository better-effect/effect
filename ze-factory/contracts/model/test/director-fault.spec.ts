import { describe, expect, it } from '@rstest/core';
import {
  DIRECTOR_SIDE_CAUSES,
  FAILURE_CLASSES,
  countsOf,
  directorFailuresAfter,
  isDirectorSideCause,
  isDirectorState,
  skipWhyOf,
} from '../src/index.ts';
import type { Cooldown } from '../src/index.ts';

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
    expect(countsOf(cooldown({ failures: 2 }))).toStrictEqual({
      model: 2,
      director: 0,
      directorCause: undefined,
    });
    const old = cooldown({
      why: 'prepare-failed: pnpm nx run website:sync',
      failures: 2,
      director: { count: 1, cause: 'start-exited' },
    });
    expect(countsOf(old)).toStrictEqual({ model: 2, director: 1, directorCause: 'start-exited' });
  });

  it('[ADDF-06] each director failure adds one and keeps the last cause (valid)', () => {
    const first = directorFailuresAfter(undefined, 'start-exited');
    expect(first).toStrictEqual({ count: 1, cause: 'start-exited' });
    expect(directorFailuresAfter(first, 'session-not-ready')).toStrictEqual({
      count: 2,
      cause: 'session-not-ready',
    });
  });

  it('[ADDF-07] the skip line says failed N times for the model and names the agent-director with its last cause (valid)', () => {
    expect(skipWhyOf(cooldown({ failures: 2 }))).toBe('failed 2 times');
    const director = cooldown({
      why: 'start-exited',
      director: { count: 2, cause: 'start-exited' },
    });
    expect(skipWhyOf(director)).toBe('the agent-director failed 2 times: start-exited');
  });

  it('[ADDF-08] either count at 2 skips and the model count is named first when both are at 2 (exceptional)', () => {
    const both = cooldown({ failures: 2, director: { count: 2, cause: 'start-exited' } });
    expect(skipWhyOf(both)).toBe('failed 2 times');
  });

  it('[ADDF-09] one model failure and one director failure give no skip, the third run is never free (invalid)', () => {
    expect(skipWhyOf(cooldown({ failures: 1 }))).toBeUndefined();
    const mixed = cooldown({ failures: 1, director: { count: 1, cause: 'start-exited' } });
    expect(skipWhyOf(mixed)).toBeUndefined();
    const three = cooldown({ failures: 3, director: { count: 0, cause: 'start-exited' } });
    expect(skipWhyOf(three)).toBe('failed 3 times');
    const total = cooldown({ failures: 1, director: { count: 2, cause: 'x' } });
    expect(skipWhyOf(total)).toBe('the agent-director failed 2 times: x');
  });

  it('[ADDF-10] the state schema accepts a cooldown with and with no director record, and refuses a bad one and an older version (invalid)', () => {
    const base = {
      version: 3,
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
      cooldowns: [cooldown({ director: { count: 1, cause: 'x' } })],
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
});
