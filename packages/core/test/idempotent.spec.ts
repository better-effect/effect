/*
Feature: core/idempotent
  As an author who knows that repeating a call is safe
  I want to mark an op as idempotent, and have a deadline around it keep that mark
  So that a later retry can demand the mark by type, and a call that is not safe to repeat never carries it

  Governing rules: DL-48 (idempotency is a type), DV-38, PT-34, EA-11. The mark is a read-only property
  `idempotent: true` on the op function plus the type `Idempotent`. Nothing checks it when an op runs; only types
  (and later the retry module) read it. `timeout` keeps the mark when it gets no fallback; every other combinator
  returns an unmarked op (open question Q-API-core-16 read as: pass-through combinators do not keep it, D-H7-10).
  Fixtures: a manual clock; an op `fetchRow` named with op('fetchRow') that returns 1; Spec = { errors: string }.

  @DL-48 @DV-38
  Scenario: idempotent(op) returns an op that carries the mark
    Given an op built with op('fetchRow')
    When I call idempotent on it
    Then the result has the property idempotent equal to true
    And its type is assignable to both Op and Idempotent

  @DL-48
  Scenario: the marked op behaves exactly like the original
    Given an op that resolves ok with 1 and another that fails with "nope"
    When I run each marked op
    Then the first resolves ok with 1 and the second resolves a failure carrying "nope"

  @DL-48
  Scenario: deps and run context reach the original unchanged
    Given an op that records the deps and the context it receives
    When I run the marked op with deps { id: 7 } and a context holding a signal
    Then the original saw the same deps value and the same signal

  @DL-48 @DV-38
  Scenario: the marked op keeps the name of the original
    Given an op built with op('fetchRow')
    Then the marked op has name "fetchRow"

  @DL-48
  Scenario: the original op is left untouched
    Given an op and its marked version
    Then the two are different values
    And the original has no idempotent property

  @DL-48 @exceptional
  Scenario: the mark cannot be changed afterwards
    Given a marked op
    When I try to assign false to its idempotent property
    Then the assignment throws a TypeError and the value is still true

  @DL-48 @exceptional
  Scenario: marking twice is harmless
    Given an op marked once and then marked again
    Then the result has idempotent equal to true and still runs like the original

  @DL-48 @exceptional
  Scenario: a defect of the original passes through the mark
    Given an op that throws an Error
    When I run its marked version
    Then the run rejects with that same Error

  @DL-48 @invalid
  Scenario: only an op can be marked
    When I write idempotent with a number or a plain object
    Then the compiler reports an error on that line

  @DL-48 @DV-38
  Scenario: timeout without a fallback keeps the mark
    Given a marked op
    When I wrap it with timeout(marked, 100)
    Then the result has idempotent equal to true
    And its type is Op<A, E | TimeoutLimitError, R> and Idempotent

  @DL-48
  Scenario: a marked op under timeout still times out as before
    Given a marked op that waits 60_000 ms on a manual clock
    When timeout(marked, 50) runs and the clock advances by 50 ms
    Then the result is a failure whose error is a TimeoutLimitError with ms 50

  @DL-48 @exceptional
  Scenario: a marked op under an invalid timeout still rejects
    When I run timeout(marked, NaN)
    Then it rejects with a RangeError

  @DL-48
  Scenario: timeout of an unmarked op stays unmarked
    Given an op without the mark
    When I wrap it with timeout
    Then the result has no idempotent property
    And its type is not assignable to Idempotent

  @DL-48 @D-H7-10
  Scenario: timeout with a fallback does not keep the mark
    Given a marked op
    When I wrap it with timeout(marked, 100, { orElse })
    Then the result has no idempotent property
    And its type is not assignable to Idempotent

  @DL-48 @D-H7-10
  Scenario Outline: other combinators drop the mark
    Given a marked op
    When I pass it through <combinator>
    Then the result has no idempotent property
    And its type is not assignable to Idempotent
    Examples: map, tap, mapError

  @DL-48 @invalid
  Scenario: an op without the mark is not an Idempotent
    Given a plain op
    Then its type is not assignable to Idempotent
    And Idempotent is the type { readonly idempotent: true }

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { idempotent } from '../src/idempotent.ts';
import type { Idempotent } from '../src/idempotent.ts';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { settle } from '../src/outcome.ts';
import { TimeoutLimitError } from '../src/named-error.ts';
import { timeout } from '../src/timeout.ts';
import { map, mapError, tap } from '../src/transform.ts';
import type { Op, RunContext } from '../src/types.ts';
import { expectAssignable, expectNotAssignable, typeOnly } from './support/expect-type.ts';
import { manualClock } from './support/manual-clock.ts';

interface Spec {
  errors: string;
}

const fetchRow = op('fetchRow')(async () => Promise.resolve(1));
const failsWith = op<Spec>('failsWith')((ctx) => ctx.fail('nope'));

describe('core/idempotent', () => {
  it('[DL-48 DV-38] idempotent(op) returns an op that carries the mark', () => {
    const marked = idempotent(fetchRow);
    expect(marked.idempotent).toBe(true);
    expectAssignable<Op<number>, typeof marked>();
    expectAssignable<Idempotent, typeof marked>();
  });

  it('[DL-48] the marked op behaves exactly like the original', async () => {
    expect(await run(settle(idempotent(fetchRow)), {})).toEqual({
      kind: 'ok',
      value: { kind: 'ok', value: 1 },
    });
    expect(await run(settle(idempotent(failsWith)), {})).toEqual({
      kind: 'ok',
      value: { kind: 'failure', error: 'nope' },
    });
  });

  it('[DL-48] deps and run context reach the original unchanged', async () => {
    const seen: { deps?: unknown; ctx?: RunContext | undefined } = {};
    const probe: Op<number, never, { id: number }> = async (deps, ctx) => {
      seen.deps = deps;
      seen.ctx = ctx;
      return Promise.resolve({ kind: 'ok', value: 1 });
    };
    const deps = { id: 7 };
    const ctx: RunContext = { signal: new AbortController().signal };
    await idempotent(probe)(deps, ctx);
    expect(seen.deps).toBe(deps);
    expect(seen.ctx?.signal).toBe(ctx.signal);
  });

  it('[DL-48 DV-38] the marked op keeps the name of the original', () => {
    expect(idempotent(fetchRow).name).toBe('fetchRow');
  });

  it('[DL-48] the original op is left untouched', () => {
    const marked = idempotent(fetchRow);
    expect(marked).not.toBe(fetchRow);
    expect('idempotent' in fetchRow).toBe(false);
  });

  it('[DL-48] the mark cannot be changed afterwards', () => {
    const marked = idempotent(fetchRow);
    expect(() => {
      Object.assign(marked, { idempotent: false });
    }).toThrow(TypeError);
    expect(marked.idempotent).toBe(true);
  });

  it('[DL-48] marking twice is harmless', async () => {
    const twice = idempotent(idempotent(fetchRow));
    expect(twice.idempotent).toBe(true);
    expect(await twice({})).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-48] a defect of the original passes through the mark', async () => {
    const boom = new Error('boom');
    const broken = op('broken')<never>(() => {
      throw boom;
    });
    await expect(idempotent(broken)({})).rejects.toBe(boom);
  });

  it('[DL-48] only an op can be marked (checked by the compiler, see typetest-idempotent.ts)', () => {
    typeOnly(() => {
      // @ts-expect-error a number is not an op
      idempotent(42);
      // @ts-expect-error a plain object is not an op
      idempotent({});
    });
    expect(typeof idempotent).toBe('function');
  });

  it('[DL-48 DV-38] timeout without a fallback keeps the mark', () => {
    const wrapped = timeout(idempotent(fetchRow), 100);
    expect(wrapped.idempotent).toBe(true);
    expectAssignable<Idempotent, typeof wrapped>();
    expectAssignable<Op<number, TimeoutLimitError>, typeof wrapped>();
  });

  it('[DL-48] a marked op under timeout still times out as before', async () => {
    const clock = manualClock();
    const slow = idempotent(
      op('slow')(async (ctx) => {
        await ctx.sleep(60_000);
        return 1;
      }),
    );
    const pending = settle(timeout(slow, 50))({}, { clock });
    await clock.advance(50);
    const outcome = await pending;
    expect(outcome.kind).toBe('ok');
    const result = outcome.kind === 'ok' ? outcome.value : undefined;
    expect(result?.kind).toBe('failure');
    const error = result?.kind === 'failure' ? result.error : undefined;
    expect(error).toBeInstanceOf(TimeoutLimitError);
    expect(error instanceof TimeoutLimitError ? error.ms : undefined).toBe(50);
  });

  it('[DL-48] a marked op under an invalid timeout still rejects', async () => {
    await expect(timeout(idempotent(fetchRow), Number.NaN)({})).rejects.toBeInstanceOf(RangeError);
  });

  it('[DL-48] timeout of an unmarked op stays unmarked', () => {
    const wrapped = timeout(fetchRow, 100);
    expect('idempotent' in wrapped).toBe(false);
    expectNotAssignable<Idempotent, typeof wrapped>();
  });

  it('[DL-48 D-H7-10] timeout with a fallback does not keep the mark', () => {
    const wrapped = timeout(idempotent(fetchRow), 100, {
      orElse: () => fetchRow,
    });
    expect('idempotent' in wrapped).toBe(false);
    expectNotAssignable<Idempotent, typeof wrapped>();
  });

  it.each(['map', 'tap', 'mapError'] as const)(
    '[DL-48 D-H7-10] other combinators drop the mark (%s)',
    (name) => {
      const marked = idempotent(failsWith);
      const dropped =
        name === 'map'
          ? map(marked, (value) => value)
          : name === 'tap'
            ? tap(marked, () => undefined)
            : mapError(marked, (error) => error);
      expect('idempotent' in dropped).toBe(false);
      expectNotAssignable<Idempotent, typeof dropped>();
    },
  );

  it('[DL-48] an op without the mark is not an Idempotent', () => {
    expectNotAssignable<Idempotent, typeof fetchRow>();
    expectAssignable<{ readonly idempotent: true }, Idempotent>();
    expectAssignable<Idempotent, { readonly idempotent: true }>();
  });
});
