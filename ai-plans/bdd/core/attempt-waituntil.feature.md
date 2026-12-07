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
