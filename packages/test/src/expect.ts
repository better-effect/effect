import type { Result, NameOf } from '@better-effect/core';
import { NamedError, causeOf, panic } from '@better-effect/kernel';

export const CIRCULAR_MARK = '[Circular]';

/**
 * The error that `assertOk` and `assertFailure` throw; a test runner prints its fields as a diff.
 *
 * @see https://better-effect.dev/api/test/TestAssertionError
 */
export interface TestAssertionError extends Error {
  readonly actual: unknown;
  readonly expected: unknown;
  readonly name: 'AssertionError';
  readonly operator: 'assertOk' | 'assertFailure';
}

class AssertionError extends NamedError('AssertionError') {}

function read(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function jsonOf(value: unknown): unknown {
  const ancestors: unknown[] = [];
  return JSON.stringify(value, function (this: unknown, _key: string, item: unknown): unknown {
    if (typeof item === 'bigint') return String(item);
    if (typeof item !== 'object' || item === null) return item;
    ancestors.length = ancestors.lastIndexOf(this) + 1;
    if (ancestors.includes(item)) return CIRCULAR_MARK;
    ancestors.push(item);
    return item;
  });
}

function describeValue(value: unknown): string {
  if (value instanceof Error) return value.message;
  if (typeof value === 'string') return value;
  if (typeof value === 'bigint') return String(value);
  const json = jsonOf(value);
  return typeof json === 'string' ? json : String(value);
}

function describeFailure(error: unknown): string {
  const tag = read(error, 'name');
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
    default:
      return outcome satisfies never;
  }
}

/**
 * Gives the value of a successful outcome, and throws an assertion error for any other outcome.
 *
 * @see https://better-effect.dev/api/test/assertOk
 */
export function assertOk<A, E>(outcome: Result<A, E>): A {
  if (outcome.kind === 'ok') return outcome.value;
  return panic(new AssertionError({ message: describeOutcome(outcome), cause: causeOf(outcome) }));
}

function isTagged<E, T extends NameOf<E>>(
  error: E,
  tag: T,
): error is Extract<E, { readonly name: T }> {
  return read(error, 'name') === tag;
}

/**
 * Gives the typed failure with the expected name, and throws an assertion error for any other outcome.
 *
 * @see https://better-effect.dev/api/test/assertFailure
 */
export function assertFailure<A, E, T extends NameOf<E>>(
  outcome: Result<A, E>,
  tag: T,
): Extract<E, { readonly name: T }> {
  if (outcome.kind !== 'failure') {
    const cause = outcome.kind === 'ok' ? undefined : causeOf(outcome);
    return panic(new AssertionError({ message: describeOutcome(outcome), cause }));
  }
  const actual = read(outcome.error, 'name');
  if (actual === undefined) {
    return panic(
      new AssertionError({
        message: `failure has no tag (expected ${tag}): ${describeValue(outcome.error)}`,
        cause: outcome.error,
      }),
    );
  }
  if (!isTagged(outcome.error, tag)) {
    return panic(
      new AssertionError({
        message: `expected failure ${tag} but got ${describeValue(actual)}`,
        cause: outcome.error,
      }),
    );
  }
  return outcome.error;
}
