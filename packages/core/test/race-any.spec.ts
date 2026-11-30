/*
# core/race-any

Source: T-136. Contract: docs/architecture/phase2/core.d.ts (`race`, `any`), core.md S-core-42, S-core-43.
Test support assumed (built by RED-SPEC): a manual clock (`clock.advance(ms)`), a `deferred()` (promise + resolve/reject), a `gate()` and a signal-aware single-slot queue `slot` (take(signal) rejects with signal.reason when aborted, size property).
An "aborts-recorder" is an op that registers a listener on its own signal, pushes its label into a shared `aborted` array when it fires, and otherwise waits on `clock.sleep(ms, { signal })`.

```gherkin
# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
@core @race-any
Feature: core/race-any
  As a developer composing typed async operations
  I want race (first to settle) and any (first success) to start ops in order, stop the losers and wait for them
  so that no work is left running and the result is predictable.

  # ---------------------------------------------------------------- race

  @B-Effect-coreconc01-31 @upstream:Effect.test.ts:1524 @D-04
  Scenario: race decides by the first op to end and aborts the started losers
    Given a manual clock
    And ops "a500", "a300", "a200" that succeed with 500, 300, 200 after that many ms and record their abort
    When race([a500, a300, a200, ok(100) after 100 ms]) runs and the clock advances by 100 ms
    Then the result is { kind: 'ok', value: 100 }
    And the aborted array holds exactly "a500", "a300", "a200" (any order)
    And every loser has ended before the race promise resolved

  @B-Effect-coreconc01-27 @upstream:Effect.test.ts:1569 @D-04
  Scenario: race with two ops aborts only the slow one
    Given a manual clock
    And "fast" succeeds with "fast" after 100 ms and "slow" succeeds with "slow" after 500 ms, both recording aborts
    When race([fast, slow]) runs and the clock advances by 100 ms
    Then the result is ok "fast"
    And the aborted array is ["slow"]

  @B-Effect-coreconc01-27 @upstream:Effect.test.ts:1524 @D-04
  Scenario: race inside shield still aborts its losers
    Given a manual clock and the same ops as in the first scenario
    When shield(race([...])) runs and the clock advances by 100 ms
    Then the result is ok 100
    And "a500", "a300", "a200" are aborted
    # losers get the race's own abort signal even though the caller's signal is ignored by shield

  @B-Effect-coreconc01-29 @upstream:Effect.test.ts:1549 @D-04 @Q-C08-03
  Scenario: race ends with the first typed failure, and ops not yet started never start
    Given a manual clock
    And ops that succeed after 500, 300, 200 ms and record aborts
    And a fourth op that fails with "boom" after 0 ms
    And a fifth op "a100" (succeeds after 100 ms) that records whether its body was called
    When race([a500, a300, a200, failAfter0, a100]) runs
    Then the result is { kind: 'failure', error: "boom" }
    And the aborted array holds "a500", "a300", "a200"
    And "a100" body was never called
    # re-base: plain race, no `until` option; first to settle includes typed failures

  @B-Effect-coreconc01-29 @upstream:Effect.test.ts:1588 @D-04
  Scenario: race first value wins and race inside shield aborts the slow loser
    Given a manual clock, "fast" ok after 100 ms, "slow" ok after 500 ms, both recording aborts
    When shield(race([fast, slow])) runs and the clock advances by 100 ms
    Then the result is ok "fast"
    And the aborted array is ["slow"]

  @B-Effect-coreconc01-29 @upstream:Effect.test.ts:1607 @D-04
  Scenario: race settles with a typed failure that arrives before the slow success
    Given a manual clock, "bad" failing with "boom" after 100 ms, "slow" ok after 500 ms recording aborts
    When race([bad, slow]) runs and the clock advances by 100 ms
    Then the result is { kind: 'failure', error: "boom" }
    And the aborted array is ["slow"]

  @B-Effect-coreconc01-30 @upstream:Effect.test.ts:1628 @core-A7
  Scenario: a racer that decides the race while the next racer is starting makes that racer stop at its next await
    Given a deferred "gate"
    And racer 1 waits for the deferred
    And racer 2 resolves the deferred with "winner" synchronously, then awaits sleep(1, no explicit signal) and then sets "afterSettleRan" to true, and records its own outcome through settle
    When race([racer1, settle(racer2)... ]) is run (racer 2 wrapped by a recorder that stores the Result it ended with)
    Then the race result is ok "winner"
    And "afterSettleRan" is false
    And racer 2 ended with outcome kind "aborted"
    # restated for plain JS: the loser stops at its next abort-aware await, not between two synchronous statements

  @B-Effect-coreconc01-31 @upstream:Effect.test.ts:1652 @core-A7
  Scenario: a racer that is not yet started when the race is decided never has its body called
    Given racer 1 waits on a deferred "stop"
    And racer 2 has a side effect "ran = true" in its body
    And the deferred is resolved by a hook that fires at the moment racer 2 is about to be started (test support: an iterable whose iterator resolves the deferred during the second pull)
    When race(iterable) runs
    Then the race result is ok "stop"
    And "ran" is false
    And both racers that were pulled have ended before race resolved

  @B-Effect-coreconc01-32 @upstream:Effect.test.ts:1682 @D-04
  Scenario: caller aborted while racers are being started aborts every started racer
    Given a controller and its signal
    And racer 1 aborts that controller synchronously and then waits forever (recording its abort)
    And racer 2 succeeds at once
    When race([racer1, racer2]) runs with the controller's signal
    Then the run resolves `{ kind: 'aborted', reason }` with the signal's reason
    And racer 1's abort listener ran
    And racer 2's body was not called
    # no further starts after the abort

  @B-Effect-coreconc01-33 @upstream:Effect.test.ts:1702 @D-04
  Scenario: a loser blocked in an abort-aware wait is aborted before it takes an item that arrives in the same turn
    Given a signal-aware single-slot queue "slot" and a deferred "winnerGate"
    And racer 1 takes from slot with its own signal and records its outcome
    And racer 2 resolves once winnerGate is resolved
    When race([racer1, racer2]) runs
    And in the same turn winnerGate is resolved and "item-1" is offered to slot
    Then race resolves with racer 2's value
    And slot.size is 1
    And racer 1 ended with outcome kind "aborted"

  @B-Effect-coreconc01-28 @upstream:Effect.test.ts:1543 @D-04 @Q-P01-06
  Scenario: endings that happen in the same turn follow the precedence defect over typed failure
    Given a deferred "go" that both racers await
    And racer 1 then fails with "error" and racer 2 then throws "defect" (a thrown string)
    When settle(race([racer1, racer2])) runs and "go" is resolved once
    Then the outcome is { kind: "defect", error: "defect", errors: [ "error" ] }
    # endings observed in the same drain of the microtask queue are one batch; the typed failure lost to the defect

  @B-Effect-coreconc01-28 @upstream:Effect.test.ts:1543 @D-04 @Q-P01-06
  Scenario: a defect that settles first wins over a slower typed failure and aborts it
    Given racer 1 throws Error("kaput") after 0 ms
    And racer 2 fails with "late" after 50 ms recording aborts
    When settle(race([racer1, racer2])) runs and the clock advances by 0 ms
    Then the outcome kind is "defect" and the defect is the same Error instance
    And racer 2 was aborted
    And the outcome has no errors list (the abort of racer 2 was caused by race itself) @core-A3

  @B-Effect-coreconc01-31 @D-04 @Q-API-core-10
  Scenario Outline: race and any with empty input are a misuse defect
    Given the input <input>
    When settle(<combinator>(<input>)) runs
    Then the outcome kind is "defect"
    And the defect is a RangeError

    Examples:
      | combinator | input                           |
      | race       | []                              |
      | any        | []                              |
      | race       | new Set<AnyOp>()                |
      | any        | (function* () {})()             |

  @B-Effect-coreconc01-32 @D-04
  Scenario: caller abort mid-race aborts the losers with the caller's reason and removes its listener
    Given a controller, a manual clock and two ops sleeping 500 ms and 800 ms and recording the reason they see
    When race([a, b]) runs with the controller's signal and then controller.abort(new Error("stop")) is called
    Then the run resolves `{ kind: 'aborted', reason }` with that Error instance
    And both ops recorded that same reason
    And both ops ended before the run promise resolved
    And the caller's signal has no abort listeners left added by race (listener count probe returns 0)

  @B-Effect-coreconc01-30 @D-04
  Scenario: race over a single op is that op
    Given one op returning ok 7
    When race([op]) runs
    Then the result is { kind: 'ok', value: 7 }

  @B-Effect-coreconc01-31 @D-04
  Scenario: an already aborted caller signal means no racer body is called
    Given a signal that is already aborted with reason "gone"
    When race([a, b]) runs with that signal
    Then the run resolves `{ kind: 'aborted', reason: "gone" }`
    And neither body was called

  # ---------------------------------------------------------------- any

  @B-Effect-coreconc01-27 @upstream:Effect.test.ts:1524 @D-04 @Q-C08-03
  Scenario: any lets a success win over an earlier failure and aborts and awaits the losers
    Given a manual clock
    And ops that succeed after 500, 300, 200, 100 ms recording aborts
    And one op that fails with "boom" after 0 ms
    When any([a500, a300, a200, fail0, a100]) runs and the clock advances by 100 ms
    Then the result is ok 100
    And the aborted array holds "a500", "a300", "a200" (in any order)
    # re-base: statement says race, behaviour is first success = any

  @B-Effect-coreconc01-27 @upstream:Effect.test.ts:1569 @D-04
  Scenario: any with a fast and a slow success aborts only the slow one, also under shield
    Given "fast" ok after 100 ms and "slow" ok after 500 ms
    When shield(any([fast, slow])) runs and the clock advances by 100 ms
    Then the result is ok "fast"
    And the aborted array is ["slow"]

  @B-Effect-coreconc01-28 @upstream:Effect.test.ts:1543 @D-04 @Q-API-core-03
  Scenario: any with only typed failures fails with the last one and lists the earlier ones as errors
    Given a manual clock
    And ops failing with "e1" after 10 ms, "e2" after 20 ms, "e3" after 30 ms
    When settle(any([...])) runs and the clock advances by 30 ms
    Then the outcome is { kind: "failure", error: "e3", errors: [ "e1", "e2" ] }

  @B-Effect-coreconc01-28 @upstream:Effect.test.ts:1543 @D-04 @Q-P01-06
  Scenario: any with a typed failure and a defect ends with the defect and suppresses the failure
    Given op 1 fails with "error" at once and op 2 throws "defect" after 10 ms
    When settle(any([op1, op2])) runs and the clock advances by 10 ms
    Then the outcome is { kind: "defect", error: "defect", errors: [ "error" ] }

  @B-Effect-coreconc01-28 @D-04
  Scenario: a defect ends any at once and aborts the others
    Given op 1 throws Error("bad") at once and op 2 would succeed after 500 ms, recording aborts
    When any([op1, op2]) runs
    Then the run resolves `{ kind: 'defect', defect }` with that same Error instance
    And op 2 was aborted and ended before the run resolved
    # a later success cannot rescue the run

  @B-Effect-coreconc01-27 @D-04
  Scenario: any ignores earlier typed failures until a success arrives
    Given op 1 fails with "e1" after 10 ms and op 2 succeeds with "late" after 20 ms
    When any([op1, op2]) runs and the clock advances by 20 ms
    Then the result is { kind: 'ok', value: "late" }
    And no errors information is reported (the result is plain ok)

  @B-Effect-coreconc01-32 @D-04
  Scenario: caller abort during any aborts every op and ends aborted with the reason
    Given two ops sleeping 500 and 900 ms recording the reason they saw
    When any([a, b]) runs with a controller signal and the controller aborts with "halt"
    Then the run resolves `{ kind: 'aborted', reason: "halt" }`
    And both ops saw "halt"
    And no listener added by any remains on the caller's signal

  @B-Effect-coreconc01-30 @core-A7 @upstream:Effect.test.ts:1628
  Scenario: any also stops a racer that is still starting once another racer succeeded
    Given racer 1 succeeds with "first" at once
    And racer 2 awaits sleep(10) and then sets "afterRan" to true
    When any([racer1, racer2]) runs
    Then the result is ok "first"
    And "afterRan" is false
    And racer 2 was aborted before race resolved

  @B-Effect-coreconc01-33 @D-04 @upstream:Effect.test.ts:1702
  Scenario: any aborts a loser blocked in an abort-aware wait before it consumes an item
    Given a signal-aware single-slot queue "slot", loser takes from slot, winner succeeds immediately
    When any([loser, winner]) runs and an item is offered to slot in the same turn
    Then the result is the winner's value
    And slot.size is 1
    And the loser ended "aborted"

  @B-Effect-coreconc01-29 @D-04
  Scenario: first-to-settle and first-success differ only in how a typed failure is treated
    Given op 1 fails with "boom" after 10 ms and op 2 succeeds with 2 after 20 ms
    When race([op1, op2]) runs and any([op1, op2]) runs, each with its own manual clock advanced by 20 ms
    Then race resolves { kind: 'failure', error: "boom" }
    And any resolves { kind: 'ok', value: 2 }
```

Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons are arbitrary values by design */
import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { settle } from '../src/outcome.ts';
import { any, race } from '../src/race-any.ts';
import { run } from '../src/run.ts';
import { shield } from '../src/shield.ts';
import type { Result } from '../src/result.ts';
import type { AnyOp, Op } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';
import {
  defectOf,
  delayed,
  early,
  failAfter,
  failing,
  failureOf,
  flush,
  flushAll,
  returning,
  settledPlain,
  suppressedOf,
  throwAfter,
  throwNow,
  throwing,
  untilAborted,
} from './support/ops.ts';
import { start } from './support/started.ts';

