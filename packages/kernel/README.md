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

| File                           | Member                            | Reason     |
| ------------------------------ | --------------------------------- | ---------- |
| `src/types.ts`                 | base types                        | f          |
| `src/result.ts`                | `Result`, `causeOf`               | a, f       |
| `src/internal/fail-signal.ts`  | fail marker                       | a          |
| `src/named-error.ts`           | `NamedError`, `TimeoutLimitError` | f, d       |
| `src/not-implemented.ts`       | `notImplemented`                  | a          |
| `src/internal/context.ts`      | abort plumbing                    | a, b       |
| `src/internal/abandon.ts`      | abandoned runs                    | b          |
| `src/internal/abort-wait.ts`   | `waitOrAbort`                     | a, b       |
| `src/internal/cancellation.ts` | `cancellation`                    | b          |
| `src/clock.ts`                 | the default clock                 | b, c       |
| `src/defaults.ts`              | default values                    | b          |
| `src/internal/invoke.ts`       | call protocol                     | a, c, d    |
| `src/internal/ending.ts`       | lost-error channel                | a, d       |
| `src/internal/combine.ts`      | lost-error channel                | a, d       |
| `src/internal/join.ts`         | detached-work draining            | a, b, c    |
| `src/op.ts`                    | `op`                              | a          |
| `src/outcome.ts`               | settle                            | a          |
| `src/settle-sync.ts`           | `settleSync`                      | a, e       |
| `src/run.ts`                   | `run`                             | a          |
| `src/run-main.ts`              | `runMain`                         | a, b, c, e |
| `src/airlock.ts`               | `airlock`                         | a, e       |
| `src/airlock-sync.ts`          | `airlockSync`                     | e          |
| `src/scope.ts`                 | `scope`                           | a, b, c, f |
| `src/panic.ts`                 | `panic`                           | a          |
| `src/unreachable.ts`           | `unreachable`                     | a          |
| `src/yield-now.ts`             | `yieldNow`                        | c          |
| `src/fake-clock.ts`            | fake clock                        | a, b, c, f |
| `src/shim.ts`                  | missing abort members             | b, c, e    |

## Raw sites

One row for each group of raw primitives in `src`: the file, the outermost declaration that holds them, the primitive and how many sites it has. Each row names the reason letters above and says in plain words why a kernel primitive cannot replace the raw one. `test/raw-sites.spec.ts` compares this table with the source: a new, removed or unexplained raw site fails the test gate.

