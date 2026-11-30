// expectOk / expectFailure: runner-neutral assertions over a Result.
import type { Result, TagOf } from '@better-effect/core';

class AssertionError extends Error {
  override readonly name = 'AssertionError';
}

function fail(message: string, cause: unknown): never {
  throw new AssertionError(message, { cause });
}

function read(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  try {
    return Reflect.get(value, key);
  } catch {
    return undefined;
  }
}

function describeValue(value: unknown): string {
  if (value instanceof Error) return value.message;
  try {
    if (typeof value === 'string') return value;
    const json: unknown = JSON.stringify(value);
    return typeof json === 'string' ? json : String(value);
  } catch {
    return String(value);
  }
}

/** `${_tag}: ${message}`; the tag alone when the message is empty or equals the tag. */
function describeFailure(error: unknown): string {
  const tag = read(error, '_tag');
  const message = read(error, 'message');
  const text = typeof message === 'string' ? message : '';
  if (typeof tag !== 'string') return describeValue(error);
  return text === '' || text === tag ? tag : `${tag}: ${text}`;
}

function describeOutcome(outcome: Result<unknown, unknown>): string {
  switch (outcome.kind) {
    case 'ok':
      return `expected a failure but the outcome is ok with value ${describeValue(outcome.value)}`;
    case 'failure':
      return describeFailure(outcome.error);
    case 'defect':
      return `defect: ${describeValue(outcome.defect)}`;
    case 'aborted':
      return `aborted: ${describeValue(outcome.reason)}`;
  }
}

function causeOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind === 'failure') return outcome.error;
  if (outcome.kind === 'defect') return outcome.defect;
  return outcome.kind === 'aborted' ? outcome.reason : undefined;
}

/** Returns the value of an ok outcome; throws an AssertionError otherwise. */
export function expectOk<A, E>(outcome: Result<A, E>): A {
  if (outcome.kind === 'ok') return outcome.value;
  return fail(describeOutcome(outcome), causeOf(outcome));
}

/** Returns the failure of the outcome narrowed to `tag`; throws an AssertionError otherwise. */
export function expectFailure<A, E, T extends TagOf<E>>(
  outcome: Result<A, E>,
  tag: T,
): Extract<E, { readonly _tag: T }> {
  if (outcome.kind !== 'failure') return fail(describeOutcome(outcome), causeOf(outcome));
  const actual = read(outcome.error, '_tag');
  if (actual === undefined)
    return fail(
      `failure has no tag (expected ${tag}): ${describeValue(outcome.error)}`,
      outcome.error,
    );
  if (actual !== tag)
    return fail(`expected failure ${tag} but got ${describeValue(actual)}`, outcome.error);
  return outcome.error as Extract<E, { readonly _tag: T }>;
}
