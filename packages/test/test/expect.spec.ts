import { describe, expect, it } from '@rstest/core';
import { op, run, NamedError } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { assertFailure, assertOk } from '../src/index.ts';
import { thrownBy } from './support/thrown-by.ts';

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
// oxlint-disable-next-line @better-effect/no-name-class-mismatch -- [B-expectOk-misc02-01] a second class with the tag Busy gives a failure with an empty message
class BusyEmptyMessage extends BusyBase<{ readonly message?: string }> {
  constructor() {
    super({ message: '' });
  }
}
class Overloaded extends NamedError('Overloaded') {}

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

async function caught(call: () => unknown): Promise<Error> {
  const thrown = await thrownBy(call);
  if (thrown instanceof Error) return thrown;
  return throwNow(
    thrown === undefined
      ? new Error('expected the call to throw')
      : new Error('expected an Error to be thrown', { cause: thrown }),
  );
}

describe('test/expect', () => {
  it('[B-expectOk-misc02-01] assertOk returns the value of an ok outcome', () => {
    const first: number = assertOk(succeeded(42));
    expect(first).toBe(42);
    const payload = { n: 1 };
    const second: { n: number } = assertOk(succeeded(payload));
    expect(second).toBe(payload);
  });

  it('[new] assertOk on a typed failure throws with the core-A4 message', async () => {
    const failure = new NotFound({ id: 'x' });
    const error = await caught(() => assertOk(failed(failure)));
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('AssertionError');
    expect(error.message).toBe('NotFound: no such id x');
    expect(error.cause).toBe(failure);
  });

  it('[new] the message is the tag alone when the message is empty or equals the tag', async () => {
    expect((await caught(() => assertOk(failed(new BusyEmptyMessage())))).message).toBe('Busy');
    expect((await caught(() => assertOk(failed(new Overloaded())))).message).toBe('Overloaded');
  });

  it('[new] assertOk keeps the failure message for rejects.toThrow matchers', async () => {
    const target = op<{ errors: NotFound }>('target')((ctx) => ctx.fail(new NotFound({ id: 'x' })));
    const check = async (): Promise<void> => {
      assertOk(await run(target, {}));
    };
    await expect(check()).rejects.toThrow(/no such id x/);
  });

  it('[new] assertOk on a defect carries the defect message and the defect as cause', async () => {
    const boom = new Error('kaboom');
    const error = await caught(() => assertOk({ kind: 'defect', defect: boom }));
    expect(error.name).toBe('AssertionError');
    expect(error.message).toBe('defect: kaboom');
    expect(error.cause).toBe(boom);
    const plain = await caught(() => assertOk({ kind: 'defect', defect: 'plain' }));
    expect(plain.message).toBe('defect: plain');
    expect(plain.cause).toBe('plain');
  });

  it('[new] assertOk on an aborted outcome names the reason', async () => {
    const reason = new Error('stop');
    const error = await caught(() => assertOk({ kind: 'aborted', reason }));
    expect(error.name).toBe('AssertionError');
    expect(error.message).toBe('aborted: stop');
    expect(error.cause).toBe(reason);
  });

  it('[B-expectOk-misc02-01] assertFailure returns the narrowed failure', () => {
    const failure = new NotFound({ id: 'x' });
    const outcome: Result<never, NotFound | BusyEmptyMessage> = failed(failure);
    const returned = assertFailure(outcome, 'NotFound');
    expect(returned).toBe(failure);
    const id: string = returned.id;
    expect(id).toBe('x');
  });

  it('[new] aws-secrets style check of a failing write', async () => {
    const write = op<{ errors: SecretWriteFailed }>('write')((ctx) =>
      ctx.fail(new SecretWriteFailed()),
    );
    const failure = assertFailure(await run(write, {}), 'SecretWriteFailed');
    expect(failure).toBeInstanceOf(SecretWriteFailed);
  });

  it('[new] assertFailure on an ok outcome', async () => {
    const outcome = succeeded<number, NotFound>(1);
    const error = await caught(() => assertFailure(outcome, 'NotFound'));
    expect(error.name).toBe('AssertionError');
    expect(error.message).toBe('expected a failure but the outcome is ok with value 1');
  });

  it('[new] assertFailure on a defect or an aborted outcome', async () => {
    const defect = crashed<NotFound>('kaboom');
    const reason = new Error('R');
    const aborted = stopped<NotFound>(reason);
    const fromDefect = await caught(() => assertFailure(defect, 'NotFound'));
    expect(fromDefect.name).toBe('AssertionError');
    expect(fromDefect.message).toBe('defect: kaboom');
    expect(fromDefect.cause).toBe('kaboom');
    const fromAbort = await caught(() => assertFailure(aborted, 'NotFound'));
    expect(fromAbort.name).toBe('AssertionError');
    expect(fromAbort.message).toBe('aborted: R');
    expect(fromAbort.cause).toBe(reason);
  });

  it('[new] assertFailure with another tag', async () => {
    const busy = new BusyEmptyMessage();
    const outcome: Result<never, NotFound | BusyEmptyMessage> = failed(busy);
    const error = await caught(() => assertFailure(outcome, 'NotFound'));
    expect(error.name).toBe('AssertionError');
    expect(error.message).toBe('expected failure NotFound but got Busy');
    expect(error.cause).toBe(busy);
  });

  it('[new] assertFailure on an untagged failure', async () => {
    const outcome: Result<never, string | NotFound> = failed('plain string');
    const error = await caught(() => assertFailure(outcome, 'NotFound'));
    expect(error.name).toBe('AssertionError');
    expect(error.message).toBe('failure has no tag (expected NotFound): plain string');
  });

  it('[new] unknown tags do not compile', () => {
    const outcome: Result<never, NotFound> = failed(new NotFound({ id: 'x' }));
    // @ts-expect-error -- 'Unknown' is not a tag of the error type
    expect(() => assertFailure(outcome, 'Unknown')).toThrow(/Unknown/);
  });

  it('[new] only a Result is accepted', async () => {
    const literal = { kind: 'ok', value: 1 } as const;
    const outcome = succeeded(1);
    const target = op('target')(async () => Promise.resolve(1));
    expect(assertOk(literal)).toBe(1);
    // @ts-expect-error -- a Promise of a result is not a Result
    const fromPromise = () => assertOk(Promise.resolve(outcome));
    // @ts-expect-error -- an op is not a Result
    const fromOp = () => assertOk(target);
    expect(assertOk(outcome)).toBe(1);
    expect([fromPromise, fromOp]).toHaveLength(2);
    const names = await import('../src/index.ts');
    expect(Object.keys(names)).not.toContain('outcomeOf');
  });

  it('[new] works in any runner', async () => {
    const error = await caught(() => assertOk(failed(new NotFound({ id: 'x' }))));
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('AssertionError');
    expect(JSON.stringify(error.message)).toBe('"NotFound: no such id x"');
  });
});
