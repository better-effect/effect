/*
Feature: core/run
  As an application author
  I want one runner, run, that always resolves with what happened
  So that the edge of a program switches on a plain outcome and never needs try/catch

  Phase 3 rewrite (T-606). Replaces the phase 2 pair run / runOrThrow. Governing rules: DL-27 (never throws; one runner), DV-01, DV-02, DV-03, DV-04, CC-01, G2 section 3.2 interface 1 and RT-01 (presented, not yet confirmed by the user), QS-19, QS-29, CF-01, CF-02, CF-04; D-36 / Q-U-P02-11 (run(op) without deps kept); V-31 (the name RunContext is kept).
  The defect kind carries its object in the field `defect` (DL-62 closes CF-04 on the core.d.ts spelling); the lost endings are the field `errors` (DL-46); `Result` is the only result type (DL-62). A body that ignores an abort and then returns keeps its value (Q-RP-09).
  Shapes: run resolves exactly one of
    { kind: 'ok', value }
    { kind: 'failure', error }
    { kind: 'defect', defect }
    { kind: 'aborted', reason }
  and a failure, defect or aborted outcome carries an optional `errors` array that is absent when nothing was lost.
  The internal op call protocol (calling an op directly gives Promise<Result>, with defects and aborts as rejections) is not the public edge; it is described in the op feature.
  Fixtures: class NotFound extends NamedError('NotFound')<{ message: string; id: string }> {}.
  Helpers (RED-SPEC): a gate (a promise plus open and reject handles), a manual clock, a counting AbortSignal listener probe, an unhandled-rejection probe collecting process-level "unhandledRejection" events. Every scenario that has a body ignoring its signal opens its gate before the end, so no spec can hang.
  Ledger statements for B-Effect-coreconc01-06, B-Effect-coreconc01-58 and B-Result-coreother04-04 are pre-propagation (they name runOrThrow, OpFailure and "waits forever"): the scenarios below state the phase 3 behaviour with the same row ids.

  # ---------------------------------------------------------------- ok, failure, defect

  @B-Effect-coreconc01-06 @DL-27 @phase3 @upstream:Effect.test.ts:383
  Scenario: run resolves the value as an ok outcome
    # ledger pre-propagation: the row says `await runOrThrow(op, deps)` resolves to 1
    Given an op whose body returns 1
    When I await run(op, {})
    Then the result is { kind: 'ok', value: 1 }
    And the result has no key named "error" and no key named "errors"

  @B-Effect-coreconc01-06 @D-36 @DL-27 @phase3
  Scenario: run drives the op call and reshapes its result
    Given an op needing deps { n: number } that returns deps.n * 2
    When I call run(op, { n: 4 }, ctx) and, separately, op({ n: 4 }, ctx) with the same ctx
    Then run resolves { kind: 'ok', value: 8 }
    And the direct call resolves the internal result { kind: 'ok', value: 8 }
    And the context seen by the body is the same object in both calls

  @B-Effect-coreconc01-06 @D-36 @Q-U-P02-11 @DL-27 @phase3
  Scenario: run without deps when none are required
    Given an op built by op('run-40')(async () => "x")
    When I call run(op)
    Then it resolves { kind: 'ok', value: "x" }
    And the body saw an empty deps object (no property keys)

  @B-Effect-coreconc01-06 @DL-27 @phase3
  Scenario: extra keys in deps are accepted
    Given an op typed with deps { a: number } that returns deps.a
    When I call run(op, { a: 1, b: "extra" })
    Then it resolves { kind: 'ok', value: 1 }
    And the body can still read deps.b through a cast

  @B-Effect-coreconc01-06 @D-36 @DL-27 @phase3
  Scenario: a hand-written function is run like any op
    Given the function (deps, ctx) => Promise.resolve(ok(deps.v + 1))
    When I call run(fn, { v: 1 })
    Then it resolves { kind: 'ok', value: 2 }

  @B-Effect-coreconc01-06 @D-36 @DL-27 @DV-01 @phase3
  Scenario: a typed failure resolves as a failure outcome with the very error object
    Given an op returning fail(f) with f = new NotFound({ message: "nope", id: "1" })
    When I call run(op)
    Then it resolves { kind: 'failure', error: f } and error is f (Object.is)
    And the promise did not reject

  @B-Effect-coreconc01-06 @DL-27 @phase3
  Scenario Outline: any value can be the failure
    Given an op returning fail(<failure>)
    When I call run(op)
    Then it resolves { kind: 'failure', error: <failure> } with exactly that value

    Examples:
      | failure              |
      | "text"               |
      | 0                    |
      | undefined            |
      | { code: 1 }          |

  @B-Result-coreother04-04 @DL-27 @CF-02 @phase3 @upstream:Result.test.ts:178
  Scenario: a typed failure is never wrapped, there is no OpFailure
    Given an op failing with f = new NotFound({ message: "no such user", id: "7" })
    When I await run(op) and look at the outcome
    Then the outcome is { kind: 'failure', error: f } and outcome.error is f (Object.is)
    And outcome.error.name is "NotFound" and its message is "no such user"
    And nothing was thrown
    # the message format "NotFound: no such user" (core-A4) moves to the expectOk assertion of the test package (T-715)

  @B-Result-coreother04-04 @DL-27 @CF-02 @phase3 @upstream:Result.test.ts:186
  Scenario: a Result unwrapped by hand throws whatever the caller throws
    Given r = err(f) with f = new NotFound({ message: "x", id: "1" })
    And a body that does "if (r.kind !== 'ok') throw r.error"
    When I await run(op)
    Then it resolves { kind: 'defect', defect: f } with the identical object
    # the failing branch of a Result is turned into a typed failure with fail(r.error), not by throwing

  @B-Result-coreother04-04 @DL-27 @D-01 @phase3
  Scenario: settle at the edge reports the same four kinds as run
    Given an op ending in the typed failure f
    When I await run(settle(op))
    Then it resolves { kind: 'ok', value: { kind: 'failure', error: f } }
    And no exception and no wrapper object was involved

  @B-Result-coreother04-04 @DL-27 @phase3 @cross-check
  Scenario: a validation failure of another unit surfaces as the error of the failure outcome
    # owned by the outcome unit (B-SchemaParser-schema05-04), restated only to fix the contract of run
    Given an op that fails with a parse-error-like NamedError failure p
    When I await run(op)
    Then it resolves { kind: 'failure', error: p } with p identical

  @B-Effect-coreconc01-06 @DV-03 @DL-27 @CC-01 @phase3
  Scenario: a thrown Error resolves as a defect with the same object and its original stack
    Given an op whose body throws e = new Error("boom") from a function named explodeHere
    When I await run(op)
    Then it resolves { kind: 'defect', defect: e } and defect is e (Object.is)
    And error.stack still contains "explodeHere"
    And the outcome is not a wrapper of any kind

  @B-Effect-coreconc01-06 @DV-03 @DL-27 @phase3
  Scenario Outline: a thrown value that is not an Error is kept as it is
    Given an op whose body throws <thrown>
    When I await run(op)
    Then it resolves { kind: 'defect', defect: <thrown> } with exactly that value (Object.is)

    Examples:
      | thrown                     |
      | the object { message: "boom" } |
      | the string "late"          |
      | undefined                  |
      | null                       |
      | 0                          |
      | a frozen plain object      |

  @B-Effect-coreconc01-06 @DL-27 @DV-01 @phase3
  Scenario: a hand-written op that throws synchronously still resolves a defect
    Given the function () => { throw new Error("sync") } used as an op
    When I call run(fn) without awaiting
    Then the call returns a Promise and does not throw
    And awaiting it resolves { kind: 'defect', defect } with that very Error

  @B-Effect-coreconc01-06 @DL-27 @DV-01 @phase3
  Scenario: a hand-written op that returns a rejected promise resolves a defect
    Given the function () => Promise.reject(d) with d = { code: "rejected" }
    When I await run(fn)
    Then it resolves { kind: 'defect', defect: d } with the identical object

  @new @DL-27 @DV-01 @QS-29 @phase3
  Scenario Outline: the promise of run never rejects, whatever the ending
    Given an op that ends <ending>
    When I call run(op) and attach both a fulfilment and a rejection handler
    Then only the fulfilment handler is called
    And its value has kind "<kind>"
    And the unhandled-rejection probe collected nothing

    Examples:
      | ending                               | kind    |
      | with the value 1                     | ok      |
      | with fail("e")                       | failure |
      | by throwing new Error("d")           | defect  |
      | because the caller aborted with "a"  | aborted |

  # ---------------------------------------------------------------- abort

  @B-Effect-coreconc02-13 @DL-27 @phase3 @upstream:Fiber.test.ts:401
  Scenario: an already aborted signal never starts the body
    Given a controller aborted with reason R before the call and a body spy
    When I call run(op, {}, { signal })
    Then it resolves { kind: 'aborted', reason: R } with reason identical to R
    And the spy was never called

  @B-Effect-coreconc02-13 @DL-27 @phase3
  Scenario: an already aborted signal without an explicit reason gives the platform AbortError
    Given controller.abort() with no argument
    When I call run(op, {}, { signal })
    Then it resolves { kind: 'aborted', reason } and reason is signal.reason, a DOMException named "AbortError"

  @B-Effect-coreconc02-13 @DL-27 @phase3
  Scenario: settle sees the same early abort as aborted
    Given the aborted signal and settle(op)
    When I run settle(op) with that context
    Then the value is { kind: 'aborted', reason: R } and the body was never called
    # the spawn half of this row (a child aborted before its first turn, parent settles ok) lives in the scope unit

  @B-Effect-coreconc01-58 @DL-17 @DV-06 @CC-02 @phase3 @upstream:Effect.test.ts:2670
  Scenario: aborting while the body waits in an abort-aware step resolves aborted with the same reason object
    # ledger pre-propagation: the row says "waits forever"; the phase 3 reading is an abort-aware wait (use of a sub-op that waits on its signal)
    Given an op whose body awaits use(waiter) where waiter waits until its own signal aborts, and the run's signal is tied to a controller
    When the run has started and I call controller.abort(reason) with reason = new Error("stop")
    Then the run resolves { kind: 'aborted', reason } with reason identical to the given Error
    And settle of the same op gives { kind: 'aborted', reason } as well

  @B-Effect-coreconc01-58 @DL-17 @DV-06 @CC-02 @phase3
  Scenario: aborting while sleeping on the clock resolves aborted and leaves no timer
    Given a body that awaits sleep(60_000) on a manual clock and the run's controller
    When controller.abort("stop") is called and no clock time passes
    Then the run resolves { kind: 'aborted', reason: "stop" }
    And the manual clock has no pending timers afterwards

  @B-Effect-coreconc01-58 @DL-17 @DV-06 @CC-02 @Q-RP-09 @phase3
  Scenario: a body that ignores the abort keeps the run pending until the body settles
    Given a gate and a body that awaits the gate without looking at its signal and then returns "late"
    And a controller on the run
    When the run has started and the controller aborts with "stop"
    Then after ten event-loop turns the run's promise is still pending
    When the test opens the gate
    Then the run resolves { kind: 'ok', value: "late" }
    # the body kept its value because it never noticed the abort (Q-RP-09); the bound on such a wait is scope abandonAfter, not run

  @B-Effect-coreconc01-58 @DL-17 @DV-06 @CC-02 @phase3
  Scenario: a body that ignores the abort and then fails ends as a defect, the abort reason is kept as lost
    Given a gate and a body that awaits the gate without looking at its signal and then throws d = new Error("late failure")
    And a controller on the run
    When the controller aborts with "stop" and then the test rejects the gate with d
    Then the run resolves { kind: 'defect', defect: d }
    And errors contains "stop"

  @B-Effect-coreconc01-58 @DL-27 @phase3
  Scenario: the signal given to run is handed to the body unchanged
    Given a body returning its signal
    When I run it with ctx = { signal }
    Then the value is the same signal object (Object.is)

  @B-Effect-coreconc01-58 @S-core-09 @phase3
  Scenario: finishing a run removes the listeners it added
    Given a long-lived signal with a listener counter and an op that sleeps briefly on a manual clock
    When the run ends with an ok outcome
    Then the counter shows zero listeners
    And the same holds after a run that ends failure, defect and aborted

  @B-scope-misc02-02 @DL-15 @DL-27 @phase3
  Scenario: a cleanup that throws while the run is being aborted resolves a defect with that error
    Given a body that holds "await using" a resource whose dispose throws c = new Error("cleanup-broke")
    And the body waits on its signal inside that block
    When the controller aborts with "halt"
    Then the run resolves { kind: 'defect', defect: c }
    And errors contains "halt"
    And a test that awaits the run sees the defect without any extra listener on the process

  # ---------------------------------------------------------------- precedence and errors

  @new @QS-19 @DL-15 @DV-04 @CC-01 @phase3
  Scenario: defect beats failure beats abort, the others are kept in errors
    Given all of three children on a manual clock: child A fails with "f" at 10 ms, child B throws d = new Error("bug") at 20 ms, child C waits on its signal
    And a controller on the run that aborts with "halt" at 5 ms
    When the clock advances by 20 ms
    Then the run resolves { kind: 'defect', defect: d }
    And errors holds exactly the two values "f" and "halt" (compared as a set)
    And the same op without the throwing child resolves { kind: 'failure', error: "f" } with errors holding "halt"
    And the same op with only the abort resolves { kind: 'aborted', reason: "halt" } with no errors key

  @new @DV-02 @DL-27 @phase3
  Scenario: the outcome is flat, there is no cause tree
    Given an op that fails with "e" while its cleanup also throws c = new Error("c")
    When I await run(op)
    Then the outcome keys are exactly "kind", "defect" and "errors"
    And outcome.defect is c and outcome.errors is a plain array holding "e"
    And the outcome has no key named "cause" and no nested outcome object

  # ---------------------------------------------------------------- removed names

  @B-Result-coreother04-04 @DL-27 @CF-02 @phase3
  Scenario: the run module exports run only
    When the module namespace of the run source file is read
    Then Object.keys of it is ["run"]
    And neither runOrThrow nor OpFailure nor TYPED_FAILURE_MESSAGE is a key

  # ---------------------------------------------------------------- types

  @new @DL-27 @QS-29 @phase3
  Scenario: run without deps for an op that needs deps is a type error
    Given an op typed with deps { db: Db }
    Then run(op) is a compile error
    And run(op, {}) is a compile error because "db" is missing
    And run(op, { db }) compiles and has the type Promise of Result of the op's value and failures

  @new @D-36 @Q-U-P02-11 @phase3
  Scenario: run without deps compiles when the empty object satisfies the deps type
    Given an op typed with deps {} and an op typed with the optional deps { log?: Logger }
    Then run(op) compiles for both
    And run(op, {}) compiles for both

  @new @DL-27 @phase3
  Scenario: a value that is not an op cannot be run
    Then run(42) and run("x") and run(undefined) are compile errors

Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- failures and defects may be any value */
import { describe, expect, it } from '@rstest/core';
import { all } from '../src/all.ts';
import { op } from '../src/op.ts';
import { settle } from '../src/outcome.ts';
import { err, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import type { Op, RunContext } from '../src/types.ts';
import { expectType, typeOnly } from './support/expect-type.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';
import { deferred } from './support/deferred.ts';

class NotFound extends NamedError('NotFound')<{
  message: string;
  id: string;
}> {}

/** Cooperative scenarios must never hang: a spec-level limit in ms. */
const COOPERATIVE_TIMEOUT = 3000;
const TURNS = 10;

/** An op that fails with the given value (typed as unknown so any failure shape can be used). */
function failing(failure: unknown): Op<never, unknown, object> {
  return op<{ errors: unknown }>('run-311')(async ({ fail }) => {
    await Promise.resolve();
    return fail(failure);
  });
}

function lookup(failure: NotFound): Result<number, NotFound> {
  return err(failure);
}

/** A resource whose disposal rejects with the given error; touch() marks it as used. */
function brokenResource(error: unknown): AsyncDisposable & { touch(): void } {
  return {
    [Symbol.asyncDispose]: (): Promise<void> => Promise.reject(error),
    touch: (): void => undefined,
  };
}

/** An op that throws the given value after one turn. */
function throwing(thrown: unknown): Op<never, never, object> {
  return op('run-331')<never>(async () => {
    await Promise.resolve();
    throw thrown;
  });
}

/** Rejects with the signal's reason once it aborts (an abort-aware wait). */
function untilAborted(signal: AbortSignal): Promise<never> {
  const waiting = deferred<never>();
  if (signal.aborted) {
    waiting.reject(signal.reason);
  } else {
    signal.addEventListener(
      'abort',
      () => {
        waiting.reject(signal.reason);
      },
      { once: true },
    );
  }
  return waiting.promise;
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

async function turns(count = TURNS): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await flush();
  }
}

