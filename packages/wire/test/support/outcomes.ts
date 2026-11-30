// Readers for run outcomes. Test code only; frozen once committed.
import type { Outcome } from '@better-effect/core';

export function valueOf<A, E>(outcome: Outcome<A, E>): A {
  if (outcome.kind !== 'ok') {
    throw new Error(`expected an ok outcome, got ${outcome.kind}`);
  }
  return outcome.value;
}

export function failureOf<A, E>(outcome: Outcome<A, E>): E {
  if (outcome.kind !== 'failure') {
    throw new Error(`expected a failure outcome, got ${outcome.kind}`);
  }
  return outcome.error;
}

export function defectOf(outcome: Outcome<unknown, unknown>): unknown {
  if (outcome.kind !== 'defect') {
    throw new Error(`expected a defect outcome, got ${outcome.kind}`);
  }
  return outcome.error;
}

export function reasonOf(outcome: Outcome<unknown, unknown>): unknown {
  if (outcome.kind !== 'aborted') {
    throw new Error(`expected an aborted outcome, got ${outcome.kind}`);
  }
  return outcome.reason;
}

export function suppressedOf(outcome: Outcome<unknown, unknown>): readonly unknown[] {
  return 'suppressed' in outcome ? (outcome.suppressed ?? []) : [];
}
