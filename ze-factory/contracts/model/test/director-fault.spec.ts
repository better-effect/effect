import { describe, expect, it } from '@rstest/core';
import {
  DIRECTOR_SIDE_CAUSES,
  FAILURE_CLASSES,
  countedFailures,
  directorFailuresAfter,
  isDirectorSideCause,
  isDirectorState,
  skipWhyOf,
} from '../src/index.ts';
import type { Cooldown } from '../src/index.ts';

const FP_A = 'node=v24\npnpm=11';
const FP_B = 'node=v24\npnpm=12';

function cooldown(patch: Partial<Cooldown> = {}): Cooldown {
  return {
    issue: 7,
    until: '2026-12-21T10:00:00.000Z',
    why: 'result-invalid',
    failures: 0,
    ...patch,
  };
}

describe('director-fault: unit tests generated from this BDD description: Given the cause of a failed run and the cooldown record of an item, When the runner classifies the cause and counts the failures against the fingerprint of the running agent-director, Then only the failures that the model made, and the director failures of the same director code, count toward the skip', () => {
  it('[ADDF-01] every cause that the director or the machine makes is director-side (valid)', () => {
    const causes = [
      'prepare-failed: pnpm nx run website:sync',
      'session-not-ready',
      'start-exited',
      'start-needs-person',
      'snapshot-unreadable',
      'release-unknown',
      'rate-limited',
      'outage',
      'no-result-no-work',
      'base-unavailable: no ref',
      'ownership-unknown: outage',
      'defect: boom',
      'gate-failed: git: no head',
      'stopped-by-a-person',
      'effect-refused',
    ];
    expect(causes.filter((cause) => !isDirectorSideCause(cause))).toStrictEqual([]);
  });

  it('[ADDF-02] the causes that the model makes are not director-side (invalid)', () => {
    const causes = [
      'result-invalid',
      'result-missing',
      'no-result',
      'release-not-clean',
      'paused-too-often',
      'gate-failed: red-scope',
      'hung-model',
      'silent-run',
      'session-pushed',
      'The worktree has no in-scope repair.',
    ];
    expect(causes.filter(isDirectorSideCause)).toStrictEqual([]);
  });

  it('[ADDF-03] no cause is no director-side cause, and the list holds each failure class (exceptional)', () => {
    expect(isDirectorSideCause(undefined)).toBe(false);
    expect(isDirectorSideCause('')).toBe(false);
    expect(FAILURE_CLASSES.filter((cls) => !DIRECTOR_SIDE_CAUSES.includes(cls))).toStrictEqual([]);
  });

  it('[ADDF-04] a model failure count is the stored count (valid)', () => {
    expect(countedFailures(cooldown({ failures: 2 }), FP_A)).toStrictEqual({
      model: 2,
      director: 0,
      directorCause: undefined,
    });
  });

  it('[ADDF-05] a director failure counts only for the same fingerprint (valid)', () => {
    const stored = cooldown({
      why: 'session-not-ready',
      director: { count: 2, fingerprint: FP_A, cause: 'session-not-ready' },
    });
    expect(countedFailures(stored, FP_A)).toStrictEqual({
      model: 0,
      director: 2,
      directorCause: 'session-not-ready',
    });
    expect(countedFailures(stored, FP_B).director).toBe(0);
    expect(countedFailures(stored, undefined).director).toBe(0);
  });

  it('[ADDF-06] an old entry with a director-side cause and no fingerprint is forgiven (invalid)', () => {
    const old = cooldown({ why: 'prepare-failed: pnpm nx run website:sync', failures: 2 });
    expect(countedFailures(old, FP_A)).toStrictEqual({
      model: 0,
      director: 0,
      directorCause: undefined,
    });
  });

  it('[ADDF-07] model failures stay counted next to a stored director failure (valid)', () => {
    const mixed = cooldown({
      why: 'start-exited',
      failures: 1,
      director: { count: 1, fingerprint: FP_B, cause: 'start-exited' },
    });
    expect(countedFailures(mixed, FP_A).model).toBe(1);
  });

  it('[ADDF-08] the next director failure counts up for the same fingerprint and starts again for a new one (valid)', () => {
    const first = directorFailuresAfter(undefined, { cause: 'start-exited', fingerprint: FP_A });
    expect(first).toStrictEqual({ count: 1, fingerprint: FP_A, cause: 'start-exited' });
    const second = directorFailuresAfter(first, { cause: 'session-not-ready', fingerprint: FP_A });
    expect(second).toStrictEqual({ count: 2, fingerprint: FP_A, cause: 'session-not-ready' });
    const fresh = directorFailuresAfter(second, { cause: 'start-exited', fingerprint: FP_B });
    expect(fresh).toStrictEqual({ count: 1, fingerprint: FP_B, cause: 'start-exited' });
  });

  it('[ADDF-09] the skip line says failed N times for the model and names the director with its last cause (valid)', () => {
    expect(skipWhyOf(cooldown({ failures: 2 }), FP_A)).toBe('failed 2 times');
    const director = cooldown({
      why: 'start-exited',
      director: { count: 2, fingerprint: FP_A, cause: 'start-exited' },
    });
    expect(skipWhyOf(director, FP_A)).toBe('the agent-director failed 2 times: start-exited');
  });

  it('[ADDF-10] one failure, a forgiven failure or a failure of another director code gives no skip line (exceptional)', () => {
    expect(skipWhyOf(cooldown({ failures: 1 }), FP_A)).toBeUndefined();
    expect(skipWhyOf(cooldown({ why: 'start-exited', failures: 2 }), FP_A)).toBeUndefined();
    const other = cooldown({
      why: 'start-exited',
      director: { count: 5, fingerprint: FP_B, cause: 'start-exited' },
    });
    expect(skipWhyOf(other, FP_A)).toBeUndefined();
    expect(skipWhyOf(other, undefined)).toBeUndefined();
  });

  it('[ADDF-11] the state schema accepts a cooldown with and with no director record, and refuses a bad one (invalid)', () => {
    const base = {
      version: 2,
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
      cooldowns: [cooldown({ director: { count: 1, fingerprint: FP_A, cause: 'x' } })],
    };
    const bad = { ...base, cooldowns: [{ ...cooldown(), director: { count: 'one' } }] };
    expect([isDirectorState(plain), isDirectorState(stored), isDirectorState(bad)]).toStrictEqual([
      true,
      true,
      false,
    ]);
  });
});
