/*
@core @attempt @waituntil
Feature: core/attempt-waituntil
  As an application author
  I want the op context to tell me which attempt this is, and to hand work to the host that must finish after I return
  So that a retried op can log or adapt, and "respond now, finish later" has one sanctioned, owned form

  Governing rules: DL-108 (`attempt` counts from 1 on the context), DL-102 (`waitUntil(op)` on the op context; op only; owned by the host through a sink on the run context; errors seen, never lost), DL-27 (`run` never rejects), CC-02 (cancellation), CC-15 (named defaults).
  Reading notes:
  - Calling an op directly, `op(deps, ctx)`, is the call protocol (it resolves a Result and rejects with a defect or the abort reason). `run` is the edge.
  - The sink is the field `waitUntil` of the run context: `waitUntil?: (work: Promise<unknown>) => void`. The Workers recipe passes the platform's own `ctx.waitUntil`. The `work` promise starts at once and NEVER rejects: it resolves to the Result of the detached op (ok, failure, defect or aborted).
  - Without a sink, `run` installs a joining sink: the run resolves with the parent's result only after all detached work has settled. Nothing is left unowned.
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
    Given a body that reads ctx.attempt, awaits a sleep, and reads it again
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

  @DL-102 @compile-time
  Scenario: only an op is accepted
    When I pass a Promise or a plain function to ctx.waitUntil
    Then the compiler reports an error on each call
    And passing an op compiles, whatever its error type, when its deps are declared by the context
Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design */
/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are methods meant to be destructured by bodies */
import { describe, expect, it } from "@rstest/core";
import { op } from "../src/op.ts";
import { run } from "../src/run.ts";
import { Tagged } from "../src/tagged.ts";
import type { Op, RunContext } from "../src/types.ts";
import { deferred } from "./support/deferred.ts";
import { manualClock } from "./support/manual-clock.ts";
import { flushAll } from "./support/ops.ts";
import { collectUnhandled, settledProbe } from "./support/unhandled.ts";

class NotFound extends Tagged("NotFound")<{ id: string }> {}

type Sink = (work: Promise<unknown>) => void;
function recordingSink(): {
  readonly sink: Sink;
  readonly seen: Promise<unknown>[];
} {
  const seen: Promise<unknown>[] = [];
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
};

const readAttempt = op("readAttempt")(({ attempt }) =>
  Promise.resolve(attempt),
);

