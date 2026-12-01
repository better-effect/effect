/*
# core/shield

Package `@better-effect/core`, unit `shield`: let an op finish although the caller is aborted, then end the caller aborted.

```gherkin
# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
Feature: core/shield
  As a developer with a step that must not be cut in half (a commit, a release, a flush)
  I want to run it to completion even when the caller aborts
  so that the step finishes cleanly and the caller still ends as aborted afterwards.

  # Local fixtures
  #   gate = a deferred the spec opens by hand; critical = an op that logs 'critical start',
  #   awaits the gate, then logs 'critical end' and returns 'done'
  #   after = an abort-aware step: a later `use(sleep-like op)` or `await sleep(0)` in the caller body
  #   controller = AbortController whose signal is passed to the run
  #   Cross-unit rows: resource/scope shielding is owned by the resource unit (B-Effect-coreconc01-09),
  #   `s.spawn(shield(child))` by the scope unit (B-Effect-coreconc01-65), `timeout(shield(src))` by the timeout unit.

  # ------------------------------------------------------------------ valid: transparent without abort

  @B-Effect-coreconc01-55 @D-38
  Scenario Outline: with no abort a shielded op behaves like the op itself
    Given an op that <source>
    When `shield(source)` is run without any abort
    Then the settled outcome is <outcome>
    And the same value, failure object or defect instance as the plain op gives

    Examples:
      | source                  | outcome                     |
      | returns 7               | { kind: 'ok', value: 7 }    |
      | fails with 'bad'        | { kind: 'failure', error: 'bad' } |
      | throws the Error X      | { kind: 'defect', defect: X } |

  @B-Effect-coreconc01-55 @D-38
  Scenario: inside the shield the signal never aborts
    Given an op that records `signal.aborted` before and after awaiting the gate
    And `shield(op)` run with a controller that is aborted with 123 while the op waits at the gate
    When the gate opens and the run is settled
    Then the op recorded `false` at both points
    And the signal seen inside is not the caller's signal object

  @B-Effect-coreconc01-55 @D-38
  Scenario: deps and clock pass through the shield
    Given an op that returns `deps.tag` and `now()` and a manual clock at 500
    When `shield(op)` is run with deps `{ tag: 'T' }` and that clock
    Then the result is `ok` with 'T' and 500

  # ------------------------------------------------------------------ abort while running

  @B-Effect-coreconc02-12 @D-38 @upstream:Fiber.test.ts:325
  Scenario: the shielded op runs to completion, the caller then ends aborted with the reason
    Given an outer body that runs `shield(critical)` with `use` and then an abort-aware step (`sleep(10)`), logging 'aborted' in a `catch` of the abort
    And a run started with a controller
    When `critical` has logged 'critical start', the spec logs 'abort requested' and calls `controller.abort(123)`
    Then the run is still pending right after the abort
    When the gate opens and `critical` logs 'critical end'
    Then the run settles `{ kind: 'aborted', reason: 123 }`
    And the event order is ['critical start', 'abort requested', 'critical end', 'aborted']

  @B-Effect-coreconc02-12 @D-38 @upstream:Fiber.test.ts:325
  Scenario: the step after the shield never runs
    Given the same outer body with a step `log.push('after shield')` placed after an abort-aware await following the shield
    When the abort happens while `critical` runs and the gate then opens
    Then 'after shield' is never logged
    And the run settles aborted with reason 123

  @B-Effect-coreconc02-12 @B-Effect-coreconc01-55 @D-38
  Scenario: the shielded value is dropped
    Given `shield(critical)` as the whole op (nothing after it)
    And a controller aborted with 123 while `critical` waits
    When the gate opens
    Then the run resolves `{ kind: 'aborted', reason: 123 }` and does not produce `{ kind: 'ok', value: 'done' }`
    And `critical`'s side effects ('critical end') did happen

  @B-Effect-coreconc01-55 @D-38 @Q-B-coreconc01-06 @upstream:Effect.test.ts:2586
  Scenario: a typed failure of the shielded op is dropped as well
    Given a shielded op that waits at the gate and then fails with 'bad'
    And a controller aborted with 123 while it waits
    When the gate opens and the run is settled
    Then the outcome is `{ kind: 'aborted', reason: 123 }`, not a failure

  @B-Effect-coreconc01-55 @D-38 @upstream:Effect.test.ts:2606
  Scenario: recovery placed outside the shield does not run
    Given `orElse(shield(failingAfterGate), spy)` where `failingAfterGate` waits at the gate and fails with 'bad'
    And a controller aborted with 123 while it waits
    When the gate opens and the run is settled
    Then the spy was never called and the outcome is aborted with 123
    And the same holds for `recover` over a tagged failure

  @B-Effect-coreconc01-55 @D-38 @upstream:Effect.test.ts:2586
  Scenario: recovery inside the shield still runs while the abort is pending
    Given `shield(orElse(failingAfterGate, (e) => { log.push('recovered ' + e); return 'ok-value' }))`
    And a controller aborted with 123 while the inner op waits at the gate
    When the gate opens and the run is settled
    Then the log contains 'recovered bad' once
    And the outcome is still `{ kind: 'aborted', reason: 123 }` (the recovered value is dropped)

  @B-Effect-coreconc01-55 @D-38
  Scenario: later steps inside the shield run, including awaiting the clock
    Given a shielded op that logs 'one', sleeps 50 ms on a manual clock, logs 'two'
    And a controller aborted with 'halt' right after 'one'
    When the clock advances by 50 ms
    Then the log is ['one', 'two'] and the run settles aborted with 'halt'

  @B-Effect-coreconc01-55 @D-38
  Scenario: BP-06 no time bound in 1.0
    Given a shielded op waiting at the gate and a controller aborted with 123
    When 10 minutes pass on the manual clock without the gate opening
    Then the run is still pending (the shield imposes no deadline)

  # ------------------------------------------------------------------ exceptional

  @B-Effect-coreconc01-55 @D-04 @D-38 @upstream:Effect.test.ts:2628
  Scenario: a defect inside the shield wins over the abort
    Given a shielded op that waits at the gate and then throws the error X
    And a controller aborted with 123 while it waits
    When the gate opens and the run is settled
    Then the outcome is `{ kind: 'defect', defect: X }` with the identical instance
    And `errors` is [123]

  @B-Effect-coreconc01-55 @D-38
  Scenario: a throwing cleanup inside the shield is a defect even without a pending abort
    Given a shielded op whose `finally` throws C after returning 'v'
    When it is settled without abort
    Then the outcome is `{ kind: 'defect', defect: C }`

  @B-Effect-coreconc01-55 @D-38
  Scenario: the caller is already aborted on entry
    Given a controller aborted with 'early' before the run starts
    When `shield(critical)` is run with its signal and settled
    Then `critical` was never invoked (the log is empty)
    And the outcome is `{ kind: 'aborted', reason: 'early' }`

  @B-Effect-coreconc02-12 @D-38
  Scenario: abort after the shielded op finished is handled by the next abort-aware step, not by the shield
    Given `shield(critical)` finishes and logs 'critical end' before the abort happens
    And the body then runs an abort-aware step
    When the controller is aborted with 123 after the shield
    Then the shielded value was returned to the body normally
    And the next abort-aware step ends the run aborted with 123

  @B-Effect-coreconc01-55 @core-A6 @D-38
  Scenario: no listener is left on the caller signal afterwards
    Given a caller signal with a spy on `addEventListener` and `removeEventListener`
    When `shield(critical)` is run to its end without abort, and again with an abort during the run
    Then in both runs every listener added for 'abort' was removed again
    And no listener-count warning was emitted over 1 000 sequential runs under one long-lived signal

  @B-Effect-coreconc02-12 @D-38
  Scenario: shield is reusable and building it runs nothing
    Given `const s = shield(critical)` built
    Then 'critical start' was not logged
    When `s` is run twice, once aborted during the run and once undisturbed
    Then the first ends aborted and the second ends `{ kind: 'ok', value: 'done' }`, each logging its own start and end once
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { recover } from '../src/recover.ts';
import { run } from '../src/run.ts';
import { shield } from '../src/shield.ts';
import { NamedError } from '../src/named-error.ts';
import { orElse } from '../src/transform.ts';
import type { Result } from '../src/result.ts';
import type { Op } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import type { Deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';
import {
  defectOf,
  early,
  failing,
  flushAll,
  keysOf,
  reasonOf,
  returning,
  settledPlain,
  spy,
  suppressedOf,
  throwNow,
  throwing,
} from './support/ops.ts';

// ---------------------------------------------------------------- fixtures

class Rejected extends NamedError('Rejected')<{ why: string }> {}

/** Logs 'critical start', waits at the gate, logs 'critical end', returns 'done'. */
function critical(gate: Deferred<undefined>, log: string[]): Op<string> {
  return op('shield-196')(async () => {
    log.push('critical start');
    await gate.promise;
    log.push('critical end');
    return 'done';
  });
}

