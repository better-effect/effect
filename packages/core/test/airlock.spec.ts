/*
# core/airlock

Source: T-614 (phase 3 re-plan, wave P3-A). Replaces the removed unit core/from-promise (its feature file is deleted; its rows B-Effect-coreconc01-12, -13, -61 and B-Config-coreother01-19 move here, their statements name `fromPromise` and are pre-propagation, DL-29).
Contract (proposal Q-RP-01, no phase 2 or 3 file declares the signature): `airlock({ classify })` returns an airlock, `Airlock<E>`, which is a function `(call: (signal: AbortSignal) => PromiseLike<A> | A) => Op<A, E>`. `classify(thrown: unknown): E` is required and is called once per failure. The airlock itself runs nothing when created or applied; the returned op runs the call each time it is run.
Governing rules: DL-16, DL-29, CC-17 (module shape, call site, explicit exported union), G2 4.2 and 5.2 "airlock", RT-05, DV-14, QS-29, CF-03, DV-06 / CC-02 (cooperative abort).
Deferred to wave B (T-652 to T-654): `transient: [...]` and the default retry. This unit has no `transient` option and no retry; a failed call is classified once.
Flags: Q-RP-07 (after an abort the airlock waits for the call to settle, then ends `aborted`; Effect abandons the promise instead, so the old row B-Effect-coreconc01-61 "settles at once without waiting" is inverted); DV-14 transient default is a user-owned open item, not decided here.
Test support assumed (RED-SPEC): `deferred()` (a promise plus resolve and reject handles), `gate()`, a counting AbortController subclass, an abort-listener counter around a signal, an unhandled-rejection probe collecting process-level "unhandledRejection" events. Every call that ignores its signal is released by a deferred or gate that the scenario resolves or rejects itself before it ends, so no spec can hang.
Fixtures: class PgError union members `class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {}` and `class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}`; `type PgError = ConnectionLost | QueryFailed`; `classify = (thrown) => new QueryFailed({ cause: thrown })` unless a scenario says otherwise.

```gherkin
@core @airlock
Feature: core/airlock
  As an author who calls a library that throws untyped errors and may ignore cancellation
  I want one small wrapper that classifies every failure once and passes the run's signal into the call
  so that the op's error type names real errors and the call stops when the run is aborted.

  # ------------------------------------------------------------ valid: the three endings of a call

  @B-Effect-coreconc01-12 @DL-29 @CC-17 @phase3 @upstream:Effect.test.ts:626
  Scenario: a resolved call ends ok with the value and classify is not called
    Given pg = airlock({ classify }) with a classify spy and call = () => Promise.resolve(5)
    When I run pg(call)
    Then the outcome is { kind: 'ok', value: 5 }
    And the classify spy was not called

  @B-Effect-coreconc01-12 @DL-29 @phase3 @upstream:Effect.test.ts:632
  Scenario Outline: the call may return a plain value or a thenable
    Given call returns <returned>
    When I run pg(call)
    Then the outcome is { kind: 'ok', value: <value> }
    And the classify spy was not called

    Examples:
      | returned                                                | value     |
      | the number 7                                            | 7         |
      | the undefined value                                     | undefined |
      | a hand-made object with only a then method resolving 8 | 8         |

  @B-Effect-coreconc01-12 @DL-29 @CC-17 @phase3 @upstream:Effect.test.ts:665
  Scenario: a rejection goes through classify and the op fails with exactly what classify returned
    Given call = () => Promise.reject(c) with c = new Error("connection reset")
    And classify returns the object q = new QueryFailed({ cause }) built from its argument
    When I run pg(call)
    Then the outcome is { kind: 'failure', error: q } with error identical to q
    And q.cause is c (Object.is)
    And the classify spy was called exactly once

  @B-Effect-coreconc01-12 @DL-29 @phase3 @upstream:Effect.test.ts:674
  Scenario: a synchronous throw inside the call is classified the same way
    Given call = () => { throw c } with c = new Error("sync")
    When I run pg(call)
    Then the outcome is { kind: 'failure', error } where error is a QueryFailed whose cause is c
    And running the op did not throw synchronously and its promise did not reject

  @B-Effect-coreconc01-12 @DL-29 @phase3
  Scenario Outline: any rejection value is handed to classify unchanged
    Given classify returns its argument unchanged and call rejects with <thrown>
    When I run pg(call)
    Then the outcome is { kind: 'failure', error: <thrown> } with exactly that value (Object.is)

    Examples:
      | thrown                             |
      | the string "text"                  |
      | undefined                          |
      | null                               |
      | 0                                  |
      | a NamedError error instance            |
      | a plain object { code: 1 }         |

  @B-Effect-coreconc01-12 @S-core-07 @DL-29 @phase3 @upstream:Effect.test.ts:681
  Scenario: the call and classify are each called with exactly one argument and no this
    Given call and classify declared as functions that record arguments.length and this
    When the op runs once with a resolving call and once with a rejecting call
    Then the call saw one argument (the signal) and this undefined in both runs
    And classify saw one argument (the thrown value) and this undefined

  @new @DL-29 @CC-17 @phase3
  Scenario: the failure of an airlocked call fails the enclosing op through use
    Given an op declaring errors { QueryFailed } whose body does "return await use(pg(() => Promise.reject(c)))"
    When I run that op
    Then the outcome is { kind: 'failure', error } where error is a QueryFailed whose cause is c
    And the statements after the use did not run

  # ------------------------------------------------------------ invalid and exceptional: classify itself

  @new @DL-29 @CC-01 @phase3 @upstream:Effect.test.ts:695
  Scenario: a classify that throws ends the op as a defect with the thrown value
    Given call rejects with c and classify throws the object m = { code: 1 }
    When I run pg(call)
    Then the outcome is { kind: 'defect', defect: m } with the same object
    And the promise of run did not reject

  @new @DL-29 @CC-01 @phase3
  Scenario: a classify that throws for a synchronous throw of the call is a defect too
    Given call = () => { throw c } and classify throws the Error k = new Error("classifier broke")
    When I run pg(call)
    Then the outcome is { kind: 'defect', defect: k } with the identical Error

  @new @DL-29 @phase3
  Scenario: building the op calls nothing
    Given call and classify spies
    When I create pg = airlock({ classify }) and build pg(call) and never run it
    Then neither spy was called

  @new @DL-29 @phase3
  Scenario: running the same op twice calls the call twice
    Given a call spy returning a resolved promise and op = pg(call)
    When I run op twice
    Then the call spy was called twice and both outcomes are ok

  # ------------------------------------------------------------ the run's own signal

  @B-Effect-coreconc01-13 @DL-29 @phase3 @upstream:Effect.test.ts:708
  Scenario: the call receives the run's own signal
    Given a controller and call = (signal) => Promise.resolve(signal)
    When I run pg(call) with ctx = { signal: controller.signal }
    Then the value is controller.signal (Object.is)

  @B-Effect-coreconc01-13 @DL-29 @phase3 @upstream:Effect.test.ts:719
  Scenario: no AbortController is allocated per call
    Given globalThis.AbortController replaced by a counting subclass
    When I run pg(call) three times with a given signal and once with no context
    Then the construction count is 0

  @B-Effect-coreconc01-13 @DL-29 @phase3 @upstream:Effect.test.ts:734
  Scenario: aborting the run flips the signal while the call is pending
    Given a call that returns a pending deferred promise and records the signal it got
    When the run has started and the controller aborts with reason R
    Then the recorded signal's aborted flag is true and its reason is R
    When the test resolves the deferred with 1
    Then the run resolves { kind: 'aborted', reason: R }

  # ------------------------------------------------------------ cooperative abort (Q-RP-07)

  @B-Effect-coreconc01-61 @Q-RP-07 @DV-06 @CC-02 @DL-17 @phase3 @upstream:Effect.test.ts:747
  Scenario: after an abort the airlock waits for the call to settle, then ends aborted with the reason
    # ledger pre-propagation: the row says it settles at once without waiting for the promise (inverted)
    Given a call returning a deferred promise that ignores the signal, and a classify spy
    And a controller on the run
    When the run has started and the controller aborts with reason R
    Then after ten event-loop turns the run's promise is still pending
    When the test resolves the deferred with 99
    Then the run resolves { kind: 'aborted', reason: R } with reason identical to R
    And the value 99 was dropped and the classify spy was not called

  @B-Effect-coreconc01-61 @Q-RP-07 @DV-06 @phase3
  Scenario: a call that honours the signal ends the op aborted as soon as it rejects with the reason
    Given a call that rejects with signal.reason when its signal aborts, and a classify spy
    When the run has started and the controller aborts with reason R
    Then the run resolves { kind: 'aborted', reason: R } without any further event
    And the classify spy was not called and no typed failure appeared

  @B-Effect-coreconc01-61 @Q-RP-07 @DV-06 @phase3
  Scenario: a late non-abort rejection after the abort is classified and wins over the abort
    Given a call returning a deferred promise that ignores the signal, and a classify spy
    And the run was aborted with reason R and is still waiting
    When the test rejects the deferred with new Error("late")
    Then the classify spy was called once with that error
    And the run resolves { kind: 'failure', error: <what classify returned>, errors: [R] } (DL-15 precedence)
    And the unhandled-rejection probe collected nothing during the test

  @B-Effect-coreconc01-61 @DL-29 @phase3
  Scenario: an already aborted signal never invokes the call
    Given a signal aborted with reason R and a call spy and a classify spy
    When I run pg(call) with that signal
    Then the run resolves { kind: 'aborted', reason: R }
    And the call spy and the classify spy were not called

  @B-Effect-coreconc01-61 @S-core-09 @phase3
  Scenario: the abort listener is removed after settlement
    Given a long-lived signal with a listener counter
    When the op resolves, and in another run rejects through classify
    Then the counter is back to 0 after each run

  @B-Effect-coreconc01-61 @S-core-09 @phase3
  Scenario: the abort listener is removed after an abort as well
    Given the same counted signal and a call that honours its signal
    When the run is aborted and has resolved aborted
    Then the counter is 0

  @B-Effect-coreconc01-61 @core-A7 @phase3
  Scenario: an abort that is observed before the airlock continues wins over a value already queued
    Given a call whose promise is already resolved with 1 and a controller aborted in the same tick before the airlock's continuation runs
    When the run is awaited
    Then the run resolves { kind: 'aborted', reason } with the signal's reason
    And it does not resolve { kind: 'ok', value: 1 }

  @B-Config-coreother01-19 @DL-29 @phase3 @upstream:Config.test.ts:120
  Scenario: a pending source read that is aborted ends aborted, not as a failure
    Given a source function read through an airlock whose classify would turn any failure into a ConfigError-like NamedError failure
    And the source stays pending until its signal aborts and then rejects with signal.reason, recording the signal it received
    When the run has started and its controller aborts with reason R
    Then the run resolves { kind: 'aborted', reason: R } and not a failure
    And classify was not called
    And the source received the same signal as the run (Object.is) and sees it aborted

  # ------------------------------------------------------------ the module shape (CC-17)

  @new @CC-17 @DL-16 @phase3
  Scenario: an airlock is reusable and classifies each call independently
    Given pg = airlock({ classify }) where classify returns ConnectionLost for a thrown string "reset" and QueryFailed for anything else
    When I run pg(() => Promise.reject("reset")) and pg(() => Promise.reject(new Error("syntax")))
    Then the first outcome is a failure whose error is a ConnectionLost
    And the second outcome is a failure whose error is a QueryFailed
    And the airlock itself held no state between the two runs

  @new @CC-17 @RT-05 @phase3
  Scenario: an inline airlock covers a one-off call (the migration target of Effect.tryPromise)
    Given airlock({ classify: (thrown) => new AwsCallFailed({ cause: thrown }) })((signal) => sdk.send(cmd, { abortSignal: signal })) with a fake sdk that records the options it got
    When the op runs with a controller's signal
    Then the fake sdk received { abortSignal } with the run's signal (Object.is)
    And a rejection of the fake sdk gives { kind: 'failure', error } with error an AwsCallFailed

  @new @CC-17 @phase3
  Scenario: a callback-style library is wrapped by a promise that wires the signal
    Given a call that returns new Promise((resolve, reject) => { const req = fakeHttp.request({ signal }, resolve); req.on("error", reject) })
    And a fake request that rejects with an AbortError-named Error when its signal aborts
    When the run is aborted with reason R
    Then the run resolves { kind: 'aborted', reason: R }
    And without an abort the fake's "error" event gives { kind: 'failure', error } through classify

  @new @CC-17 @phase3
  Scenario: the call may be synchronous code such as reading a file with a sync API
    Given call = () => JSON.parse('{"a":1}') and another call = () => JSON.parse("{")
    When I run pg(first) and pg(second)
    Then the first outcome is { kind: 'ok', value: { a: 1 } }
    And the second outcome is { kind: 'failure', error } where error is a QueryFailed whose cause is a SyntaxError

  # ------------------------------------------------------------ type level

  @new @CC-17 @Q-RP-01 @phase3
  Scenario: an explicit exported union is checked against classify by assignment
    Given type PgError = ConnectionLost | QueryFailed
    Then const pg: Airlock<PgError> = airlock({ classify: (thrown) => new QueryFailed({ cause: thrown }) }) compiles
    And the same with a classify returning "ConnectionLost | QueryFailed" compiles
    And a classify that returns an instance of a class outside PgError (for example new Unrelated()) makes the assignment a compile error
    And pg(call) has exactly the type Op<A, PgError, {}> for a call returning A

  @new @CC-17 @QG-03 @Q-RP-01 @phase3
  Scenario: classify is required and must be a function
    Then airlock() with no argument is a compile error
    And airlock({}) is a compile error
    And airlock({ classify: "x" }) is a compile error

  @new @CC-17 @QG-03 @phase3
  Scenario: the call must take at most the signal and return a value or a promise
    Then pg((signal) => Promise.resolve(1)) and pg(() => 1) compile
    And pg((signal, extra) => 1) with a required second parameter is a compile error
    And pg(42) is a compile error
```

Unit tests are generated from this BDD description.
*/
/* eslint-disable @typescript-eslint/prefer-promise-reject-errors, @typescript-eslint/only-throw-error, @typescript-eslint/unbound-method, @typescript-eslint/no-unused-vars -- rejections and throws carry arbitrary values on purpose; unused parameters pin call shapes */
import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import type { Airlock } from '../src/airlock.ts';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import type { Op } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { expectType, typeOnly } from './support/expect-type.ts';
import { abortListenerCount } from './support/listeners.ts';
import { flush, spy, untilAborted } from './support/ops.ts';