| File                           | Declaration        | Primitive               | Count | Reason | Why                                                                                                       |
| ------------------------------ | ------------------ | ----------------------- | ----- | ------ | --------------------------------------------------------------------------------------------------------- |
| `src/airlock.ts`               | `airlock`          | `try`                   | 1     | e      | catches whatever the foreign call throws and classifies it into a typed failure or a defect               |
| `src/defaults.ts`              | `DEFAULT_SIGNAL`   | `new AbortController`   | 1     | b      | the shared signal that never aborts, used when no caller signal exists                                    |
| `src/clock.ts`                 | `DEFAULT_CLOCK`    | `Date.now`              | 1     | c      | the real clock reads the host wall time                                                                   |
| `src/clock.ts`                 | `sleepOnce`        | `.addEventListener`     | 1     | b      | one host timer listens to the abort signal so an abort stops the wait                                     |
| `src/clock.ts`                 | `sleepOnce`        | `.removeEventListener`  | 1     | b      | a timer that fires first removes its abort listener again                                                 |
| `src/clock.ts`                 | `sleepOnce`        | `clearTimeout`          | 1     | c      | an abort cancels the pending host timer                                                                   |
| `src/clock.ts`                 | `sleepOnce`        | `new Promise`           | 1     | c      | wraps one host timer as a promise, the only sleep primitive of the real clock                             |
| `src/clock.ts`                 | `sleepOnce`        | `setTimeout`            | 1     | c      | starts the host timer for one wait                                                                        |
| `src/fake-clock.ts`            | `abortableWait`    | `.addEventListener`     | 1     | b      | a virtual sleep listens to its abort signal so an abort ends the wait                                     |
| `src/fake-clock.ts`            | `abortableWait`    | `.removeEventListener`  | 1     | b      | a wait that wakes first removes its abort listener again                                                  |
| `src/fake-clock.ts`            | `abortableWait`    | `new Promise`           | 1     | c      | a virtual sleep is a promise woken by the fake timer queue or by the next settle turn                     |
| `src/fake-clock.ts`            | `onNextSettle`     | `.addEventListener`     | 1     | c      | starts the settle turn on a message channel when the runtime has no setImmediate                          |
| `src/fake-clock.ts`            | `settle`           | `new Promise`           | 1     | c      | waits for one host turn so woken sleepers can run before advance returns                                  |
| `src/internal/context.ts`      | `linkAbort`        | `.addEventListener`     | 1     | b      | forwards the parent abort to the child controller of the cancellation graph                               |
| `src/internal/context.ts`      | `linkAbort`        | `.removeEventListener`  | 1     | b      | unlinks the child from its parent once the child is done                                                  |
| `src/internal/context.ts`      | `onAborted`        | `.addEventListener`     | 1     | b      | keeps listening until the signal is really aborted, then runs the callback of another package             |
| `src/internal/context.ts`      | `onAborted`        | `.removeEventListener`  | 1     | b      | removes the listener on a real abort or when the caller stops listening                                   |
| `src/internal/abandon.ts`      | `startAbandonable` | `.then`                 | 1     | b      | answers when the run ends, unless it was abandoned first                                                  |
| `src/internal/abandon.ts`      | `startAbandonable` | `Promise.withResolvers` | 1     | b      | the answer that the deadline settles when it abandons the run                                             |
| `src/internal/abandon.ts`      | `startAbandonable` | `new AbortController`   | 1     | b      | the own signal of the run, aborted when it is abandoned                                                   |
| `src/internal/abort-wait.ts`   | `waitOrAbort`      | `Promise.race`          | 1     | b      | ends at the abort or at the answer; the abort stands first, so it wins when both are settled              |
| `src/internal/abort-wait.ts`   | `waitOrAbort`      | `Promise.withResolvers` | 1     | b      | the promise that the abort listener settles                                                               |
| `src/internal/abort-wait.ts`   | `waitOrAbort`      | `try`                   | 1     | a      | removes the listener however the wait ends                                                                |
| `src/internal/cancellation.ts` | `cancellation`     | `new AbortController`   | 1     | b      | the one controller behind the abortable signal that other packages ask the kernel for                     |
| `src/internal/invoke.ts`       | `depth`            | `let`                   | 1     | d      | counts synchronous nesting of calls; it is shared by every call on the thread                             |
| `src/internal/invoke.ts`       | `invoke`           | `.then`                 | 2     | a, c   | continues one call in a microtask turn, so the stack stays bounded, and maps its outcome                  |
| `src/internal/invoke.ts`       | `invoke`           | `Promise.resolve`       | 1     | c      | starts a fresh microtask turn once synchronous nesting reaches its limit                                  |
| `src/internal/invoke.ts`       | `invoke`           | `try`                   | 1     | a      | turns a synchronous throw of an op into a rejected promise                                                |
| `src/internal/invoke.ts`       | `rejectWith`       | `new Promise`           | 1     | a      | builds a rejected promise that carries a thrown value of any type as it is                                |
| `src/internal/join.ts`         | `joinable`         | `new AbortController`   | 1     | b      | the signal that detached work runs on, aborted after the grace period                                     |
| `src/internal/join.ts`         | `drainWork`        | `Promise.all`           | 1     | b      | waits for all detached work of the run to settle                                                          |
| `src/internal/join.ts`         | `drainWork`        | `try`                   | 1     | a      | releases the join even when waiting for detached work throws                                              |
| `src/internal/join.ts`         | `startGrace`       | `.addEventListener`     | 1     | b      | starts the grace timer when the owning signal aborts                                                      |
| `src/internal/join.ts`         | `startGrace`       | `.then`                 | 1     | c      | reacts when the grace sleep on the clock ends or is stopped                                               |
| `src/internal/join.ts`         | `startGrace`       | `AbortSignal.any`       | 1     | b      | joins the run and shutdown signals into one owner signal                                                  |
| `src/internal/join.ts`         | `startGrace`       | `new AbortController`   | 1     | b      | the handle that stops the grace timer and its listener                                                    |
| `src/named-error.ts`           | `namedBase`        | `extends Error`         | 1     | f      | the base class of every named error, so instanceof Error holds                                            |
| `src/op.ts`                    | `op`               | `.then`                 | 1     | a      | unwraps the settled value of a waitUntil promise                                                          |
| `src/op.ts`                    | `op`               | `new Promise`           | 1     | a      | the promise of waitUntil must reach the sink before the op starts, so a refusing sink leaves it unstarted |
| `src/op.ts`                    | `op`               | `Promise.reject`        | 1     | a      | turns a synchronous throw of the body into a rejection without an extra microtask turn                    |
| `src/op.ts`                    | `op`               | `try`                   | 2     | a      | catches throws of the body and of the boundary to classify them                                           |
| `src/outcome.ts`               | `settle`           | `try`                   | 1     | a      | catches a thrown outcome and turns it into a result value                                                 |
| `src/panic.ts`                 | `panic`            | `throw`                 | 1     | a      | the one throw statement; every other throw calls panic                                                    |
| `src/run-main.ts`              | `afterStep`        | `try`                   | 1     | e      | runs a user hook or disposal and turns its throw or rejection into a defect                               |
| `src/run-main.ts`              | `boundedShutdown`  | `Promise.race`          | 1     | b      | waits for the end of the run or the first signal, whichever comes first                                   |
| `src/run-main.ts`              | `boundedShutdown`  | `try`                   | 1     | a      | removes the signal listeners however the run and its shutdown end                                         |
| `src/run-main.ts`              | `guardedCode`      | `try`                   | 1     | e      | calls exitCode or report and turns a throw into a value                                                   |
| `src/run-main.ts`              | `listen`           | `Promise.withResolvers` | 1     | b      | wakes the waiting supervisor when the first signal arrives                                                |
| `src/run-main.ts`              | `listen`           | `new AbortController`   | 1     | b      | the root signal that a host signal aborts                                                                 |
| `src/run-main.ts`              | `listen`           | `try`                   | 1     | a      | removes the listeners already added when a later one fails                                                |
| `src/run-main.ts`              | `runMain`          | `.catch`                | 1     | a      | prints a failure of the supervisor itself and sets the exit code to 1                                     |
| `src/run-main.ts`              | `textOf`           | `try`                   | 1     | e      | prints a value whose string form throws as a fixed text                                                   |
| `src/run-main.ts`              | `within`           | `Promise.race`          | 1     | c      | ends the wait at the exit timeout of the kernel clock                                                     |
| `src/run-main.ts`              | `within`           | `new AbortController`   | 1     | b      | stops the timer when the shutdown ends first                                                              |
| `src/run-main.ts`              | `within`           | `try`                   | 1     | a      | stops the timer however the race ends                                                                     |
| `src/run.ts`                   | `run`              | `try`                   | 1     | a      | catches a thrown value of the op and returns it as a defect result                                        |
| `src/scope.ts`                 | `AbandonedWork`    | `extends Error`         | 1     | f      | a plain Error base keeps the own properties that scope specs and reports pin                              |
| `src/scope.ts`                 | `runScope`         | `.addEventListener`     | 1     | b      | starts the abandon timer when the scope signal aborts                                                     |
| `src/scope.ts`                 | `runScope`         | `.then`                 | 2     | b, c   | records a child outcome, and reacts when the abandon sleep on the clock ends                              |
| `src/scope.ts`                 | `runScope`         | `AbortSignal.any`       | 1     | b      | joins the scope, child and caller signals into one signal for a child                                     |
| `src/scope.ts`                 | `runScope`         | `new AbortController`   | 3     | b      | the scope signal, the stop handle of the abandon timer and one controller per child                       |
| `src/scope.ts`                 | `runScope`         | `new Promise`           | 1     | b      | settles when children outlive the abandon time after the scope aborted                                    |
| `src/scope.ts`                 | `runScope`         | `Promise.all`           | 1     | b      | waits for all running children to settle                                                                  |
| `src/scope.ts`                 | `runScope`         | `Promise.race`          | 1     | b      | ends the scope body at its finish or when its children are abandoned                                      |
| `src/scope.ts`                 | `runScope`         | `Promise.resolve`       | 1     | b      | the task of a child spawned after the scope has ended is already aborted                                  |
| `src/scope.ts`                 | `runScope`         | `try`                   | 2     | a      | catches throws of the scope body and ends the scope in every case                                         |
| `src/settle-sync.ts`           | `settleSync`       | `try`                   | 1     | e      | catches whatever a synchronous foreign call throws and returns it as a defect result                      |
| `src/shim.ts`                  | `notify`           | `try`                   | 1     | e      | catches a throw of a foreign listener so the other listeners still run                                    |
| `src/shim.ts`                  | `notify`           | `queueMicrotask`        | 1     | c      | rethrows that error on the host scheduler, so it surfaces as uncaught                                     |
| `src/shim.ts`                  | `ShimAbortSignal`  | `.addEventListener`     | 1     | b      | removes a listener when its owner signal aborts                                                           |
| `src/shim.ts`                  | `ShimAbortSignal`  | `.removeEventListener`  | 1     | b      | unlinks a listener from its owner signal once the listener is removed or done                             |
| `src/shim.ts`                  | `abortedSignal`    | `new AbortController`   | 1     | b      | the platform `AbortSignal.abort` that is missing can only be built from a controller                      |
| `src/shim.ts`                  | `createAny`        | `new AbortController`   | 1     | b      | the controller behind the joined signal of the missing `AbortSignal.any`                                  |
| `src/shim.ts`                  | `createSubscribe`  | `.addEventListener`     | 2     | b      | hears the abort of a source, and unsubscribes when the private cleanup signal aborts                      |
| `src/shim.ts`                  | `createSubscribe`  | `.removeEventListener`  | 2     | b      | releases the listeners of a source once no live joined signal waits for it                                |
| `src/shim.ts`                  | `watch`            | `new AbortController`   | 1     | b      | the private cleanup signal, which no holder of the joined signal can reach                                |
| `src/shim.ts`                  | `timeoutSignal`    | `new AbortController`   | 1     | b      | the controller behind the signal of the missing `AbortSignal.timeout`                                     |
| `src/shim.ts`                  | `timeoutSignal`    | `setTimeout`            | 1     | c      | the host timer that aborts that signal; no kernel clock exists for a platform member                      |
| `src/shim.ts`                  | `install`          | `new AbortController`   | 1     | b      | reads the signal class of the host from one of its own controllers                                        |

## Entry points

| Import path                      | Contents                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------ |
| `@better-effect/kernel`          | the API only: ops, results, errors, scopes, airlocks and the fake clock        |
| `@better-effect/kernel/internal` | the plumbing that core builds on, from the `src/internal` files; not for users |
| `@better-effect/kernel/shim`     | installs the missing abort members on import, for core's shim; not for users   |

## RED placeholders

A stub that RED leaves in source uses `notImplemented` from the root entry, in one of two forms. A function with a declared result type returns the call: `return notImplemented();`. A stub that has parameters is a constant typed with its final signature, also a generic one, and assigned the helper: `export const load: (id: string) => Promise<string> = notImplemented;`.
