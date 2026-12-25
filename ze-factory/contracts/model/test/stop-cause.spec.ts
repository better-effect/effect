import { describe, expect, it } from '@rstest/core';
import {
  CAP_DRAIN_CAUSE,
  CAP_STOP_CAUSE,
  SELF_UPDATE_CUT_CAUSE,
  STOP_CAUSE,
  runEndClassOf,
  stopCauseOf,
  traceClassOf,
} from '../src/index.ts';
import type { EndReason } from '../src/index.ts';

describe('the cause of a stop: unit tests generated from this BDD description: Given the stop signal of the runner, When a run ends as stopped, Then a cap and a self update give their own cause for the drain and for the cut at its limit (SCA-01), a breaker and an error of the runner give their own cause (SCA-02), a drain, a stop now and a signal with no reason stay the stop of a person (SCA-03), and each cause has its trace class and counts as no failure of the model (SCA-04)', () => {
  it('[SCA-01] a cap and a self update are named, and a cut differs from a drain (valid)', () => {
    expect(stopCauseOf({ kind: 'now', reason: 'cap' })).toBe(CAP_DRAIN_CAUSE);
    expect(stopCauseOf({ kind: 'drain', reason: 'cap' })).toBe(CAP_STOP_CAUSE);
    expect(stopCauseOf({ kind: 'now', reason: 'self-update' })).toBe('self-update-drain-timeout');
    expect(stopCauseOf({ kind: 'drain', reason: 'self-update' })).toBe('self-update-drain');
  });

  it('[SCA-02] a breaker and an error of the runner are no person (valid)', () => {
    expect(stopCauseOf({ kind: 'drain', reason: 'breaker' })).toBe('breaker-drain');
    expect(stopCauseOf({ kind: 'now', reason: 'error' })).toBe('runner-error-drain');
  });

  it('[SCA-03] a drain, a stop now, a resume and no reason are the stop of a person (invalid)', () => {
    const reasons: readonly (EndReason | undefined)[] = ['drain', 'now', 'resume', undefined];
    for (const reason of reasons) {
      expect(stopCauseOf({ kind: 'now', reason })).toBe(STOP_CAUSE);
    }
  });

  it('[SCA-04] the trace class follows the cause, and no cause counts for the model (exceptional)', () => {
    expect(traceClassOf('stopped', SELF_UPDATE_CUT_CAUSE)).toBe('runner-stop');
    expect(traceClassOf('stopped', 'self-update-drain')).toBe('runner-stop');
    expect(traceClassOf('stopped', 'breaker-drain')).toBe('runner-stop');
    expect(traceClassOf('stopped', CAP_STOP_CAUSE)).toBe('cap-stop');
    expect(traceClassOf('stopped', STOP_CAUSE)).toBe('stopped-by-person');
    expect(traceClassOf('stopped', undefined)).toBe('stopped-by-person');
    expect(runEndClassOf('stopped', SELF_UPDATE_CUT_CAUSE)).toBe('person');
  });
});
