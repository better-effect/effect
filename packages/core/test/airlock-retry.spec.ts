/*
# core/airlock-retry

Source: T-1107 (DL-54, DV-14, Q-P3-08 / Q-P3-09 / Q-P3-19 closed; D-H7-01 delta: the new option types extend `AirlockBaseOptions`). Compile-time scenarios live in test/typetest-airlock-retry.ts.
Wait before extra try n (n = 1, 2, ...) = random() * min(maxDelay, base * factor ** (n - 1)), slept on the run's clock with the run's random source. Defaults: 3 extra tries, base 100, factor 2, maxDelay 2000.
Reading of Q-API-core-13: when the tries are used up the op ends as a defect carrying the last classified object.
Reading of abort: an abort during a wait ends the run aborted with the signal's reason at once; a transient failure that arrives after an abort is not retried and also ends aborted.

```gherkin
@core @airlock @DL-54
Feature: core/airlock-retry
  As an author who wraps a flaky library call
  I want the failure classes I list as transient to be repeated by the airlock with growing, jittered waits
  so that short outages do not reach the caller, while I can still switch retry off.

  @DL-54 @DV-14
  Scenario: the named defaults are 3 extra tries, 100 ms base, factor 2, 2000 ms cap
    Then AIRLOCK_RETRY_TIMES is 3, AIRLOCK_RETRY_BASE_MS is 100, AIRLOCK_RETRY_FACTOR is 2, AIRLOCK_RETRY_MAX_DELAY_MS is 2000

  @DL-54 @Q-P3-08
  Scenario: a listed transient failure is retried with the default policy on the run clock
    Given an airlock with transient [ConnectionLost], a call that always rejects, a manual clock and random fixed at 0.5
    When I run it
    Then the call is made once at once, again after 50 ms, again after 100 ms more, and a last time after 200 ms more
    And after that no further call is made

  @DL-54
  Scenario: a retry that succeeds ends ok and classify ran once per failed attempt
    Given the call rejects twice and then resolves 9
    When I run it and let the waits pass
    Then the outcome is ok with 9, the call ran 3 times and classify ran 2 times

  @DL-54
  Scenario: a failure whose class is not listed is not retried and stays in the error type
    Given transient [ConnectionLost] and a call whose rejection classifies to QueryFailed
    When I run it
    Then the outcome is a failure with that QueryFailed and the call ran once

  @DL-54 @Q-API-core-13
  Scenario: when the tries are used up the op ends as a defect carrying the last classified object
    Given a call that always rejects with a transient failure and the default policy
    When I run it and let every wait pass
    Then the call ran 4 times and classify ran 4 times
    And the outcome is a defect whose value is the classify result of the fourth attempt

  @DL-54 @DL-42
  Scenario: a policy object sets the times, base, factor and cap, and a wait never exceeds the cap
    Given retry { times: 3, base: 100, factor: 2, maxDelay: 150 } and random fixed at 1
    When I run a call that always rejects with a transient failure
    Then the waits are 100, 150 and 150 ms

  @DL-54
  Scenario: fields missing from a policy take their defaults
    Given retry { times: 1 } and random fixed at 1
    When I run a call that always rejects with a transient failure
    Then there is one extra try after 100 ms and the op then ends as a defect

  @DL-54
  Scenario: the random source of the run is read once per wait
    Given a random spy and a call that rejects transiently twice and then resolves
    When I run it and let the waits pass
    Then the random spy was called exactly twice

  @DL-54
  Scenario: every attempt gets the run's own signal
    Given a call spy that fails once transiently and then resolves
    When I run it with my own AbortSignal
    Then both calls received that very signal

  @DL-54
  Scenario: a synchronous throw inside the call is a failure that is retried too
    Given a call that throws a thrown value once and then resolves 4
    When I run it and let the wait pass
    Then the outcome is ok with 4 and the call ran twice

  @DL-54
  Scenario: times 0 makes one call and the transient failure ends as a defect at once
    Given retry { times: 0 } and a call that rejects transiently
    When I run it
    Then the call ran once, no timer was set on the clock and the outcome is a defect with the classified object

  @DL-56 @DV-14
  Scenario: retry false makes one call and the listed class stays an ordinary typed failure
    Given transient [ConnectionLost] with retry: false and a call that rejects transiently
    When I run it
    Then the call ran once and the outcome is a failure carrying the ConnectionLost

  @DL-54 @DV-06
  Scenario: an abort during a wait ends the run aborted with the reason, at once
    Given the default policy and a call that rejected transiently, so a wait is pending
    When I abort the run with a reason during the wait
    Then the outcome is aborted with that reason, no timer is left on the clock and no further call is made
    And classify ran once

  @DL-54 @DV-06
  Scenario: an abort while the call is pending is not classified and not retried
    Given a call that waits for its signal and rejects with the reason
    When I abort the run while the call is pending
    Then the outcome is aborted with the reason and classify did not run

  @DL-54 @DV-06
  Scenario: a transient failure that arrives after an abort is not retried
    Given a call that rejects transiently only after the signal is aborted
    When I abort the run and let the call reject
    Then the outcome is aborted with the reason and the call ran once

  @DL-29 @DL-54
  Scenario: a classify that throws on a later attempt ends the op as a defect
    Given classify returns a transient failure the first time and throws k the second time
    When I run it and let the wait pass
    Then the outcome is a defect with k and the call ran twice

  @DL-54
  Scenario Outline: an invalid times is rejected when the airlock is created
    When I create an airlock with retry { times: <times> }
    Then it throws a RangeError
    Examples: -1, 1.5, NaN, Infinity, 9007199254740992

  @DL-54
  Scenario: an empty transient list retries nothing
    Given transient [] and a call that rejects
    When I run it
    Then the outcome is a failure and the call ran once
```

Unit tests are generated from this BDD description.
Type scenarios (transient list typing, retry: false, compile errors) are in test/typetest-airlock-retry.ts.
*/
import { describe, expect, it } from '@rstest/core';
import {
  AIRLOCK_RETRY_BASE_MS,
  AIRLOCK_RETRY_FACTOR,
  AIRLOCK_RETRY_MAX_DELAY_MS,
  AIRLOCK_RETRY_TIMES,
  airlock,
} from '../src/airlock.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import type { Result } from '../src/result.ts';
import type { Op, RunContext } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';
import type { ManualClock } from './support/manual-clock.ts';
import { defectOf, failureOf, flush, reasonOf, spy, untilAborted } from './support/ops.ts';

