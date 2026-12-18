import { describe, expect, it } from '@rstest/core';
import {
  CheckFailed,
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
  [new CheckFailed({ message: 'm', check: 'herdr', fix: 'brew install herdr' }), 1],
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
    expect(failLine('herdr is not installed', 'brew install herdr')).toBe(
      'contribute: herdr is not installed. Fix: brew install herdr',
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
});
