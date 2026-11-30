/*
Feature: core/from-promise
  As an application author
  I want to lift a promise-returning call into an op with a required error mapper
  So that every failure of I/O is typed and cancellation reaches the underlying call

  Governing rules: S-core-05, S-core-33, S-core-35; D-61 / Q-B-coreconc01-10; QG-03 (mapper is required).
  Fixtures: class FetchFailed extends Tagged('FetchFailed')<{ cause: unknown }> {}
  and the mapper toFail = (cause) => new FetchFailed({ cause }).
  Helpers: deferred (a promise with resolve and reject handles), a counting AbortController subclass.

  @B-Effect-coreconc01-12 @upstream:Effect.test.ts:626
  Scenario: a resolved promise becomes ok and the mapper is not called
    Given f = () => Promise.resolve(5) and a mapper spy
    When I run fromPromise(f, mapper)
    Then the result is { ok: true, value: 5 }
    And the mapper was not called

  @B-Effect-coreconc01-12 @upstream:Effect.test.ts:632
  Scenario Outline: f may return a plain value or a thenable
    Given f returns <returned>
    When I run fromPromise(f, mapper)
    Then the result is { ok: true, value: <value> }

    Examples:
      | returned                                 | value |
      | the number 7                             | 7     |
      | the undefined value                      | undefined |
      | a hand-made object with only a then method resolving 8 | 8 |

  @B-Effect-coreconc01-12 @upstream:Effect.test.ts:665
  Scenario: a rejection is mapped to the typed failure
    Given f = () => Promise.reject(c) with c = new Error("down")
    When I run fromPromise(f, toFail)
    Then the result is { ok: false, error } where error is a FetchFailed
    And error.cause is c (Object.is)

  @B-Effect-coreconc01-12 @upstream:Effect.test.ts:674
  Scenario: a synchronous throw inside f is mapped the same way
    Given f = () => { throw c } with c = new Error("sync")
    When I run fromPromise(f, toFail)
    Then the result is { ok: false, error } with error.cause being c
    And the call of the op did not throw synchronously

  @B-Effect-coreconc01-12
  Scenario: any rejection value is passed to the mapper unchanged
    Given f rejects with the string "text", then with undefined, then with an object
    When each op runs with a mapper that returns its argument
    Then each result is { ok: false, error } with the exact rejected value

  @B-Effect-coreconc01-12 @S-core-07 @upstream:Effect.test.ts:681
  Scenario: f and the mapper are called with exactly one argument and no this
    Given f and the mapper declared as functions that record arguments.length and this
    When the op runs once with a resolving f and once with a rejecting f
    Then f saw one argument (the signal) and this undefined in both runs
    And the mapper saw one argument (the cause) and this undefined

  @B-Effect-coreconc01-12 @S-core-05 @upstream:Effect.test.ts:695
  Scenario: a throwing mapper is a defect
    Given f rejects with c and a mapper that throws the object m = { code: 1 }
    When I settle fromPromise(f, mapper)
    Then the outcome is { kind: "defect", defect: m } with the same object
    And a raw run rejects with m

  @B-Effect-coreconc01-12
  Scenario: building the op calls nothing
    Given f and mapper spies
    When I build fromPromise(f, mapper) and never run it
    Then neither spy was called

  @B-Effect-coreconc01-12
  Scenario: a second run calls f again
    Given an f spy returning a resolved promise
    When I run the same op twice
    Then f was called twice and both results are ok

  @B-Effect-coreconc01-13 @upstream:Effect.test.ts:708
  Scenario: f receives the run's own signal
    Given a controller and f = (signal) => Promise.resolve(signal)
    When I run fromPromise(f, mapper) with ctx = { signal: controller.signal }
    Then the value is controller.signal (Object.is)

  @B-Effect-coreconc01-13 @upstream:Effect.test.ts:719
  Scenario: no AbortController is allocated per call
    Given globalThis.AbortController replaced by a counting subclass
    When I run fromPromise(f, mapper) three times with a given signal and once with no context
    Then the construction count is 0

  @B-Effect-coreconc01-13 @upstream:Effect.test.ts:734
  Scenario: aborting the run flips the signal while the promise is pending
    Given an f that returns a pending deferred promise and records the signal it got
    When the run has started and the controller is aborted
    Then the recorded signal's aborted flag is true
    And the run rejects with signal.reason

  @B-Effect-coreconc01-61 @D-61 @Q-B-coreconc01-10 @upstream:Effect.test.ts:747
  Scenario: abort settles at once without waiting for the promise
    Given an f returning a deferred promise that is never resolved
    When the run has started and the controller is aborted with reason R
    Then the run's promise rejects with R (Object.is) while the deferred is still pending
    And settle of the same op gives { kind: "aborted", reason: R }

  @B-Effect-coreconc01-61 @D-61
  Scenario: a late value of the abandoned promise is ignored
    Given the aborted run above has already rejected
    When the deferred is resolved with 99
    Then nothing observable happens: no second settlement and no error

  @B-Effect-coreconc01-61 @D-61
  Scenario: a late rejection of the abandoned promise is swallowed
    Given the aborted run above has already rejected
    When the deferred is rejected with new Error("late")
    Then no "unhandledRejection" process event fires during the test
    And the mapper is not called

  @B-Effect-coreconc01-61 @S-core-33
  Scenario: an already aborted signal never calls f
    Given a signal aborted with reason R and an f spy
    When I run fromPromise(f, mapper) with that signal
    Then the run rejects with R and the f spy was not called and the mapper was not called

  @B-Effect-coreconc01-61 @S-core-09
  Scenario: the abort listener is removed after settlement
    Given a long-lived signal with a listener counter
    When the op resolves, and in another run rejects through the mapper
    Then the counter is back to 0 after each run

  @B-Effect-coreconc01-61 @S-core-09
  Scenario: the abort listener is removed after an abort as well
    Given the same counted signal
    When the run is aborted and has rejected
    Then the counter is 0

  @B-Effect-coreconc01-61 @core-A7
  Scenario: abort wins when it races with a resolution already queued
    Given an f whose promise is already resolved with 1 and a controller aborted in the same tick before the continuation runs
    When the run is awaited
    Then the run rejects with the signal's reason and does not report ok(1)

  @B-Config-coreother01-19 @upstream:Config.test.ts:120
  Scenario: a pending source read that is aborted is classified as aborted
    Given a source function read through fromPromise whose promise stays pending and that records the signal it received
    And a mapper that would turn any failure into a ConfigError-like Tagged failure
    When the run has started and its controller is aborted with reason R
    Then a try/catch around the awaited op catches R (Object.is), proving "aborted" by reason identity
    And the mapper was not called and no typed failure appeared
    And the source received the same signal as the run (Object.is) and sees it aborted
    # once settle exists the unit that owns it asserts { kind: "aborted" } for the same setup

Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
/* eslint-disable @typescript-eslint/no-unused-vars -- the hand-made thenable ignores its rejection handler */
import { describe, expect, it } from '@rstest/core';
import { fromPromise } from '../src/from-promise.ts';
import { op } from '../src/op.ts';
import { ok } from '../src/result.ts';
import { run } from '../src/run.ts';
import { Tagged } from '../src/tagged.ts';
import type { Op, Outcome } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';