// ---------------------------------------------------------------- fixtures

interface Recorder {
  /** Labels whose signal aborted, in abort order. */
  readonly aborted: string[];
  /** Labels whose body has returned or thrown, in order, plus 'settled' once the run is observed. */
  readonly timeline: string[];
  /** Labels whose body started. */
  readonly bodies: string[];
}

function recorder(): Recorder {
  return { aborted: [], timeline: [], bodies: [] };
}

/** Succeeds with `value` after `ms` on the run clock; records its start, abort and end. */
function racer<A>(label: string, ms: number, value: A, rec: Recorder): Op<A> {
  return op('race-any-296')(async (ctx) => {
    rec.bodies.push(label);
    ctx.signal.addEventListener(
      'abort',
      () => {
        rec.aborted.push(label);
      },
      { once: true },
    );
    try {
      await ctx.sleep(ms);
      return value;
    } finally {
      rec.timeline.push(`ended ${label}`);
    }
  });
}

/** Fails with `error` after `ms`; records start, abort and end like `racer`. */
function failingRacer<E>(label: string, ms: number, error: E, rec: Recorder): Op<never, E> {
  return op<{ errors: E }>('race-any-316')(async (ctx) => {
    rec.bodies.push(label);
    ctx.signal.addEventListener(
      'abort',
      () => {
        rec.aborted.push(label);
      },
      { once: true },
    );
    try {
      await ctx.sleep(ms);
      return ctx.fail(error);
    } finally {
      rec.timeline.push(`ended ${label}`);
    }
  });
}

