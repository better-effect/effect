import { describe, expect, it } from '@rstest/core';
import { NamedError } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { assertFailure, assertOk } from '../src/index.ts';
import { thrownBy } from './support/thrown-by.ts';

class Missing extends NamedError('Missing') {}
class Occupied extends NamedError('Occupied') {}

function failed<E>(error: E): Result<never, E | Missing> {
  return { kind: 'failure', error };
}

function succeeded<A>(value: A): Result<A, Missing> {
  return { kind: 'ok', value };
}

function assertionMessageOf(thrown: unknown): unknown {
  return thrown instanceof Error ? thrown.message : thrown;
}

describe('test/expect-messages', () => {
  it('[regression] a defect string and an Error defect keep their plain text', async () => {
    expect(
      assertionMessageOf(await thrownBy(() => assertOk({ kind: 'defect', defect: 'plain' }))),
    ).toBe('defect: plain');
    expect(
      assertionMessageOf(
        await thrownBy(() => assertOk({ kind: 'defect', defect: new Error('kaboom') })),
      ),
    ).toBe('defect: kaboom');
  });

  it('[regression] an aborted reason is named after the word aborted', async () => {
    const outcome: Result<never, never> = { kind: 'aborted', reason: 'stop' };
    expect(assertionMessageOf(await thrownBy(() => assertOk(outcome)))).toBe('aborted: stop');
  });

  it('[regression] assertFailure on an ok outcome shows the value as JSON', async () => {
    expect(assertionMessageOf(await thrownBy(() => assertFailure(succeeded(1), 'Missing')))).toBe(
      'expected a failure but the outcome is ok with value 1',
    );
    expect(
      assertionMessageOf(await thrownBy(() => assertFailure(succeeded({ n: 1 }), 'Missing'))),
    ).toBe('expected a failure but the outcome is ok with value {"n":1}');
    expect(
      assertionMessageOf(await thrownBy(() => assertFailure(succeeded(undefined), 'Missing'))),
    ).toBe('expected a failure but the outcome is ok with value undefined');
  });

  it('[regression] a failure of another tag names both tags', async () => {
    expect(
      assertionMessageOf(await thrownBy(() => assertFailure(failed(new Occupied()), 'Missing'))),
    ).toBe('expected failure Missing but got Occupied');
  });

  it('[regression] a failure with no tag shows what it is', async () => {
    expect(
      assertionMessageOf(await thrownBy(() => assertFailure(failed('plain'), 'Missing'))),
    ).toBe('failure has no tag (expected Missing): plain');
    expect(assertionMessageOf(await thrownBy(() => assertFailure(failed(null), 'Missing')))).toBe(
      'failure has no tag (expected Missing): null',
    );
    expect(assertionMessageOf(await thrownBy(() => assertOk(failed({ code: 7 }))))).toBe(
      '{"code":7}',
    );
  });

  it('[regression] a shared object that is not a cycle prints in full each time', async () => {
    const shared = { n: 1 };
    const outcome = succeeded({ a: shared, b: shared });
    expect(assertionMessageOf(await thrownBy(() => assertFailure(outcome, 'Missing')))).toBe(
      'expected a failure but the outcome is ok with value {"a":{"n":1},"b":{"n":1}}',
    );
  });

  it('[regression] a bare bigint prints as its digits', async () => {
    expect(assertionMessageOf(await thrownBy(() => assertFailure(succeeded(10n), 'Missing')))).toBe(
      'expected a failure but the outcome is ok with value 10',
    );
  });

  it('[new] the thrown assertion error is a NamedError with a wire form', async () => {
    const cause = new Missing();
    const thrown = await thrownBy(() => assertOk(failed(cause)));
    expect(thrown).toBeInstanceOf(Error);
    expect(thrown instanceof Error && thrown.name).toBe('AssertionError');
    // eslint-disable-next-line unicorn/prefer-structured-clone -- the spec reads the JSON wire form that toJSON writes, and structuredClone skips toJSON
    expect(JSON.parse(JSON.stringify(thrown))).toMatchObject({
      name: 'AssertionError',
      message: 'Missing',
    });
    expect(Object.keys(thrown instanceof Error ? thrown : {})).toContain('cause');
  });

  it('[new] a cyclic value still ends as an assertion error that keeps the cause', async () => {
    const loop: { self?: unknown } = {};
    loop.self = loop;
    const thrown = await thrownBy(() => assertOk({ kind: 'defect', defect: loop }));
    expect(thrown instanceof Error && thrown.name).toBe('AssertionError');
    expect(assertionMessageOf(thrown)).toBe('defect: {"self":"[Circular]"}');
    expect(thrown instanceof Error && thrown.cause).toBe(loop);
    const inner: { b?: unknown } = {};
    const outer = { b: inner };
    inner.b = outer;
    expect(
      assertionMessageOf(await thrownBy(() => assertFailure(succeeded(outer), 'Missing'))),
    ).toBe('expected a failure but the outcome is ok with value {"b":{"b":"[Circular]"}}');
  });

  it('[new] a nested bigint prints as a string instead of ending the assertion', async () => {
    expect(
      assertionMessageOf(await thrownBy(() => assertFailure(succeeded({ n: 10n }), 'Missing'))),
    ).toBe('expected a failure but the outcome is ok with value {"n":"10"}');
  });

  it('[new] a failure whose name getter throws surfaces that throw, not an assertion error', async () => {
    const hostile = {
      get name(): string {
        return 'x'.repeat(-1);
      },
    };
    const thrown = await thrownBy(() => assertOk(failed(hostile)));
    expect(thrown).toBeInstanceOf(RangeError);
  });
});
