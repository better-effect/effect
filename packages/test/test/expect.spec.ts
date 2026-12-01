/*
# Feature: Result assertions (packages/test, src/expect.ts)

Two runner-neutral helpers over the `Result` that `run` resolves (DL-27, DV-32, CF-19, DL-62: the one `Result` type, one way per task; `outcomeOf` is gone because `run` itself never rejects):
- `expectOk(outcome)` returns the value of an ok outcome or throws.
- `expectFailure(outcome, tag)` returns the typed failure narrowed to that tag or throws.
Assertion errors are plain Error objects named "AssertionError" with `cause` set to the offending failure, defect or abort reason (D-s2-19, D-53), so any test runner reports them. No runner is imported.
Message format (core-A4, moved here from `OpFailure`): `${name}: ${message}`; the tag alone when the message is empty or equals the tag. A defect outcome uses the defect's own message; an aborted outcome names the reason.
Ledger B-expectOk-misc02-01 says `expectOk(result)`: ledger pre-propagation; the phase 3 input is the Result.

Background:
  Given tagged failures NotFound (with `id`, message "no such id x") and Busy (empty message)

@B-expectOk-misc02-01 @DL-27 @CF-19 @D-s2-19
Scenario: expectOk returns the value of an ok outcome
  When `expectOk({ kind: 'ok', value: 42 })` and `expectOk` of an ok outcome holding an object are called
  Then the first returns 42 and the second returns the very same object, and the type is narrowed to the value type (type test)

@new @DL-27 @CF-19 @D-s2-19
Scenario: expectOk on a typed failure throws with the core-A4 message
  When `expectOk` is called on a failure outcome holding `new NotFound({ id: 'x' })`
  Then it throws an Error with name "AssertionError", message "NotFound: no such id x", and `cause` is that failure object

@new @CF-19
Scenario: the message is the tag alone when the message is empty or equals the tag
  When `expectOk` is called on failure outcomes holding `new Busy()` (empty message) and a tagged failure whose message is "Busy"
  Then both messages are exactly "Busy"

@new @pr55 @DL-27
Scenario: expectOk keeps the failure message for rejects.toThrow matchers
  Given a failure outcome holding `NotFound` with message "no such id x"
  When a test does `await expect(run(op, deps).then(expectOk)).rejects.toThrow(/no such id x/)`
  Then the assertion passes (router endpoint.test parity)

@new @DL-27
Scenario: expectOk on a defect carries the defect message and the defect as cause
  When `expectOk` is called on a defect outcome holding `new Error('kaboom')`
  Then it throws AssertionError whose message contains "kaboom" and whose `cause` is that same Error
  And a defect holding the string "plain" gives a message containing "plain" and `cause` "plain"

@new @DL-27
Scenario: expectOk on an aborted outcome names the reason
  When `expectOk` is called on an aborted outcome with reason `new Error('stop')`
  Then it throws AssertionError whose message says aborted and contains "stop", and `cause` is that reason

@B-expectOk-misc02-01 @pr55 @D-s2-19
Scenario: expectFailure returns the narrowed failure
  When `expectFailure(outcome, 'NotFound')` is called on a failure outcome holding `new NotFound({ id: 'x' })`
  Then it returns that very failure, and `.id` is accessible with the NotFound type (type test)

@pr55 @new @DL-27
Scenario: aws-secrets style check of a failing write
  Given `write` is an op failing `SecretWriteFailed`
  When `expectFailure(await run(write, deps), 'SecretWriteFailed')` is called
  Then it returns the failure (replaces `Effect.flip`)

@new @D-s2-19
Scenario: expectFailure on an ok outcome
  When `expectFailure({ kind: 'ok', value: 1 }, 'NotFound')` is called
  Then it throws AssertionError whose message names the actual kind "ok" and the value 1

@new @D-s2-19
Scenario: expectFailure on a defect or an aborted outcome
  When it is called on a defect outcome holding 'kaboom' and on an aborted outcome with reason R
  Then each throws AssertionError whose message names the actual kind ("defect" and "aborted") and whose `cause` is the defect or the reason

@new @D-s2-19
Scenario: expectFailure with another tag
  When `expectFailure` is called with `'NotFound'` on a failure holding `new Busy()`
  Then it throws AssertionError whose message names both "Busy" and "NotFound", and `cause` is the Busy failure

@new @D-s2-19
Scenario: expectFailure on an untagged failure
  When `expectFailure` is called with 'X' on a failure outcome holding the string "plain string"
  Then it throws AssertionError and the message names that the failure has no tag

@new @D-s2-19
Scenario: unknown tags do not compile
  Then `expectFailure(outcome, 'Unknown')` where 'Unknown' is not a tag in the error type of the outcome is a compile error (type test)

@new @CF-19
Scenario: only a Result is accepted
  Then a plain `{ kind: 'ok', value: 1 }` literal is accepted as a Result, passing a Promise of a result or an op to `expectOk` or `expectFailure` does not compile (type test), and the old `outcomeOf` export does not exist

@new @DV-32 @D-s2-19
Scenario: works in any runner
  Given a module that imports only `@better-effect/test` and no test runner
  When `expectOk` throws
  Then the thrown value is an instance of Error with `name` "AssertionError" (a plain subclass, not a runner class), and `JSON.stringify` of its message works

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { op, run, NamedError } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { expectFailure, expectOk } from '../src/index.ts';

const NotFoundBase = NamedError('NotFound');
class NotFound extends NotFoundBase<{
  readonly id: string;
  readonly message?: string;
}> {
  constructor(fields: { readonly id: string }) {
    super({ ...fields, message: `no such id ${fields.id}` });
  }
}

const BusyBase = NamedError('Busy');
/** A Busy failure whose message is empty. */
class Busy extends BusyBase<{ readonly message?: string }> {
  constructor() {
    super({ message: '' });
  }
}
/** A Busy failure with the default message, which equals the tag. */
class BusyDefault extends NamedError('Busy') {}

