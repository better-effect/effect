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

type Asserted = Pick<TestAssertionError, 'actual' | 'expected' | 'operator'>;

const RESULT_KINDS: ReadonlySet<unknown> = new Set(['ok', 'failure', 'defect', 'aborted']);

function read(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function isResult(value: unknown): value is Result<unknown, unknown> {
  return RESULT_KINDS.has(read(value, 'kind'));
}

function causeIn(actual: unknown): unknown {
  return isResult(actual) && actual.kind !== 'ok' ? causeOf(actual) : undefined;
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

function describeOther(value: unknown): string {
  if (typeof read(value, 'then') === 'function') {
    return 'expected a result but got a promise. Fix: await the promise first';
  }
  const received = typeof value === 'function' ? 'a function' : describeValue(value);
  return `expected a result but got ${received}. Fix: pass the outcome of await run(op, deps)`;
}

function describeOutcome(outcome: Result<unknown, unknown>): string {
  if (!isResult(outcome)) return describeOther(outcome);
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

class AssertionError
  extends NamedError('AssertionError')<{ readonly message: string; readonly cause: unknown }>
  implements TestAssertionError
{
  readonly actual: unknown;
  readonly expected: unknown;
  readonly operator: TestAssertionError['operator'];

  constructor(message: string, asserted: Asserted) {
    super({ message, cause: causeIn(asserted.actual) });
    this.actual = asserted.actual;
    this.expected = asserted.expected;
    this.operator = asserted.operator;
  }
}

/**
 * Gives the value of a successful outcome, and throws an assertion error for any other outcome.
 *
 * @see https://better-effect.dev/api/test/assertOk
 */
export function assertOk<A, E>(outcome: Result<A, E>): A {
  if (isResult(outcome) && outcome.kind === 'ok') return outcome.value;
  return panic(
    new AssertionError(describeOutcome(outcome), {
      actual: outcome,
      expected: { kind: 'ok' },
      operator: 'assertOk',
    }),
  );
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
  const asserted: Asserted = {
    actual: outcome,
    expected: { kind: 'failure', error: { name: tag } },
    operator: 'assertFailure',
  };
  if (!isResult(outcome) || outcome.kind !== 'failure') {
    return panic(new AssertionError(describeOutcome(outcome), asserted));
  }
  const name = read(outcome.error, 'name');
  if (name === undefined) {
    return panic(
      new AssertionError(
        `failure has no tag (expected ${tag}): ${describeValue(outcome.error)}`,
        asserted,
      ),
    );
  }
  if (!isTagged(outcome.error, tag)) {
    return panic(
      new AssertionError(`expected failure ${tag} but got ${describeValue(name)}`, asserted),
    );
  }
  return outcome.error;
}
