# core/index

Source: T-148, rewritten by T-623 (phase 3, wave P3-A). No ledger rows. Driven by G2 5.1 (core row) minus the wave B items, REPLAN section 5 "core/index", `docs/architecture/phase2/core.examples.ts` (examples ex1 to ex6, re-stated for the phase 3 call shapes) and the PR 55 import shape.
Tags used instead of `@B-...`: `@surface`, `@example:exN`, `@smoke`. Decisions: `@D-26` (flat named exports, `@core-A9` root `.` only; subpaths per package belong to the kit, DL-30), `@D-36` (types do not count), `@D-13` / DL-36 (Node 24 or newer, no polyfill), QG-08, CC-15 (named default constants), DL-27 (never throws, `runOrThrow` and `OpFailure` dropped), DL-29 (`fromPromise` dropped, `airlock` replaces it), DV-01. Flags: DV-10 and DV-11 names kept (`all` concurrent by default, `race` first to settle, `any` first success); D-02 `asResult` kept (beta); V-26 `DEFAULT_RELEASE_DEADLINE_MS` kept until the rename pass.
Test support assumed (RED-SPEC): a manual clock, local fakes `Db`, `Payments`, `Conn`, a local op `decodeUser(row)` standing in for the schema package, a local identity wrapper `traced(name, op)` standing in for the tracing package, and a child-process helper that spawns `process.execPath`.
The runtime name list (28, wave A plus `unwrap` from DL-62 plus `idempotent` from T-1324 plus `isTransient` from #740): DEFAULT_RELEASE_DEADLINE_MS, NamedError, TimeoutLimitError, airlock, all, allSettled, any, asResult, err, idempotent, isTransient, map, mapError, ok, op, orElse, provide, race, recover, resource, run, settle, shield, tap, timeout, unreachable, unwrap, yieldNow. (T-1525 adds unreachable, DL-122; #465 adds yieldNow, DL-19; #740 adds isTransient, DL-169)
Left out on purpose (wave B, each unit extends this list in its own RED-SPEC): scope, liveOps, AbandonedWork and abandonAfter. Removed for good: runOrThrow, OpFailure, fromPromise, TYPED_FAILURE_MESSAGE, and the internal START_SETTLE_TURNS.
Every Then line about a run uses the outcome forms: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }`, `{ kind: 'aborted', reason }`; `run` never rejects.

```gherkin
@core @index
Feature: core/index
  As an application author
  I want one entry point with a small flat set of named exports that runs straight from source
  so that I can import what I need and nothing else leaks out.

  # ------------------------------------------------------------ surface

  @surface @D-26 @core-A9 @phase3
  Scenario: the entry exports exactly the 28 runtime names
    When Object.keys of the namespace of "../src/index.ts" is read and sorted
    Then it equals the sorted list: DEFAULT_RELEASE_DEADLINE_MS, NamedError, TimeoutLimitError, airlock, all, allSettled, any, asResult, err, idempotent, isTransient, map, mapError, ok, op, orElse, provide, race, recover, resource, run, settle, shield, tap, timeout, unreachable, unwrap, yieldNow
    And the list has length 28

  @surface @DL-169
  Scenario: isTransient is the binding of the airlock module
    When the entry and "../src/airlock.ts" are imported
    Then isTransient of the entry is the very isTransient of the airlock module

  @surface @DL-27 @DL-29 @CF-02 @CF-03 @phase3
  Scenario Outline: removed names are not exported
    When the module namespace is inspected
    Then the name <removed> is not a key

    Examples:
      | removed                |
      | runOrThrow             |
      | OpFailure              |
      | fromPromise            |
      | TYPED_FAILURE_MESSAGE  |
      | START_SETTLE_TURNS     |

  @surface @D-26
  Scenario: there is no default export and no namespace object
    When the module namespace is inspected
    Then "default" is not a key
    And every value is a function, a class or the constant DEFAULT_RELEASE_DEADLINE_MS

  @surface @D-26 @phase3
  Scenario Outline: internal helpers and defaults are not exported
    When the module namespace is inspected
    Then the name <internal> is not a key

    Examples:
      | internal                |
      | FailSignal              |
      | invoke                  |
      | NEVER_ABORTED_SIGNAL    |
      | DEFAULT_CONCURRENCY     |
      | MAX_SYNC_DEPTH          |
      | LOSER_ABORT_MESSAGE     |
      | linkAbort               |
      | combine                 |
      | settleTurns             |
      | REAL_CLOCK              |

  @surface @D-39 @Q-API-core-09 @CC-15 @V-26
  Scenario: the public release bound is the number 30000
    When DEFAULT_RELEASE_DEADLINE_MS is read from the entry
    Then it is exactly 30000 and typeof is "number"

  @surface @CC-15 @phase3
  Scenario: every exported default constant is a named constant with its documented value
    When the exported values that are not functions or classes are listed
    Then the list is exactly DEFAULT_RELEASE_DEADLINE_MS with the value 30000
    And no other default (concurrency, retry, timeout) is exposed as an anonymous literal in the entry

  @surface @D-36 @core-A12 @phase3
  Scenario: classes are real classes
    Then TimeoutLimitError and the result of NamedError("X") can be used with new, and instances are Error instances
    And a NamedError subclass has name "X"

  @surface @D-36 @phase3
  Scenario: type-only names are not runtime keys
    Then none of Op, Result, Result, Scope, Task, Clock, RunContext, OpContext, Resource, Airlock, SleepOptions is a key of the namespace
    # they exist only as types and vanish after type stripping

  @surface @D-26 @phase3
  Scenario: the entry file has no wildcard re-export and no namespace import
    Given the text of src/index.ts read as a file
    Then it contains no line matching "export \*" and no "import \* as"
    And every export is a named re-export

  @surface @D-26
  Scenario: importing the entry has no side effects
    Given a fresh child process that only imports the entry
    Then it writes nothing to stdout or stderr, registers no timer and exits 0 on its own

  @surface @D-26 @phase3
  Scenario: the built entry has no side effects either
    Given a fresh child process that only imports the built "dist/index.js" and then lists process.getActiveResourcesInfo()
    Then it writes nothing, the list holds no "Timeout" or "Immediate" entry and the process exits 0 on its own
    And the package manifest declares "sideEffects": false

  @surface @D-26 @core-A9 @phase3
  Scenario: PR 55 style import works with the phase 3 names
    Given the import line "import { op, run, airlock, recover, timeout, all, NamedError } from '../src/index.ts'"
    Then all seven names are defined and callable
    And importing "../src/index.ts" with the names fromPromise or runOrThrow gives undefined for them (a type error in the spec's type check)

  @surface @DL-30 @core-A9 @phase3
  Scenario: the package has only the root entry
    Given the package manifest of packages/core
    Then its exports map holds exactly the root "." entry
    And no per-function subpath such as "./recover" is exported
    # DL-30 subpaths live in the kit package, not here

  # ------------------------------------------------------------ examples

  @example:ex1 @D-30 @D-36 @DL-27 @phase3
  Scenario: ex1 declared errors and deps, recover removes the handled tag
    Given a fake Db whose query returns [{ id: "42", admin: false }] for id "42", [] for id "none", and rejects with Error("down") for id "boom"
    And NotFound, DbError, Forbidden are NamedError classes, loadUser(id) is the example op (its Db call goes through an airlock whose classify makes a DbError), decodeUser is a local op that returns the row when it has string id and boolean admin
    And adminPage("42") fails with Forbidden when user.admin is false and otherwise returns { user, at: now() }
    And page = recover(adminPage(id), { Forbidden: () => "/login" })
    When run(page, { db }) runs for id "42"
    Then the result is { kind: 'ok', value: "/login" }
    When it runs for id "none"
    Then the result is { kind: 'failure', error: a NotFound with id "none" }
    When it runs for id "boom"
    Then the result is { kind: 'failure', error: a DbError whose cause is Error("down") }

  @example:ex1 @D-30 @DL-27 @phase3
  Scenario: ex1 a row of the wrong shape is a defect, not a typed failure
    Given the fake Db returns [{ id: 7 }] for id "bad"
    When run(page, { db }) runs for id "bad"
    Then the result is { kind: 'defect', defect } where defect is an Error with message "users row has an unexpected shape"

  @example:ex1 @D-30 @DL-27 @phase3
  Scenario: ex1 an admin user passes through
    Given the fake Db returns [{ id: "1", admin: true }] for id "1" and a clock fixed at 1000
    When run(page, { db }, { clock }) runs for id "1"
    Then the result is { kind: 'ok', value: { user: { id: "1", admin: true }, at: 1000 } }

  @example:ex2 @D-01 @DL-27 @DV-02 @phase3
  Scenario Outline: ex2 the edge switches on the outcome kind and maps each ending to a response
    Given handler(db, request) awaits run(page, deps, { signal: request.signal }) and has a switch over outcome.kind with a branch per kind (no try/catch)
    And the page ends <ending>
    Then the handler returns <response>

    Examples:
      | ending                                  | response                                                        |
      | with a value                            | { status: 200, body: that value }                               |
      | with NotFound                           | { status: 404 }                                                 |
      | with DbError                            | { status: 503 }                                                 |
      | because the request signal is aborted   | { status: 499 } and the abort reason is not reported as a bug   |
      | with a defect Error("bug")              | the handler hands that same Error instance to its error reporter and returns { status: 500 } |

  @example:ex2 @D-01 @DL-27 @phase3
  Scenario: ex2 run never rejects for any ending and the switch is exhaustive
    When run(op) is awaited for an op that ends ok, failure, defect and aborted in turn
    Then each resolves with outcome.kind equal to "ok", "failure", "defect" and "aborted" respectively
    And exactly one switch branch runs per outcome
    And an exhaustiveness check that has a `never` default compiles only when all four kinds are handled

  @example:ex3 @D-01 @D-02 @DL-27 @phase3
  Scenario: ex3 placeOrder compensates with a refund when reserve fails
    Given Payments.charge("o1") resolves "ch-1" and Payments.refund records its argument
    And reserve("o1") fails with OutOfStock { sku: "s1" }
    And placeOrder compensates through "const o = await use(settle(reserve(id))); if (o.kind !== 'ok') { await use(refund(charge)); ... }"
    When run(placeOrder("o1"), { pay, db }) runs
    Then the result is { kind: 'failure', error: OutOfStock { sku: "s1" } }
    And refund was called once with "ch-1"

  @example:ex3 @D-01 @DL-27 @phase3
  Scenario Outline: ex3 refund also happens for a defect and an abort of reserve
    Given reserve ends <ending>
    When run(placeOrder("o1")) runs
    Then refund was called once with "ch-1"
    And the result is <outcome>

    Examples:
      | ending                            | outcome                                         |
      | with a defect Error("db-crash")   | { kind: 'defect', defect: that Error }           |
      | because the caller aborted "stop" | { kind: 'aborted', reason: "stop" }             |

  @example:ex3 @D-01 @DL-27 @phase3
  Scenario: ex3 refund is not called when reserve succeeds
    Given reserve("o1") returns ok
    When run(placeOrder("o1"), { pay, db }) runs
    Then the result is { kind: 'ok', value: { orderId: "o1", chargeId: "ch-1" } }
    And refund was not called

  @example:ex3 @D-02 @DL-27 @phase3
  Scenario Outline: ex3 tryCharge turns the typed failure into data
    Given Payments.charge <behaviour> (called through an airlock whose classify makes ChargeFailed)
    When run(tryCharge("o1"), { pay }) runs
    Then the result is { kind: 'ok', value: <value> }

    Examples:
      | behaviour                | value                                  |
      | resolves "ch-9"          | { paid: true, chargeId: "ch-9" }       |
      | rejects with Error("x")  | { paid: false, why: "ChargeFailed" }   |

  @example:ex3 @D-02 @DL-27 @phase3
  Scenario: ex3 tryCharge still reports a defect as a defect
    Given the airlock's classify throws the object m = { code: 1 } for a rejected charge
    When run(tryCharge("o1"), { pay }) runs
    Then the result is { kind: 'defect', defect: m } with the same object

  @example:ex4 @D-61 @D-03 @DV-10 @phase3
  Scenario: ex4 dashboard runs ops with bounded concurrency in input order
    Given ids ["a", "b", "c"], loadUser resolves users with the same id after a manual clock delay of 10, 5, 1 ms
    When dashboard(ids) runs (all with { concurrency: 4 } stated explicitly) and the clock advances by 10 ms
    Then users is [user a, user b, user c] in input order
    And at no time more than 4 loadUser calls were in flight

  @example:ex4 @D-03 @D-11 @DL-15 @phase3
  Scenario: ex4 timeout is handled by tag with a fallback value
    Given loadUser(ids[0]) takes 5000 ms on the manual clock, honours its signal, and the deadline is 2000 ms
    When dashboard(ids) runs and the clock advances by 2000 ms
    Then first is undefined (the TimeoutLimitError handler returned undefined)
    And the run ended only after the aborted loadUser had stopped

  @example:ex4 @D-04 @DL-15 @phase3
  Scenario: ex4 one failing id fails the whole dashboard and the others are aborted
    Given loadUser("b") fails with NotFound { id: "b" } and the other loads honour their signal
    When run(dashboard(["a", "b", "c"]), { db }) runs
    Then the result is { kind: 'failure', error: NotFound { id: "b" } }
    And the other loads saw their signal aborted before the run resolved

  @example:ex4 @wave-b @DL-28 @phase3
  Scenario: ex4 the scope part of the example is not part of wave A
    Given the dashboard example without any scope call
    Then it compiles and runs against the wave A entry
    # the scope(fn, { onExit }) variant with s.spawn and s.size is re-stated by the scope unit (T-643)

  @example:ex5 @D-39 @D-16 @DL-27 @DL-29 @phase3
  Scenario: ex5 connect releases the connection once after countUsers
    Given dial resolves a Conn whose query returns 3 rows and whose close is a counter, connected through connect = airlock({ classify: (cause) => new ConnectFailed({ cause }) })((signal) => dial(url, { signal }))
    When run(countUsers) runs
    Then the result is { kind: 'ok', value: 3 }
    And close was called exactly once

  @example:ex5 @D-39 @DL-27 @phase3
  Scenario Outline: ex5 close runs on every ending of the using code
    Given the Conn query <behaviour>
    When run(countUsers) runs
    Then close was called exactly once and the result is <outcome>

    Examples:
      | behaviour                                                         | outcome                                |
      | rejects with Error("q")                                           | { kind: 'defect', defect: that Error }  |
      | waits on its signal and the run is aborted with "stop"            | { kind: 'aborted', reason: "stop" }    |

  @example:ex5 @D-39 @DL-29 @phase3
  Scenario: ex5 a failed dial is a typed ConnectFailed and nothing is closed
    Given dial rejects with Error("refused")
    When run(countUsers) runs
    Then the result is { kind: 'failure', error: ConnectFailed whose cause is that Error }
    And close was not called

  @example:ex6 @D-11 @D-21 @DL-25 @phase3
  Scenario: ex6 poll runs on a manual clock without real waiting
    Given a clock whose now() reads t, whose sleep(ms, options) adds ms to t and whose monotonic() reads t
    When run(poll, {}, { clock }) runs
    Then the result is { kind: 'ok', value: 300000 }
    And the test took far less than 1 second of real time

  @example:ex6 @D-11
  Scenario: ex6 a run without a clock uses the real one and still works
    Given an op that sleeps 1 ms and returns now() minus its start
    When run(op) runs without a context
    Then the result is { kind: 'ok', value } with a number greater than or equal to 0

  # ------------------------------------------------------------ smoke

  @smoke @D-13 @phase3
  Scenario: the package runs under native type stripping with no loader and no build
    Given the file "packages/core/test/smoke.ts" that imports "../src/index.ts"
    And it runs one op through use, one fail handled by recover, one all over three ops, one timeout on a manual clock, one airlock call, and one resource with await using
    When a child process runs process.execPath with that file and no loader flags
    Then the child exits with code 0
    And its stdout contains the line "core smoke ok"
    And its stderr is empty

  @smoke @D-13
  Scenario: any mismatch in the smoke file makes the child exit non-zero
    Given the same smoke file where one expected value is deliberately wrong (a variant run with an environment flag set)
    When the child runs
    Then process.exitCode is 1 and "core smoke ok" is not printed
    # exceptional path, proves the smoke can fail

  @smoke @D-13 @DL-36
  Scenario: running under an older Node without disposal support is not supported
    Then the package declares engines node ">=24" and the source contains no polyfill of Symbol.asyncDispose
    # static check of package.json and the src tree
```