/** Waits at the gate, then fails with the given error. */
function failingAfterGate<E>(gate: Deferred<undefined>, error: E): Op<never, E> {
  return op<{ errors: E }>('shield-206')(async (ctx) => {
    await gate.promise;
    return ctx.fail(error);
  });
}

/** Watches whether a promise has settled yet, without changing how it settles. */
function watch<T>(pending: Promise<T>): { readonly isDone: () => boolean } {
  let done = false;
  void pending.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  return { isDone: () => done };
}

/** The outer body of the main scenario: shielded step, then an abort-aware step, logging the abort. */
function outerBody(gate: Deferred<undefined>, log: string[], afterShield: boolean): Op<string> {
  return op('shield-228')(async (ctx) => {
    try {
      const value = await ctx.use(shield(critical(gate, log)));
      await ctx.sleep(10);
      if (afterShield) {
        log.push('after shield');
      }
      return value;
    } catch (thrown) {
      log.push('aborted');
      throw thrown;
    }
  });
}

/** Starts the settle of an op under a controller and clock, and waits until it has started. */
async function startSettled<A, E>(target: Op<A, E>, controller: AbortController) {
  const clock = manualClock();
  const pending = early(settledPlain(target, { signal: controller.signal, clock }));
  await flushAll();
  return { pending, clock, watcher: watch(pending) };
}