class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}
class AwsCallFailed extends NamedError('AwsCallFailed')<{ cause: unknown }> {}
class Unrelated extends NamedError('Unrelated')<{ cause: unknown }> {}
type PgError = ConnectionLost | QueryFailed;

const toQueryFailed = (thrown: unknown): QueryFailed => new QueryFailed({ cause: thrown });

const TURNS = 10;
async function turns(): Promise<void> {
  for (let i = 0; i < TURNS; i += 1) {
    await flush();
  }
}

/** Tracks whether a promise has settled, without awaiting it. */
function track(promise: Promise<unknown>): { readonly settled: () => boolean } {
  let done = false;
  const finish = (): void => {
    done = true;
  };
  promise.then(finish, finish);
  return { settled: () => done };
}

/** Runs the body while recording every unhandled rejection of the process. */
async function watchUnhandled(body: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const record = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on('unhandledRejection', record);
  try {
    await body();
    await flush();
  } finally {
    process.off('unhandledRejection', record);
  }
  return seen;
}

/** Hands the body a gate that is opened in a finally block, so a failing assertion never leaves a call hanging. */
async function withGate<T>(body: (gate: ReturnType<typeof deferred<T>>) => Promise<void>, open: T) {
  const gate = deferred<T>();
  try {
    await body(gate);
  } finally {
    gate.resolve(open);
  }
}

