/*
Feature: core/run
  As an application author
  I want run and runOrThrow as the documented entry points of an op
  So that the edge of a program gets a Result, a value or a clear exception

  Governing rules: S-core-02, S-core-05, S-core-11, S-core-33; D-36, D-01; core-A4 (OpFailure message format);
  Q-B-coreother04-09 (OpFailure.error and .cause).
  Fixtures: class NotFound extends Tagged('NotFound')<{ message: string; id: string }> {}.
  The signal-abort scenarios use a plain AbortController and a gate helper that never opens.

  @B-Effect-coreconc01-06 @upstream:Effect.test.ts:383
  Scenario: runOrThrow resolves to the value
    Given an op whose body returns 1
    When I await runOrThrow(op, {})
    Then the result is 1

  @B-Effect-coreconc01-06 @D-36
  Scenario: run is the same call as calling the op
    Given an op needing deps { n: number } that returns deps.n * 2
    When I call run(op, { n: 4 }, ctx) and op({ n: 4 }, ctx) with the same ctx
    Then both resolve to { ok: true, value: 8 }
    And the context seen by the body is the same object in both calls

  @B-Effect-coreconc01-06 @D-36 @Q-U-P02-11
  Scenario: run without deps when none are required
    Given an op built by op()(async () => "x")
    When I call run(op)
    Then it resolves to { ok: true, value: "x" }
    And the body saw an empty deps object (no property keys)

  @B-Effect-coreconc01-06
  Scenario: extra keys in deps are accepted
    Given an op typed with deps { a: number } that returns deps.a
    When I call run(op, { a: 1, b: "extra" })
    Then it resolves to { ok: true, value: 1 }
    And the body can still read deps.b through a cast

  @B-Effect-coreconc01-06 @D-36
  Scenario: a hand-written function is run like any op
    Given the function (deps, ctx) => Promise.resolve(ok(deps.v + 1))
    When I call run(fn, { v: 1 })
    Then it resolves to { ok: true, value: 2 }

  @B-Effect-coreconc01-06 @D-36
  Scenario: run of an op that returns a typed failure resolves with err
    Given an op returning fail(new NotFound({ message: "nope", id: "1" }))
    When I call run(op)
    Then it resolves to { ok: false, error: theSameNotFound }

  @B-Result-coreother04-04 @S-core-11 @Q-B-coreother04-09 @upstream:Result.test.ts:178
  Scenario: a typed failure under runOrThrow throws OpFailure
    Given an op failing with failure f = new NotFound({ message: "no such user", id: "7" })
    When I await runOrThrow(op) inside try/catch
    Then the caught value is an instance of OpFailure and of Error
    And its name is "OpFailure"
    And its error is f and its cause is f (both Object.is)
    And its error._tag is "NotFound"

  @B-Result-coreother04-04 @core-A4
  Scenario: the message names the tag and carries the failure message
    Given the failure f = new NotFound({ message: "no such user", id: "7" })
    When runOrThrow throws OpFailure for it
    Then its message is "NotFound: no such user"
    And a rejects-with-pattern check for /no such user/ passes

  @B-Result-coreother04-04 @core-A4
  Scenario Outline: the message for other failure values
    Given an op that fails with <failure>
    When runOrThrow rejects with OpFailure
    Then the message is "<message>"
    And error is the original failure value

    Examples:
      | failure                                           | message                 |
      | a Tagged failure with an empty message and tag T  | T                       |
      | a Tagged failure whose message equals its tag T   | T                       |
      | new Error("plain")                                | plain                   |
      | the string "just text"                            | just text               |
      | the object { code: 1 }                            | typed failure           |
      | undefined                                         | typed failure           |

  @B-Result-coreother04-04 @upstream:Result.test.ts:186
  Scenario: a Result unwrapped by hand uses OpFailure too
    Given r = err(f)
    When a caller does "if (!r.ok) throw new OpFailure(r.error)"
    Then the thrown value has error f and cause f and is an Error

  @B-Result-coreother04-04
  Scenario: OpFailure carries a stack of its own
    When I build new OpFailure("x")
    Then its stack is a non-empty string whose first line starts with "OpFailure"
    And its message is "x"

  @B-Result-coreother04-04 @D-01
  Scenario: settle at the edge never throws OpFailure
    Given an op ending in a typed failure
    When I await runOrThrow(settle(op))
    Then it resolves to { kind: "failure", error: f }
    And no OpFailure was thrown

  @B-Effect-coreconc01-06 @S-core-05
  Scenario: a defect rejects run and runOrThrow with the same value
    Given an op whose body throws the object d = { message: "boom" }
    When I call run(op) and runOrThrow(op) and catch both rejections
    Then both caught values are d (Object.is)
    And neither is an instance of OpFailure

  @B-Effect-coreconc01-06 @S-core-05
  Scenario: a hand-written op that throws synchronously still gives a rejected promise
    Given the function () => { throw new Error("sync") } used as an op
    When I call run(fn) without awaiting
    Then the call returns a Promise and does not throw
    And awaiting it rejects with that Error

  @B-Effect-coreconc02-13 @S-core-33 @upstream:Fiber.test.ts:401
  Scenario: an already aborted signal never starts the body
    Given a controller aborted with reason R before the call and a body spy
    When I call run(op, {}, { signal })
    Then the promise rejects with R (Object.is)
    And the spy was never called

  @B-Effect-coreconc02-13 @S-core-33
  Scenario: an already aborted signal also rejects runOrThrow
    Given the same aborted controller
    When I call runOrThrow(op, {}, { signal })
    Then it rejects with R and the body spy was never called

  @B-Effect-coreconc02-13 @S-core-33
  Scenario: an already aborted signal without an explicit reason uses the platform AbortError
    Given controller.abort() with no argument
    When I call run(op, {}, { signal })
    Then it rejects with signal.reason, a DOMException named "AbortError"

  @B-Effect-coreconc02-13
  Scenario: settle sees the same early abort as aborted
    Given the aborted signal and settle(op)
    When I run settle(op) with that context
    Then the outcome is { kind: "aborted", reason: R } and the body was never called
    # the spawn half of this row (child aborted before its first turn, parent settles ok) lives in the scope unit

  @B-Effect-coreconc01-58 @S-core-33 @upstream:Effect.test.ts:2670
  Scenario: abort while waiting forever rejects with the same reason object
    Given an op whose body awaits a promise that never resolves, built from a gate that stays closed, and the run's signal tied to a controller
    When the run has started and I call controller.abort(reason) with reason = new Error("stop")
    Then the run's promise rejects with reason (Object.is)
    And settle of the same op gives { kind: "aborted", reason }

  @B-Effect-coreconc01-58 @S-core-33
  Scenario: abort while sleeping on the clock
    Given a body that awaits sleep(60_000) on a manual clock and the run's controller
    When controller.abort("stop") is called and no clock time passes
    Then the run rejects with "stop"
    And the manual clock has no pending timers afterwards

  @B-Effect-coreconc01-58 @S-core-33
  Scenario: the signal given to run is handed to the body unchanged
    Given a body returning its signal
    When I run it with ctx = { signal }
    Then the value is the same signal object (Object.is)

  @B-Effect-coreconc01-58 @S-core-09
  Scenario: finishing a run removes the listeners it added
    Given a long-lived signal with a listener counter and an op that sleeps briefly on a manual clock
    When the run ends ok
    Then the counter shows zero listeners

  @B-Result-coreother04-04 @cross-check
  Scenario: a validation failure from another unit surfaces as OpFailure.error
    # owned by the outcome unit (B-SchemaParser-schema05-04), restated only to fix the contract of OpFailure
    Given an op that fails with a parse-error-like Tagged failure p
    When runOrThrow throws OpFailure
    Then its error is p

Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { err, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import { OpFailure, run, runOrThrow } from '../src/run.ts';
import { Tagged } from '../src/tagged.ts';
import type { Op, Outcome, RunContext } from '../src/types.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';

class NotFound extends Tagged('NotFound')<{ message: string; id: string }> {}
class Plain extends Tagged('T')<{ message?: string }> {}

/** An op that fails with the given value (typed as unknown so any failure shape can be used). */
function failing(failure: unknown): Op<never, unknown, object> {
  return op<{ errors: unknown }>()(async ({ fail }) => {
    await Promise.resolve();
    return fail(failure);
  });
}