/** Tracks whether a promise has settled, without handling its rejection away. */
function watch<T>(promise: Promise<T>): { readonly isSettled: () => boolean } {
  let settled = false;
  void promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  return { isSettled: () => settled };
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

function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value).sort() : [];
}

function expectDefect(outcome: Result<unknown, unknown>, error: unknown): void {
  expect(outcome.kind).toBe('defect');
  expect(outcome.kind === 'defect' && Object.is(outcome.defect, error)).toBe(true);
}

describe('core/run', () => {
  // ---------------------------------------------------------------- ok, failure, defect

  it('[B-Effect-coreconc01-06] run resolves the value as an ok outcome', async () => {
    const one = op('one')(async () => Promise.resolve(1));
    const outcome = await run(one, {});
    expect(outcome).toEqual({ kind: 'ok', value: 1 });
    expect('error' in outcome).toBe(false);
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc01-06] run drives the op call and reshapes its result', async () => {
    const seen: unknown[] = [];
    const doubled = op<{ deps: { n: number } }>('doubled')(async ({ deps }) => {
      await Promise.resolve();
      return deps.n * 2;
    });
    const spy: Op<number, never, { n: number }> = async (deps, ctx) => {
      seen.push(ctx);
      return doubled(deps, ctx);
    };
    const ctx: RunContext = {};
    const viaRun = await run(spy, { n: 4 }, ctx);
    const direct = await spy({ n: 4 }, ctx);
    expect(viaRun).toEqual({ kind: 'ok', value: 8 });
    expect(direct).toEqual({ kind: 'ok', value: 8 });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(ctx);
    expect(seen[1]).toBe(ctx);
  });

  it('[B-Effect-coreconc01-06] run without deps when none are required', async () => {
    let seenDeps: object | undefined;
    const bare = op('bare')(async ({ deps }) => {
      seenDeps = deps;
      return Promise.resolve('x');
    });
    expect(await run(bare)).toEqual({ kind: 'ok', value: 'x' });
    expect(seenDeps).toBeDefined();
    expect(Object.keys(seenDeps ?? { sentinel: true })).toEqual([]);
  });

  it('[B-Effect-coreconc01-06] extra keys in deps are accepted', async () => {
    let extra: unknown;
    const reader = op<{ deps: { a: number } }>('reader')(async ({ deps }) => {
      extra = Reflect.get(deps, 'b');
      return Promise.resolve(deps.a);
    });
    const given = { a: 1, b: 'extra' };
    expect(await run(reader, given)).toEqual({ kind: 'ok', value: 1 });
    expect(extra).toBe('extra');
  });

  it('[B-Effect-coreconc01-06] a hand-written function is run like any op', async () => {
    const fn: Op<number, never, { v: number }> = (deps) => Promise.resolve(ok(deps.v + 1));
    expect(await run(fn, { v: 1 })).toEqual({ kind: 'ok', value: 2 });
  });

  it('[B-Effect-coreconc01-06] a typed failure resolves as a failure outcome with the very error object', async () => {
    const failure = new NotFound({ message: 'nope', id: '1' });
    const failed = op<{ errors: NotFound }>('failed')(async ({ fail }) => {
      await Promise.resolve();
      return fail(failure);
    });
    const outcome = await run(failed);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && Object.is(outcome.error, failure)).toBe(true);
    expect(keysOf(outcome)).toEqual(['error', 'kind']);
  });

  const failureRows: readonly (readonly [string, unknown])[] = [
    ['"text"', 'text'],
    ['0', 0],
    ['undefined', undefined],
    ['{ code: 1 }', { code: 1 }],
  ];

  it.each(failureRows)(
    '[B-Effect-coreconc01-06] any value can be the failure: %s',
    async (_label, failure) => {
      const outcome = await run(failing(failure));
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && Object.is(outcome.error, failure)).toBe(true);
    },
  );

  it('[B-Result-coreother04-04] a typed failure is never wrapped, there is no OpFailure', async () => {
    const failure = new NotFound({ message: 'no such user', id: '7' });
    const failed = op<{ errors: NotFound }>('failed')(async ({ fail }) => {
      await Promise.resolve();
      return fail(failure);
    });
    const outcome = await run(failed);
    expect(outcome).toEqual({ kind: 'failure', error: failure });
    if (outcome.kind === 'failure') {
      expect(Object.is(outcome.error, failure)).toBe(true);
      expect(outcome.error.name).toBe('NotFound');
      expect(outcome.error.message).toBe('no such user');
    } else {
      expect.unreachable('expected a failure outcome');
    }
  });

  it('[B-Result-coreother04-04] a Result unwrapped by hand throws whatever the caller throws', async () => {
    const failure = new NotFound({ message: 'x', id: '1' });
    const r = lookup(failure);
    const unwrapping = op('unwrapping')(async () => {
      await Promise.resolve();
      if (r.kind === 'failure') throw r.error;
      return 1;
    });
    expectDefect(await run(unwrapping), failure);
  });

  it('[B-Result-coreother04-04] settle at the edge reports the same four kinds as run', async () => {
    const failure = new NotFound({ message: 'absent', id: '3' });
    const failed = op<{ errors: NotFound }>('failed')(async ({ fail }) => {
      await Promise.resolve();
      return fail(failure);
    });
    const outcome = await run(settle(failed), {});
    expect(outcome).toEqual({
      kind: 'ok',
      value: { kind: 'failure', error: failure },
    });
    const inner = outcome.kind === 'ok' ? outcome.value : undefined;
    expect(inner?.kind === 'failure' && Object.is(inner.error, failure)).toBe(true);
  });

  it('[B-Result-coreother04-04] a validation failure of another unit surfaces as the error of the failure outcome', async () => {
    class ParseProblem extends NamedError('ParseProblem')<{
      message: string;
      path: string;
    }> {}
    const problem = new ParseProblem({ message: 'bad field', path: 'a.b' });
    const outcome = await run(failing(problem));
    expect(outcome).toEqual({ kind: 'failure', error: problem });
    expect(outcome.kind === 'failure' && Object.is(outcome.error, problem)).toBe(true);
  });

  it('[B-Effect-coreconc01-06] a thrown Error resolves as a defect with the same object and its original stack', async () => {
    const boom = new Error('boom');
    const stackAtCreation = boom.stack;
    const crashing = op('crashing')<never>(async () => {
      await Promise.resolve();
      throw boom;
    });
    const outcome = await run(crashing);
    expectDefect(outcome, boom);
    expect(
      outcome.kind === 'defect' && outcome.defect instanceof Error ? outcome.defect.stack : '',
    ).toBe(stackAtCreation);
    expect(keysOf(outcome)).toEqual(['defect', 'kind']);
  });

  const thrownRows: readonly (readonly [string, () => unknown])[] = [
    ['the object { message: "boom" }', () => ({ message: 'boom' })],
    ['the string "late"', () => 'late'],
    ['undefined', () => undefined],
    ['null', () => null],
    ['0', () => 0],
    ['a frozen plain object', () => Object.freeze({ frozen: true })],
  ];

  it.each(thrownRows)(
    '[B-Effect-coreconc01-06] a thrown value that is not an Error is kept as it is: %s',
    async (_label, make) => {
      const thrown = make();
      expectDefect(await run(throwing(thrown)), thrown);
    },
  );

  it('[B-Effect-coreconc01-06] a hand-written op that throws synchronously still resolves a defect', async () => {
    const boom = new Error('sync');
    const fn: Op<never, never, object> = () => {
      throw boom;
    };
    let returned: Promise<unknown> | undefined;
    let threwSync = false;
    try {
      returned = run(fn);
    } catch {
      threwSync = true;
    }
    expect(threwSync).toBe(false);
    expect(returned).toBeInstanceOf(Promise);
    expectDefect(await run(fn), boom);
  });

  it('[B-Effect-coreconc01-06] a hand-written op that returns a rejected promise resolves a defect', async () => {
    const rejected = { code: 'rejected' };
    const fn: Op<never, never, object> = () => Promise.reject(rejected);
    expectDefect(await run(fn), rejected);
  });

  const endings: readonly (readonly [string, () => Op<unknown, unknown, object>, string])[] = [
    ['with the value 1', () => op('run-595')(async () => Promise.resolve(1)), 'ok'],
    ['with fail("e")', () => failing('e'), 'failure'],
    ['by throwing new Error("d")', () => throwing(new Error('d')), 'defect'],
  ];

  it.each(endings)(
    '[new] the promise of run never rejects, whatever the ending: %s',
    async (_label, make, kind) => {
      const seen: unknown[] = [];
      const rejections: unknown[] = [];
      const unhandled = await watchUnhandled(async () => {
        await run(make()).then(
          (value) => {
            seen.push(value);
          },
          (reason: unknown) => {
            rejections.push(reason);
          },
        );
      });
      expect(rejections).toEqual([]);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ kind });
      expect(unhandled).toEqual([]);
    },
  );

  it('[new] the promise of run never rejects, whatever the ending: because the caller aborted with "a"', async () => {
    const controller = new AbortController();
    controller.abort('a');
    const seen: unknown[] = [];
    const rejections: unknown[] = [];
    const unhandled = await watchUnhandled(async () => {
      await run(
        op('run-629')(async () => Promise.resolve(1)),
        {},
        { signal: controller.signal },
      ).then(
        (value) => {
          seen.push(value);
        },
        (reason: unknown) => {
          rejections.push(reason);
        },
      );
    });
    expect(rejections).toEqual([]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: 'aborted' });
    expect(unhandled).toEqual([]);
  });

  // ---------------------------------------------------------------- abort

  it('[B-Effect-coreconc02-13] an already aborted signal never starts the body', async () => {
    const reason = new Error('R');
    const controller = new AbortController();
    controller.abort(reason);
    let calls = 0;
    const target = op('target')(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const outcome = await run(target, {}, { signal: controller.signal });
    expect(outcome).toEqual({ kind: 'aborted', reason });
    expect(outcome.kind === 'aborted' && Object.is(outcome.reason, reason)).toBe(true);
    expect(calls).toBe(0);
  });

  it('[B-Effect-coreconc02-13] an already aborted signal without an explicit reason gives the platform AbortError', async () => {
    const controller = new AbortController();
    controller.abort();
    const target = op('target')(async () => Promise.resolve(1));
    const outcome = await run(target, {}, { signal: controller.signal });
    expect(outcome.kind).toBe('aborted');
    const reason = outcome.kind === 'aborted' ? outcome.reason : undefined;
    expect(Object.is(reason, controller.signal.reason)).toBe(true);
    expect(reason).toBeInstanceOf(DOMException);
    expect(reason instanceof DOMException ? reason.name : undefined).toBe('AbortError');
  });

  it('[B-Effect-coreconc02-13] settle sees the same early abort as aborted', async () => {
    const reason = new Error('R');
    const controller = new AbortController();
    controller.abort(reason);
    let calls = 0;
    const target = op('target')(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const outcome = await run(settle(target), {}, { signal: controller.signal });
    expect(outcome).toEqual({ kind: 'ok', value: { kind: 'aborted', reason } });
    expect(calls).toBe(0);
  });

  it(
    '[B-Effect-coreconc01-58] aborting while the body waits in an abort-aware step resolves aborted with the same reason object',
    async () => {
      const waiter = op('waiter')<never>(async ({ signal }) => untilAborted(signal));
      const waiting = op('waiting')(async ({ use }) => use(waiter));
      const reason = new Error('stop');
      const controller = new AbortController();
      const running = run(waiting, {}, { signal: controller.signal });
      const settled = run(settle(waiting), {}, { signal: controller.signal });
      await flush();
      controller.abort(reason);
      const outcome = await running;
      expect(outcome).toEqual({ kind: 'aborted', reason });
      expect(outcome.kind === 'aborted' && Object.is(outcome.reason, reason)).toBe(true);
      expect(await settled).toEqual({
        kind: 'ok',
        value: { kind: 'aborted', reason },
      });
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[B-Effect-coreconc01-58] aborting while sleeping on the clock resolves aborted and leaves no timer',
    async () => {
      const clock = manualClock();
      const sleeper = op('sleeper')(async ({ sleep }) => {
        await sleep(60_000);
        return 1;
      });
      const controller = new AbortController();
      const running = run(sleeper, {}, { signal: controller.signal, clock });
      await flush();
      expect(clock.pending()).toBe(1);
      controller.abort('stop');
      expect(await running).toEqual({ kind: 'aborted', reason: 'stop' });
      expect(clock.pending()).toBe(0);
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[B-Effect-coreconc01-58] a body that ignores the abort keeps the run pending until the body settles',
    async () => {
      const gate = deferred<string>();
      const ignoring = op('ignoring')(async () => gate.promise.then(() => 'late'));
      const controller = new AbortController();
      const running = run(ignoring, {}, { signal: controller.signal });
      const state = watch(running);
      try {
        await flush();
        controller.abort('stop');
        await turns();
        expect(state.isSettled()).toBe(false);
      } finally {
        gate.resolve('open');
      }
      expect(await running).toEqual({ kind: 'ok', value: 'late' });
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[B-Effect-coreconc01-58] a body that ignores the abort and then fails ends as a defect, the abort reason is kept as lost',
    async () => {
      const gate = deferred<string>();
      const late = new Error('late failure');
      const ignoring = op('ignoring')<string>(async () => gate.promise);
      const controller = new AbortController();
      const running = run(ignoring, {}, { signal: controller.signal });
      await flush();
      controller.abort('stop');
      gate.reject(late);
      const outcome = await running;
      expectDefect(outcome, late);
      expect(outcome.kind === 'defect' ? outcome.errors : undefined).toContain('stop');
    },
    COOPERATIVE_TIMEOUT,
  );

  it('[B-Effect-coreconc01-58] the signal given to run is handed to the body unchanged', async () => {
    const echo = op('echo')(async ({ signal }) => Promise.resolve(signal));
    const controller = new AbortController();
    const outcome = await run(echo, {}, { signal: controller.signal });
    expect(outcome.kind).toBe('ok');
    expect(outcome.kind === 'ok' ? outcome.value : undefined).toBe(controller.signal);
  });

  it(
    '[B-Effect-coreconc01-58] finishing a run removes the listeners it added',
    async () => {
      const clock = manualClock();
      const brief = op('brief')(async ({ sleep }) => {
        await sleep(10);
        return 'done';
      });
      const okController = new AbortController();
      const running = run(brief, {}, { signal: okController.signal, clock });
      await flush();
      await clock.advance(10);
      expect(await running).toEqual({ kind: 'ok', value: 'done' });
      expect(abortListenerCount(okController.signal)).toBe(0);

      const failController = new AbortController();
      const failed = op<{ errors: string }>('failed')(async ({ sleep, fail }) => {
        await sleep(10);
        return fail('e');
      });
      const failedRun = run(failed, {}, { signal: failController.signal, clock });
      await flush();
      await clock.advance(10);
      expect((await failedRun).kind).toBe('failure');
      expect(abortListenerCount(failController.signal)).toBe(0);

      const defectController = new AbortController();
      const crashing = op('crashing')<never>(async ({ sleep }) => {
        await sleep(10);
        throw new Error('d');
      });
      const defectRun = run(crashing, {}, { signal: defectController.signal, clock });
      await flush();
      await clock.advance(10);
      expect((await defectRun).kind).toBe('defect');
      expect(abortListenerCount(defectController.signal)).toBe(0);

      const abortController = new AbortController();
      const sleeper = op('sleeper')(async ({ sleep }) => {
        await sleep(60_000);
        return 1;
      });
      const abortedRun = run(sleeper, {}, { signal: abortController.signal, clock });
      await flush();
      abortController.abort('a');
      expect((await abortedRun).kind).toBe('aborted');
      expect(abortListenerCount(abortController.signal)).toBe(0);
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[B-scope-misc02-02] a cleanup that throws while the run is being aborted resolves a defect with that error',
    async () => {
      const cleanupError = new Error('cleanup-broke');
      const holding = op('holding')<never>(async ({ signal }) => {
        await using guard = brokenResource(cleanupError);
        guard.touch();
        return await untilAborted(signal);
      });
      const controller = new AbortController();
      const unhandled = await watchUnhandled(async () => {
        const running = run(holding, {}, { signal: controller.signal });
        await flush();
        controller.abort('halt');
        const outcome = await running;
        expectDefect(outcome, cleanupError);
        expect(outcome.kind === 'defect' ? outcome.errors : undefined).toContain('halt');
      });
      expect(unhandled).toEqual([]);
    },
    COOPERATIVE_TIMEOUT,
  );

  // ---------------------------------------------------------------- precedence and errors

  it(
    '[new] defect beats failure beats abort, the others are kept in errors',
    async () => {
      const bug = new Error('bug');
      const clock = manualClock();
      // A and B sleep without the run's signal so only their own endings decide; C waits on the signal.
      const childA = op<{ errors: string }>('childA')(async ({ sleep, fail }) => {
        await sleep(10, { signal: null });
        return fail('f');
      });
      const childB = op('childB')<never>(async ({ sleep }) => {
        await sleep(20, { signal: null });
        throw bug;
      });
      const childC = op('childC')<never>(async ({ signal }) => untilAborted(signal));

      async function runWith(
        children: readonly Op<unknown, unknown, object>[],
        abortAt: number | undefined,
      ) {
        const controller = new AbortController();
        const local = manualClock();
        const running = run(all(children), {}, { signal: controller.signal, clock: local });
        await flush();
        if (abortAt !== undefined) {
          await local.advance(abortAt);
          controller.abort('halt');
        }
        await local.advance(20);
        return running;
      }

      const full = await runWith([childA, childB, childC], 5);
      expectDefect(full, bug);
      const lost = full.kind === 'defect' ? (full.errors ?? []) : [];
      expect(lost).toHaveLength(2);
      expect(new Set(lost)).toEqual(new Set(['f', 'halt']));

      const noThrow = await runWith([childA, childC], 5);
      expect(noThrow.kind).toBe('failure');
      expect(noThrow.kind === 'failure' ? noThrow.error : undefined).toBe('f');
      expect(noThrow.kind === 'failure' ? noThrow.errors : undefined).toEqual(['halt']);

      const onlyAbort = await runWith([childC], 5);
      expect(onlyAbort).toEqual({ kind: 'aborted', reason: 'halt' });
      expect('errors' in onlyAbort).toBe(false);
      expect(clock.pending()).toBe(0);
    },
    COOPERATIVE_TIMEOUT,
  );

  it('[new] the outcome is flat, there is no cause tree', async () => {
    const cleanupError = new Error('c');
    const failingWithCleanup = op<{ errors: string }>('failingWithCleanup')(async ({ fail }) => {
      await using guard = brokenResource(cleanupError);
      guard.touch();
      return fail('e');
    });
    const outcome = await run(failingWithCleanup);
    expect(keysOf(outcome)).toEqual(['defect', 'errors', 'kind']);
    expectDefect(outcome, cleanupError);
    const lost = outcome.kind === 'defect' ? outcome.errors : undefined;
    expect(Array.isArray(lost)).toBe(true);
    expect(lost).toEqual(['e']);
    expect('cause' in outcome).toBe(false);
  });

  // ---------------------------------------------------------------- removed names

  it('[B-Result-coreother04-04] the run module exports run only', async () => {
    const runModule = await import('../src/run.ts');
    expect(Object.keys(runModule)).toEqual(['run']);
    expect('runOrThrow' in runModule).toBe(false);
    expect('OpFailure' in runModule).toBe(false);
    expect('TYPED_FAILURE_MESSAGE' in runModule).toBe(false);
  });

  // ---------------------------------------------------------------- types

  it('[new] run without deps for an op that needs deps is a type error', () => {
    interface Db {
      readonly query: () => string;
    }
    const needsDb = op<{ deps: { db: Db }; errors: NotFound }>('needsDb')(async ({ deps }) =>
      Promise.resolve(deps.db.query()),
    );
    const db: Db = { query: () => 'select 1' };
    typeOnly(() => {
      // @ts-expect-error the deps argument is required
      void run(needsDb);
      // @ts-expect-error "db" is missing
      void run(needsDb, {});
      expectType<Promise<Result<string, NotFound>>>()(run(needsDb, { db }));
    });
    expect(true).toBe(true);
  });

  it('[new] run without deps compiles when the empty object satisfies the deps type', () => {
    interface Logger {
      readonly log: () => void;
    }
    const noDeps = op('noDeps')(async () => Promise.resolve(1));
    const optional = op<{ deps: { log?: Logger } }>('optional')(async () => Promise.resolve(1));
    typeOnly(() => {
      void run(noDeps);
      void run(noDeps, {});
      void run(optional);
      void run(optional, {});
    });
    expect(true).toBe(true);
  });

  it('[new] a value that is not an op cannot be run', () => {
    typeOnly(() => {
      // @ts-expect-error a number is not an op
      void run(42);
      // @ts-expect-error a string is not an op
      void run('x');
      // @ts-expect-error undefined is not an op
      void run(undefined);
    });
    expect(true).toBe(true);
  });
});