class FetchFailed extends Tagged('FetchFailed')<{ cause: unknown }> {}

const toFail = (cause: unknown): FetchFailed => new FetchFailed({ cause });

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
      return ok({ kind: 'defect' as const, error: thrown });
    }
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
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

/** Counts calls and remembers the arguments of each call. */
function spy<Args extends unknown[], Out>(impl: (...args: Args) => Out) {
  const calls: Args[] = [];
  const fn = (...args: Args): Out => {
    calls.push(args);
    return impl(...args);
  };
  return { fn, calls };
}

/** Runs the body while recording every unhandled rejection of the process. */
async function watchUnhandled(body: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const recordRejection = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on('unhandledRejection', recordRejection);
  try {
    await body();
    await flush();
  } finally {
    process.off('unhandledRejection', recordRejection);
  }
  return seen;
}

describe('core/from-promise', () => {
  // ---------------------------------------------------------------- valid: values

  it('[B-Effect-coreconc01-12] a resolved promise becomes ok and the mapper is not called', async () => {
    const mapper = spy(toFail);
    const result = await run(
      fromPromise(() => Promise.resolve(5), mapper.fn),
      {},
    );
    expect(result).toEqual({ kind: 'ok', value: 5 });
    expect(mapper.calls.length).toBe(0);
  });

  it.each([
    { returned: 'the number 7', make: () => 7, value: 7 },
    { returned: 'the undefined value', make: () => undefined, value: undefined },
    {
      returned: 'a hand-made object with only a then method resolving 8',
      make: (): PromiseLike<number> => ({
        // oxlint-disable-next-line unicorn/no-thenable
        then<T1 = number, T2 = never>(
          onfulfilled?: ((value: number) => T1 | PromiseLike<T1>) | null,
          _onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
        ): PromiseLike<T1 | T2> {
          return Promise.resolve(8).then(onfulfilled);
        },
      }),
      value: 8,
    },
  ])(
    '[B-Effect-coreconc01-12] f may return a plain value or a thenable: $returned',
    async ({ make, value }) => {
      const result = await run(fromPromise(make, toFail), {});
      expect(result).toEqual({ kind: 'ok', value });
      expect(Object.keys(result)).toEqual(['ok', 'value']);
    },
  );

  // ---------------------------------------------------------------- invalid: mapped failures

  it('[B-Effect-coreconc01-12] a rejection is mapped to the typed failure', async () => {
    const cause = new Error('down');
    const result = await run(
      fromPromise(() => Promise.reject(cause), toFail),
      {},
    );
    expect(result.kind).toBe('failure');
    const error = result.kind === 'failure' ? result.error : undefined;
    expect(error instanceof FetchFailed).toBe(true);
    expect(Object.is(error?.cause, cause)).toBe(true);
  });

  it('[B-Effect-coreconc01-12] a synchronous throw inside f is mapped the same way', async () => {
    const cause = new Error('sync');
    const target = fromPromise((): number => {
      throw cause;
    }, toFail);
    let pending: ReturnType<typeof run<number, FetchFailed, object>> | undefined;
    expect(() => {
      pending = run(target, {});
    }).not.toThrow();
    const result = await pending;
    expect(result?.kind).toBe('failure');
    const error = result?.kind === 'failure' ? result.error : undefined;
    expect(error instanceof FetchFailed).toBe(true);
    expect(Object.is(error?.cause, cause)).toBe(true);
  });

  it('[B-Effect-coreconc01-12] any rejection value is passed to the mapper unchanged', async () => {
    const odd = { shape: 'odd' };
    const rejected: unknown[] = ['text', undefined, odd];
    for (const value of rejected) {
      const result = await run(
        fromPromise(
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- any rejection value is the point of this case
          () => Promise.reject(value),
          (cause) => cause,
        ),
        {},
      );
      expect(result.kind).toBe('failure');
      expect(Object.is(result.kind === 'failure' ? result.error : 'not a failure', value)).toBe(
        true,
      );
    }
  });

  it('[B-Effect-coreconc01-12] f and the mapper are called with exactly one argument and no this', async () => {
    const seenByF: { count: number; self: unknown }[] = [];
    const seenByMapper: { count: number; self: unknown }[] = [];
    let reject = false;
    const target = fromPromise(
      function (this: unknown, ...args: unknown[]): Promise<number> {
        seenByF.push({ count: args.length, self: this });
        return reject ? Promise.reject(new Error('no')) : Promise.resolve(1);
      },
      function (this: unknown, ...args: unknown[]): string {
        seenByMapper.push({ count: args.length, self: this });
        return 'mapped';
      },
    );
    await run(target, {});
    reject = true;
    await run(target, {});
    expect(seenByF).toEqual([
      { count: 1, self: undefined },
      { count: 1, self: undefined },
    ]);
    expect(seenByMapper).toEqual([{ count: 1, self: undefined }]);
  });

  // ---------------------------------------------------------------- exceptional: mapper throws

  it('[B-Effect-coreconc01-12] a throwing mapper is a defect', async () => {
    const thrownByMapper = { code: 1 };
    const target = fromPromise(
      () => Promise.reject(new Error('c')),
      (): never => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- a defect may be any value
        throw thrownByMapper;
      },
    );
    const outcome = await run(settleOf(target), {});
    expect(outcome).toEqual({ kind: 'ok', value: { kind: 'defect', error: thrownByMapper } });
    const value = outcome.kind === 'ok' ? outcome.value : undefined;
    expect(value?.kind === 'defect' ? value.error : undefined).toBe(thrownByMapper);
    const raw = await rejection(() => run(target, {}));
    expect(Object.is(raw.thrown, thrownByMapper)).toBe(true);
  });

  // ---------------------------------------------------------------- laziness

  it('[B-Effect-coreconc01-12] building the op calls nothing', () => {
    const f = spy(() => Promise.resolve(1));
    const mapper = spy(toFail);
    fromPromise(f.fn, mapper.fn);
    expect(f.calls.length).toBe(0);
    expect(mapper.calls.length).toBe(0);
  });

  it('[B-Effect-coreconc01-12] a second run calls f again', async () => {
    const f = spy(() => Promise.resolve(1));
    const target = fromPromise(f.fn, toFail);
    const first = await run(target, {});
    const second = await run(target, {});
    expect(f.calls.length).toBe(2);
    expect(first).toEqual({ kind: 'ok', value: 1 });
    expect(second).toEqual({ kind: 'ok', value: 1 });
  });

  // ---------------------------------------------------------------- signal hand-off

  it("[B-Effect-coreconc01-13] f receives the run's own signal", async () => {
    const controller = new AbortController();
    const result = await run(
      fromPromise((signal) => Promise.resolve(signal), toFail),
      {},
      { signal: controller.signal },
    );
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' && Object.is(result.value, controller.signal)).toBe(true);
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
      const target = fromPromise(() => Promise.resolve(1), toFail);
      for (let index = 0; index < 3; index += 1) {
        await run(target, {}, { signal: given.signal });
      }
      await run(target, {});
    } finally {
      globalThis.AbortController = original;
    }
    expect(constructed).toBe(0);
  });

  it('[B-Effect-coreconc01-13] aborting the run flips the signal while the promise is pending', async () => {
    const gate = deferred<number>();
    let recorded: AbortSignal | undefined;
    const target = fromPromise((signal) => {
      recorded = signal;
      return gate.promise;
    }, toFail);
    const controller = new AbortController();
    const reason = new Error('stop');
    const caught = rejection(() => run(target, {}, { signal: controller.signal }));
    await flush();
    controller.abort(reason);
    const { thrown } = await caught;
    expect(recorded?.aborted).toBe(true);
    expect(Object.is(thrown, reason)).toBe(true);
  });

  // ---------------------------------------------------------------- abort settles at once

  it('[B-Effect-coreconc01-61] abort settles at once without waiting for the promise', async () => {
    const gate = deferred<number>();
    const target = fromPromise(() => gate.promise, toFail);
    const controller = new AbortController();
    const reason = new Error('R');
    const raw = rejection(() => run(target, {}, { signal: controller.signal }));
    const settled = run(settleOf(target), {}, { signal: controller.signal });
    await flush();
    controller.abort(reason);
    const { thrown } = await raw;
    expect(Object.is(thrown, reason)).toBe(true);
    const outcome = await settled;
    expect(outcome).toEqual({ kind: 'ok', value: { kind: 'aborted', reason } });
    gate.resolve(0);
  });

  it('[B-Effect-coreconc01-61] a late value of the abandoned promise is ignored', async () => {
    const gate = deferred<number>();
    const target = fromPromise(() => gate.promise, toFail);
    const controller = new AbortController();
    const reason = new Error('R');
    const caught = rejection(() => run(target, {}, { signal: controller.signal }));
    await flush();
    controller.abort(reason);
    await caught;
    const seen = await watchUnhandled(async () => {
      gate.resolve(99);
      await flush();
    });
    expect(seen).toEqual([]);
  });

  it('[B-Effect-coreconc01-61] a late rejection of the abandoned promise is swallowed', async () => {
    const gate = deferred<number>();
    const mapper = spy(toFail);
    const target = fromPromise(() => gate.promise, mapper.fn);
    const controller = new AbortController();
    const caught = rejection(() => run(target, {}, { signal: controller.signal }));
    await flush();
    controller.abort(new Error('R'));
    await caught;
    const seen = await watchUnhandled(async () => {
      gate.reject(new Error('late'));
      await flush();
    });
    expect(seen).toEqual([]);
    expect(mapper.calls.length).toBe(0);
  });

  it('[B-Effect-coreconc01-61] an already aborted signal never calls f', async () => {
    const f = spy(() => Promise.resolve(1));
    const mapper = spy(toFail);
    const controller = new AbortController();
    const reason = new Error('R');
    controller.abort(reason);
    const { thrown } = await rejection(() =>
      run(fromPromise(f.fn, mapper.fn), {}, { signal: controller.signal }),
    );
    expect(Object.is(thrown, reason)).toBe(true);
    expect(f.calls.length).toBe(0);
    expect(mapper.calls.length).toBe(0);
  });

  // ---------------------------------------------------------------- listener hygiene

  it('[B-Effect-coreconc01-61] the abort listener is removed after settlement', async () => {
    const controller = new AbortController();
    const { signal } = controller;
    const before = abortListenerCount(signal);
    await run(
      fromPromise(() => Promise.resolve(1), toFail),
      {},
      { signal },
    );
    expect(abortListenerCount(signal)).toBe(before);
    await run(
      fromPromise(() => Promise.reject(new Error('x')), toFail),
      {},
      { signal },
    );
    expect(abortListenerCount(signal)).toBe(before);
    expect(before).toBe(0);
  });

  it('[B-Effect-coreconc01-61] the abort listener is removed after an abort as well', async () => {
    const gate = deferred<number>();
    const controller = new AbortController();
    const { signal } = controller;
    const caught = rejection(() =>
      run(
        fromPromise(() => gate.promise, toFail),
        {},
        { signal },
      ),
    );
    await flush();
    const reason = new Error('R');
    controller.abort(reason);
    const { thrown } = await caught;
    expect(Object.is(thrown, reason)).toBe(true);
    expect(abortListenerCount(signal)).toBe(0);
  });

  // ---------------------------------------------------------------- race

  it('[B-Effect-coreconc01-61] abort wins when it races with a resolution already queued', async () => {
    const controller = new AbortController();
    const reason = new Error('R');
    const target = fromPromise(() => Promise.resolve(1), toFail);
    const running = run(target, {}, { signal: controller.signal });
    controller.abort(reason);
    const { thrown } = await rejection(() => running);
    expect(Object.is(thrown, reason)).toBe(true);
  });

  // ---------------------------------------------------------------- config source read

  it('[B-Config-coreother01-19] a pending source read that is aborted is classified as aborted', async () => {
    class ConfigError extends Tagged('ConfigError')<{ cause: unknown }> {}
    const gate = deferred<string>();
    let received: AbortSignal | undefined;
    const readSource = (signal: AbortSignal): Promise<string> => {
      received = signal;
      return gate.promise;
    };
    const mapper = spy((cause: unknown) => new ConfigError({ cause }));
    const target = fromPromise(readSource, mapper.fn);
    const controller = new AbortController();
    const reason = new Error('R');
    const reading = op<{ errors: ConfigError }>()(async ({ use }) => use(target));
    let caught: unknown;
    const running = (async () => {
      try {
        await run(reading, {}, { signal: controller.signal });
      } catch (thrown) {
        caught = thrown;
      }
    })();
    await flush();
    controller.abort(reason);
    await running;
    expect(Object.is(caught, reason)).toBe(true);
    expect(mapper.calls.length).toBe(0);
    expect(received === controller.signal).toBe(true);
    expect(received?.aborted).toBe(true);
  });
});
