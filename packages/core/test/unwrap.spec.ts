/*
Feature: core/unwrap
  As an application author at an edge that has to throw (a query function, a platform handler, a test runner)
  I want one helper that turns a Result into its value or a throw
  So that the edge does not hand-write a switch over the four kinds

  Governing rules: DL-62 (one result type; `unwrap` for edges only, lint `unwrap-at-edges`), Q-P3-36 closed, DL-46 (`errors` list).
  Imports under test: unwrap, ok, err, run, op, NamedError, Result from the core package.
  Inside an op body `use` is the way to take a value; this unit only checks the helper itself.

  @DL-62
  Scenario: an ok result gives its value
    When I call unwrap(ok(42))
    Then it returns 42
    And unwrap(ok(payload)) returns the very same object as payload (Object.is)

  @DL-62
  Scenario: ok(undefined) gives undefined without throwing
    When I call unwrap(ok(undefined))
    Then it returns undefined

  @DL-62 @Q-P3-36
  Scenario: a failure that is an Error is thrown as it is
    Given a NamedError failure f = new NotFound({ id: '1' })
    When I call unwrap(err(f))
    Then it throws f itself (Object.is), not a copy and not a wrapper

  @DL-62 @Q-P3-36
  Scenario Outline: a failure that is not an Error is thrown as an Error whose cause is that value
    When I call unwrap(err(<value>))
    Then it throws an instance of Error
    And the thrown Error's cause is <value> (Object.is)

    Examples:
      | value             |
      | "text"            |
      | 0                 |
      | undefined         |
      | null              |
      | a plain object    |

  @DL-62
  Scenario Outline: a defect is thrown as the same object
    Given the result { kind: 'defect', defect: <value> }
    When I call unwrap on it
    Then it throws <value> itself (Object.is), never re-wrapped

    Examples:
      | value              |
      | new Error("boom")  |
      | "plain"            |

  @DL-62
  Scenario: an aborted result throws its reason
    Given the result { kind: 'aborted', reason: r } where r = new Error("stop")
    When I call unwrap on it
    Then it throws r itself (Object.is)

  @DL-62 @DL-46
  Scenario: the errors list is not attached to the thrown object
    Given a failure f = new Error("f") with errors ['lost'], a defect d = new Error("d") with errors ['lost'] and an aborted reason r = new Error("r") with errors ['lost']
    When each is unwrapped
    Then each throws its own object, and that object has no own key "errors", "suppressed" or "cause" added
    And the thrown objects are not modified (their own keys are the same before and after)

  @DL-62
  Scenario: unwrap at the edge of run
    Given an op that resolves 7 and an op that fails with a NamedError NotFound n
    When the edge awaits unwrap(await run(op))
    Then the first gives 7 and the second throws n itself

  @DL-62
  Scenario: unwrap takes a Result only
    Then passing a Promise of a result or an op to unwrap does not compile (type test)
    And the return type of unwrap on Result<number, string> is number

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { err, ok, op, run, NamedError, unwrap } from '../src/index.ts';
import type { Result } from '../src/index.ts';

class NotFound extends NamedError('NotFound')<{ id: string }> {}

/** Runs a thunk that must throw and returns what it threw. */
function thrownBy(thunk: () => unknown): unknown {
  try {
    thunk();
  } catch (thrown) {
    return thrown;
  }
  throw new Error('expected a throw');
}

function ownKeys(value: unknown): readonly PropertyKey[] {
  return typeof value === 'object' && value !== null ? Reflect.ownKeys(value) : [];
}

describe('core/unwrap', () => {
  it('[DL-62] an ok result gives its value', () => {
    expect(unwrap(ok(42))).toBe(42);
    const payload = { id: 7 };
    expect(Object.is(unwrap(ok(payload)), payload)).toBe(true);
  });

  it('[DL-62] ok(undefined) gives undefined without throwing', () => {
    const empty: Result<number | undefined, never> = ok(undefined);
    expect(unwrap(empty)).toBeUndefined();
  });

  it('[DL-62] a failure that is an Error is thrown as it is', () => {
    const f = new NotFound({ id: '1' });
    expect(
      Object.is(
        thrownBy(() => unwrap(err(f))),
        f,
      ),
    ).toBe(true);
  });

  const plain: readonly [string, unknown][] = [
    ['"text"', 'text'],
    ['0', 0],
    ['undefined', undefined],
    ['null', null],
    ['a plain object', { code: 'bad' }],
  ];
  for (const [label, value] of plain) {
    it(`[DL-62] a failure that is not an Error is thrown as an Error whose cause is that value: ${label}`, () => {
      const thrown = thrownBy(() => unwrap(err(value)));
      expect(thrown).toBeInstanceOf(Error);
      expect(thrown instanceof Error && Object.is(thrown.cause, value)).toBe(true);
    });
  }

  const defects: readonly [string, unknown][] = [
    ['new Error("boom")', new Error('boom')],
    ['"plain"', 'plain'],
  ];
  for (const [label, value] of defects) {
    it(`[DL-62] a defect is thrown as the same object: ${label}`, () => {
      const result: Result<number, never> = { kind: 'defect', defect: value };
      expect(
        Object.is(
          thrownBy(() => unwrap(result)),
          value,
        ),
      ).toBe(true);
    });
  }

  it('[DL-62] an aborted result throws its reason', () => {
    const r = new Error('stop');
    const result: Result<number, never> = { kind: 'aborted', reason: r };
    expect(
      Object.is(
        thrownBy(() => unwrap(result)),
        r,
      ),
    ).toBe(true);
  });

  it('[DL-62] the errors list is not attached to the thrown object', () => {
    const f = new Error('f');
    const d = new Error('d');
    const r = new Error('r');
    const results: readonly [Result<number, Error>, Error][] = [
      [{ kind: 'failure', error: f, errors: ['lost'] }, f],
      [{ kind: 'defect', defect: d, errors: ['lost'] }, d],
      [{ kind: 'aborted', reason: r, errors: ['lost'] }, r],
    ];
    for (const [result, own] of results) {
      const before = ownKeys(own);
      const thrown = thrownBy(() => unwrap(result));
      expect(Object.is(thrown, own)).toBe(true);
      expect(ownKeys(thrown)).toEqual(before);
      for (const key of ['errors', 'suppressed', 'cause']) {
        expect(Object.hasOwn(own, key)).toBe(false);
      }
    }
  });

  it('[DL-62] unwrap at the edge of run', async () => {
    const n = new NotFound({ id: '9' });
    const seven = op('seven')(async () => Promise.resolve(7));
    const missing = op<{ errors: NotFound }>('missing')(async (ctx) =>
      Promise.resolve(ctx.fail(n)),
    );
    expect(unwrap(await run(seven))).toBe(7);
    const result = await run(missing);
    expect(
      Object.is(
        thrownBy(() => unwrap(result)),
        n,
      ),
    ).toBe(true);
  });

  it('[types:DL-62] unwrap takes a Result only', () => {
    const r: Result<number, string> = ok(1);
    const value: number = unwrap(r);
    expect(value).toBe(1);
    const target = op('target')(async () => Promise.resolve(1));
    // @ts-expect-error a Promise of a result is not a Result
    const fromPromise = (): unknown => unwrap(Promise.resolve(r));
    // @ts-expect-error an op is not a Result
    const fromOp = (): unknown => unwrap(target);
    expect([fromPromise, fromOp]).toHaveLength(2);
  });
});
