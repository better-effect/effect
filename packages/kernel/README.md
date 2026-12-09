# @better-effect/kernel

Internal to better-effect. Import from `@better-effect/core`.

The only better-effect code that may use raw primitives; @better-effect/core builds on it and re-exports its public names (DL-191, #854).

Status: published as an internal package (DL-291).

## Members

Why each file may use raw primitives (reason letters of #855):

- a: throw or catch as control flow.
- b: create the cancellation graph.
- c: touch a host scheduler.
- d: hold module state the runtime needs.
- e: catch and classify foreign throwing code.
- f: define the base types.

| File                          | Member                            | Reason     |
| ----------------------------- | --------------------------------- | ---------- |
| `src/types.ts`                | base types                        | f          |
| `src/result.ts`               | `Result`                          | a, f       |
| `src/internal/fail-signal.ts` | fail marker                       | a          |
| `src/named-error.ts`          | `NamedError`, `TimeoutLimitError` | f, d       |
| `src/not-implemented.ts`      | `notImplemented`                  | a          |
| `src/internal/context.ts`     | clock and abort plumbing          | a, b, c    |
| `src/internal/invoke.ts`      | call protocol                     | a, c, d    |
| `src/internal/ending.ts`      | lost-error channel                | a, d       |
| `src/internal/combine.ts`     | lost-error channel                | a, d       |
| `src/internal/join.ts`        | detached-work draining            | a, b, c    |
| `src/op.ts`                   | `op`                              | a          |
| `src/outcome.ts`              | settle                            | a          |
| `src/settle-sync.ts`          | `settleSync`                      | a, e       |
| `src/run.ts`                  | `run`                             | a          |
| `src/run-main.ts`             | `runMain`                         | a, b, c, e |
| `src/airlock.ts`              | `airlock`                         | a, e       |
| `src/airlock-sync.ts`         | `airlockSync`                     | e          |
| `src/scope.ts`                | `scope`                           | a, b, c, f |
| `src/internal/returned.ts`    | returned-op runner                | a          |
| `src/unreachable.ts`          | `unreachable`                     | a          |
| `src/yield-now.ts`            | `yieldNow`                        | c          |
| `src/fake-clock.ts`           | fake clock                        | a, b, c, f |

## Raw sites

One row for each group of raw primitives in `src`: the file, the outermost declaration that holds them, the primitive and how many sites it has. Each row names the reason letters above and says in plain words why a kernel primitive cannot replace the raw one. `test/raw-sites.spec.ts` compares this table with the source: a new, removed or unexplained raw site fails the test gate.

| File                      | Declaration            | Primitive               | Count | Reason | Why                                                                                                       |
| ------------------------- | ---------------------- | ----------------------- | ----- | ------ | --------------------------------------------------------------------------------------------------------- |
| `src/airlock.ts`          | `airlock`              | `throw`                 | 1     | a      | rethrows the abort reason when a failed call was only the echo of the caller's abort                      |
| `src/airlock.ts`          | `airlock`              | `try`                   | 1     | e      | catches whatever the foreign call throws and classifies it into a typed failure or a defect               |
| `src/airlock.ts`          | `checkSpacing`         | `throw`                 | 2     | a      | refuses a spacing policy that is not a usable number with a RangeError                                    |
| `src/airlock.ts`          | `checkTimes`           | `throw`                 | 1     | a      | refuses a retry count that is not a usable number with a RangeError                                       |
| `src/airlock.ts`          | `plannedWait`          | `throw`                 | 1     | a      | refuses a computed delay that is not usable with a RangeError                                             |
| `src/fake-clock.ts`       | `fakeClock`            | `.addEventListener`     | 1     | b      | a virtual sleep listens to its abort signal so an abort removes the timer                                 |
| `src/fake-clock.ts`       | `fakeClock`            | `.removeEventListener`  | 1     | b      | a timer that fires first removes its abort listener again                                                 |
| `src/fake-clock.ts`       | `fakeClock`            | `new Promise`           | 1     | c      | a virtual sleep is a promise woken by the fake timer queue instead of the host scheduler                  |
| `src/fake-clock.ts`       | `fakeClock`            | `throw`                 | 1     | a      | refuses a duration that is not finite or is negative with a RangeError                                    |
| `src/fake-clock.ts`       | `settle`               | `new Promise`           | 1     | c      | waits for one host turn so woken sleepers can run before advance returns                                  |
| `src/fake-clock.ts`       | `settle`               | `setTimeout`            | 1     | c      | falls back to a host timer when the runtime has no setImmediate                                           |
| `src/fake-clock.ts`       | `toMillis`             | `throw`                 | 1     | a      | refuses a time that is not finite with a RangeError                                                       |
| `src/internal/combine.ts` | `endWith`              | `throw`                 | 1     | a      | ends the op by throwing the winning defect or abort, as the op protocol requires                          |
| `src/internal/context.ts` | `checkMs`              | `throw`                 | 1     | a      | refuses a negative or NaN duration with a RangeError                                                      |
| `src/internal/context.ts` | `linkAbort`            | `.addEventListener`     | 1     | b      | forwards the parent abort to the child controller of the cancellation graph                               |
| `src/internal/context.ts` | `linkAbort`            | `.removeEventListener`  | 1     | b      | unlinks the child from its parent once the child is done                                                  |
| `src/internal/context.ts` | `NEVER_ABORTED_SIGNAL` | `new AbortController`   | 1     | b      | the shared signal that never aborts, used when no caller signal exists                                    |
| `src/internal/context.ts` | `REAL_CLOCK`           | `Date.now`              | 1     | c      | the real clock reads the host wall time                                                                   |
| `src/internal/context.ts` | `sleepOnce`            | `.addEventListener`     | 1     | b      | one host timer listens to the abort signal so an abort stops the wait                                     |
| `src/internal/context.ts` | `sleepOnce`            | `.removeEventListener`  | 1     | b      | a timer that fires first removes its abort listener again                                                 |
| `src/internal/context.ts` | `sleepOnce`            | `clearTimeout`          | 1     | c      | an abort cancels the pending host timer                                                                   |
| `src/internal/context.ts` | `sleepOnce`            | `new Promise`           | 1     | c      | wraps one host timer as a promise, the only sleep primitive of the real clock                             |
| `src/internal/context.ts` | `sleepOnce`            | `setTimeout`            | 1     | c      | starts the host timer for one wait                                                                        |
| `src/internal/context.ts` | `wholeAttempt`         | `throw`                 | 1     | a      | refuses an attempt number that is not a whole number of 1 or more                                         |
| `src/internal/ending.ts`  | `rethrowDefect`        | `throw`                 | 1     | a      | rethrows a defect that must keep winning over the caller's abort                                          |
| `src/internal/invoke.ts`  | `depth`                | `let`                   | 1     | d      | counts synchronous nesting of calls; it is shared by every call on the thread                             |
| `src/internal/invoke.ts`  | `direct`               | `throw`                 | 1     | a      | turns a defect or abort outcome back into the throw the call protocol uses                                |
| `src/internal/invoke.ts`  | `invoke`               | `.then`                 | 2     | a, c   | continues one call in a microtask turn, so the stack stays bounded, and maps its outcome                  |
| `src/internal/invoke.ts`  | `invoke`               | `Promise.resolve`       | 1     | c      | starts a fresh microtask turn once synchronous nesting reaches its limit                                  |
| `src/internal/invoke.ts`  | `invoke`               | `try`                   | 1     | a      | turns a synchronous throw of an op into a rejected promise                                                |
| `src/internal/invoke.ts`  | `rejectWith`           | `new Promise`           | 1     | a      | builds a rejected promise that carries a thrown value of any type as it is                                |
| `src/internal/join.ts`    | `checkedGrace`         | `throw`                 | 1     | a      | refuses a negative or NaN detach grace with a RangeError                                                  |
| `src/internal/join.ts`    | `joinable`             | `new AbortController`   | 1     | b      | the signal that detached work runs on, aborted after the grace period                                     |
| `src/internal/join.ts`    | `drainWork`            | `Promise.all`           | 1     | b      | waits for all detached work of the run to settle                                                          |
| `src/internal/join.ts`    | `drainWork`            | `try`                   | 1     | a      | releases the join even when waiting for detached work throws                                              |
| `src/internal/join.ts`    | `sinkOf`               | `throw`                 | 1     | a      | refuses waitUntil with neither a host sink nor a run, a programming error                                 |
| `src/internal/join.ts`    | `startGrace`           | `.addEventListener`     | 1     | b      | starts the grace timer when the owning signal aborts                                                      |
| `src/internal/join.ts`    | `startGrace`           | `.then`                 | 1     | c      | reacts when the grace sleep on the clock ends or is stopped                                               |
| `src/internal/join.ts`    | `startGrace`           | `AbortSignal.any`       | 1     | b      | joins the run and shutdown signals into one owner signal                                                  |
| `src/internal/join.ts`    | `startGrace`           | `new AbortController`   | 1     | b      | the handle that stops the grace timer and its listener                                                    |
| `src/named-error.ts`      | `NamedError`           | `extends Error`         | 1     | f      | the base class of every named error, so instanceof Error holds                                            |
| `src/not-implemented.ts`  | `notImplemented`       | `throw`                 | 1     | a      | a RED placeholder must end the call with a named defect and have the return type never                    |
| `src/op.ts`               | `op`                   | `.then`                 | 1     | a      | unwraps the settled value of a waitUntil promise                                                          |
| `src/op.ts`               | `op`                   | `new Promise`           | 1     | a      | the promise of waitUntil must reach the sink before the op starts, so a refusing sink leaves it unstarted |
| `src/op.ts`               | `op`                   | `Promise.reject`        | 1     | a      | turns a synchronous throw of the body into a rejection without an extra microtask turn                    |
| `src/op.ts`               | `op`                   | `throw`                 | 8     | a      | throws abort reasons, defects and argument errors as the op protocol requires                             |
| `src/op.ts`               | `op`                   | `try`                   | 2     | a      | catches throws of the body and of the boundary to classify them                                           |
| `src/outcome.ts`          | `settle`               | `try`                   | 1     | a      | catches a thrown outcome and turns it into a result value                                                 |
| `src/result.ts`           | `unwrap`               | `new Error`             | 1     | a      | wraps a typed failure that is not an Error so unwrap can throw it                                         |
| `src/result.ts`           | `unwrap`               | `throw`                 | 3     | a      | unwrap throws a failure, a defect or an abort reason on purpose                                           |
| `src/run-main.ts`         | `afterStep`            | `try`                   | 1     | e      | runs a user hook or disposal and turns its throw or rejection into a defect                               |
| `src/run-main.ts`         | `boundedShutdown`      | `Promise.race`          | 1     | b      | waits for the end of the run or the first signal, whichever comes first                                   |
| `src/run-main.ts`         | `boundedShutdown`      | `try`                   | 1     | a      | removes the signal listeners however the run and its shutdown end                                         |
| `src/run-main.ts`         | `currentHost`          | `throw`                 | 1     | a      | refuses a runtime with no process object with a TypeError                                                 |
| `src/run-main.ts`         | `guardedCode`          | `try`                   | 1     | e      | calls exitCode or report and turns a throw into a value                                                   |
| `src/run-main.ts`         | `listen`               | `Promise.withResolvers` | 1     | b      | wakes the waiting supervisor when the first signal arrives                                                |
| `src/run-main.ts`         | `listen`               | `new AbortController`   | 1     | b      | the root signal that a host signal aborts                                                                 |
| `src/run-main.ts`         | `listen`               | `throw`                 | 1     | a      | passes a listener error on after the listeners already added are removed                                  |
| `src/run-main.ts`         | `listen`               | `try`                   | 1     | a      | removes the listeners already added when a later one fails                                                |
| `src/run-main.ts`         | `runMain`              | `.catch`                | 1     | a      | prints a failure of the supervisor itself and sets the exit code to 1                                     |
| `src/run-main.ts`         | `textOf`               | `try`                   | 1     | e      | prints a value whose string form throws as a fixed text                                                   |
| `src/run-main.ts`         | `within`               | `Promise.race`          | 1     | c      | ends the wait at the exit timeout of the kernel clock                                                     |
| `src/run-main.ts`         | `within`               | `new AbortController`   | 1     | b      | stops the timer when the shutdown ends first                                                              |
| `src/run-main.ts`         | `within`               | `try`                   | 1     | a      | stops the timer however the race ends                                                                     |
| `src/run.ts`              | `run`                  | `try`                   | 1     | a      | catches a thrown value of the op and returns it as a defect result                                        |
| `src/scope.ts`            | `AbandonedWork`        | `extends Error`         | 1     | f      | a plain Error base keeps the own properties that scope specs and reports pin                              |
| `src/scope.ts`            | `runScope`             | `.addEventListener`     | 1     | b      | starts the abandon timer when the scope signal aborts                                                     |
| `src/scope.ts`            | `runScope`             | `.then`                 | 2     | b, c   | records a child outcome, and reacts when the abandon sleep on the clock ends                              |
| `src/scope.ts`            | `runScope`             | `AbortSignal.any`       | 1     | b      | joins the scope, child and caller signals into one signal for a child                                     |
| `src/scope.ts`            | `runScope`             | `new AbortController`   | 3     | b      | the scope signal, the stop handle of the abandon timer and one controller per child                       |
| `src/scope.ts`            | `runScope`             | `new Promise`           | 1     | b      | settles when children outlive the abandon time after the scope aborted                                    |
| `src/scope.ts`            | `runScope`             | `Promise.all`           | 1     | b      | waits for all running children to settle                                                                  |
| `src/scope.ts`            | `runScope`             | `Promise.race`          | 1     | b      | ends the scope body at its finish or when its children are abandoned                                      |
| `src/scope.ts`            | `runScope`             | `Promise.resolve`       | 1     | b      | the task of a child spawned after the scope has ended is already aborted                                  |
| `src/scope.ts`            | `runScope`             | `try`                   | 2     | a      | catches throws of the scope body and ends the scope in every case                                         |
| `src/scope.ts`            | `scope`                | `throw`                 | 2     | a      | refuses an invalid exit or abandon option with a RangeError                                               |
| `src/settle-sync.ts`      | `settleSync`           | `try`                   | 1     | e      | catches whatever a synchronous foreign call throws and returns it as a defect result                      |
| `src/unreachable.ts`      | `unreachable`          | `new Error`             | 1     | a      | builds the error of a branch that cannot happen                                                           |
| `src/unreachable.ts`      | `unreachable`          | `throw`                 | 1     | a      | ends a branch that cannot happen with a defect                                                            |

## Entry points

| Import path                      | Contents                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------ |
| `@better-effect/kernel`          | the API only: ops, results, errors, scopes, airlocks and the fake clock        |
| `@better-effect/kernel/internal` | the plumbing that core builds on, from the `src/internal` files; not for users |

## RED placeholders

A stub that RED leaves in source uses `notImplemented` from the root entry, in one of two forms. A function with a declared result type returns the call: `return notImplemented();`. A stub that has parameters is a constant typed with its final signature, also a generic one, and assigned the helper: `export const load: (id: string) => Promise<string> = notImplemented;`.