/** Notes in the timeline when the observed promise settles (attached before the test awaits it). */
function markSettled<T>(rec: Recorder, pending: Promise<T>): Promise<T> {
  const noted = pending.then(
    (value) => {
      rec.timeline.push('settled');
      return value;
    },
    (reason: unknown) => {
      rec.timeline.push('settled');
      throw reason;
    },
  );
  void noted.catch(() => undefined);
  return noted;
}

/**
 * A signal-aware single-slot queue. `take` always wakes on a later macrotask and then
 * checks its signal first, so an item offered in the same turn as an abort is not consumed.
 */
function slotQueue<T>() {
  const items: T[] = [];
  return {
    size: (): number => items.length,
    offer(item: T): void {
      items.push(item);
    },
    take(signal: AbortSignal): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const finish = (): void => {
          signal.removeEventListener('abort', finish);
          setImmediate(() => {
            if (signal.aborted) {
              reject(signal.reason);
              return;
            }
            const item = items.shift();
            if (item === undefined) {
              reject(new Error('slot is empty'));
              return;
            }
            resolve(item);
          });
        };
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        signal.addEventListener(
          'abort',
          () => {
            reject(signal.reason);
          },
          { once: true },
        );
        setImmediate(finish);
      });
    },
  };
}

/** Wraps an op: settles it and stores the outcome it ended with, then returns that outcome. */
function recording<A, E>(inner: Op<A, E>, outcomes: Result<A, E>[]): Op<Result<A, E>> {
  return op('race-any-397')(async (ctx) => {
    const outcome = await ctx.use(settle(inner));
    outcomes.push(outcome);
    return outcome;
  });
}