describe('core/shield', () => {
  // ------------------------------------------------------------------ valid: transparent without abort

  const failureX = new Error('x-source');
  const transparentRows: ReadonlyArray<{
    readonly name: string;
    readonly source: () => Op<unknown, string>;
    readonly expected: Result<unknown, string>;
  }> = [
    {
      name: 'returns 7',
      source: () => returning(7),
      expected: { kind: 'ok', value: 7 },
    },
    {
      name: "fails with 'bad'",
      source: () => failing('bad'),
      expected: { kind: 'failure', error: 'bad' },
    },
    {
      name: 'throws the Error X',
      source: () => throwing(failureX),
      expected: { kind: 'defect', defect: failureX },
    },
  ];
  for (const row of transparentRows) {
    it(`[B-Effect-coreconc01-55] with no abort a shielded op behaves like the op itself: ${row.name}`, async () => {
      const shielded = await settledPlain(shield(row.source()));
      const plain = await settledPlain(row.source());
      expect(shielded).toEqual(row.expected);
      expect(shielded).toEqual(plain);
      if (row.expected.kind === 'defect') {
        expect(defectOf(shielded)).toBe(failureX);
      }
      expect(keysOf(shielded)).toEqual(keysOf(row.expected));
    });
  }

  it('[B-Effect-coreconc01-55] inside the shield the signal never aborts', async () => {
    const gate = deferred<undefined>();
    const seen: { before?: boolean; after?: boolean; signal?: AbortSignal } = {};
    const inner = op('inner')(async ({ signal }) => {
      seen.signal = signal;
      seen.before = signal.aborted;
      await gate.promise;
      seen.after = signal.aborted;
      return 1;
    });
    const controller = new AbortController();
    const { pending } = await startSettled(shield(inner), controller);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
    expect(seen.before).toBe(false);
    expect(seen.after).toBe(false);
    expect(seen.signal).toBeInstanceOf(AbortSignal);
    expect(seen.signal).not.toBe(controller.signal);
  });

  it('[B-Effect-coreconc01-55] deps and clock pass through the shield', async () => {
    const clock = manualClock(500);
    const reader = op<{ deps: { tag: string } }>('reader')((ctx) =>
      Promise.resolve([ctx.deps.tag, ctx.now()] as const),
    );
    const result = await run(shield(reader), { tag: 'T' }, { clock });
    expect(result).toEqual({ kind: 'ok', value: ['T', 500] });
  });

  // ------------------------------------------------------------------ abort while running

  it('[B-Effect-coreconc02-12] the shielded op runs to completion, the caller then ends aborted with the reason', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const controller = new AbortController();
    const { pending, watcher } = await startSettled(outerBody(gate, log, false), controller);
    expect(log).toEqual(['critical start']);
    log.push('abort requested');
    controller.abort(123);
    await flushAll();
    expect(watcher.isDone()).toBe(false);
    gate.resolve(undefined);
    const outcome = await pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
    expect(log).toEqual(['critical start', 'abort requested', 'critical end', 'aborted']);
  });

  it('[B-Effect-coreconc02-12] the step after the shield never runs', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const controller = new AbortController();
    const { pending } = await startSettled(outerBody(gate, log, true), controller);
    expect(log).toEqual(['critical start']);
    controller.abort(123);
    gate.resolve(undefined);
    const outcome = await pending;
    expect(reasonOf(outcome)).toBe(123);
    expect(log).toContain('critical end');
    expect(log).not.toContain('after shield');
  });

  it('[B-Effect-coreconc02-12] the shielded value is dropped', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const controller = new AbortController();
    const clock = manualClock();
    const pending = early(
      run(shield(critical(gate, log)), {}, { signal: controller.signal, clock }),
    );
    await flushAll();
    expect(log).toEqual(['critical start']);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await pending;
    expect(outcome.kind).toBe('aborted');
    expect(outcome.kind === 'aborted' ? outcome.reason : undefined).toBe(123);
    expect(log).toEqual(['critical start', 'critical end']);
  });

  it('[B-Effect-coreconc01-55] a typed failure of the shielded op is dropped as well', async () => {
    const gate = deferred<undefined>();
    const controller = new AbortController();
    const { pending } = await startSettled(shield(failingAfterGate(gate, 'bad')), controller);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
    expect(outcome.kind).not.toBe('failure');
  });

  it('[B-Effect-coreconc01-55] recovery placed outside the shield does not run', async () => {
    const gate = deferred<undefined>();
    const handler = spy((e: string) => `recovered ${typeof e}`);
    const controller = new AbortController();
    const outerOrElse = orElse(shield(failingAfterGate(gate, 'bad')), handler.fn);
    const first = await startSettled(outerOrElse, controller);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await first.pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
    expect(handler.calls).toEqual([]);

    const tagGate = deferred<undefined>();
    const tagHandler = spy((e: Rejected) => `recovered ${typeof e}`);
    const tagController = new AbortController();
    const shieldedTagged: Op<never, Rejected> = shield(
      failingAfterGate(tagGate, new Rejected({ why: 'no' })),
    );
    const tagged = recover(shieldedTagged, {
      Rejected: tagHandler.fn,
    });
    const second = await startSettled(tagged, tagController);
    tagController.abort(123);
    await flushAll();
    tagGate.resolve(undefined);
    expect(await second.pending).toEqual({ kind: 'aborted', reason: 123 });
    expect(tagHandler.calls).toEqual([]);
  });

  it('[B-Effect-coreconc01-55] recovery inside the shield still runs while the abort is pending', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const inner = orElse(failingAfterGate(gate, 'bad'), (e: string) => {
      log.push(`recovered ${e}`);
      return 'ok-value';
    });
    const controller = new AbortController();
    const { pending } = await startSettled(shield(inner), controller);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await pending;
    expect(log).toEqual(['recovered bad']);
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
  });

  it('[B-Effect-coreconc01-55] later steps inside the shield run, including awaiting the clock', async () => {
    const log: string[] = [];
    const inner = op('inner')(async (ctx) => {
      log.push('one');
      await ctx.sleep(50);
      log.push('two');
      return 'v';
    });
    const controller = new AbortController();
    const { pending, clock } = await startSettled(shield(inner), controller);
    expect(log).toEqual(['one']);
    controller.abort('halt');
    await clock.advance(50);
    const outcome = await pending;
    expect(log).toEqual(['one', 'two']);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-Effect-coreconc01-55] BP-06 no time bound in 1.0', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const controller = new AbortController();
    const { pending, clock, watcher } = await startSettled(shield(critical(gate, log)), controller);
    expect(log).toEqual(['critical start']);
    controller.abort(123);
    await clock.advance(10 * 60 * 1000);
    expect(watcher.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({ kind: 'aborted', reason: 123 });
  });

  // ------------------------------------------------------------------ exceptional

  it('[B-Effect-coreconc01-55] a defect inside the shield wins over the abort', async () => {
    const gate = deferred<undefined>();
    const boom = new Error('boom-in-shield');
    const inner = op('inner')<never>(async () => {
      await gate.promise;
      return throwNow(boom);
    });
    const controller = new AbortController();
    const { pending } = await startSettled(shield(inner), controller);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(boom);
    expect(suppressedOf(outcome)).toEqual([123]);
  });

  it('[B-Effect-coreconc01-55] a throwing cleanup inside the shield is a defect even without a pending abort', async () => {
    const cleanupError = new Error('cleanup-failed');
    const inner = op('inner')(async () => {
      try {
        return await Promise.resolve('v');
      } finally {
        throwNow(cleanupError);
      }
    });
    const outcome = await settledPlain(shield(inner));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
  });

  it('[B-Effect-coreconc01-55] the caller is already aborted on entry', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const controller = new AbortController();
    controller.abort('early');
    const outcome = await settledPlain(shield(critical(gate, log)), {
      signal: controller.signal,
    });
    expect(outcome).toEqual({ kind: 'aborted', reason: 'early' });
    expect(log).toEqual([]);
  });

  it('[B-Effect-coreconc02-12] abort after the shielded op finished is handled by the next abort-aware step, not by the shield', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const body = op('body')(async (ctx) => {
      const value = await ctx.use(shield(critical(gate, log)));
      log.push(`value ${value}`);
      await ctx.sleep(10);
      log.push('step done');
      return value;
    });
    const controller = new AbortController();
    const { pending } = await startSettled(body, controller);
    gate.resolve(undefined);
    await flushAll();
    expect(log).toEqual(['critical start', 'critical end', 'value done']);
    controller.abort(123);
    const outcome = await pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
    expect(log).not.toContain('step done');
  });

  it('[B-Effect-coreconc01-55] no listener is left on the caller signal afterwards', async () => {
    const warnings: string[] = [];
    const onWarning = (warning: Error): void => {
      warnings.push(warning.name);
    };
    process.on('warning', onWarning);
    try {
      const longLived = new AbortController();
      const before = abortListenerCount(longLived.signal);
      const gate = deferred<undefined>();
      gate.resolve(undefined);
      const first = await settledPlain(shield(critical(gate, [])), {
        signal: longLived.signal,
      });
      expect(first).toEqual({ kind: 'ok', value: 'done' });
      expect(abortListenerCount(longLived.signal)).toBe(before);

      const abortedRun = new AbortController();
      const gate2 = deferred<undefined>();
      const log: string[] = [];
      const { pending } = await startSettled(shield(critical(gate2, log)), abortedRun);
      abortedRun.abort(5);
      gate2.resolve(undefined);
      expect(await pending).toEqual({ kind: 'aborted', reason: 5 });
      expect(abortListenerCount(abortedRun.signal)).toBe(0);

      for (let i = 0; i < 1000; i += 1) {
        const outcome = await settledPlain(shield(returning(i)), {
          signal: longLived.signal,
        });
        expect(outcome).toEqual({ kind: 'ok', value: i });
      }
      expect(abortListenerCount(longLived.signal)).toBe(before);
      await flushAll();
      expect(warnings.filter((name) => name === 'MaxListenersExceededWarning')).toEqual([]);
    } finally {
      process.off('warning', onWarning);
    }
  });

  it('[B-Effect-coreconc02-12] shield is reusable and building it runs nothing', async () => {
    const log: string[] = [];
    const gates = [deferred<undefined>(), deferred<undefined>()];
    let next = 0;
    const source = op('source')(async () => {
      const gate = gates[next] ?? deferred<undefined>();
      next += 1;
      log.push('critical start');
      await gate.promise;
      log.push('critical end');
      return 'done';
    });
    const shielded = shield(source);
    expect(log).toEqual([]);

    const controller = new AbortController();
    const first = await startSettled(shielded, controller);
    controller.abort(9);
    gates[0]?.resolve(undefined);
    expect(await first.pending).toEqual({ kind: 'aborted', reason: 9 });
    expect(log).toEqual(['critical start', 'critical end']);

    const secondRun = early(settledPlain(shielded));
    gates[1]?.resolve(undefined);
    expect(await secondRun).toEqual({ kind: 'ok', value: 'done' });
    expect(log).toEqual(['critical start', 'critical end', 'critical start', 'critical end']);
  });
});
