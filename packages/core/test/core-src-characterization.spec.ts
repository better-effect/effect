/*
Feature: core combinators keep their behaviour while their functions are split (T-1241)
  As a maintainer who splits long core functions into small helpers
  I want the abort-related branches that no other spec reaches pinned
  So that the refactor changes no ending, no errors list and no start order

  Scenario: airlock checks the abort before it checks the retry count
    Given an airlock whose transient class is Busy, with retry { times: 0 } and a counting random source
    And a call that rejects with a plain Error("busy") once the caller aborts with "halt"
    When the run starts and the caller aborts during the call
    Then the run ends aborted with "halt" (not a defect carrying the Busy failure)
    And the random source is never asked

  Scenario: race and any treat a throwing producer as a defect
    Given an iterable whose next() throws Error("boom") before it yields any op
    When race(iterable) runs, and when any(iterable) runs
    Then each run ends as the defect Error("boom") (not the empty-input RangeError)
    And given an iterable that yields one waiting op and then throws Error("boom")
    When any(iterable) runs
    Then the run ends as the defect Error("boom") and the started op was aborted

  Scenario: any stops starting ops once the caller is aborted
    Given a caller controller and an iterable that yields a waiting op "a", then aborts the caller with "halt" and yields "b"
    When any(iterable) runs under that caller
    Then the run ends aborted with "halt"
    And "b" was never started

  Scenario: a race that started nothing because the caller aborted is aborted, not empty
    Given a caller controller and an iterable whose next() aborts the caller with "halt" and then reports done
    When race(iterable) runs under that caller, and when any(iterable) runs under a fresh one
    Then each run ends aborted with "halt" (not the empty-input RangeError)

  Scenario: settle trusts an aborted ending the op recorded for the value it throws
    Given an op that records an aborted ending { value: Error("gone"), errors: ["lost"] } on its context and then rejects with that Error
    When settle(op) runs with no aborted caller
    Then the result is { kind: 'aborted', reason: that Error, errors: ["lost"] }

  Scenario: resource keeps the abort reason when the shielded acquire throws after the abort
    Given an acquire that waits for a gate and then throws Error("acquire")
    When the run starts, the caller aborts with "halt" and the gate opens
    Then the run ends as the defect Error("acquire") with errors ["halt"]

  Scenario: resource keeps the abort reason when the release after an aborted acquire throws
    Given an acquire that waits for a gate and then succeeds with 1, and a release that throws Error("release")
    When the run starts, the caller aborts with "halt" and the gate opens
    Then the run ends as the defect Error("release") with errors ["halt"]

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { reportEnding } from '../src/internal/ending.ts';
import { op } from '../src/op.ts';
import { settle } from '../src/outcome.ts';
import { any, race } from '../src/race-any.ts';
import { resource } from '../src/resource.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import type { Op } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';
import { untilAborted } from './support/ops.ts';

const boom = new Error('boom');
const gone = new Error('gone');

class Busy extends NamedError('Busy')<{ cause: unknown }> {
  readonly transient = true as const;
}

const waiting: Op<never> = op('characterization-waiting')<never>((ctx) => untilAborted(ctx.signal));

function throwingProducer(before: readonly Op<never>[]): Iterable<Op<never>> {
  return {
    [Symbol.iterator]: () => {
      let index = 0;
      return {
        next: (): IteratorResult<Op<never>> => {
          const value = before[index];
          index += 1;
          if (value === undefined) {
            throw boom;
          }
          return { done: false, value };
        },
      };
    },
  };
}

describe('core/src characterization (T-1241)', () => {
  it('airlock checks the abort before the retry count', async () => {
    const controller = new AbortController();
    let asked = 0;
    const random = (): number => {
      asked += 1;
      return 0.5;
    };
    const busy = airlock({
      classify: (thrown) => new Busy({ cause: thrown }),
      transient: [Busy],
      retry: { times: 0 },
    })((signal) => untilAborted(signal).catch(() => Promise.reject(new Error('busy'))));
    const pending = run(busy, {}, { clock: manualClock(), random, signal: controller.signal });
    controller.abort('halt');
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(asked).toBe(0);
  });

  it('race and any treat a producer that throws first as a defect', async () => {
    expect(await run(race(throwingProducer([])))).toEqual({
      kind: 'defect',
      defect: boom,
    });
    expect(await run(any(throwingProducer([])))).toEqual({
      kind: 'defect',
      defect: boom,
    });
  });

  it('any aborts the started op when the producer throws later', async () => {
    const aborted: unknown[] = [];
    const watched: Op<never> = op('characterization-watched')<never>((ctx) =>
      untilAborted(ctx.signal).catch((reason: unknown) => {
        aborted.push(reason);
        throw reason;
      }),
    );
    expect(await run(any(throwingProducer([watched])))).toEqual({
      kind: 'defect',
      defect: boom,
    });
    expect(aborted).toHaveLength(1);
  });

  it('any stops starting ops once the caller is aborted', async () => {
    const controller = new AbortController();
    const startedB: string[] = [];
    // A bare op function (no op() guard) so a start under an aborted signal is still recorded.
    const b: Op<never> = (_deps, ctx) => {
      startedB.push('b');
      return untilAborted(ctx?.signal ?? new AbortController().signal);
    };
    const input: Iterable<Op<never>> = {
      [Symbol.iterator]: () => {
        let step = 0;
        return {
          next: (): IteratorResult<Op<never>> => {
            step += 1;
            if (step === 1) {
              return { done: false, value: waiting };
            }
            if (step === 2) {
              controller.abort('halt');
              return { done: false, value: b };
            }
            return { done: true, value: undefined };
          },
        };
      },
    };
    expect(await run(any(input), {}, { signal: controller.signal })).toEqual({
      kind: 'aborted',
      reason: 'halt',
    });
    expect(startedB).toEqual([]);
  });

  it('a race that started nothing because the caller aborted is aborted, not empty', async () => {
    const abortingEmpty = (controller: AbortController): Iterable<Op<never>> => ({
      [Symbol.iterator]: () => ({
        next: (): IteratorResult<Op<never>> => {
          controller.abort('halt');
          return { done: true, value: undefined };
        },
      }),
    });
    const first = new AbortController();
    expect(await run(race(abortingEmpty(first)), {}, { signal: first.signal })).toEqual({
      kind: 'aborted',
      reason: 'halt',
    });
    const second = new AbortController();
    expect(await run(any(abortingEmpty(second)), {}, { signal: second.signal })).toEqual({
      kind: 'aborted',
      reason: 'halt',
    });
  });

  it('settle trusts an aborted ending the op recorded for the value it throws', async () => {
    const recorded: Op<never> = (_deps, ctx) => {
      reportEnding(ctx, { kind: 'aborted', value: gone, errors: ['lost'] });
      return Promise.reject(gone);
    };
    expect(await run(settle(recorded))).toEqual({
      kind: 'ok',
      value: { kind: 'aborted', reason: gone, errors: ['lost'] },
    });
  });

  it('resource keeps the abort reason when the shielded acquire throws after the abort', async () => {
    const controller = new AbortController();
    const gate = deferred<undefined>();
    const thrown = new Error('acquire');
    const acquire: Op<number> = op('characterization-acquire')(async () => {
      await gate.promise;
      throw thrown;
    });
    const pending = run(
      resource(acquire, () => undefined),
      {},
      { signal: controller.signal },
    );
    controller.abort('halt');
    gate.resolve(undefined);
    expect(await pending).toEqual({
      kind: 'defect',
      defect: thrown,
      errors: ['halt'],
    });
  });

  it('resource keeps the abort reason when the release after an aborted acquire throws', async () => {
    const controller = new AbortController();
    const gate = deferred<undefined>();
    const thrown = new Error('release');
    const acquire: Op<number> = op('characterization-acquire-ok')(async () => {
      await gate.promise;
      return 1;
    });
    const pending = run(
      resource(acquire, () => {
        throw thrown;
      }),
      {},
      { signal: controller.signal },
    );
    controller.abort('halt');
    gate.resolve(undefined);
    expect(await pending).toEqual({
      kind: 'defect',
      defect: thrown,
      errors: ['halt'],
    });
  });
});