class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {
  readonly transient = true as const;
}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}

type Failure = ConnectionLost | QueryFailed;

function classifier(): {
  readonly made: Failure[];
  readonly classify: (thrown: unknown) => Failure;
} {
  const made: Failure[] = [];
  return {
    made,
    classify: (thrown) => {
      const error =
        thrown instanceof Error && thrown.message === 'bad'
          ? new QueryFailed({ cause: thrown })
          : new ConnectionLost({ cause: thrown });
      made.push(error);
      return error;
    },
  };
}

const rejectLost = (): Promise<number> => Promise.reject(new Error('lost'));

function start<A, E>(
  target: Op<A, E>,
  clock: ManualClock,
  random: () => number,
  signal?: AbortSignal,
): Promise<Result<A, E>> {
  const ctx: RunContext = signal === undefined ? { clock, random } : { clock, random, signal };
  return run(target, {}, ctx);
}

describe('core/airlock-retry', () => {
  it('[DL-54 DV-14] the named defaults are 3 extra tries, 100 ms base, factor 2, 2000 ms cap', () => {
    expect([
      AIRLOCK_RETRY_TIMES,
      AIRLOCK_RETRY_BASE_MS,
      AIRLOCK_RETRY_FACTOR,
      AIRLOCK_RETRY_MAX_DELAY_MS,
    ]).toEqual([3, 100, 2, 2000]);
  });

  it('[DL-54 Q-P3-08] a listed transient failure is retried with the default policy on the run clock', async () => {
    const clock = manualClock();
    const call = spy(rejectLost);
    const { classify } = classifier();
    const pending = start(
      airlock({ classify, transient: [ConnectionLost] })(call.fn),
      clock,
      () => 0.5,
    );
    await clock.advance(49);
    expect(call.calls.length).toBe(1);
    await clock.advance(1);
    expect(call.calls.length).toBe(2);
    await clock.advance(99);
    expect(call.calls.length).toBe(2);
    await clock.advance(1);
    expect(call.calls.length).toBe(3);
    await clock.advance(199);
    expect(call.calls.length).toBe(3);
    await clock.advance(1);
    expect(call.calls.length).toBe(4);
    await pending;
    await clock.advance(10_000);
    expect(call.calls.length).toBe(4);
  });

  it('[DL-54] a retry that succeeds ends ok and classify ran once per failed attempt', async () => {
    const clock = manualClock();
    let n = 0;
    const call = spy(() => (n++ < 2 ? rejectLost() : Promise.resolve(9)));
    const { classify, made } = classifier();
    const pending = start(
      airlock({ classify, transient: [ConnectionLost] })(call.fn),
      clock,
      () => 0.5,
    );
    await clock.advance(1000);
    expect(await pending).toEqual({ kind: 'ok', value: 9 });
    expect(call.calls.length).toBe(3);
    expect(made.length).toBe(2);
  });

  it('[DL-54] a failure whose class is not listed is not retried and stays in the error type', async () => {
    const clock = manualClock();
    const call = spy((): Promise<number> => Promise.reject(new Error('bad')));
    const { classify, made } = classifier();
    const outcome = await start(
      airlock({ classify, transient: [ConnectionLost] })(call.fn),
      clock,
      () => 0.5,
    );
    expect(failureOf(outcome)).toBe(made[0]);
    expect(call.calls.length).toBe(1);
  });

  it('[DL-54 Q-API-core-13] when the tries are used up the op ends as a defect carrying the last classified object', async () => {
    const clock = manualClock();
    const call = spy(rejectLost);
    const { classify, made } = classifier();
    const pending = start(
      airlock({ classify, transient: [ConnectionLost] })(call.fn),
      clock,
      () => 0.5,
    );
    await clock.advance(10_000);
    const outcome = await pending;
    expect(call.calls.length).toBe(4);
    expect(made.length).toBe(4);
    expect(defectOf(outcome)).toBe(made[3]);
  });

  it('[DL-54 DL-42] a policy object sets the times, base, factor and cap, and a wait never exceeds the cap', async () => {
    const clock = manualClock();
    const call = spy(rejectLost);
    const { classify } = classifier();
    const pg = airlock({
      classify,
      transient: [ConnectionLost],
      retry: { times: 3, base: 100, factor: 2, maxDelay: 150 },
    });
    const pending = start(pg(call.fn), clock, () => 1);
    await clock.advance(99);
    expect(call.calls.length).toBe(1);
    await clock.advance(1);
    expect(call.calls.length).toBe(2);
    await clock.advance(149);
    expect(call.calls.length).toBe(2);
    await clock.advance(1);
    expect(call.calls.length).toBe(3);
    await clock.advance(149);
    expect(call.calls.length).toBe(3);
    await clock.advance(1);
    expect(call.calls.length).toBe(4);
    await pending;
  });

  it('[DL-54] fields missing from a policy take their defaults', async () => {
    const clock = manualClock();
    const call = spy(rejectLost);
    const { classify } = classifier();
    const pg = airlock({
      classify,
      transient: [ConnectionLost],
      retry: { times: 1 },
    });
    const pending = start(pg(call.fn), clock, () => 1);
    await clock.advance(99);
    expect(call.calls.length).toBe(1);
    await clock.advance(1);
    expect(call.calls.length).toBe(2);
    expect((await pending).kind).toBe('defect');
  });

  it('[DL-54] the random source of the run is read once per wait', async () => {
    const clock = manualClock();
    let n = 0;
    const call = spy(() => (n++ < 2 ? rejectLost() : Promise.resolve(1)));
    const random = spy(() => 0.5);
    const { classify } = classifier();
    const pending = start(
      airlock({ classify, transient: [ConnectionLost] })(call.fn),
      clock,
      random.fn,
    );
    await clock.advance(1000);
    await pending;
    expect(random.calls.length).toBe(2);
  });

  it("[DL-54] every attempt gets the run's own signal", async () => {
    const clock = manualClock();
    const controller = new AbortController();
    let n = 0;
    const call = spy((signal: AbortSignal) =>
      n++ < 1 ? rejectLost() : Promise.resolve(signal.aborted ? 0 : 1),
    );
    const { classify } = classifier();
    const pending = start(
      airlock({ classify, transient: [ConnectionLost] })(call.fn),
      clock,
      () => 0.5,
      controller.signal,
    );
    await clock.advance(1000);
    await pending;
    expect(call.calls.map(([signal]) => signal)).toEqual([controller.signal, controller.signal]);
  });

  it('[DL-54] a synchronous throw inside the call is a failure that is retried too', async () => {
    const clock = manualClock();
    let n = 0;
    const call = spy((): Promise<number> => {
      if (n++ < 1) {
        throw new Error('sync');
      }
      return Promise.resolve(4);
    });
    const { classify } = classifier();
    const pending = start(
      airlock({ classify, transient: [ConnectionLost] })(call.fn),
      clock,
      () => 0.5,
    );
    await clock.advance(1000);
    expect(await pending).toEqual({ kind: 'ok', value: 4 });
    expect(call.calls.length).toBe(2);
  });

  it('[DL-54] times 0 makes one call and the transient failure ends as a defect at once', async () => {
    const clock = manualClock();
    const call = spy(rejectLost);
    const { classify, made } = classifier();
    const pg = airlock({
      classify,
      transient: [ConnectionLost],
      retry: { times: 0 },
    });
    const outcome = await start(pg(call.fn), clock, () => 0.5);
    expect(call.calls.length).toBe(1);
    expect(clock.pending()).toBe(0);
    expect(defectOf(outcome)).toBe(made[0]);
  });

  it('[DL-56 DV-14] retry false makes one call and the listed class stays an ordinary typed failure', async () => {
    const clock = manualClock();
    const call = spy(rejectLost);
    const { classify, made } = classifier();
    const pg = airlock({ classify, transient: [ConnectionLost], retry: false });
    const outcome = await start(pg(call.fn), clock, () => 0.5);
    expect(call.calls.length).toBe(1);
    expect(failureOf(outcome)).toBe(made[0]);
  });

  it('[DL-54 DV-06] an abort during a wait ends the run aborted with the reason, at once', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const call = spy(rejectLost);
    const { classify, made } = classifier();
    const pending = start(
      airlock({ classify, transient: [ConnectionLost] })(call.fn),
      clock,
      () => 0.5,
      controller.signal,
    );
    await clock.advance(10);
    expect(clock.pending()).toBe(1);
    const reason = new Error('stop');
    controller.abort(reason);
    const outcome = await pending;
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe(reason);
    expect(clock.pending()).toBe(0);
    await clock.advance(10_000);
    expect(call.calls.length).toBe(1);
    expect(made.length).toBe(1);
  });

  it('[DL-54 DV-06] an abort while the call is pending is not classified and not retried', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const { classify, made } = classifier();
    const pg = airlock({ classify, transient: [ConnectionLost] });
    const pending = start(
      pg((signal) => untilAborted(signal)),
      clock,
      () => 0.5,
      controller.signal,
    );
    await flush();
    const reason = new Error('stop');
    controller.abort(reason);
    const outcome = await pending;
    expect(reasonOf(outcome)).toBe(reason);
    expect(made.length).toBe(0);
    expect(clock.pending()).toBe(0);
  });

  it('[DL-54 DV-06] a transient failure that arrives after an abort is not retried', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const release = deferred<number>();
    const call = spy((): Promise<number> => release.promise);
    const { classify } = classifier();
    const pending = start(
      airlock({ classify, transient: [ConnectionLost] })(call.fn),
      clock,
      () => 0.5,
      controller.signal,
    );
    await flush();
    const reason = new Error('stop');
    controller.abort(reason);
    release.reject(new Error('lost'));
    const outcome = await pending;
    expect(reasonOf(outcome)).toBe(reason);
    expect(call.calls.length).toBe(1);
    expect(clock.pending()).toBe(0);
  });

  it('[DL-29 DL-54] a classify that throws on a later attempt ends the op as a defect', async () => {
    const clock = manualClock();
    const k = new Error('classify broke');
    let n = 0;
    const call = spy(rejectLost);
    const pg = airlock({
      classify: (thrown: unknown): ConnectionLost => {
        if (n++ > 0) {
          throw k;
        }
        return new ConnectionLost({ cause: thrown });
      },
      transient: [ConnectionLost],
    });
    const pending = start(pg(call.fn), clock, () => 0.5);
    await clock.advance(1000);
    expect(defectOf(await pending)).toBe(k);
    expect(call.calls.length).toBe(2);
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    '[DL-54] an invalid times (%s) is rejected when the airlock is created',
    (times) => {
      const { classify } = classifier();
      expect(() => airlock({ classify, transient: [ConnectionLost], retry: { times } })).toThrow(
        RangeError,
      );
    },
  );

  it('[DL-54] an empty transient list retries nothing', async () => {
    const clock = manualClock();
    const call = spy((): Promise<number> => Promise.reject(new Error('lost')));
    const { classify } = classifier();
    const outcome = await start(
      airlock({ classify, transient: [], retry: false })(call.fn),
      clock,
      () => 0.5,
    );
    expect(outcome.kind).toBe('failure');
    expect(call.calls.length).toBe(1);
  });
});
