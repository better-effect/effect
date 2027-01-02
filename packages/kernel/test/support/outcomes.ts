import { panic } from '../../src/panic.ts';
import type { Result } from '../../src/result.ts';

export function assertOk<A, E>(outcome: Result<A, E>): A {
  if (outcome.kind !== 'ok') {
    return panic(new Error(`expected an ok outcome, got ${outcome.kind}`));
  }
  return outcome.value;
}

export function assertFailure<A, E>(outcome: Result<A, E>): E {
  if (outcome.kind !== 'failure') {
    return panic(new Error(`expected a failure outcome, got ${outcome.kind}`));
  }
  return outcome.error;
}