class SecretWriteFailed extends NamedError('SecretWriteFailed') {}

function failed<E>(error: E): Result<never, E> {
  return { kind: 'failure', error };
}

function succeeded<A, E = never>(value: A): Result<A, E> {
  return { kind: 'ok', value };
}

function crashed<E = never>(defect: unknown): Result<never, E> {
  return { kind: 'defect', defect };
}

function stopped<E = never>(reason: unknown): Result<never, E> {
  return { kind: 'aborted', reason };
}

function caught(call: () => unknown): Error {
  try {
    call();
  } catch (thrown) {
    if (thrown instanceof Error) return thrown;
    throw new Error('expected an Error to be thrown', { cause: thrown });
  }
  throw new Error('expected the call to throw');
}

describe('test/expect', () => {
  it('[B-expectOk-misc02-01] expectOk returns the value of an ok outcome', () => {
    const first: number = expectOk(succeeded(42));
    expect(first).toBe(42);
    const payload = { n: 1 };
    const second: { n: number } = expectOk(succeeded(payload));
    expect(second).toBe(payload);
  });

  it('[new] expectOk on a typed failure throws with the core-A4 message', () => {
    const failure = new NotFound({ id: 'x' });
    const error = caught(() => expectOk(failed(failure)));
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('AssertionError');
    expect(error.message).toBe('NotFound: no such id x');
    expect(error.cause).toBe(failure);
  });

  it('[new] the message is the tag alone when the message is empty or equals the tag', () => {
    expect(caught(() => expectOk(failed(new Busy()))).message).toBe('Busy');
    expect(caught(() => expectOk(failed(new BusyDefault()))).message).toBe('Busy');
  });

  it('[new] expectOk keeps the failure message for rejects.toThrow matchers', async () => {
    const target = op<{ errors: NotFound }>('target')((ctx) => ctx.fail(new NotFound({ id: 'x' })));
    await expect(run(target, {}).then(expectOk)).rejects.toThrow(/no such id x/);
  });

  it('[new] expectOk on a defect carries the defect message and the defect as cause', () => {
    const boom = new Error('kaboom');
    const error = caught(() => expectOk({ kind: 'defect', defect: boom }));
    expect(error.name).toBe('AssertionError');
    expect(error.message).toContain('kaboom');
    expect(error.cause).toBe(boom);
    const plain = caught(() => expectOk({ kind: 'defect', defect: 'plain' }));
    expect(plain.message).toContain('plain');
    expect(plain.cause).toBe('plain');
  });

  it('[new] expectOk on an aborted outcome names the reason', () => {
    const reason = new Error('stop');
    const error = caught(() => expectOk({ kind: 'aborted', reason }));
    expect(error.name).toBe('AssertionError');
    expect(error.message).toMatch(/aborted/);
    expect(error.message).toContain('stop');
    expect(error.cause).toBe(reason);
  });

  it('[B-expectOk-misc02-01] expectFailure returns the narrowed failure', () => {
    const failure = new NotFound({ id: 'x' });
    const outcome: Result<never, NotFound | Busy> = failed(failure);
    const returned = expectFailure(outcome, 'NotFound');
    expect(returned).toBe(failure);
    const id: string = returned.id;
    expect(id).toBe('x');
  });

  it('[new] aws-secrets style check of a failing write', async () => {
    const write = op<{ errors: SecretWriteFailed }>('write')((ctx) =>
      ctx.fail(new SecretWriteFailed()),
    );
    const failure = expectFailure(await run(write, {}), 'SecretWriteFailed');
    expect(failure).toBeInstanceOf(SecretWriteFailed);
  });

  it('[new] expectFailure on an ok outcome', () => {
    const outcome = succeeded<number, NotFound>(1);
    const error = caught(() => expectFailure(outcome, 'NotFound'));
    expect(error.name).toBe('AssertionError');
    expect(error.message).toContain('ok');
    expect(error.message).toContain('1');
  });

  it('[new] expectFailure on a defect or an aborted outcome', () => {
    const defect = crashed<NotFound>('kaboom');
    const reason = new Error('R');
    const aborted = stopped<NotFound>(reason);
    const fromDefect = caught(() => expectFailure(defect, 'NotFound'));
    expect(fromDefect.name).toBe('AssertionError');
    expect(fromDefect.message).toContain('defect');
    expect(fromDefect.cause).toBe('kaboom');
    const fromAbort = caught(() => expectFailure(aborted, 'NotFound'));
    expect(fromAbort.name).toBe('AssertionError');
    expect(fromAbort.message).toContain('aborted');
    expect(fromAbort.cause).toBe(reason);
  });

  it('[new] expectFailure with another tag', () => {
    const busy = new Busy();
    const outcome: Result<never, NotFound | Busy> = failed(busy);
    const error = caught(() => expectFailure(outcome, 'NotFound'));
    expect(error.name).toBe('AssertionError');
    expect(error.message).toContain('Busy');
    expect(error.message).toContain('NotFound');
    expect(error.cause).toBe(busy);
  });

  it('[new] expectFailure on an untagged failure', () => {
    const outcome: Result<never, string | NotFound> = failed('plain string');
    const error = caught(() => expectFailure(outcome, 'NotFound'));
    expect(error.name).toBe('AssertionError');
    expect(error.message).toMatch(/no tag/i);
  });

  it('[new] unknown tags do not compile', () => {
    const outcome: Result<never, NotFound> = failed(new NotFound({ id: 'x' }));
    // @ts-expect-error 'Unknown' is not a tag of the error type
    expect(() => expectFailure(outcome, 'Unknown')).toThrow(/Unknown/);
  });

  it('[new] only a Result is accepted', async () => {
    const literal = { kind: 'ok', value: 1 } as const;
    const outcome = succeeded(1);
    const target = op('target')(() => Promise.resolve(1));
    expect(expectOk(literal)).toBe(1);
    // @ts-expect-error a Promise of a result is not a Result
    const fromPromise = () => expectOk(Promise.resolve(outcome));
    // @ts-expect-error an op is not a Result
    const fromOp = () => expectOk(target);
    expect(expectOk(outcome)).toBe(1);
    expect([fromPromise, fromOp]).toHaveLength(2);
    const names = await import('../src/index.ts');
    expect(Object.keys(names)).not.toContain('outcomeOf');
  });

  it('[new] works in any runner', () => {
    const error = caught(() => expectOk(failed(new NotFound({ id: 'x' }))));
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('AssertionError');
    expect(JSON.stringify(error.message)).toBe('"NotFound: no such id x"');
  });
});