function sorted(values: readonly string[]): string[] {
  return values.toSorted();
}

describe('core/race-any', () => {
  // ---------------------------------------------------------------- race

  it('[B-Effect-coreconc01-31] race decides by the first op to end and aborts the started losers', async () => {
    const rec = recorder();
    const ops = [
      racer('a500', 500, 500, rec),
      racer('a300', 300, 300, rec),
      racer('a200', 200, 200, rec),
      racer('a100', 100, 100, rec),
    ];
    const started = await start(race(ops));
    const watched = markSettled(rec, started.pending);
    await started.clock.advance(100);
    expect(await watched).toEqual({ kind: 'ok', value: 100 });
    expect(sorted(rec.aborted)).toEqual(['a200', 'a300', 'a500']);
    const settledAt = rec.timeline.indexOf('settled');
    for (const loser of ['a500', 'a300', 'a200']) {
      const endedAt = rec.timeline.indexOf(`ended ${loser}`);
      expect(endedAt).toBeGreaterThanOrEqual(0);
      expect(endedAt).toBeLessThan(settledAt);
    }
  });

  it('[B-Effect-coreconc01-27] race with two ops aborts only the slow one', async () => {
    const rec = recorder();
    const started = await start(
      race([racer('fast', 100, 'fast', rec), racer('slow', 500, 'slow', rec)]),
    );
    await started.clock.advance(100);
    expect(await started.pending).toEqual({ kind: 'ok', value: 'fast' });
    expect(rec.aborted).toEqual(['slow']);
  });

  it('[B-Effect-coreconc01-27] race inside shield still aborts its losers', async () => {
    const rec = recorder();
    const inner = race([
      racer('a500', 500, 500, rec),
      racer('a300', 300, 300, rec),
      racer('a200', 200, 200, rec),
      racer('a100', 100, 100, rec),
    ]);
    const started = await start(shield(inner));
    await started.clock.advance(100);
    expect(await started.pending).toEqual({ kind: 'ok', value: 100 });
    expect(sorted(rec.aborted)).toEqual(['a200', 'a300', 'a500']);
  });

  it('[B-Effect-coreconc01-29] race ends with the first typed failure, and ops not yet started never start', async () => {
    const rec = recorder();
    const ops: Op<number, string>[] = [
      racer('a500', 500, 500, rec),
      racer('a300', 300, 300, rec),
      racer('a200', 200, 200, rec),
      failing('boom'),
      racer('a100', 100, 100, rec),
    ];
    const started = await start(race(ops));
    expect(await started.pending).toEqual({ kind: 'failure', error: 'boom' });
    expect(sorted(rec.aborted)).toEqual(['a200', 'a300', 'a500']);
    expect(rec.bodies).not.toContain('a100');
    expect(rec.bodies).toHaveLength(3);
  });

  it('[B-Effect-coreconc01-29] race first value wins and race inside shield aborts the slow loser', async () => {
    const rec = recorder();
    const started = await start(
      shield(race([racer('fast', 100, 'fast', rec), racer('slow', 500, 'slow', rec)])),
    );
    await started.clock.advance(100);
    expect(await started.pending).toEqual({ kind: 'ok', value: 'fast' });
    expect(rec.aborted).toEqual(['slow']);
  });

  it('[B-Effect-coreconc01-29] race settles with a typed failure that arrives before the slow success', async () => {
    const rec = recorder();
    const started = await start(
      race([failingRacer('bad', 100, 'boom', rec), racer('slow', 500, 'slow', rec)]),
    );
    await started.clock.advance(100);
    expect(await started.pending).toEqual({ kind: 'failure', error: 'boom' });
    expect(rec.aborted).toEqual(['slow']);
  });

  it('[B-Effect-coreconc01-30] a racer that decides the race while the next racer is starting makes that racer stop at its next await', async () => {
    const gate = deferred<string>();
    const state = { afterSettleRan: false };
    const outcomes: Result<string, never>[] = [];
    const first: Op<string> = op('first')(() => gate.promise);
    const second: Op<string> = op('second')(async (ctx) => {
      gate.resolve('winner');
      await ctx.sleep(1);
      state.afterSettleRan = true;
      return 'late';
    });
    const started = await start(race([first, recording(second, outcomes)]));
    expect(await started.pending).toEqual({ kind: 'ok', value: 'winner' });
    expect(state.afterSettleRan).toBe(false);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.kind).toBe('aborted');
  });

  it('[B-Effect-coreconc01-31] a racer that is not yet started when the race is decided never has its body called', async () => {
    const stop = deferred<string>();
    const rec = recorder();
    const state = { ran: false };
    const first: Op<string> = op('first')(async (ctx) => {
      rec.bodies.push('first');
      try {
        return await stop.promise;
      } finally {
        rec.timeline.push(`ended ${String(ctx.signal.aborted)}`);
      }
    });
    const second: Op<string> = op('second')(() => {
      state.ran = true;
      return Promise.resolve('second');
    });
    const iterable = (function* (): Generator<Op<string>> {
      yield first;
      stop.resolve('stop');
      yield second;
    })();
    const started = await start(race(iterable));
    const watched = markSettled(rec, started.pending);
    expect(await watched).toEqual({ kind: 'ok', value: 'stop' });
    expect(state.ran).toBe(false);
    expect(rec.bodies).toEqual(['first']);
    expect(rec.timeline.indexOf('settled')).toBeGreaterThan(
      rec.timeline.findIndex((entry) => entry.startsWith('ended')),
    );
  });

  it('[B-Effect-coreconc01-32] caller aborted while racers are being started aborts every started racer', async () => {
    const controller = new AbortController();
    const rec = recorder();
    const state = { body2: false };
    const first: Op<never> = op('first')<never>(async (ctx) => {
      rec.bodies.push('first');
      ctx.signal.addEventListener(
        'abort',
        () => {
          rec.aborted.push('first');
        },
        { once: true },
      );
      controller.abort('stop');
      return untilAborted(ctx.signal);
    });
    const second: Op<string> = op('second')(() => {
      state.body2 = true;
      return Promise.resolve('second');
    });
    const started = await start(race([first, second]), controller);
    const outcome = await started.pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 'stop' });
    expect(rec.aborted).toEqual(['first']);
    expect(state.body2).toBe(false);
  });

  it('[B-Effect-coreconc01-33] a loser blocked in an abort-aware wait is aborted before it takes an item that arrives in the same turn', async () => {
    const slot = slotQueue<string>();
    const winnerGate = deferred<string>();
    const outcomes: Result<string, never>[] = [];
    const loser: Op<string> = op('loser')((ctx) => slot.take(ctx.signal));
    const winner: Op<string> = op('winner')(() => winnerGate.promise);
    const started = await start(race([recording(loser, outcomes), winner]));
    winnerGate.resolve('winner-value');
    slot.offer('item-1');
    const outcome = await started.pending;
    expect(outcome).toEqual({ kind: 'ok', value: 'winner-value' });
    expect(slot.size()).toBe(1);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.kind).toBe('aborted');
  });

  it('[B-Effect-coreconc01-28] endings that happen in the same turn follow the precedence defect over typed failure', async () => {
    const go = deferred<undefined>();
    const failingOne: Op<never, string> = op<{ errors: string }>('failingOne')(async (ctx) => {
      await go.promise;
      return ctx.fail('error');
    });
    const throwingOne: Op<never> = op('throwingOne')<never>(async () => {
      await go.promise;
      return throwNow('defect');
    });
    const started = await start(race([failingOne, throwingOne]));
    go.resolve(undefined);
    const outcome = await started.pending;
    expect(outcome).toEqual({ kind: 'defect', defect: 'defect', errors: ['error'] });
  });

  it('[B-Effect-coreconc01-28] a defect that settles first wins over a slower typed failure and aborts it', async () => {
    const kaput = new Error('kaput');
    const rec = recorder();
    const started = await start(
      race([throwAfter(0, kaput), failingRacer('late', 50, 'late', rec)]),
    );
    await started.clock.advance(0);
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(kaput);
    expect(rec.aborted).toEqual(['late']);
    expect('errors' in outcome).toBe(false);
    expect(suppressedOf(outcome)).toBeUndefined();
  });

  const emptyRows: ReadonlyArray<{
    readonly name: string;
    readonly make: () => Op<unknown, unknown, never>;
  }> = [
    { name: 'race []', make: () => race([]) },
    { name: 'any []', make: () => any([]) },
    { name: 'race new Set<AnyOp>()', make: () => race(new Set<AnyOp>()) },
    {
      name: 'any (function* () {})()',
      make: () => any((function* (): Generator<AnyOp> {})()),
    },
  ];
  for (const row of emptyRows) {
    it(`[B-Effect-coreconc01-31] race and any with empty input are a misuse defect: ${row.name}`, async () => {
      const outcome = await settledPlain(row.make() as unknown as Op<unknown, unknown>);
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBeInstanceOf(RangeError);
    });
  }

  it("[B-Effect-coreconc01-32] caller abort mid-race aborts the losers with the caller's reason and removes its listener", async () => {
    const rec = recorder();
    const reasons: unknown[] = [];
    const watchReason = (label: string, ms: number): Op<string> =>
      op('watchReason')(async (ctx) => {
        try {
          await ctx.sleep(ms);
          return label;
        } catch (thrown) {
          reasons.push(thrown);
          throw thrown;
        } finally {
          rec.timeline.push(`ended ${label}`);
        }
      });
    const controller = new AbortController();
    const clock = manualClock();
    const pending = early(
      run(
        race([watchReason('a', 500), watchReason('b', 800)]),
        {},
        { signal: controller.signal, clock },
      ),
    );
    const watched = markSettled(rec, pending);
    await flushAll();
    const stop = new Error('stop');
    controller.abort(stop);
    const outcome = await watched;
    expect(outcome.kind).toBe('aborted');
    expect(outcome.kind === 'aborted' ? outcome.reason : undefined).toBe(stop);
    expect(reasons).toHaveLength(2);
    expect(reasons[0]).toBe(stop);
    expect(reasons[1]).toBe(stop);
    expect(rec.timeline.indexOf('settled')).toBe(2);
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[B-Effect-coreconc01-30] race over a single op is that op', async () => {
    expect(await run(race([returning(7)]))).toEqual({ kind: 'ok', value: 7 });
  });

  it('[B-Effect-coreconc01-31] an already aborted caller signal means no racer body is called', async () => {
    const rec = recorder();
    const controller = new AbortController();
    controller.abort('gone');
    const clock = manualClock();
    const pending = early(
      run(
        race([racer('a', 10, 1, rec), racer('b', 10, 2, rec)]),
        {},
        { signal: controller.signal, clock },
      ),
    );
    const outcome = await pending;
    expect(outcome.kind).toBe('aborted');
    expect(outcome.kind === 'aborted' ? outcome.reason : undefined).toBe('gone');
    expect(rec.bodies).toEqual([]);
  });

  // ---------------------------------------------------------------- any

  it('[B-Effect-coreconc01-27] any lets a success win over an earlier failure and aborts and awaits the losers', async () => {
    const rec = recorder();
    const ops: Op<number, string>[] = [
      racer('a500', 500, 500, rec),
      racer('a300', 300, 300, rec),
      racer('a200', 200, 200, rec),
      failing('boom'),
      racer('a100', 100, 100, rec),
    ];
    const started = await start(any(ops));
    const watched = markSettled(rec, started.pending);
    await started.clock.advance(100);
    expect(await watched).toEqual({ kind: 'ok', value: 100 });
    expect(sorted(rec.aborted)).toEqual(['a200', 'a300', 'a500']);
    const settledAt = rec.timeline.indexOf('settled');
    for (const loser of ['a500', 'a300', 'a200']) {
      expect(rec.timeline.indexOf(`ended ${loser}`)).toBeLessThan(settledAt);
    }
  });

  it('[B-Effect-coreconc01-27] any with a fast and a slow success aborts only the slow one, also under shield', async () => {
    const rec = recorder();
    const started = await start(
      shield(any([racer('fast', 100, 'fast', rec), racer('slow', 500, 'slow', rec)])),
    );
    await started.clock.advance(100);
    expect(await started.pending).toEqual({ kind: 'ok', value: 'fast' });
    expect(rec.aborted).toEqual(['slow']);
  });

  it('[B-Effect-coreconc01-28] any with only typed failures fails with the last one and lists the earlier ones as errors', async () => {
    const started = await start(
      any([failAfter(10, 'e1'), failAfter(20, 'e2'), failAfter(30, 'e3')]),
    );
    await started.clock.advance(30);
    expect(await started.pending).toEqual({
      kind: 'failure',
      error: 'e3',
      errors: ['e1', 'e2'],
    });
  });

  it('[B-Effect-coreconc01-28] any with a typed failure and a defect ends with the defect and suppresses the failure', async () => {
    const started = await start(any([failing('error'), throwAfter(10, 'defect')]));
    await started.clock.advance(10);
    expect(await started.pending).toEqual({
      kind: 'defect',
      defect: 'defect',
      errors: ['error'],
    });
  });

  it('[B-Effect-coreconc01-28] a defect ends any at once and aborts the others', async () => {
    const bad = new Error('bad');
    const rec = recorder();
    const clock = manualClock();
    const pending = early(
      run(any([throwing(bad), racer('slow', 500, 'slow', rec)]), {}, { clock }),
    );
    const watched = markSettled(rec, pending);
    const outcome = await watched;
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, bad)).toBe(true);
    expect(rec.aborted).toEqual(['slow']);
    expect(rec.timeline.indexOf('ended slow')).toBeLessThan(rec.timeline.indexOf('settled'));
  });

  it('[B-Effect-coreconc01-27] any ignores earlier typed failures until a success arrives', async () => {
    const clock = manualClock();
    const pending = early(run(any([failAfter(10, 'e1'), delayed(20, 'late')]), {}, { clock }));
    await clock.advance(20);
    const result = await pending;
    expect(result).toEqual({ kind: 'ok', value: 'late' });
    expect(Object.keys(result)).toEqual(['kind', 'value']);
  });

  it('[B-Effect-coreconc01-32] caller abort during any aborts every op and ends aborted with the reason', async () => {
    const reasons: unknown[] = [];
    const watchReason = (ms: number): Op<number> =>
      op('watchReason')(async (ctx) => {
        try {
          await ctx.sleep(ms);
          return ms;
        } catch (thrown) {
          reasons.push(thrown);
          throw thrown;
        }
      });
    const controller = new AbortController();
    const clock = manualClock();
    const pending = early(
      run(any([watchReason(500), watchReason(900)]), {}, { signal: controller.signal, clock }),
    );
    await flushAll();
    controller.abort('halt');
    const outcome = await pending;
    expect(outcome.kind).toBe('aborted');
    expect(outcome.kind === 'aborted' ? outcome.reason : undefined).toBe('halt');
    expect(reasons).toEqual(['halt', 'halt']);
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[B-Effect-coreconc01-30] any also stops a racer that is still starting once another racer succeeded', async () => {
    const rec = recorder();
    const state = { afterRan: false };
    const first: Op<string> = op('first')(async () => {
      await Promise.resolve();
      return 'first';
    });
    const second: Op<string> = op('second')(async (ctx) => {
      rec.bodies.push('second');
      ctx.signal.addEventListener(
        'abort',
        () => {
          rec.aborted.push('second');
        },
        { once: true },
      );
      try {
        await ctx.sleep(10);
        state.afterRan = true;
        return 'second';
      } finally {
        rec.timeline.push('ended second');
      }
    });
    const started = await start(any([first, second]));
    const watched = markSettled(rec, started.pending);
    expect(await watched).toEqual({ kind: 'ok', value: 'first' });
    expect(state.afterRan).toBe(false);
    const ranButNotAborted = rec.bodies.includes('second') && !rec.aborted.includes('second');
    expect(ranButNotAborted).toBe(false);
    if (rec.bodies.includes('second')) {
      expect(rec.timeline.indexOf('ended second')).toBeLessThan(rec.timeline.indexOf('settled'));
    }
  });

  it('[B-Effect-coreconc01-33] any aborts a loser blocked in an abort-aware wait before it consumes an item', async () => {
    const slot = slotQueue<string>();
    const outcomes: Result<string, never>[] = [];
    const loser: Op<string> = op('loser')((ctx) => slot.take(ctx.signal));
    const winner: Op<string> = op('winner')(async () => {
      await Promise.resolve();
      return 'winner';
    });
    const clock = manualClock();
    const pending = early(settledPlain(any([recording(loser, outcomes), winner]), { clock }));
    slot.offer('item-1');
    const outcome = await pending;
    await flush();
    expect(outcome).toEqual({ kind: 'ok', value: 'winner' });
    expect(slot.size()).toBe(1);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.kind).toBe('aborted');
  });

  it('[B-Effect-coreconc01-29] first-to-settle and first-success differ only in how a typed failure is treated', async () => {
    const raceClock = manualClock();
    const racePending = early(
      settledPlain(race([failAfter(10, 'boom'), delayed(20, 2)]), { clock: raceClock }),
    );
    await raceClock.advance(20);
    const raced = await racePending;
    expect(raced).toEqual({ kind: 'failure', error: 'boom' });
    expect(failureOf(raced)).toBe('boom');

    const anyClock = manualClock();
    const anyPending = early(
      settledPlain(any([failAfter(10, 'boom'), delayed(20, 2)]), { clock: anyClock }),
    );
    await anyClock.advance(20);
    expect(await anyPending).toEqual({ kind: 'ok', value: 2 });
  });
});