describe("core/attempt-waituntil", () => {
  // ---------------------------------------------------------------- attempt

  it("[DL-108] a first call sees attempt 1", async () => {
    expect(await readAttempt({})).toEqual({ kind: "ok", value: 1 });
  });

  it("[DL-108] the run context can carry the attempt", async () => {
    const ctx: Ctx = { attempt: 3 };
    expect(await readAttempt({}, ctx)).toEqual({ kind: "ok", value: 3 });
    expect(await run(readAttempt, {}, ctx)).toEqual({ kind: "ok", value: 3 });
  });

  it("[DL-108] the attempt does not change during one run", async () => {
    const clock = manualClock();
    const twice = op("twice")(async ({ attempt, sleep }) => {
      const before = attempt;
      const waiting = sleep(10);
      await clock.advance(10);
      await waiting;
      return [before, attempt];
    });
    const ctx: Ctx = { attempt: 2, clock };
    expect(await twice({}, ctx)).toEqual({ kind: "ok", value: [2, 2] });
  });

  it("[DL-108] an attempt that is not an integer of 1 or more is refused", async () => {
    let started = 0;
    const probe = op("probe")(() => {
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
      expect((caught as RangeError).message).toContain("attempt");
    }
    expect(started).toBe(0);
  });

  it("[DL-108] a sub-op started with use begins again at attempt 1", async () => {
    const parent = op("parent")(async ({ use, attempt }) => {
      const child = await use(readAttempt);
      return [child, attempt];
    });
    const ctx: Ctx = { attempt: 3 };
    expect(await parent({}, ctx)).toEqual({ kind: "ok", value: [1, 3] });
  });

  // ---------------------------------------------------------------- waitUntil

  it("[DL-102] the sink receives one promise per call, at once, and the body does not wait for it", async () => {
    const { sink, seen } = recordingSink();
    const gate = deferred<void>();
    let detachedStarted = false;
    const detached = op("detached")(async () => {
      detachedStarted = true;
      await gate.promise;
    });
    let seenDuringCall = -1;
    let startedDuringCall = false;
    const parent = op("parent")(({ waitUntil }) => {
      waitUntil(detached);
      seenDuringCall = seen.length;
      startedDuringCall = detachedStarted;
      return Promise.resolve(7);
    });
    const ctx: Ctx = { waitUntil: sink };
    expect(await parent({}, ctx)).toEqual({ kind: "ok", value: 7 });
    expect(seenDuringCall).toBe(1);
    expect(seen[0]).toBeInstanceOf(Promise);
    expect(startedDuringCall).toBe(true);
    expect(settledProbe(seen[0] as Promise<unknown>).isDone()).toBe(false);
    gate.resolve();
    await seen[0];
  });

  it("[DL-102] the detached op gets the same deps and the same clock and random", async () => {
    const { sink, seen } = recordingSink();
    const clock = manualClock(500);
    const random = (): number => 0.25;
    const detached = op<{ deps: { tag: string } }>("detached")(
      ({ deps, now, random: roll }) =>
        Promise.resolve([deps.tag, now(), roll()]),
    );
    const parent = op<{ deps: { tag: string } }>("parent")(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(null);
    });
    const ctx: Ctx = { waitUntil: sink, clock, random };
    await parent({ tag: "d" }, ctx);
    expect(await seen[0]).toEqual({ kind: "ok", value: ["d", 500, 0.25] });
  });

  it("[DL-102] the work promise resolves to the detached op’s Result", async () => {
    const { sink, seen } = recordingSink();
    const detached = op("detached")(() => Promise.resolve(5));
    const parent = op("parent")(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(null);
    });
    await parent({}, { waitUntil: sink } as Ctx);
    expect(await seen[0]).toEqual({ kind: "ok", value: 5 });
  });

  it("[DL-102] a typed failure of detached work is seen in the promise and does not touch the caller", async () => {
    const { sink, seen } = recordingSink();
    const error = new NotFound({ id: "x" });
    const detached = op<{ errors: NotFound }>("detached")(({ fail }) =>
      fail(error),
    );
    const parent = op("parent")(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve("done");
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await parent({}, { waitUntil: sink } as Ctx)).toEqual({
        kind: "ok",
        value: "done",
      });
      expect(await seen[0]).toEqual({ kind: "failure", error });
    });
    expect(unhandled).toEqual([]);
  });

  it("[DL-102] a thrown value of detached work is a defect in the promise, never an unhandled rejection", async () => {
    const { sink, seen } = recordingSink();
    const boom = new Error("boom");
    const detached = op("detached")<never>(() => Promise.reject(boom));
    const parent = op("parent")(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve("done");
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await parent({}, { waitUntil: sink } as Ctx)).toEqual({
        kind: "ok",
        value: "done",
      });
      expect(await seen[0]).toEqual({ kind: "defect", defect: boom });
    });
    expect(unhandled).toEqual([]);
  });

  it("[DL-102] aborting the caller does not abort detached work", async () => {
    const { sink, seen } = recordingSink();
    const gate = deferred<void>();
    const started = deferred<void>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op("detached")(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve();
      await gate.promise;
      return "finished";
    });
    const parent = op("parent")(async ({ waitUntil, signal }) => {
      waitUntil(detached);
      await new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
      return "parent";
    });
    const controller = new AbortController();
    const running = run(parent, {}, {
      signal: controller.signal,
      waitUntil: sink,
    } as Ctx);
    await started.promise;
    controller.abort("stop");
    await running;
    expect(detachedSignal?.aborted).toBe(false);
    gate.resolve();
    expect(await seen[0]).toEqual({ kind: "ok", value: "finished" });
  });

  it("[DL-102] detached work can start more detached work through the same sink", async () => {
    const { sink, seen } = recordingSink();
    const inner = op("inner")(() => Promise.resolve("in"));
    const outer = op("outer")(({ waitUntil }) => {
      waitUntil(inner);
      return Promise.resolve("out");
    });
    const parent = op("parent")(({ waitUntil }) => {
      waitUntil(outer);
      return Promise.resolve(null);
    });
    await parent({}, { waitUntil: sink } as Ctx);
    await flushAll();
    expect(seen.length).toBe(2);
    expect(await seen[0]).toEqual({ kind: "ok", value: "out" });
    expect(await seen[1]).toEqual({ kind: "ok", value: "in" });
  });

  it("[DL-102] a sink that refuses (capacity) makes waitUntil throw the same value, and the op does not start", async () => {
    const full = new RangeError("background queue is full");
    let started = false;
    const detached = op("detached")(() => {
      started = true;
      return Promise.resolve(1);
    });
    const parent = op("parent")(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const refuse: Sink = () => {
      throw full;
    };
    const outcome = await run(parent, {}, { waitUntil: refuse } as Ctx);
    expect(outcome).toEqual({ kind: "defect", defect: full });
    expect(started).toBe(false);
  });

  it("[DL-102] waitUntil on a context that is already aborted throws the abort reason", async () => {
    const { sink, seen } = recordingSink();
    let started = false;
    const detached = op("detached")(() => {
      started = true;
      return Promise.resolve(1);
    });
    let thrown: unknown;
    const parent = op("parent")(async ({ waitUntil, signal }) => {
      await new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
      try {
        waitUntil(detached);
      } catch (caught) {
        thrown = caught;
      }
      return 1;
    });
    const controller = new AbortController();
    const running = parent({}, {
      signal: controller.signal,
      waitUntil: sink,
    } as Ctx);
    controller.abort("stop");
    await running.catch(() => undefined);
    expect(thrown).toBe("stop");
    expect(seen.length).toBe(0);
    expect(started).toBe(false);
  });

  it("[DL-102] without a sink, run resolves only after the detached work has settled", async () => {
    const gate = deferred<void>();
    const detached = op("detached")(async () => {
      await gate.promise;
    });
    const parent = op("parent")(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const running = run(parent, {});
    const probe = settledProbe(running);
    await flushAll();
    expect(probe.isDone()).toBe(false);
    gate.resolve();
    expect(await running).toEqual({ kind: "ok", value: 1 });
  });

  it("[DL-102] without a sink, a failing or throwing detached op does not change the run’s result", async () => {
    const detached = op("detached")<never>(() =>
      Promise.reject(new Error("boom")),
    );
    const parent = op("parent")(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await run(parent, {})).toEqual({ kind: "ok", value: 1 });
    });
    expect(unhandled).toEqual([]);
  });

  it("[DL-102] with a sink of the caller’s, run does not wait for detached work", async () => {
    const { sink, seen } = recordingSink();
    const gate = deferred<void>();
    const detached = op("detached")(async () => {
      await gate.promise;
    });
    const parent = op("parent")(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    expect(await run(parent, {}, { waitUntil: sink } as Ctx)).toEqual({
      kind: "ok",
      value: 1,
    });
    expect(settledProbe(seen[0] as Promise<unknown>).isDone()).toBe(false);
    gate.resolve();
    await seen[0];
  });

  it("[DL-102] only an op is accepted", async () => {
    const fine = op("fine")(() => Promise.resolve(1));
    const { sink, seen } = recordingSink();
    const parent = op("parent")(({ waitUntil }) => {
      waitUntil(fine);
      return Promise.resolve(null);
    });
    // Never called: only the compiler looks at these two bodies.
    const refused = op("refused")(({ waitUntil }) => {
      // @ts-expect-error a promise is not an op
      waitUntil(Promise.resolve(1));
      // @ts-expect-error a plain function is not an op
      waitUntil(() => 1);
      return Promise.resolve(null);
    });
    expect(typeof refused).toBe("function");
    await parent({}, { waitUntil: sink } as Ctx);
    expect(seen.length).toBe(1);
  });
});