describe('core/airlock', () => {
  // ------------------------------------------------------------ valid: the three endings of a call

  it('[B-Effect-coreconc01-12] a resolved call ends ok with the value and classify is not called', async () => {
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    expect(await run(pg(() => Promise.resolve(5)))).toEqual({
      kind: 'ok',
      value: 5,
    });
    expect(classify.calls).toHaveLength(0);
  });

  it.each([
    { returned: 'the number 7', value: 7, make: (): unknown => 7 },
    {
      returned: 'the undefined value',
      value: undefined,
      make: (): unknown => undefined,
    },
    {
      returned: 'a hand-made object with only a then method resolving 8',
      value: 8,
      make: (): unknown => ({
        // oxlint-disable-next-line unicorn/no-thenable -- the scenario needs a hand-made thenable
        then(onFulfilled: (value: number) => void): void {
          onFulfilled(8);
        },
      }),
    },
  ])(
    '[B-Effect-coreconc01-12] the call may return a plain value or a thenable: $returned',
    async ({ value, make }) => {
      const classify = spy(toQueryFailed);
      const pg = airlock({ classify: classify.fn });
      expect(await run(pg(make))).toEqual({ kind: 'ok', value });
      expect(classify.calls).toHaveLength(0);
    },
  );

  it('[B-Effect-coreconc01-12] a rejection goes through classify and the op fails with exactly what classify returned', async () => {
    const c = new Error('connection reset');
    const q = new QueryFailed({ cause: c });
    const classify = spy((thrown: unknown) => (thrown === c ? q : toQueryFailed(thrown)));
    const pg = airlock({ classify: classify.fn });
    const outcome = await run(pg(() => Promise.reject(c)));
    expect(outcome).toEqual({ kind: 'failure', error: q });
    expect(outcome.kind === 'failure' && outcome.error === q).toBe(true);
    expect(Object.is(q.cause, c)).toBe(true);
    expect(classify.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-12] a synchronous throw inside the call is classified the same way', async () => {
    const c = new Error('sync');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(
      pg(() => {
        throw c;
      }),
    );
    const outcome = await running;
    expect(outcome.kind).toBe('failure');
    if (outcome.kind === 'failure') {
      expect(outcome.error).toBeInstanceOf(QueryFailed);
      expect(Object.is(outcome.error.cause, c)).toBe(true);
    }
  });

  it.each([
    { label: 'the string "text"', thrown: 'text' },
    { label: 'undefined', thrown: undefined },
    { label: 'null', thrown: null },
    { label: '0', thrown: 0 },
    {
      label: 'a NamedError error instance',
      thrown: new QueryFailed({ cause: 'x' }),
    },
    { label: 'a plain object { code: 1 }', thrown: { code: 1 } },
  ])(
    '[B-Effect-coreconc01-12] any rejection value is handed to classify unchanged: $label',
    async ({ thrown }) => {
      const pg = airlock<unknown>({ classify: (value) => value });
      const outcome = await run(pg(() => Promise.reject(thrown)));
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && Object.is(outcome.error, thrown)).toBe(true);
    },
  );

  it('[B-Effect-coreconc01-12] the call and classify are each called with exactly one argument and no this', async () => {
    const seen: { who: string; count: number; self: unknown }[] = [];
    function call(this: unknown, ...args: unknown[]): Promise<number> {
      seen.push({ who: 'call', count: args.length, self: this });
      return seen.filter((entry) => entry.who === 'call').length === 1
        ? Promise.resolve(1)
        : Promise.reject(new Error('second'));
    }
    function classify(this: unknown, ...args: unknown[]): QueryFailed {
      seen.push({ who: 'classify', count: args.length, self: this });
      return toQueryFailed(args[0]);
    }
    const pg = airlock({ classify });
    await run(pg(call));
    await run(pg(call));
    expect(seen.filter((entry) => entry.who === 'call')).toEqual([
      { who: 'call', count: 1, self: undefined },
      { who: 'call', count: 1, self: undefined },
    ]);
    expect(seen.filter((entry) => entry.who === 'classify')).toEqual([
      { who: 'classify', count: 1, self: undefined },
    ]);
  });

  it('[new] the failure of an airlocked call fails the enclosing op through use', async () => {
    const c = new Error('boom');
    const log: string[] = [];
    const pg = airlock({ classify: toQueryFailed });
    const main = op<{ errors: QueryFailed }>('main')(async ({ use }) => {
      await use(pg(() => Promise.reject(c)));
      log.push('after use');
      return 1;
    });
    const outcome = await run(main);
    expect(outcome.kind).toBe('failure');
    if (outcome.kind === 'failure') {
      expect(outcome.error).toBeInstanceOf(QueryFailed);
      expect(Object.is(outcome.error.cause, c)).toBe(true);
    }
    expect(log).toEqual([]);
  });

  // ------------------------------------------------------------ invalid and exceptional: classify itself

  it('[new] a classify that throws ends the op as a defect with the thrown value', async () => {
    const m = { code: 1 };
    const pg = airlock<QueryFailed>({
      classify: () => {
        throw m;
      },
    });
    const outcome = await run(pg(() => Promise.reject(new Error('c'))));
    expect(outcome).toEqual({ kind: 'defect', defect: m });
    expect(outcome.kind === 'defect' && outcome.defect === m).toBe(true);
  });

  it('[new] a classify that throws for a synchronous throw of the call is a defect too', async () => {
    const k = new Error('classifier broke');
    const pg = airlock<QueryFailed>({
      classify: () => {
        throw k;
      },
    });
    const outcome = await run(
      pg(() => {
        throw new Error('c');
      }),
    );
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && outcome.defect === k).toBe(true);
  });

  it('[new] building the op calls nothing', () => {
    const call = spy(() => Promise.resolve(1));
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    pg(call.fn);
    expect(call.calls).toHaveLength(0);
    expect(classify.calls).toHaveLength(0);
  });

  it('[new] running the same op twice calls the call twice', async () => {
    const call = spy(() => Promise.resolve(1));
    const target = airlock({ classify: toQueryFailed })(call.fn);
    const first = await run(target);
    const second = await run(target);
    expect(call.calls).toHaveLength(2);
    expect(first.kind).toBe('ok');
    expect(second.kind).toBe('ok');
  });

  // ------------------------------------------------------------ the run's own signal

  it("[B-Effect-coreconc01-13] the call receives the run's own signal", async () => {
    const controller = new AbortController();
    const pg = airlock({ classify: toQueryFailed });
    const outcome = await run(
      pg((signal) => Promise.resolve(signal)),
      {},
      { signal: controller.signal },
    );
    expect(outcome.kind === 'ok' && outcome.value === controller.signal).toBe(true);
  });

  it('[B-Effect-coreconc01-13] no AbortController is allocated per call', async () => {
    const original = globalThis.AbortController;
    let constructed = 0;
    class Counting extends original {
      constructor() {
        super();
        constructed += 1;
      }
    }
    const given = new original();
    globalThis.AbortController = Counting;
    try {
      const target = airlock({ classify: toQueryFailed })(() => Promise.resolve(1));
      for (let index = 0; index < 3; index += 1) {
        await run(target, {}, { signal: given.signal });
      }
      await run(target);
    } finally {
      globalThis.AbortController = original;
    }
    expect(constructed).toBe(0);
  });

  it('[B-Effect-coreconc01-13] aborting the run flips the signal while the call is pending', async () => {
    await withGate<number>(async (gate) => {
      let recorded: AbortSignal | undefined;
      const reason = new Error('R');
      const pg = airlock({ classify: toQueryFailed });
      const controller = new AbortController();
      const running = run(
        pg((signal) => {
          recorded = signal;
          return gate.promise;
        }),
        {},
        { signal: controller.signal },
      );
      await flush();
      controller.abort(reason);
      expect(recorded?.aborted).toBe(true);
      expect(Object.is(recorded?.reason, reason)).toBe(true);
      gate.resolve(1);
      expect(await running).toEqual({ kind: 'aborted', reason });
    }, 0);
  }, 5000);

  // ------------------------------------------------------------ cooperative abort (Q-RP-07)

  it('[B-Effect-coreconc01-61] after an abort the airlock waits for the call to settle, then ends aborted with the reason', async () => {
    await withGate<number>(async (gate) => {
      const reason = new Error('R');
      const classify = spy(toQueryFailed);
      const pg = airlock({ classify: classify.fn });
      const controller = new AbortController();
      const running = run(
        pg(() => gate.promise),
        {},
        { signal: controller.signal },
      );
      const state = track(running);
      await flush();
      controller.abort(reason);
      await turns();
      expect(state.settled()).toBe(false);
      gate.resolve(99);
      const outcome = await running;
      expect(outcome).toEqual({ kind: 'aborted', reason });
      expect(outcome.kind === 'aborted' && outcome.reason === reason).toBe(true);
      expect(classify.calls).toHaveLength(0);
    }, 0);
  }, 5000);

  it('[B-Effect-coreconc01-61] a call that honours the signal ends the op aborted as soon as it rejects with the reason', async () => {
    const reason = new Error('R');
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    const controller = new AbortController();
    const running = run(
      pg((signal) => untilAborted(signal)),
      {},
      { signal: controller.signal },
    );
    await flush();
    controller.abort(reason);
    expect(await running).toEqual({ kind: 'aborted', reason });
    expect(classify.calls).toHaveLength(0);
  }, 5000);

  // Orchestrator ruling 1 (findings.md, phase3 BDD rulings): a non-abort rejection after the abort is classified,
  // the typed failure wins and the abort reason is kept as errors.
  it('[B-Effect-coreconc01-61] a late non-abort rejection after the abort is classified, the failure wins and the reason is errors', async () => {
    await withGate<number>(async (gate) => {
      const reason = new Error('R');
      const late = new Error('late');
      const classify = spy(toQueryFailed);
      const pg = airlock({ classify: classify.fn });
      const controller = new AbortController();
      const seen = await watchUnhandled(async () => {
        const running = run(
          pg(() => gate.promise),
          {},
          { signal: controller.signal },
        );
        await flush();
        controller.abort(reason);
        await flush();
        gate.reject(late);
        const outcome = await running;
        expect(outcome.kind).toBe('failure');
        if (outcome.kind === 'failure') {
          expect(outcome.error).toBeInstanceOf(QueryFailed);
          expect(Object.is(outcome.error.cause, late)).toBe(true);
          expect(outcome.errors).toEqual([reason]);
        }
        expect(classify.calls).toHaveLength(1);
      });
      expect(seen).toEqual([]);
    }, 0);
  }, 5000);

  it('[B-Effect-coreconc01-61] an already aborted signal never invokes the call', async () => {
    const reason = new Error('R');
    const call = spy(() => Promise.resolve(1));
    const classify = spy(toQueryFailed);
    const controller = new AbortController();
    controller.abort(reason);
    const outcome = await run(
      airlock({ classify: classify.fn })(call.fn),
      {},
      { signal: controller.signal },
    );
    expect(outcome).toEqual({ kind: 'aborted', reason });
    expect(call.calls).toHaveLength(0);
    expect(classify.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-61] the abort listener is removed after settlement', async () => {
    const controller = new AbortController();
    const { signal } = controller;
    const pg = airlock({ classify: toQueryFailed });
    expect(abortListenerCount(signal)).toBe(0);
    await run(
      pg(() => Promise.resolve(1)),
      {},
      { signal },
    );
    expect(abortListenerCount(signal)).toBe(0);
    await run(
      pg(() => Promise.reject(new Error('x'))),
      {},
      { signal },
    );
    expect(abortListenerCount(signal)).toBe(0);
  });

  it('[B-Effect-coreconc01-61] the abort listener is removed after an abort as well', async () => {
    const controller = new AbortController();
    const { signal } = controller;
    const reason = new Error('R');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(
      pg((own) => untilAborted(own)),
      {},
      { signal },
    );
    await flush();
    controller.abort(reason);
    expect(await running).toEqual({ kind: 'aborted', reason });
    expect(abortListenerCount(signal)).toBe(0);
  }, 5000);

  it('[B-Effect-coreconc01-61] an abort that is observed before the airlock continues wins over a value already queued', async () => {
    const controller = new AbortController();
    const reason = new Error('R');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(
      pg(() => Promise.resolve(1)),
      {},
      { signal: controller.signal },
    );
    controller.abort(reason);
    const outcome = await running;
    expect(outcome).toEqual({ kind: 'aborted', reason });
    expect(outcome.kind).not.toBe('ok');
  });

  it('[B-Config-coreother01-19] a pending source read that is aborted ends aborted, not as a failure', async () => {
    class ConfigError extends NamedError('ConfigError')<{ cause: unknown }> {}
    const classify = spy((cause: unknown) => new ConfigError({ cause }));
    let received: AbortSignal | undefined;
    const reason = new Error('R');
    const controller = new AbortController();
    const pg = airlock({ classify: classify.fn });
    const running = run(
      pg((signal) => {
        received = signal;
        return untilAborted(signal);
      }),
      {},
      { signal: controller.signal },
    );
    await flush();
    controller.abort(reason);
    expect(await running).toEqual({ kind: 'aborted', reason });
    expect(classify.calls).toHaveLength(0);
    expect(received === controller.signal).toBe(true);
    expect(received?.aborted).toBe(true);
  }, 5000);

  // ------------------------------------------------------------ the module shape (CC-17)

  it('[new] an airlock is reusable and classifies each call independently', async () => {
    const pg = airlock<PgError>({
      classify: (thrown) =>
        thrown === 'reset'
          ? new ConnectionLost({ cause: thrown })
          : new QueryFailed({ cause: thrown }),
    });
    const first = await run(pg(() => Promise.reject('reset')));
    const second = await run(pg(() => Promise.reject(new Error('syntax'))));
    expect(first.kind === 'failure' && first.error instanceof ConnectionLost).toBe(true);
    expect(second.kind === 'failure' && second.error instanceof QueryFailed).toBe(true);
  });

  it('[new] an inline airlock covers a one-off call (the migration target of Effect.tryPromise)', async () => {
    const received: { abortSignal: AbortSignal }[] = [];
    let failNext = false;
    const sdk = {
      send(_cmd: string, options: { abortSignal: AbortSignal }): Promise<string> {
        received.push(options);
        return failNext ? Promise.reject(new Error('denied')) : Promise.resolve('sent');
      },
    };
    const controller = new AbortController();
    const build = () =>
      airlock({
        classify: (thrown: unknown) => new AwsCallFailed({ cause: thrown }),
      })((signal) => sdk.send('cmd', { abortSignal: signal }));
    expect(await run(build(), {}, { signal: controller.signal })).toEqual({
      kind: 'ok',
      value: 'sent',
    });
    expect(received[0]?.abortSignal === controller.signal).toBe(true);
    failNext = true;
    const outcome = await run(build(), {}, { signal: controller.signal });
    expect(outcome.kind === 'failure' && outcome.error instanceof AwsCallFailed).toBe(true);
  });

  it('[new] a callback-style library is wrapped by a promise that wires the signal', async () => {
    type Handler = (error: Error) => void;
    const requests: { readonly fail: (error: Error) => void }[] = [];
    const fakeHttp = {
      request(options: { signal: AbortSignal }, _done: (body: string) => void) {
        let onError: Handler = () => {};
        options.signal.addEventListener(
          'abort',
          () => {
            onError(options.signal.reason as Error);
          },
          { once: true },
        );
        requests.push({
          fail: (error) => {
            onError(error);
          },
        });
        return {
          on(_event: 'error', handler: Handler): void {
            onError = handler;
          },
        };
      },
    };
    const pg = airlock({ classify: toQueryFailed });
    const wrap = pg(
      (signal) =>
        new Promise<string>((resolve, reject) => {
          const req = fakeHttp.request({ signal }, resolve);
          req.on('error', reject);
        }),
    );
    const controller = new AbortController();
    const running = run(wrap, {}, { signal: controller.signal });
    await flush();
    controller.abort();
    const aborted = await running;
    expect(aborted.kind).toBe('aborted');
    expect(aborted.kind === 'aborted' && aborted.reason === controller.signal.reason).toBe(true);
    const second = run(wrap);
    await flush();
    const broken = new Error('socket hang up');
    requests[1]?.fail(broken);
    const outcome = await second;
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && Object.is(outcome.error.cause, broken)).toBe(true);
  }, 5000);

  it('[new] the call may be synchronous code such as reading a file with a sync API', async () => {
    const pg = airlock({ classify: toQueryFailed });
    const first = await run(pg(() => JSON.parse('{"a":1}') as unknown));
    const second = await run(pg(() => JSON.parse('{') as unknown));
    expect(first).toEqual({ kind: 'ok', value: { a: 1 } });
    expect(second.kind).toBe('failure');
    expect(second.kind === 'failure' && second.error.cause instanceof SyntaxError).toBe(true);
  });

  // ------------------------------------------------------------ type level

  it('[new] an explicit exported union is checked against classify by assignment', () => {
    const pg: Airlock<PgError> = airlock({ classify: toQueryFailed });
    const wide: Airlock<PgError> = airlock<PgError>({
      classify: (thrown) =>
        thrown === 'x' ? new ConnectionLost({ cause: thrown }) : toQueryFailed(thrown),
    });
    typeOnly(() => {
      // @ts-expect-error a class outside PgError is not assignable
      const bad: Airlock<PgError> = airlock({
        classify: (thrown: unknown) => new Unrelated({ cause: thrown }),
      });
      expectType<Airlock<PgError>>()(bad);
      expectType<Op<number, PgError>>()(pg(() => 1));
    });
    expect(typeof wide).toBe('function');
  });

  it('[new] classify is required and must be a function', () => {
    typeOnly(() => {
      // @ts-expect-error classify is required
      airlock();
      // @ts-expect-error classify is required
      airlock({});
      // @ts-expect-error classify must be a function
      airlock({ classify: 'x' });
    });
    expect(typeof airlock({ classify: toQueryFailed })).toBe('function');
  });

  it('[new] the call must take at most the signal and return a value or a promise', () => {
    const pg = airlock({ classify: toQueryFailed });
    typeOnly(() => {
      pg((signal) => Promise.resolve(signal.aborted));
      pg(() => 1);
      // @ts-expect-error a required second parameter is not allowed
      pg((_signal, _extra: number) => 1);
      // @ts-expect-error the call must be a function
      pg(42);
    });
    expect(typeof pg).toBe('function');
  });
});
