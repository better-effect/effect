import { describe, expect, it } from '@rstest/core';
import {
  CheckFailed,
  CORE_CODES,
  CoreError,
  Declined,
  DirectorRunning,
  exitCodeOf,
  failLine,
  PromptError,
  StateError,
  TrackerError,
  UsageError,
} from '../agent-director/src/errors.ts';
import type { DirectorFailure } from '../agent-director/src/errors.ts';

const EXPECTED: readonly (readonly [DirectorFailure, number])[] = [
  [new CheckFailed({ message: 'm', check: 'hc', fix: 'install herdr-core' }), 1],
  [new PromptError({ message: 'input ended' }), 1],
  [new UsageError({ message: 'unknown flag' }), 2],
  [new Declined({ message: 'no' }), 3],
  [new StateError({ message: 'cannot write', file: 'state.json', problems: [] }), 4],
  [new DirectorRunning({ message: 'running', pid: 42 }), 5],
];

describe('errors: unit tests generated from this BDD description: Given each failure of a start, When its exit code is asked, Then the codes of §A11 hold, and the fail line names the fix', () => {
  it('[ADE-01] each failure class maps to its exit code and DirectorRunning gives 5', () => {
    expect(EXPECTED.map(([failure]) => exitCodeOf(failure))).toStrictEqual(
      EXPECTED.map(([, code]) => code),
    );
  });

  it('[ADE-02] a fail line with a fix ends with the fix', () => {
    expect(failLine('hc is not installed', 'install herdr-core')).toBe(
      'contribute: hc is not installed. Fix: install herdr-core',
    );
  });

  it('[ADE-03] an empty fix leaves out the fix part', () => {
    expect(failLine('nothing to do', '')).toBe('contribute: nothing to do');
  });

  it('[ADE-04] toJSON keeps the class and the status of a tracker error', () => {
    const failure = new TrackerError({
      message: 'denied',
      class: 'permission-denied',
      status: 403,
      write: true,
    });
    expect(failure.toJSON()).toStrictEqual({
      name: 'TrackerError',
      message: 'denied',
      class: 'permission-denied',
      status: 403,
      write: true,
    });
  });

  it('[AD-HRC-95] the codes of herdr-core are frozen, the kinds of the API keep their wire words, and a core error keeps its code in toJSON (valid)', () => {
    expect(Object.isFrozen(CORE_CODES)).toBe(true);
    expect([
      CORE_CODES.notFound,
      CORE_CODES.finished,
      CORE_CODES.blocked,
      CORE_CODES.statusMismatch,
      CORE_CODES.nameTaken,
      CORE_CODES.unavailable,
      CORE_CODES.notOurs,
    ]).toStrictEqual([
      'not_found',
      'finished',
      'blocked',
      'status_mismatch',
      'name_taken',
      'unavailable',
      'not_ours',
    ]);
    const failure = new CoreError({ message: 'no terminal', code: CORE_CODES.notFound });
    expect(failure.toJSON()).toStrictEqual({
      name: 'CoreError',
      message: 'no terminal',
      code: 'not_found',
    });
  });
});
