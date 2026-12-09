import { panic } from '@better-effect/core';
import type { Result } from '@better-effect/core';

export function valueOf<A, E>(outcome: Result<A, E>): A {
  if (outcome.kind !== 'ok') {
    return panic(new Error(`expected an ok outcome, got ${outcome.kind}`));
  }
  return outcome.value;
}

export function failureOf<A, E>(outcome: Result<A, E>): E {
  if (outcome.kind !== 'failure') {
    return panic(new Error(`expected a failure outcome, got ${outcome.kind}`));
  }
  return outcome.error;
}

export function defectOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind !== 'defect') {
    return panic(new Error(`expected a defect outcome, got ${outcome.kind}`));
  }
  return outcome.defect;
}

export function reasonOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind !== 'aborted') {
    return panic(new Error(`expected an aborted outcome, got ${outcome.kind}`));
  }
  return outcome.reason;
}

export function suppressedOf(outcome: Result<unknown, unknown>): readonly unknown[] {
  return 'errors' in outcome ? (outcome.errors ?? []) : [];
}
