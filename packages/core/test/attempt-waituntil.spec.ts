/*
@core @attempt @waituntil
Feature: core/attempt-waituntil
  As an application author
  I want the op context to tell me which attempt this is, and to hand work to the host that must finish after I return
  So that a retried op can log or adapt, and "respond now, finish later" has one sanctioned, owned form

  Governing rules: DL-108 (`attempt` counts from 1 on the context), DL-102 (`waitUntil(op)` on the op context; op only; owned by the host through a sink on the run context; errors seen, never lost), DL-27 (`run` never rejects), CC-02 (cancellation), CC-15 (named defaults).
  Reading notes:
  - Calling an op directly, `op(deps, ctx)`, is the call protocol (it resolves a Result and rejects with a defect or the abort reason). `run` is the edge.
  - The sink is the field `waitUntil` of the run context: `waitUntil?: (work: Promise<Result<unknown, unknown>>) => void`. The Workers recipe passes the platform's own `ctx.waitUntil`. The `work` promise starts at once and NEVER rejects: it resolves to the Result of the detached op (ok, failure, defect or aborted).
  - Without a sink, `run` installs a joining sink: the run resolves with the parent's result only after all detached work has settled. Nothing is left unowned.
  - The join list belongs to the caller's own context object (the object is kept, as the frozen run spec [B-Effect-coreconc01-06] requires); `run` does not hand the op a copy.
  - Owner (user decision S4-15, 2026-12-01): detached work gets the OWNER's signal. The owner is the sink owner: a host sink passes `shutdown` (an AbortSignal) in the run context and owns the grace period (platform limits for Workers or Vercel; wire: 30 s). A `run` without a sink owns the work itself: when the run's own signal aborts (cancelled or timed out), detached work gets `detachGraceMs` (default 30_000, `Infinity` allowed) and then its signal aborts; its Result is `aborted` and is never lost. Nothing cancelled means no deadline. The migration option that keeps Effect's daemon behaviour is a follow-up, not core.
  - `waitUntil` with no sink and no run, or after the op has settled, throws a TypeError (programming error).
  - Capacity and the shutdown deadline are named defaults of the sink owner (the wire background scope, a later task), not of core. Core only passes a refusal from the sink through.
  - Spans: core has no span mechanism; "attempt in spans" belongs to the otel/schedule tasks (T-1516). Not covered here.
  - Fixtures: class Boom extends NamedError-like Error; deferred, gate helpers from test/support.

  # ---------------------------------------------------------------- attempt (DL-108)

  @DL-108
  Scenario: a first call sees attempt 1
    Given an op whose body returns ctx.attempt
    When I call the op with no run context
    Then it resolves { kind: 'ok', value: 1 }

  @DL-108
  Scenario: the run context can carry the attempt
    Given the same op
    When I call it with a run context { attempt: 3 }
    Then it resolves { kind: 'ok', value: 3 }
    And running it with `run(op, {}, { attempt: 3 })` ends ok(3)

  @DL-108
  Scenario: the attempt does not change during one run
    Given a body that reads `ctx.attempt` from the context object, awaits a sleep, and reads `ctx.attempt` from the same object again
    When it runs with { attempt: 2 }
    Then both readings are 2

  @DL-108 @invalid
  Scenario: an attempt that is not an integer of 1 or more is refused
    When an op is called with { attempt: 0 }, { attempt: 1.5 } or { attempt: NaN }
    Then each call rejects with a RangeError whose message names `attempt`
    And the body never started

  @DL-108
  Scenario: a sub-op started with `use` begins again at attempt 1
    Given a parent op running with { attempt: 3 } that awaits use(child), and a child that returns ctx.attempt
    When the parent runs
    Then the child's value is 1
    And the parent still reads 3 afterwards
    (the attempt belongs to the op that a retry re-runs; default, see ⚑ S4-15-1)

  # ---------------------------------------------------------------- waitUntil (DL-102)

  @DL-102
  Scenario: the sink receives one promise per call, at once, and the body does not wait for it
    Given a sink that records its arguments and a detached op that waits on a deferred
    And a body that calls ctx.waitUntil(detached) and then returns 7
    When the op runs with { waitUntil: sink }
    Then the sink was called once, during the call of ctx.waitUntil, with a Promise
    And the detached op's body has started
    And the op ended ok(7) while the deferred is still open

  @DL-102
  Scenario: the detached op gets the same deps and the same clock and random
    Given deps { tag: 'd' }, a custom clock and random, and a detached op that records ctx.deps, now() and random()
    When the op runs with { waitUntil: sink, clock, random }
    Then the detached op saw deps.tag 'd', the custom clock's reading and the custom random's value

  @DL-102
  Scenario: the work promise resolves to the detached op's Result
    Given a detached op that returns 5
    When the work promise settles
    Then it is { kind: 'ok', value: 5 }

  @DL-102 @invalid
  Scenario: a typed failure of detached work is seen in the promise and does not touch the caller
    Given a detached op that fails with NotFound
    And a body that calls ctx.waitUntil(detached) and returns 'done'
    When the op runs and the work promise is read
    Then the op ended ok('done')
    And the promise resolved { kind: 'failure', error: the NotFound }
    And no unhandled rejection was raised

  @DL-102 @invalid
  Scenario: a thrown value of detached work is a defect in the promise, never an unhandled rejection
    Given a detached op that throws the Error 'boom'
    When the op runs and the work promise is read
    Then the promise resolved { kind: 'defect', defect: that Error }
    And the caller's result is unchanged
    And no unhandled rejection was raised

  @DL-102
  Scenario: aborting the caller does not abort detached work
    Given a body that calls ctx.waitUntil(detached) where detached records its signal, then waits on a deferred
    When the run's controller is aborted after the detached op started
    Then the detached op's signal is not aborted
    And when the deferred is resolved the work promise resolves ok

  @DL-102
  Scenario: detached work can start more detached work through the same sink
    Given a detached op whose body calls ctx.waitUntil(inner)
    When the op runs with a recording sink
    Then the sink received two promises, outer first and inner second

  @DL-102 @invalid
  Scenario: a sink that refuses (capacity) makes waitUntil throw the same value, and the op does not start
    Given a sink that throws RangeError('background queue is full')
    And a body that awaits-free calls ctx.waitUntil(detached) inside try/catch and rethrows
    When the op runs
    Then the run ends as a defect holding that very RangeError
    And the detached op's body never started

  @DL-102 @invalid
  Scenario: waitUntil on a context that is already aborted throws the abort reason
    Given a body that waits for the run's abort, then calls ctx.waitUntil(detached)
    When the run is aborted with reason 'stop'
    Then the call throws 'stop'
    And the sink was never called and the detached op never started

  @DL-102
  Scenario: without a sink, run resolves only after the detached work has settled
    Given a body that calls ctx.waitUntil(detached) (waits on a deferred) and returns 1
    When I run it with no waitUntil in the context
    Then the run promise is still pending after the body returned
    And after the deferred is resolved it resolves ok(1)

  @DL-102 @invalid
  Scenario: without a sink, a failing or throwing detached op does not change the run's result
    Given a body that calls ctx.waitUntil(detached) where detached throws, and returns 1
    When I run it with no waitUntil in the context
    Then the run resolves ok(1) and no unhandled rejection was raised

  @DL-102
  Scenario: with a sink of the caller's, run does not wait for detached work
    Given a body that calls ctx.waitUntil(detached) (waits on a deferred) and returns 1
    When I run it with { waitUntil: sink }
    Then the run resolves ok(1) while the deferred is still open

  @DL-102 @DL-108
  Scenario: the detached op sees attempt 1
    Given a parent running with { attempt: 3, waitUntil: sink } and a detached op that returns ctx.attempt
    When the parent calls ctx.waitUntil(detached)
    Then the work promise resolves { kind: 'ok', value: 1 }

  @DL-102
  Scenario: a sub-op started with `use` reaches the same sink
    Given a parent that awaits use(child), and a child that calls ctx.waitUntil(detached)
    When the parent runs with a recording sink
    Then the sink received exactly one promise, and it resolves to the detached Result

  @DL-102
  Scenario: without a sink, run also waits for detached work that a `use` child started
    Given the same parent and child, and a detached op that waits on a deferred
    When I run the parent with no waitUntil in the context
    Then the run promise stays pending after the parent returned
    And after the deferred is resolved it resolves with the parent's result

  @DL-102
  Scenario: without a sink, run also waits for detached work that was started during the join
    Given a detached op that waits on a first deferred, then calls ctx.waitUntil(inner), where inner waits on a second deferred
    When I run a parent that detached it, with no waitUntil in the context, and resolve the first deferred
    Then the run promise is still pending
    And after the second deferred is resolved it resolves with the parent's result

  @DL-102 @B-Effect-coreconc01-06
  Scenario: the join keeps the caller's context object
    Given a plain op function that records the context it receives and then runs an op that detaches work
    When I run it with my own context object and no waitUntil
    Then the recorded context is that very object
    And the run still waits for the detached work

  @DL-102
  Scenario: detached work gets the owner's signal, not a fresh one
    Given a host sink and a run context { waitUntil: sink, shutdown: ownerSignal }
    And a body that detaches an op which records its signal and waits for it to abort
    When the run ends and later the owner aborts ownerSignal with reason 'bye'
    Then the detached op saw ownerSignal itself (it was not aborted when the parent ended)
    And its work promise resolves { kind: 'aborted', reason: 'bye' }, never lost

  @DL-102
  Scenario: with no sink and the owner cancelled, detached work gets a grace period and is then aborted
    Given a fake clock, a run with no waitUntil and a detached op that waits for its signal
    When the run's signal aborts at time 0
    Then at 29_999 ms the detached signal is not aborted and the run is still pending
    And at 30_000 ms the detached signal aborts, the detached op ends aborted, and the run resolves with the parent's result

  @DL-102
  Scenario: the grace period is configurable and Infinity waits
    Given the same setup with { detachGraceMs: 100 }
    When the run's signal aborts
    Then the detached signal aborts at 100 ms
    And with { detachGraceMs: Infinity } it is still not aborted after 1_000_000_000 ms and the run is still pending

  @DL-102
  Scenario: the detached op sees the owner's abort reason when the grace period ends
    Given a run with no sink and a detached op that records signal.reason when it is aborted
    When the run's signal aborts with reason 'stop' and the grace period passes
    Then the detached op recorded 'stop'

  @DL-102
  Scenario: two runs on one context object do not end each other's grace
    Given one shared context { signal, clock, detachGraceMs: 50 } and two runs A and B on it, A finishing first
    When B detaches work and then the shared signal aborts
    Then B's detached signal aborts 50 ms later and B resolves

  @DL-102 @invalid
  Scenario: an invalid grace period is a defect, not a hang
    Given a run with { detachGraceMs: NaN } whose body calls ctx.waitUntil
    When the run ends
    Then it resolves a defect and does not reject

  @DL-102
  Scenario: nothing cancelled means no deadline
    Given a run with no sink and detached work that is still running, and a fake clock
    When ten hours pass and nobody aborts
    Then the detached signal is not aborted and the run is still pending
    And after the work ends the run resolves

  @DL-102 @invalid
  Scenario: waitUntil with no sink and no run is a programming error
    Given an op called directly, with no run context and no sink
    When its body calls ctx.waitUntil(detached)
    Then the call throws a TypeError and the detached op never started

  @DL-102 @invalid
  Scenario: waitUntil after the op has settled is a defect
    Given a body that keeps its ctx.waitUntil, and the op has settled (with a sink, and also after a joining run resolved)
    When the kept function is called with an op
    Then it throws a TypeError and nothing reaches the sink

  @DL-102 @compile-time
  Scenario: only an op is accepted
    When I pass a Promise or a plain function to ctx.waitUntil
    Then the compiler reports an error on each call
    And passing an op compiles, whatever its error type, when its deps are declared by the context
    And passing an op whose deps the context does not declare is a compile error
Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are methods meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import type { Result } from '../src/result.ts';
import type { Op, RunContext } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';
import { flushAll, untilAborted } from './support/ops.ts';
import { collectUnhandled, settledProbe } from './support/unhandled.ts';

class NotFound extends NamedError('NotFound')<{ id: string }> {}

type Work = Promise<Result<unknown, unknown>>;
type Sink = (work: Work) => void;
function recordingSink(): {
  readonly sink: Sink;
  readonly seen: Work[];
} {
  const seen: Work[] = [];
  return {
    sink: (work) => {
      seen.push(work);
    },
    seen,
  };
}

// The new RunContext fields, written as the final API says (`attempt`, `waitUntil`).
type Ctx = RunContext & {
  readonly attempt?: number;
  readonly waitUntil?: Sink;
  readonly shutdown?: AbortSignal;
  readonly detachGraceMs?: number;
};

const readAttempt = op('readAttempt')(({ attempt }) => Promise.resolve(attempt));

describe('core/attempt-waituntil', () => {
  // ---------------------------------------------------------------- attempt

  it('[DL-108] a first call sees attempt 1', async () => {
    expect(await readAttempt({})).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-108] the run context can carry the attempt', async () => {
    const ctx: Ctx = { attempt: 3 };
    expect(await readAttempt({}, ctx)).toEqual({ kind: 'ok', value: 3 });
    expect(await run(readAttempt, {}, ctx)).toEqual({ kind: 'ok', value: 3 });
  });

  it('[DL-108] the attempt does not change during one run', async () => {
    const clock = manualClock();
    const twice = op('twice')(async (ctx) => {
      const before = ctx.attempt;
      const waiting = ctx.sleep(10);
      await clock.advance(10);
      await waiting;
      return [before, ctx.attempt];
    });
    const ctx: Ctx = { attempt: 2, clock };
    expect(await twice({}, ctx)).toEqual({ kind: 'ok', value: [2, 2] });
  });

  it('[DL-108] an attempt that is not an integer of 1 or more is refused', async () => {
    let started = 0;
    const probe = op('probe')(() => {
      started += 1;
      return Promise.resolve(1);
    });
    for (const attempt of [0, 1.5, Number.NaN]) {
      const ctx: Ctx = { attempt };
      const caught: unknown = await probe({}, ctx).then(
        () => undefined,
        (thrown: unknown) => thrown,
      );
      expect(caught).toBeInstanceOf(RangeError);
      expect((caught as RangeError).message).toContain('attempt');
    }
    expect(started).toBe(0);
  });

  it('[DL-108] a sub-op started with use begins again at attempt 1', async () => {
    const parent = op('parent')(async ({ use, attempt }) => {
      const child = await use(readAttempt);
      return [child, attempt];
    });
    const ctx: Ctx = { attempt: 3 };
    expect(await parent({}, ctx)).toEqual({ kind: 'ok', value: [1, 3] });
  });

  // ---------------------------------------------------------------- waitUntil

  it('[DL-102] the sink receives one promise per call, at once, and the body does not wait for it', async () => {
    const { sink, seen } = recordingSink();
    const gate = deferred<undefined>();
    let detachedStarted = false;
    const detached = op('detached')(async () => {
      detachedStarted = true;
      await gate.promise;
    });
    let seenDuringCall = -1;
    let startedDuringCall = false;
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      seenDuringCall = seen.length;
      startedDuringCall = detachedStarted;
      return Promise.resolve(7);
    });
    const ctx: Ctx = { waitUntil: sink };
    expect(await parent({}, ctx)).toEqual({ kind: 'ok', value: 7 });
    expect(seenDuringCall).toBe(1);
    expect(seen[0]).toBeInstanceOf(Promise);
    expect(startedDuringCall).toBe(true);
    expect(settledProbe(seen[0] as Work).isDone()).toBe(false);
    gate.resolve(undefined);
    await seen[0];
  });

  it('[DL-102] the detached op gets the same deps and the same clock and random', async () => {
    const { sink, seen } = recordingSink();
    const clock = manualClock(500);
    const random = (): number => 0.25;
    const detached = op<{ deps: { tag: string } }>('detached')(({ deps, now, random: roll }) =>
      Promise.resolve([deps.tag, now(), roll()]),
    );
    const parent = op<{ deps: { tag: string } }>('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(null);
    });
    const ctx: Ctx = { waitUntil: sink, clock, random };
    await parent({ tag: 'd' }, ctx);
    expect(await seen[0]).toEqual({ kind: 'ok', value: ['d', 500, 0.25] });
  });

  it('[DL-102] the work promise resolves to the detached op’s Result', async () => {
    const { sink, seen } = recordingSink();
    const detached = op('detached')(() => Promise.resolve(5));
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(null);
    });
    await parent({}, { waitUntil: sink });
    expect(await seen[0]).toEqual({ kind: 'ok', value: 5 });
  });

  it('[DL-102] a typed failure of detached work is seen in the promise and does not touch the caller', async () => {
    const { sink, seen } = recordingSink();
    const error = new NotFound({ id: 'x' });
    const detached = op<{ errors: NotFound }>('detached')(({ fail }) => fail(error));
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve('done');
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await parent({}, { waitUntil: sink })).toEqual({
        kind: 'ok',
        value: 'done',
      });
      expect(await seen[0]).toEqual({ kind: 'failure', error });
    });
    expect(unhandled).toEqual([]);
  });

  it('[DL-102] a thrown value of detached work is a defect in the promise, never an unhandled rejection', async () => {
    const { sink, seen } = recordingSink();
    const boom = new Error('boom');
    const detached = op('detached')<never>(() => Promise.reject(boom));
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve('done');
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await parent({}, { waitUntil: sink })).toEqual({
        kind: 'ok',
        value: 'done',
      });
      expect(await seen[0]).toEqual({ kind: 'defect', defect: boom });
    });
    expect(unhandled).toEqual([]);
  });

  it('[DL-102] aborting the caller does not abort detached work', async () => {
    const { sink, seen } = recordingSink();
    const gate = deferred<undefined>();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      await gate.promise;
      return 'finished';
    });
    const parent = op('parent')(async ({ waitUntil, signal }) => {
      waitUntil(detached);
      await new Promise<void>((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
      });
      return 'parent';
    });
    const controller = new AbortController();
    const running = run(
      parent,
      {},
      {
        signal: controller.signal,
        waitUntil: sink,
      },
    );
    await started.promise;
    controller.abort('stop');
    await running;
    expect(detachedSignal?.aborted).toBe(false);
    gate.resolve(undefined);
    expect(await seen[0]).toEqual({ kind: 'ok', value: 'finished' });
  });

  it('[DL-102] detached work can start more detached work through the same sink', async () => {
    const { sink, seen } = recordingSink();
    const inner = op('inner')(() => Promise.resolve('in'));
    const outer = op('outer')(({ waitUntil }) => {
      waitUntil(inner);
      return Promise.resolve('out');
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(outer);
      return Promise.resolve(null);
    });
    await parent({}, { waitUntil: sink });
    await flushAll();
    expect(seen.length).toBe(2);
    expect(await seen[0]).toEqual({ kind: 'ok', value: 'out' });
    expect(await seen[1]).toEqual({ kind: 'ok', value: 'in' });
  });

  it('[DL-102] a sink that refuses (capacity) makes waitUntil throw the same value, and the op does not start', async () => {
    const full = new RangeError('background queue is full');
    let started = false;
    const detached = op('detached')(() => {
      started = true;
      return Promise.resolve(1);
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const refuse: Sink = () => {
      throw full;
    };
    const outcome = await run(parent, {}, { waitUntil: refuse });
    expect(outcome).toEqual({ kind: 'defect', defect: full });
    expect(started).toBe(false);
  });

  it('[DL-102] waitUntil on a context that is already aborted throws the abort reason', async () => {
    const { sink, seen } = recordingSink();
    let started = false;
    const detached = op('detached')(() => {
      started = true;
      return Promise.resolve(1);
    });
    let thrown: unknown;
    const parent = op('parent')(async ({ waitUntil, signal }) => {
      await new Promise<void>((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
      });
      try {
        waitUntil(detached);
      } catch (caught) {
        thrown = caught;
      }
      return 1;
    });
    const controller = new AbortController();
    const running = parent(
      {},
      {
        signal: controller.signal,
        waitUntil: sink,
      },
    );
    controller.abort('stop');
    await running.catch(() => undefined);
    expect(thrown).toBe('stop');
    expect(seen.length).toBe(0);
    expect(started).toBe(false);
  });

  it('[DL-102] without a sink, run resolves only after the detached work has settled', async () => {
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const running = run(parent, {});
    const probe = settledProbe(running);
    await flushAll();
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-102] without a sink, a failing or throwing detached op does not change the run’s result', async () => {
    const detached = op('detached')<never>(() => Promise.reject(new Error('boom')));
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await run(parent, {})).toEqual({ kind: 'ok', value: 1 });
    });
    expect(unhandled).toEqual([]);
  });

  it('[DL-102] with a sink of the caller’s, run does not wait for detached work', async () => {
    const { sink, seen } = recordingSink();
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    expect(await run(parent, {}, { waitUntil: sink })).toEqual({
      kind: 'ok',
      value: 1,
    });
    expect(settledProbe(seen[0] as Work).isDone()).toBe(false);
    gate.resolve(undefined);
    await seen[0];
  });

  it('[DL-102] the detached op sees attempt 1', async () => {
    const { sink, seen } = recordingSink();
    const detached = op('detached')(({ attempt }) => Promise.resolve(attempt));
    const parent = op('parent')(({ waitUntil, attempt }) => {
      waitUntil(detached);
      return Promise.resolve(attempt);
    });
    const ctx: Ctx = { attempt: 3, waitUntil: sink };
    expect(await parent({}, ctx)).toEqual({ kind: 'ok', value: 3 });
    expect(await seen[0]).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-102] a sub-op started with use reaches the same sink', async () => {
    const { sink, seen } = recordingSink();
    const detached = op('detached')(() => Promise.resolve('later'));
    const child = op('child')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(null);
    });
    const parent = op('parent')(async ({ use }) => {
      await use(child);
      return 'parent';
    });
    expect(await parent({}, { waitUntil: sink })).toEqual({
      kind: 'ok',
      value: 'parent',
    });
    expect(seen.length).toBe(1);
    expect(await seen[0]).toEqual({ kind: 'ok', value: 'later' });
  });

  it('[DL-102] without a sink, run also waits for detached work that a use child started', async () => {
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const child = op('child')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(null);
    });
    const parent = op('parent')(async ({ use }) => {
      await use(child);
      return 'parent';
    });
    const running = run(parent, {});
    const probe = settledProbe(running);
    await flushAll();
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 'parent' });
  });

  it('[DL-102] without a sink, run also waits for detached work that was started during the join', async () => {
    const first = deferred<undefined>();
    const second = deferred<undefined>();
    const inner = op('inner')(async () => {
      await second.promise;
    });
    const outer = op('outer')(async ({ waitUntil }) => {
      await first.promise;
      waitUntil(inner);
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(outer);
      return Promise.resolve('parent');
    });
    const running = run(parent, {});
    const probe = settledProbe(running);
    await flushAll();
    first.resolve(undefined);
    await flushAll();
    expect(probe.isDone()).toBe(false);
    second.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 'parent' });
  });

  it('[B-Effect-coreconc01-06] the join keeps the caller’s context object', async () => {
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const inner = op('inner')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const seenContexts: unknown[] = [];
    const spy: Op<number> = (deps, received) => {
      seenContexts.push(received);
      return inner(deps, received);
    };
    const ctx: Ctx = {};
    const running = run(spy, {}, ctx);
    const probe = settledProbe(running);
    await flushAll();
    expect(seenContexts).toHaveLength(1);
    expect(seenContexts[0]).toBe(ctx);
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-102] only an op is accepted', async () => {
    const fine = op('fine')(() => Promise.resolve(1));
    const failing = op<{ errors: NotFound }>('failing')(({ fail }) =>
      fail(new NotFound({ id: 'x' })),
    );
    const needsTag = op<{ deps: { tag: string } }>('needsTag')(({ deps }) =>
      Promise.resolve(deps.tag),
    );
    const { sink, seen } = recordingSink();
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(fine);
      return Promise.resolve(null);
    });
    // Never called: only the compiler looks at these bodies.
    const refused = op('refused')(({ waitUntil }) => {
      // @ts-expect-error a promise is not an op
      waitUntil(Promise.resolve(1));
      // @ts-expect-error a plain function is not an op
      waitUntil(() => 1);
      return Promise.resolve(null);
    });
    const typedError = op('typedError')(({ waitUntil }) => {
      waitUntil(failing);
      return Promise.resolve(null);
    });
    const missingDeps = op('missingDeps')(({ waitUntil }) => {
      // @ts-expect-error the context declares no deps, the detached op needs { tag }
      waitUntil(needsTag);
      return Promise.resolve(null);
    });
    const wrongDeps = op<{ deps: { other: number } }>('wrongDeps')(({ waitUntil }) => {
      // @ts-expect-error the context declares { other }, the detached op needs { tag }
      waitUntil(needsTag);
      return Promise.resolve(null);
    });
    const declaredDeps = op<{ deps: { tag: string } }>('declaredDeps')(({ waitUntil }) => {
      waitUntil(needsTag);
      return Promise.resolve(null);
    });
    expect(typeof refused).toBe('function');
    expect(typeof typedError).toBe('function');
    expect(typeof missingDeps).toBe('function');
    expect(typeof wrongDeps).toBe('function');
    expect(typeof declaredDeps).toBe('function');
    await parent({}, { waitUntil: sink });
    expect(seen.length).toBe(1);
  });
  // ---------------------------------------------------------------- owner signal and grace (user decision S4-15)

  it('[DL-102] detached work gets the owner’s signal, not a fresh one', async () => {
    const { sink, seen } = recordingSink();
    const owner = new AbortController();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      return await untilAborted(signal);
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const ctx: Ctx = { waitUntil: sink, shutdown: owner.signal };
    expect(await run(parent, {}, ctx)).toEqual({ kind: 'ok', value: 1 });
    await started.promise;
    expect(detachedSignal).toBe(owner.signal);
    expect(detachedSignal?.aborted).toBe(false);
    owner.abort('bye');
    expect(await seen[0]).toEqual({ kind: 'aborted', reason: 'bye' });
  });

  async function cancelledRun(options: { readonly detachGraceMs?: number }) {
    const clock = manualClock();
    const controller = new AbortController();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      return await untilAborted(signal);
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve('parent');
    });
    const ctx: Ctx = { clock, signal: controller.signal, ...options };
    const running = run(parent, {}, ctx);
    await started.promise;
    return {
      clock,
      controller,
      running,
      probe: settledProbe(running),
      aborted: () => detachedSignal?.aborted,
    };
  }

  it('[DL-102] with no sink and the owner cancelled, detached work gets a grace period and is then aborted', async () => {
    const t = await cancelledRun({});
    t.controller.abort('stop');
    await t.clock.advance(29_999);
    expect(t.aborted()).toBe(false);
    expect(t.probe.isDone()).toBe(false);
    await t.clock.advance(1);
    expect(t.aborted()).toBe(true);
    expect(await t.running).toEqual({ kind: 'ok', value: 'parent' });
  });

  it('[DL-102] the grace period is configurable and Infinity waits', async () => {
    const short = await cancelledRun({ detachGraceMs: 100 });
    short.controller.abort('stop');
    await short.clock.advance(99);
    expect(short.aborted()).toBe(false);
    await short.clock.advance(1);
    expect(short.aborted()).toBe(true);
    await short.running;

    const forever = await cancelledRun({ detachGraceMs: Infinity });
    forever.controller.abort('stop');
    await forever.clock.advance(1_000_000_000);
    expect(forever.aborted()).toBe(false);
    expect(forever.probe.isDone()).toBe(false);
  });

  it('[DL-102] nothing cancelled means no deadline', async () => {
    const clock = manualClock();
    const gate = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      await gate.promise;
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const running = run(parent, {}, { clock });
    const probe = settledProbe(running);
    await clock.advance(10 * 3_600_000);
    expect(detachedSignal?.aborted).toBe(false);
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-102] waitUntil with no sink and no run is a programming error', async () => {
    let started = false;
    const detached = op('detached')(() => {
      started = true;
      return Promise.resolve(1);
    });
    let thrown: unknown;
    const parent = op('parent')(({ waitUntil }) => {
      try {
        waitUntil(detached);
      } catch (caught) {
        thrown = caught;
      }
      return Promise.resolve(1);
    });
    await parent({});
    expect(thrown).toBeInstanceOf(TypeError);
    expect(started).toBe(false);
  });

  it('[DL-102] waitUntil after the op has settled is a defect', async () => {
    const detached = op('detached')(() => Promise.resolve(1));
    const kept: { fn?: (sub: Op<unknown, unknown>) => void } = {};
    const parent = op('parent')(({ waitUntil }) => {
      kept.fn = waitUntil;
      return Promise.resolve(1);
    });
    const { sink, seen } = recordingSink();
    await run(parent, {}, { waitUntil: sink });
    expect(() => kept.fn?.(detached)).toThrow(TypeError);
    expect(seen.length).toBe(0);
    // A joining run: the list is gone once the run resolved.
    await run(parent, {});
    expect(() => kept.fn?.(detached)).toThrow(TypeError);
  });
  it('[DL-102] the detached op sees the owner’s abort reason when the grace period ends', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const started = deferred<undefined>();
    let seenReason: unknown;
    const detached = op('detached')(async ({ signal }) => {
      started.resolve(undefined);
      try {
        return await untilAborted(signal);
      } catch (caught) {
        seenReason = signal.reason;
        throw caught;
      }
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const running = run(parent, {}, { clock, signal: controller.signal });
    await started.promise;
    controller.abort('stop');
    await clock.advance(30_000);
    expect(await running).toEqual({ kind: 'ok', value: 1 });
    expect(seenReason).toBe('stop');
  });

  it('[DL-102] two runs on one context object do not end each other’s grace', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const shared: Ctx = { clock, signal: controller.signal, detachGraceMs: 50 };
    const quick = op('quick')(() => Promise.resolve(1));
    const gate = deferred<undefined>();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      return await untilAborted(signal);
    });
    const parent = op('parent')(async ({ waitUntil }) => {
      await gate.promise;
      waitUntil(detached);
      return 2;
    });
    // B starts while A is still running on the same object; A ends before B detaches anything.
    const a = run(quick, {}, shared);
    const b = run(parent, {}, shared);
    expect(await a).toEqual({ kind: 'ok', value: 1 });
    gate.resolve(undefined);
    await started.promise;
    controller.abort('stop');
    await clock.advance(50);
    expect(detachedSignal?.aborted).toBe(true);
    expect(await b).toEqual({ kind: 'ok', value: 2 });
  });

  it('[DL-102] an invalid grace period is a defect, not a hang', async () => {
    const detached = op('detached')(() => Promise.resolve(1));
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    for (const detachGraceMs of [Number.NaN, -1]) {
      const result = await run(parent, {}, { detachGraceMs });
      expect(result.kind).toBe('defect');
    }
  });
});