/** A promise that never settles: the gate stays closed. */
function closedGate(): Promise<never> {
  return new Promise<never>(() => undefined);
}

/** Local stand-in for settle (a later unit owns the real one): wraps an op into one that never fails. */
function settleOf<A, E, R extends object>(target: Op<A, E, R>): Op<Outcome<A, E>, never, R> {
  return async (deps, ctx) => {
    try {
      const result = await target(deps, ctx);
      return ok(
        result.ok
          ? { kind: 'ok' as const, value: result.value }
          : { kind: 'failure' as const, error: result.error },
      );
    } catch (thrown) {
      const signal = ctx?.signal;
      if (signal?.aborted === true && Object.is(thrown, signal.reason)) {
        return ok({ kind: 'aborted' as const, reason: thrown });
      }
      return ok({ kind: 'defect' as const, defect: thrown });
    }
  };
}

function lookup(failure: NotFound): Result<number, NotFound> {
  return err(failure);
}

/** Catches the rejection of a promise-returning call; the call itself is made inside the callback. */
async function rejection(call: () => Promise<unknown>): Promise<{ readonly thrown: unknown }> {
  try {
    await call();
  } catch (thrown) {
    return { thrown };
  }
  throw new Error('expected a rejection');
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

describe('core/run', () => {
  // ---------------------------------------------------------------- valid paths

  it('[B-Effect-coreconc01-06] runOrThrow resolves to the value', async () => {
    const one = op()(async () => Promise.resolve(1));
    expect(await runOrThrow(one, {})).toBe(1);
  });

  it('[B-Effect-coreconc01-06] run is the same call as calling the op', async () => {
    const seen: unknown[] = [];
    const doubled = op<{ deps: { n: number } }>()(async ({ deps }) => {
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
    expect(viaRun).toEqual({ ok: true, value: 8 });
    expect(direct).toEqual({ ok: true, value: 8 });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(ctx);
    expect(seen[1]).toBe(ctx);
  });

  it('[B-Effect-coreconc01-06] run without deps when none are required', async () => {
    let seenDeps: object | undefined;
    const bare = op()(async ({ deps }) => {
      seenDeps = deps;
      return Promise.resolve('x');
    });
    expect(await run(bare)).toEqual({ ok: true, value: 'x' });
    expect(seenDeps).toBeDefined();
    expect(Object.keys(seenDeps ?? { sentinel: true })).toEqual([]);
  });

  it('[B-Effect-coreconc01-06] extra keys in deps are accepted', async () => {
    let extra: unknown;
    const reader = op<{ deps: { a: number } }>()(async ({ deps }) => {
      extra = Reflect.get(deps, 'b');
      return Promise.resolve(deps.a);
    });
    const given = { a: 1, b: 'extra' };
    expect(await run(reader, given)).toEqual({ ok: true, value: 1 });
    expect(extra).toBe('extra');
  });

  it('[B-Effect-coreconc01-06] a hand-written function is run like any op', async () => {
    const fn: Op<number, never, { v: number }> = (deps) => Promise.resolve(ok(deps.v + 1));
    expect(await run(fn, { v: 1 })).toEqual({ ok: true, value: 2 });
  });

  it('[B-Effect-coreconc01-06] run of an op that returns a typed failure resolves with err', async () => {
    const failure = new NotFound({ message: 'nope', id: '1' });
    const failed = op<{ errors: NotFound }>()(async ({ fail }) => {
      await Promise.resolve();
      return fail(failure);
    });
    const result = await run(failed);
    expect(result.ok).toBe(false);
    expect(Object.keys(result).sort()).toEqual(['error', 'ok']);
    if (!result.ok) {
      expect(result.error).toBe(failure);
    }
  });

  // ---------------------------------------------------------------- OpFailure

  it('[B-Result-coreother04-04] a typed failure under runOrThrow throws OpFailure', async () => {
    const failure = new NotFound({ message: 'no such user', id: '7' });
    const failed = op<{ errors: NotFound }>()(async ({ fail }) => {
      await Promise.resolve();
      return fail(failure);
    });
    const { thrown } = await rejection(() => runOrThrow(failed));
    expect(thrown).toBeInstanceOf(OpFailure);
    expect(thrown).toBeInstanceOf(Error);
    if (thrown instanceof OpFailure) {
      expect(thrown.name).toBe('OpFailure');
      expect(Object.is(thrown.error, failure)).toBe(true);
      expect(Object.is(thrown.cause, failure)).toBe(true);
      expect(Reflect.get(thrown.error as object, '_tag')).toBe('NotFound');
    }
  });

  it('[B-Result-coreother04-04] the message names the tag and carries the failure message', async () => {
    const failure = new NotFound({ message: 'no such user', id: '7' });
    const failed = op<{ errors: NotFound }>()(async ({ fail }) => {
      await Promise.resolve();
      return fail(failure);
    });
    const { thrown } = await rejection(() => runOrThrow(failed));
    expect(thrown).toBeInstanceOf(OpFailure);
    expect(thrown instanceof Error ? thrown.message : undefined).toBe('NotFound: no such user');
    await expect(runOrThrow(failed)).rejects.toThrow(/no such user/);
  });

  const messageRows: readonly (readonly [string, () => unknown, string])[] = [
    ['a Tagged failure with an empty message and tag T', () => new Plain({ message: '' }), 'T'],
    ['a Tagged failure whose message equals its tag T', () => new Plain({ message: 'T' }), 'T'],
    ['new Error("plain")', () => new Error('plain'), 'plain'],
    ['the string "just text"', () => 'just text', 'just text'],
    ['the object { code: 1 }', () => ({ code: 1 }), 'typed failure'],
    ['undefined', () => undefined, 'typed failure'],
  ];

  it.each(messageRows)(
    '[B-Result-coreother04-04] the message for other failure values: %s',
    async (_label, make, message) => {
      const failure = make();
      const { thrown } = await rejection(() => runOrThrow(failing(failure)));
      expect(thrown).toBeInstanceOf(OpFailure);
      if (thrown instanceof OpFailure) {
        expect(thrown.message).toBe(message);
        expect(Object.is(thrown.error, failure)).toBe(true);
      }
    },
  );

  it('[B-Result-coreother04-04] a Result unwrapped by hand uses OpFailure too', () => {
    const failure = new NotFound({ message: 'gone', id: '2' });
    const r = lookup(failure);
    let thrown: unknown;
    try {
      if (!r.ok) throw new OpFailure(r.error);
    } catch (caught) {
      thrown = caught;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(thrown).toBeInstanceOf(OpFailure);
    if (thrown instanceof OpFailure) {
      expect(thrown.error).toBe(failure);
      expect(thrown.cause).toBe(failure);
    }
  });

  it('[B-Result-coreother04-04] OpFailure carries a stack of its own', () => {
    const built = new OpFailure('x');
    expect(typeof built.stack).toBe('string');
    expect(built.stack?.length).toBeGreaterThan(0);
    expect(built.stack?.split('\n')[0]?.startsWith('OpFailure')).toBe(true);
    expect(built.message).toBe('x');
  });

  it('[B-Result-coreother04-04] settle at the edge never throws OpFailure', async () => {
    const failure = new NotFound({ message: 'absent', id: '3' });
    const failed = op<{ errors: NotFound }>()(async ({ fail }) => {
      await Promise.resolve();
      return fail(failure);
    });
    const outcome = await runOrThrow(settleOf(failed), {});
    expect(outcome).toEqual({ kind: 'failure', error: failure });
    expect(outcome.kind === 'failure' ? outcome.error : undefined).toBe(failure);
  });

  // ---------------------------------------------------------------- defects

  it('[B-Effect-coreconc01-06] a defect rejects run and runOrThrow with the same value', async () => {
    const defect = { message: 'boom' };
    const crashing = op()(async () => {
      await Promise.resolve();
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- a defect may be any value
      throw defect;
    });
    const viaRun = await rejection(() => run(crashing));
    const viaThrow = await rejection(() => runOrThrow(crashing));
    expect(Object.is(viaRun.thrown, defect)).toBe(true);
    expect(Object.is(viaThrow.thrown, defect)).toBe(true);
    expect(viaRun.thrown instanceof OpFailure).toBe(false);
    expect(viaThrow.thrown instanceof OpFailure).toBe(false);
  });

  it('[B-Effect-coreconc01-06] a hand-written op that throws synchronously still gives a rejected promise', async () => {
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
    await expect(returned).rejects.toBe(boom);
  });

  // ---------------------------------------------------------------- early abort

  it('[B-Effect-coreconc02-13] an already aborted signal never starts the body', async () => {
    const reason = new Error('R');
    const controller = new AbortController();
    controller.abort(reason);
    let calls = 0;
    const target = op()(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const { thrown } = await rejection(() => run(target, {}, { signal: controller.signal }));
    expect(Object.is(thrown, reason)).toBe(true);
    expect(calls).toBe(0);
  });

  it('[B-Effect-coreconc02-13] an already aborted signal also rejects runOrThrow', async () => {
    const reason = new Error('R');
    const controller = new AbortController();
    controller.abort(reason);
    let calls = 0;
    const target = op()(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const { thrown } = await rejection(() => runOrThrow(target, {}, { signal: controller.signal }));
    expect(Object.is(thrown, reason)).toBe(true);
    expect(calls).toBe(0);
  });

  it('[B-Effect-coreconc02-13] an already aborted signal without an explicit reason uses the platform AbortError', async () => {
    const controller = new AbortController();
    controller.abort();
    const target = op()(async () => Promise.resolve(1));
    const { thrown } = await rejection(() => run(target, {}, { signal: controller.signal }));
    expect(Object.is(thrown, controller.signal.reason)).toBe(true);
    expect(thrown).toBeInstanceOf(DOMException);
    expect(thrown instanceof DOMException ? thrown.name : undefined).toBe('AbortError');
  });

  it('[B-Effect-coreconc02-13] settle sees the same early abort as aborted', async () => {
    const reason = new Error('R');
    const controller = new AbortController();
    controller.abort(reason);
    let calls = 0;
    const target = op()(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const outcome = await runOrThrow(settleOf(target), {}, { signal: controller.signal });
    expect(outcome).toEqual({ kind: 'aborted', reason });
    expect(outcome.kind === 'aborted' ? outcome.reason : undefined).toBe(reason);
    expect(calls).toBe(0);
  });

  // ---------------------------------------------------------------- abort while running

  it('[B-Effect-coreconc01-58] abort while waiting forever rejects with the same reason object', async () => {
    const waiting = op()(async () => closedGate());
    const reason = new Error('stop');
    const controller = new AbortController();
    const running = run(waiting, {}, { signal: controller.signal });
    const caught = rejection(() => running);
    const settled = runOrThrow(settleOf(waiting), {}, { signal: controller.signal });
    await flush();
    controller.abort(reason);
    const { thrown } = await caught;
    expect(Object.is(thrown, reason)).toBe(true);
    const outcome = await settled;
    expect(outcome).toEqual({ kind: 'aborted', reason });
  });

  it('[B-Effect-coreconc01-58] abort while sleeping on the clock', async () => {
    const clock = manualClock();
    const sleeper = op()(async ({ sleep }) => {
      await sleep(60_000);
      return 1;
    });
    const controller = new AbortController();
    const caught = rejection(() => run(sleeper, {}, { signal: controller.signal, clock }));
    await flush();
    expect(clock.pending()).toBe(1);
    controller.abort('stop');
    const { thrown } = await caught;
    expect(thrown).toBe('stop');
    expect(clock.pending()).toBe(0);
  });

  it('[B-Effect-coreconc01-58] the signal given to run is handed to the body unchanged', async () => {
    const echo = op()(async ({ signal }) => Promise.resolve(signal));
    const controller = new AbortController();
    const result = await run(echo, {}, { signal: controller.signal });
    expect(result.ok).toBe(true);
    expect(result.ok ? result.value : undefined).toBe(controller.signal);
  });

  it('[B-Effect-coreconc01-58] finishing a run removes the listeners it added', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const brief = op()(async ({ sleep }) => {
      await sleep(10);
      return 'done';
    });
    const running = run(brief, {}, { signal: controller.signal, clock });
    await flush();
    await clock.advance(10);
    const result = await running;
    expect(result).toEqual({ ok: true, value: 'done' });
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  // ---------------------------------------------------------------- cross-check

  it('[B-Result-coreother04-04] a validation failure from another unit surfaces as OpFailure.error', async () => {
    class ParseProblem extends Tagged('ParseProblem')<{ message: string; path: string }> {}
    const problem = new ParseProblem({ message: 'bad field', path: 'a.b' });
    const { thrown } = await rejection(() => runOrThrow(failing(problem)));
    expect(thrown).toBeInstanceOf(OpFailure);
    expect(thrown instanceof OpFailure ? thrown.error : undefined).toBe(problem);
  });
});
