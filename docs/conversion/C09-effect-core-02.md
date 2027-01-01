# Conversion bundle C09-effect-core-02 (C09-effect-core-02 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/ErrorReporter.md -->

# packages/effect/ErrorReporter → better-effect

Upstream purpose: A pluggable sink that receives failure causes the runtime considers unhandled and forwards them to an error tracker, plus property keys an error object can set to tune how it is reported (skip it, severity, extra attributes).

Module disposition: not-needed → no reporter registry; defects reach the platform's own handlers, failures are recorded on spans by `@better-effect/opentelemetry`

Package fate: see package summary

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; a reporter is `(error: unknown) => void` | No runtime type-id brands |
| `TypeId` | const | `not-needed` | Nothing to write; a reporter is `(error: unknown) => void` | Same |
| `ErrorReporter` | interface | `not-needed` | `type Report = (error: unknown, info?: Record<string, unknown>) => void`, or the error tracker's own SDK | No registry of reporters (DL-27) |
| `make` | const | `not-needed` | `const report: Report = (error) => tracker.capture(error)` | Nothing to construct |
| `CurrentErrorReporters` | const | `not-needed` | `deps.report` (declare `report: Report` in the op's deps) | No ambient service references (CC-03) |
| `layer` | const | `not-needed` | `wire({ report: () => (error) => tracker.capture(error) })` | No layers (CC-08) |
| `report` | const | `package` | `traced('charge', charge)` from `@better-effect/opentelemetry` records the failure tag or defect on the span; by hand: `if (r.kind !== 'ok') deps.report(r.error)` | Manual reporting is a call to your tracker with `result.error` |
| `Reportable` | interface | `open` | Today: `class CardDeclined extends NamedError('CardDeclined')<{ code: string }> {}` and pass extra fields to your tracker by hand. Q-C09-02 | Should `NamedError` errors carry telemetry metadata read by `@better-effect/opentelemetry`? |
| `ignore` | type | `open` | Today: `if (r.error.name !== 'NotFound') deps.report(r.error)`. Q-C09-02 | Part of the same question ("do not record this error") |
| `ignore` | const | `open` | Today: `if (r.error.name !== 'NotFound') deps.report(r.error)`. Q-C09-02 | Same |
| `isIgnored` | const | `open` | Today: `const skip = new Set(['NotFound']); skip.has(r.error.name)`. Q-C09-02 | Same; would be internal to `@better-effect/opentelemetry` |
| `severity` | type | `open` | Today: `deps.report(r.error, { level: 'warning' })`. Q-C09-02 | Part of the same question (severity override) |
| `severity` | const | `open` | Today: `deps.report(r.error, { level: 'warning' })`. Q-C09-02 | Same |
| `getSeverity` | const | `open` | Today: `const level = r.error.name === 'RateLimited' ? 'warning' : 'error'`. Q-C09-02 | Same; would be internal to `@better-effect/opentelemetry` |
| `attributes` | type | `open` | Today: `deps.report(r.error, { orderId })`; on a span `span.setAttributes({ orderId })`. Q-C09-02 | Part of the same question (extra span attributes) |
| `attributes` | const | `open` | Today: `deps.report(r.error, { orderId })`. Q-C09-02 | Same |
| `getAttributes` | const | `open` | Today: `const { name, ...fields } = r.error` gives the fields of a `NamedError` error. Q-C09-02 | Same; would be internal to `@better-effect/opentelemetry` |

## You already have this

A registry of reporters for errors nobody caught. Easier: do not lose the errors in the first place.

**The concept is gone; write this instead** (`not-needed`, 5)

- `ErrorReporter.TypeId` → Nothing to write; a reporter is `(error: unknown) => void`
- `ErrorReporter.ErrorReporter` → `type Report = (error: unknown, info?: Record<string, unknown>) => void`, or the error tracker's own SDK
- `ErrorReporter.make` → `const report: Report = (error) => tracker.capture(error)`
- `ErrorReporter.CurrentErrorReporters` → `deps.report` (declare `report: Report` in the op's deps)
- `ErrorReporter.layer` → `wire({ report: () => (error) => tracker.capture(error) })`

## Use these instead

A reporter abstraction, so that your error tracker can be wrapped before it is called. The trackers have SDKs.

- Nothing to install: `process.on("unhandledRejection", …)` / `addEventListener("unhandledrejection", …)` for defects that escape; `Error.cause` for chaining
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): record exceptions and status on spans. Fits because: the API `@better-effect/opentelemetry` already speaks; no wrapper in between (CC-07).
- [@sentry/node](https://www.npmjs.com/package/@sentry/node): error tracking SDK. Fits because: sees native throws and plain `NamedError` classes as they are, which is the point of DL-27.

## Notes and gaps

- Why the registry disappears: with no fiber runtime (DL-01) there are no failures that end unobserved inside a runtime. A scope returns its children's failure to the parent, `run` hands the caller a `Result`, and a defect is a `defect` result that keeps the original error object, so Sentry-style trackers, Lambda logs and `unhandledrejection` already see (DL-27).
- Open question Q-C09-02 (5 rows + `Reportable`): should a `NamedError` error be able to declare telemetry metadata (severity, extra attributes, "do not record") that `@better-effect/opentelemetry` reads when `traced` records a failure on a span? Today G3 CC-07 only says the error tag is recorded. If yes, the smallest form is optional well-known fields on the error class, read by `@better-effect/opentelemetry` only.
- Sketch of the decided part (example only): `const r = await run(traced('charge', charge), deps); if (r.kind !== 'ok') tracker.capture(r.error);`

---
<!-- file: api/packages/effect/ExecutionPlan.md -->

# packages/effect/ExecutionPlan → better-effect

Upstream purpose: Describes an ordered list of fallback steps for running one effect: each step supplies a different set of services (for example another provider), with its own attempt count, retry schedule and continue-condition. The runtime walks the steps until one succeeds and exposes attempt metadata and lifecycle events.

Module disposition: new-in-be → `@better-effect/schedule` `fallback(makeOp, steps)` (proposal N-C09-01)

Package fate: see package summary

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; the steps are `FallbackStep[]` | No runtime type-id brands |
| `TypeId` | const | `not-needed` | Nothing to write; the steps are `FallbackStep[]` | Same |
| `isExecutionPlan` | const | `not-needed` | `Array.isArray(steps)` | Steps are a plain array; nothing to guard |
| `ExecutionPlan` | interface | `new-in-be` | `@better-effect/schedule` `FallbackStep<R>[]` (plain array type) | N-C09-01; no plan object, just data |
| `ConfigBase` | type | `not-needed` | Declare it: `op<{ errors: ModelDown; deps: { model: Model } }>()` | Type-level carrier for inferred provides/errors; specs are declared (DL-02) |
| `make` | const | `new-in-be` | `@better-effect/schedule` `fallback(op, steps)` | N-C09-01 |
| `make` | namespace | `not-needed` | Declare it: `op<{ errors: ModelDown; deps: { model: Model } }>()` | Inference helper types; declared specs replace them (DL-02, CC-09) |
| `merge` | const | `platform` | Array spread `[...stepsA, ...stepsB]` | Steps are plain arrays |
| `Metadata` | interface | `new-in-be` | `@better-effect/schedule` `AttemptPosition { attempt, step, stepAttempt }` on `event.position` of the `onAttempt` event | N-C09-01 |
| `CurrentMetadata` | const | `not-needed` | `fallback(op, steps, { onAttempt: (event) => log(event.position.attempt, event.position.step, event.position.stepAttempt, event.kind === 'start' ? undefined : event.duration) })` | No ambient references; the event is the argument of the callback, and there is a span attribute |
| `AttemptStart` | interface | `new-in-be` | `onAttempt({ kind: 'start', position })` option of `fallback` and `retry` | N-C09-01; also OTel span per attempt (RT-03) |
| `AttemptSuccess` | interface | `new-in-be` | `onAttempt({ kind: 'ok', position, value, duration, delay })` | N-C09-01 |
| `AttemptFailure` | interface | `new-in-be` | `onAttempt({ kind: 'failure', position, error, duration, delay })` | N-C09-01 |
| `Event` | type | `new-in-be` | `@better-effect/schedule` `AttemptEvent<A, E>` union: `start`, `ok`, `failure`, `defect` (with `position`, `defect`, `duration`) and `aborted` (with `position`, `reason`, `duration`) | N-C09-01 |

## You already have this

The plan object is an array. It was always going to be an array.

**The concept is gone; write this instead** (`not-needed`, 5)

- `ExecutionPlan.TypeId` → Nothing to write; the steps are `FallbackStep[]`
- `ExecutionPlan.isExecutionPlan` → `Array.isArray(steps)`
- `ExecutionPlan.ConfigBase` → Declare it: `op<{ errors: ModelDown; deps: { model: Model } }>()`
- `ExecutionPlan.make` → Declare it: `op<{ errors: ModelDown; deps: { model: Model } }>()`
- `ExecutionPlan.CurrentMetadata` → `fallback(op, steps, { onAttempt: (event) => log(event.position.attempt, event.position.step, event.position.stepAttempt, event.kind === 'start' ? undefined : event.duration) })`

**The platform already does it** (`platform`, 1)

- `ExecutionPlan.merge` → Array spread `[...stepsA, ...stepsB]`

## Notes and gaps

- Gap: G2 `@better-effect/schedule` has `retry`/`repeat` on one op with one set of deps. Upstream's plan also swaps the dependencies between steps (primary provider, then a cheaper or secondary one). `retry` + core `orElse` can express two steps by hand, but not a declared list with per-step policy and attempt telemetry.
- Proposal N-C09-01: `fallback(op, [{ deps: partialDeps, times, policy, retryIf, retryOnError }, …])` in `@better-effect/schedule`. Each step is `provide(op, step.deps)` under `retry` with the step's options; the next step starts when the previous one is exhausted. Returns `Op<A, E, R minus swapped deps>`. Bounded by construction (CC-06).
- Sketch (example only): `const answer = fallback(ask(prompt), [{ deps: { model: primary }, times: 2 }, { deps: { model: backup }, times: 1, policy: exponential({ base: 200 }) }]);`
- Attempt metadata is passed to the optional `onAttempt` callback in its event argument, not to the op, and set as span attributes by `@better-effect/opentelemetry` (RT-03); there is no ambient reference to read it from.

---
<!-- file: api/packages/effect/Exit.md -->

# packages/effect/Exit → better-effect

Upstream purpose: The value describing how an effect ended: success with a value, or failure with a cause that may hold typed errors, defects and interruptions. Includes constructors, guards, extractors and mappers over that value.

Module disposition: not-needed → `Result<A, E>` from `run`, and the four-way outcome of `settle` in `@better-effect/core`

Package fate: see package summary

## Exports (31)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Exit` | type | `core` | `Result<A, E>`; `Settled<A, E>` returned by `settle` | Two plain unions replace the single Exit type |
| `Exit` | namespace | `not-needed` | `type ValueOf<R> = R extends Result<infer A, unknown> ? A : never` if you really need it | Helper types for a type that no longer exists |
| `Success` | interface | `core` | `{ ok: true, value }` branch of `Result` | Plain object |
| `Failure` | interface | `core` | `{ ok: false, error }` branch of `Result`; `failure`/`defect`/`aborted` kinds of `settle` | No Cause inside (DL-27) |
| `isExit` | const | `not-needed` | `typeof r === 'object' && r !== null && 'ok' in r` | No brand to test; rarely needed with declared types |
| `succeed` | const | `core` | `ok(value)` | Result constructor (G2 5.2 result block) |
| `failCause` | const | `not-needed` | `err(error)` for a failure, `throw defect` for a defect | No Cause (CC-01, DL-27). Pick one; there is no tree to build |
| `fail` | const | `core` | `err(error)`; inside an op body `fail(error)` | Result constructor |
| `die` | const | `platform` | `throw new Error(…)` | Defects are native throws (DL-27) |
| `interrupt` | const | `platform` | `AbortController.abort(reason)` | Cancellation is a signal, not a value (CC-02) |
| `void` | re-export | `core` | `ok(undefined)` | No dedicated constant |
| `isSuccess` | const | `core` | `result.kind === 'ok'` | Discriminant check; narrowing helpers listed in G2 5.2 |
| `isFailure` | const | `core` | `result.kind !== 'ok'` | Same |
| `hasFails` | const | `core` | `settle` outcome `kind === 'failure'` | One kind per outcome, no tree to search |
| `hasDies` | const | `core` | `settle` outcome `kind === 'defect'` | Same |
| `hasInterrupts` | const | `core` | `settle` outcome `kind === 'aborted'` | Same |
| `filterSuccess` | const | `not-needed` | `if (r.kind === 'ok')` narrowing | Filter-style extractors disappear with the Filter module |
| `filterValue` | const | `not-needed` | `r.kind === 'ok' ? r.value : …` | Same |
| `filterFailure` | const | `not-needed` | `if (r.kind !== 'ok')` narrowing | Same |
| `filterCause` | const | `not-needed` | `const o = await use(settle(op)); if (o.kind !== 'ok') handle(o)` | No Cause; the outcome kind says what happened |
| `findError` | const | `not-needed` | `r.error` after `r.kind !== 'ok'` | Exactly one error, nothing to search |
| `findDefect` | const | `core` | `settle` outcome `defect` field when `kind === 'defect'` | B-04 |
| `match` | const | `platform` | `if (r.kind === 'ok') … else …` or `switch (outcome.kind)` | Plain control flow; exhaustive via `satisfies never` |
| `map` | const | `not-needed` | `r.kind === 'ok' ? ok(f(r.value)) : r`; on ops use core `map` | No combinators over the outcome value |
| `mapError` | const | `not-needed` | `r.kind === 'ok' ? r : err(f(r.error))`; on ops use core `mapError(op, f)` | Same |
| `mapBoth` | const | `not-needed` | `r.kind === 'ok' ? ok(f(r.value)) : err(g(r.error))` | Same |
| `asVoid` | const | `not-needed` | `r.kind === 'ok' ? ok(undefined) : r` | Same |
| `asVoidAll` | const | `not-needed` | `results.find((r) => r.kind !== 'ok') ?? ok(undefined)` | One-liner over an array |
| `getSuccess` | const | `platform` | `r.kind === 'ok' ? r.value : undefined` | No Option type in the design |
| `getCause` | const | `not-needed` | `r.kind === 'ok' ? undefined : r.error` | No Cause; the error is the whole story |
| `findErrorOption` | const | `platform` | `r.kind === 'ok' ? undefined : r.error` | No Option type in the design |

## You already have this

One type to describe three kinds of ending, then thirty functions to take it apart again. `if (r.kind === 'ok')` covers most of them.

**The concept is gone; write this instead** (`not-needed`, 14)

- `Exit.Exit` → `type ValueOf<R> = R extends Result<infer A, unknown> ? A : never` if you really need it
- `Exit.isExit` → `typeof r === 'object' && r !== null && 'ok' in r`
- `Exit.failCause` → `err(error)` for a failure, `throw defect` for a defect
- `Exit.filterSuccess` → `if (r.kind === 'ok')` narrowing
- `Exit.filterValue` → `r.kind === 'ok' ? r.value : …`
- `Exit.filterFailure` → `if (r.kind !== 'ok')` narrowing
- `Exit.filterCause` → `const o = await use(settle(op)); if (o.kind !== 'ok') handle(o)`
- `Exit.findError` → `r.error` after `r.kind !== 'ok'`
- `Exit.map` → `r.kind === 'ok' ? ok(f(r.value)) : r`; on ops use core `map`
- `Exit.mapError` → `r.kind === 'ok' ? r : err(f(r.error))`; on ops use core `mapError(op, f)`
- `Exit.mapBoth` → `r.kind === 'ok' ? ok(f(r.value)) : err(g(r.error))`
- `Exit.asVoid` → `r.kind === 'ok' ? ok(undefined) : r`
- `Exit.asVoidAll` → `results.find((r) => r.kind !== 'ok') ?? ok(undefined)`
- `Exit.getCause` → `r.kind === 'ok' ? undefined : r.error`

**The platform already does it** (`platform`, 5)

- `Exit.die` → `throw new Error(…)`
- `Exit.interrupt` → `AbortController.abort(reason)`
- `Exit.match` → `if (r.kind === 'ok') … else …` or `switch (outcome.kind)`
- `Exit.getSuccess` → `r.kind === 'ok' ? r.value : undefined`
- `Exit.findErrorOption` → `r.kind === 'ok' ? undefined : r.error`

## Use these instead

A dedicated outcome type with a cause tree inside. A two-branch union turned out to be enough.

- Nothing to install: a discriminated union (`{ ok: true, value } | { ok: false, error }`), `AggregateError`, `Promise.allSettled`
- [neverthrow](https://www.npmjs.com/package/neverthrow): standalone `Result` type with helpers. Fits because: optional, only for code that wants a `Result` without `@better-effect/core`; plain data, no runtime.

## Notes and gaps

- `Exit` is banned vocabulary (CC-08). Two plain unions replace it: `Result<A, E>` (`{ ok: true, value } | { ok: false, error }`) for the normal path, and the `settle(op)` outcome (`ok`, `failure`, `defect`, `aborted`) when compensation logic must tell the cases apart (B-04, CC-01).
- There is no cause tree (DL-27), so "first error", "has dies", "has interrupts" become a single `kind` check on the `settle` outcome. Several concurrent failures surface as `AggregateError`.
- Mappers over the outcome value are not provided: both unions are plain data, so `if (r.kind === 'ok')` and ordinary expressions do the work. Mapping an op's value or error is `map` / `mapError` on the op.
- Sketch (example only): `const o = await use(settle(writeSecret(id))); if (o.kind !== 'ok' && o.kind !== 'aborted') await deleteEndpoint(id);`

---
<!-- file: api/packages/effect/Fiber.md -->

# packages/effect/Fiber → better-effect

Upstream purpose: Handle to a running lightweight thread of the Effect runtime, with operations to wait for it, join its result, interrupt it and attach it to a scope.

Module disposition: not-needed → `scope` / `spawn` in `@better-effect/core` (no fibers: DL-01)

Package fate: see package summary

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Fiber` | interface | `core` | The handle returned by `group.spawn(op)` (awaitable for the child's `Result`) | Exact shape is Q-C09-01 |
| `Fiber` | namespace | `not-needed` | `Awaited<ReturnType<typeof group.spawn>>` if a helper type is ever needed | Helper types for fibers (DL-01) |
| `await` | re-export | `core` | `await use(settle(…))` on the spawned child, or `await handle` | Waiting never throws for typed failures |
| `awaitAll` | const | `core` | `all(ops, { concurrency })` or leaving a `scope` that states `{ onExit: 'join' }` (waits for all children) | Also `Promise.all` over handles |
| `join` | const | `core` | `await use(handle)` / `await handle` inside the scope | Failure propagates to the scope |
| `joinAll` | const | `core` | `all(ops)` | Values in input order |
| `interrupt` | const | `open` | Today: `const c = new AbortController(); group.spawn(provideSignal(op, c.signal)); c.abort(reason)` (pattern not yet in G2). Q-C09-01 | Does a spawn handle have `abort(reason)`, or is a caller-owned `AbortController` passed to `spawn` the pattern? |
| `interruptAs` | const | `not-needed` | `controller.abort(new Error('cancelled by deploy 42'))` | No fiber ids |
| `interruptAll` | const | `open` | Today: abort the signal passed to `run(op, deps, { signal })`, or fail the scope. Q-C09-01 | Does the scope expose `group.abort(reason)`? Otherwise abort the parent signal |
| `interruptAllAs` | const | `not-needed` | `controller.abort(new Error('cancelled by deploy 42'))` | No fiber ids |
| `isFiber` | const | `not-needed` | No check needed: `const child = group.spawn(op)` is typed at the call | No brand |
| `getCurrent` | const | `not-needed` | `ctx.signal` for cancellation identity; `trace.getActiveSpan()` for telemetry identity | No current-fiber concept; OTel span context identifies the run |
| `runIn` | const | `core` | `group.spawn(op)` ties the child to scope `s` at creation | A child cannot be created outside a scope and attached later (structured concurrency) |

## You already have this

A lightweight thread that needs a heavyweight vocabulary. Children of a scope do the same job.

**The concept is gone; write this instead** (`not-needed`, 5)

- `Fiber.Fiber` → `Awaited<ReturnType<typeof group.spawn>>` if a helper type is ever needed
- `Fiber.interruptAs` → `controller.abort(new Error('cancelled by deploy 42'))`
- `Fiber.interruptAllAs` → `controller.abort(new Error('cancelled by deploy 42'))`
- `Fiber.isFiber` → No check needed: `const child = group.spawn(op)` is typed at the call
- `Fiber.getCurrent` → `ctx.signal` for cancellation identity; `trace.getActiveSpan()` for telemetry identity

## Use these instead

Green threads, reimplemented on a single-threaded event loop.

- Nothing to install: `AbortController`, `AbortSignal.any`, `AbortSignal.timeout`, `Promise.all` / `Promise.race`
- [p-limit](https://www.npmjs.com/package/p-limit): cap concurrency of plain promise functions. Fits because: optional, for code outside ops; inside ops `all(ops, { concurrency })` does it.

## Notes and gaps

- There is no fiber (DL-01, CC-08). Concurrent work is a child spawned inside `scope(async (group) => …, { onExit: 'abort' })`. The child gets a signal linked to the scope with `AbortSignal.any`, and the scope joins or aborts every child before it returns (RT-02).
- Open question Q-C09-01 (shared with FiberHandle, FiberMap, FiberSet): what does `group.spawn(op)` return? The docs only say the scope aborts (default) or joins (`onExit: 'join'`) all children (DL-28). Upstream's per-fiber interrupt needs either a handle with `abort(reason)` or a documented pattern (`group.spawn(op, { signal })` with a caller-owned `AbortController`). Also: does the scope object expose `group.abort(reason)`?
- Interrupting "as" another fiber id has no meaning: an abort carries a `reason` value instead.

---
<!-- file: api/packages/effect/FiberHandle.md -->

# packages/effect/FiberHandle → better-effect

Upstream purpose: A scoped slot holding at most one running fiber: starting a new one interrupts the previous one (or is skipped if one is running), and closing the scope interrupts whatever is in the slot.

Module disposition: new-in-be → `@better-effect/sync` `taskSlot(group)` (proposal N-C09-02)

Package fate: see package summary

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FiberHandle` | interface | `new-in-be` | `@better-effect/sync` `TaskSlot` | N-C09-02 |
| `isFiberHandle` | const | `not-needed` | No check needed: `const slot = taskSlot(group)` is typed at the call | No brand |
| `make` | const | `new-in-be` | `taskSlot(group)` | N-C09-02; lifetime = scope `s` |
| `makeRuntime` | const | `not-needed` | `(op) => slot.run(op)` closure | No runtime to capture (DL-01) |
| `makeRuntimePromise` | const | `not-needed` | `(op) => slot.run(op)` and `await` the returned handle | Same |
| `setUnsafe` | const | `not-needed` | `slot.run(op)` | Children are born in the slot; nothing detached to adopt |
| `set` | const | `not-needed` | `slot.run(op)` | Same |
| `getUnsafe` | function | `new-in-be` | `slot.current` (handle or `undefined`) | N-C09-02; one accessor, no sync/async pair |
| `get` | function | `new-in-be` | `slot.current` | N-C09-02 |
| `clear` | const | `new-in-be` | `slot.abort(reason)` | N-C09-02 |
| `run` | const | `new-in-be` | `slot.run(op, { ifBusy })` | N-C09-02; `ifBusy: 'skip'` covers upstream's only-if-missing option |
| `runtime` | const | `not-needed` | `(op) => slot.run(op)` closure | No runtime to capture |
| `runtimePromise` | const | `not-needed` | `(op) => slot.run(op)` and `await` the returned handle | Same |
| `join` | const | `core` | Leaving the owning `scope` returns the child's failure | RT-02 |
| `awaitEmpty` | const | `new-in-be` | `await slot.whenEmpty(signal)` | N-C09-02 |

## You already have this

A box for exactly one fiber. The useful part is "starting a new one cancels the old one", so that part is proposed.

**The concept is gone; write this instead** (`not-needed`, 7)

- `FiberHandle.isFiberHandle` → No check needed: `const slot = taskSlot(group)` is typed at the call
- `FiberHandle.makeRuntime` → `(op) => slot.run(op)` closure
- `FiberHandle.makeRuntimePromise` → `(op) => slot.run(op)` and `await` the returned handle
- `FiberHandle.setUnsafe` → `slot.run(op)`
- `FiberHandle.set` → `slot.run(op)`
- `FiberHandle.runtime` → `(op) => slot.run(op)` closure
- `FiberHandle.runtimePromise` → `(op) => slot.run(op)` and `await` the returned handle

## Notes and gaps

- Gap: "only the latest run matters" (search-as-you-type, config reload, leader loop restart) has no home in G2. `scope` runs many children; nothing replaces a running child.
- Proposal N-C09-02: `taskSlot(group)` in `@better-effect/sync`, built on a scope: `slot.run(op, { ifBusy: 'replace' | 'skip' })` aborts or keeps the current child, `slot.abort()`, `slot.current`, `slot.whenEmpty(signal)`. It is the single-key case of `taskMap` (see FiberMap).
- Sketch (example only): `await scope(async (group) => { const latest = taskSlot(group); input.on('change', (q) => latest.run(search(q))); await untilClosed; }, { onExit: 'abort' });`
- Needs the answer to Q-C09-01 (per-child abort) for its implementation, not for its API.

---
<!-- file: api/packages/effect/FiberMap.md -->

# packages/effect/FiberMap → better-effect

Upstream purpose: A scoped map from keys to running fibers: starting a fiber under a key that is already taken interrupts the old one (or is skipped), entries remove themselves on completion, and closing the scope interrupts all of them.

Module disposition: new-in-be → `@better-effect/sync` `taskMap(group)` (proposal N-C09-02)

Package fate: see package summary

## Exports (19)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FiberMap` | interface | `new-in-be` | `@better-effect/sync` `TaskMap<K>` | N-C09-02 |
| `isFiberMap` | const | `not-needed` | No check needed: `const tasks = taskMap<string>(s)` is typed at the call | No brand |
| `make` | const | `new-in-be` | `taskMap(group)` | N-C09-02; lifetime = scope `s` |
| `makeRuntime` | const | `not-needed` | `(key, op) => tasks.run(key, op)` closure | No runtime to capture (DL-01) |
| `makeRuntimePromise` | const | `not-needed` | `(key, op) => tasks.run(key, op)` and `await` the returned handle | Same |
| `setUnsafe` | const | `not-needed` | `tasks.run(key, op)` | Children are born in the map; nothing detached to adopt |
| `set` | const | `not-needed` | `tasks.run(key, op)` | Same |
| `getUnsafe` | const | `new-in-be` | `tasks.get(key)` | N-C09-02; one accessor |
| `get` | const | `new-in-be` | `tasks.get(key)` | N-C09-02 |
| `hasUnsafe` | const | `new-in-be` | `tasks.has(key)` | N-C09-02; one accessor |
| `has` | const | `new-in-be` | `tasks.has(key)` | N-C09-02 |
| `remove` | const | `new-in-be` | `tasks.delete(key, reason)` | N-C09-02 |
| `clear` | const | `new-in-be` | `tasks.abort(reason)` | N-C09-02 |
| `run` | const | `new-in-be` | `tasks.run(key, op, { ifBusy: 'replace' \| 'skip' })` | N-C09-02 |
| `runtime` | const | `not-needed` | `(key, op) => tasks.run(key, op)` closure | No runtime to capture |
| `runtimePromise` | const | `not-needed` | `(key, op) => tasks.run(key, op)` and `await` the returned handle | Same |
| `size` | const | `new-in-be` | `tasks.size` | N-C09-02 |
| `join` | const | `core` | Leaving the owning `scope` returns the first child failure | RT-02 |
| `awaitEmpty` | const | `new-in-be` | `await tasks.whenEmpty(signal)` | N-C09-02 |

## You already have this

A `Map` of fibers with a fork attached. Proposed as `taskMap`, minus the six ways to say "run".

**The concept is gone; write this instead** (`not-needed`, 7)

- `FiberMap.isFiberMap` → No check needed: `const tasks = taskMap<string>(s)` is typed at the call
- `FiberMap.makeRuntime` → `(key, op) => tasks.run(key, op)` closure
- `FiberMap.makeRuntimePromise` → `(key, op) => tasks.run(key, op)` and `await` the returned handle
- `FiberMap.setUnsafe` → `tasks.run(key, op)`
- `FiberMap.set` → `tasks.run(key, op)`
- `FiberMap.runtime` → `(key, op) => tasks.run(key, op)` closure
- `FiberMap.runtimePromise` → `(key, op) => tasks.run(key, op)` and `await` the returned handle

## Notes and gaps

- Gap: per-key background work (one poller per tenant, one upload per file id, restart on reconfigure) has no home in G2.
- Proposal N-C09-02: `taskMap<K>(s)` in `@better-effect/sync`, built on a scope: `run(key, op, { ifBusy })`, `delete(key, reason?)` that aborts one child and returns a boolean at once, `abort(reason)` for all children, `has(key)`, `get(key)`, `size`, `whenEmpty(signal)`. Uses a platform `Map`, so keys follow `Map` identity; callers with structured keys pass a string.
- Sketch (example only): `const pollers = taskMap<string>(s); pollers.run(tenantId, pollTenant(tenantId)); pollers.delete(tenantId);`
- No sync/async method pairs: every accessor is a plain synchronous method because there is no effect wrapper to avoid.

---
<!-- file: api/packages/effect/FiberSet.md -->

# packages/effect/FiberSet → better-effect

Upstream purpose: A scoped bag of running fibers: fork effects into it, and when the owning scope closes all of them are interrupted. Also offers run functions for calling from callback-style code and ways to wait until the bag fails or empties.

Module disposition: core → `scope(async (group) => { group.spawn(op) }, { onExit: 'join' })` in `@better-effect/core`

Package fate: see package summary

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FiberSet` | interface | `core` | The scope object `s` passed to `scope(async (group) => …, { onExit: 'abort' })` | No separate type |
| `isFiberSet` | const | `not-needed` | Nothing to write; `s` is typed by `scope` | No brand |
| `make` | const | `core` | `scope(async (group) => …, { onExit: 'abort' })` | Lifetime is the callback, with LIFO disposal (CC-05) |
| `makeRuntime` | const | `not-needed` | `(op) => group.spawn(op)` closure | No runtime to capture (DL-01) |
| `makeRuntimePromise` | const | `not-needed` | `(op) => run(op, deps, { signal })` closure | Same |
| `addUnsafe` | const | `not-needed` | `group.spawn(op)` | Children are created by `spawn`; there is nothing detached to adopt |
| `add` | const | `not-needed` | `group.spawn(op)` | Same |
| `clear` | const | `open` | Today: `await scope(async (batch) => { for (const j of jobs) batch.spawn(j); }, { onExit: 'join' })` per batch, and abort its signal. Q-C09-01 | Does the scope expose `group.abort(reason)` without ending the scope? Workaround: one nested `scope` per batch |
| `run` | const | `core` | `group.spawn(op)` | Child signal = any(parent, scope) |
| `runtime` | const | `not-needed` | `(op) => group.spawn(op)` closure | No runtime to capture |
| `runtimePromise` | const | `not-needed` | `(op) => run(op, deps, { signal })` closure | Same |
| `size` | const | `core` | `s.size`: the running-children count of the scope handle (S-core-47) | The scope handle exposes `s.size` (CONVENTIONS: scope handle `scope(async s => …, { onExit: 'abort' })`, `group.spawn`, `s.size`; core.md S-core-47), so no counter recipe is needed |
| `join` | const | `core` | Returning from a `scope(fn, { onExit: 'join' })` callback: the scope waits for its children and returns the first failure | RT-02 |
| `awaitEmpty` | const | `core` | Leaving the `scope` waits for every child | RT-02 |

## You already have this

A set of fibers tied to a scope. Also known as a scope.

**The concept is gone; write this instead** (`not-needed`, 7)

- `FiberSet.isFiberSet` → Nothing to write; `s` is typed by `scope`
- `FiberSet.makeRuntime` → `(op) => group.spawn(op)` closure
- `FiberSet.makeRuntimePromise` → `(op) => run(op, deps, { signal })` closure
- `FiberSet.addUnsafe` → `group.spawn(op)`
- `FiberSet.add` → `group.spawn(op)`
- `FiberSet.runtime` → `(op) => group.spawn(op)` closure
- `FiberSet.runtimePromise` → `(op) => run(op, deps, { signal })` closure

**Provided by `@better-effect/core`** (`core`, 1)

- `FiberSet.size` → `s.size`: the running-children count of the scope handle (S-core-47)

## Notes and gaps

- A FiberSet is what a `scope` already is: a set of children that are joined or aborted together (RT-02, CC-02).
- Callback entry points (`runtime`, `runtimePromise`, `makeRuntime*`) exist upstream because an effect needs a runtime to start. An `Op` is a function, so a callback simply calls `group.spawn(op)` or `run(op, deps, { signal })`.
- Aborting all children while keeping the container open depends on Q-C09-01 (does the scope expose `abort`?); a nested `scope` per batch works today.

---
<!-- file: api/packages/effect/FileSystem.md -->

# packages/effect/FileSystem → better-effect

Upstream purpose: The platform-neutral file-system service: a large interface of file and directory operations returning effects with a platform error, an open-file handle type, watch events and a test stub. Runtime packages supply the real implementation.

Module disposition: platform → `node:fs/promises` (Node, Bun, Deno) lifted with `airlock`; a narrow port type in your deps where tests need a fake

Package fate: see package summary

## Exports (16)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FileSystem` | interface | `platform` | `node:fs/promises` module, or a narrow port interface you declare in deps | No library-owned interface (CC-03) |
| `OpenFlag` | type | `platform` | Node `flags` strings (`'r'`, `'w'`, `'a+'`, …) of `fs.promises.open` | Same vocabulary |
| `FileSystem` | const | `open` | Today: `import { readFile } from 'node:fs/promises'` + `airlock({ classify: toFsError })((signal) => readFile(p, { signal }))`. Q-C09-03 | Ship the process-main recipe (`airlocks/main.ts`) with pre-lifted fs ops and a tagged `FsError`, or leave fs to `airlock` + `node:fs/promises`? No service tag either way (C-07) |
| `DirectoryEntry` | interface | `platform` | `fs.Dirent` from `readdir(path, { withFileTypes: true })` | Same information |
| `make` | const | `not-needed` | `const files: Files = { read: (p, signal) => readFile(p, { signal }) }` | No constructor that fills in defaults |
| `makeNoop` | const | `package` | `const files: Files = { read: async () => new Uint8Array() }` passed through `fakeDeps({ files })` from `@better-effect/test` | Fakes are plain objects (G1 parity table, Testing row) |
| `layerNoop` | const | `package` | `@better-effect/test` `fakeDeps({ files: fake })` passed to `run` | No layers |
| `FileTypeId` | const | `not-needed` | Nothing to write; `FileHandle` is a class from `node:fs/promises` | No runtime type-id brands |
| `isFile` | const | `platform` | `typeof (x as FileHandle)?.fd === 'number'` | Rarely needed once types are declared |
| `File` | interface | `platform` | `FileHandle` from `fs.promises.open` (`read`, `write`, `stat`, `truncate`, `sync`, `Symbol.asyncDispose`) | `await using fh = await open(path)` |
| `File` | namespace | `platform` | `fs.Stats` / `fs.BigIntStats`, `number` file descriptors | Upstream's file info and descriptor types |
| `SeekMode` | type | `not-needed` | `position` argument of `FileHandle.read` / `write` | Node handles take absolute positions; no seek call |
| `WatchOptions` | interface | `platform` | Options of `fs.promises.watch(path, { recursive, signal })` | `signal` stops the watcher (CC-02) |
| `WatchEvent` | type | `platform` | `{ eventType: 'rename' \| 'change', filename }` items of the `fs.promises.watch` async iterator | Consume with `for await` or `@better-effect/stream` |
| `WatchEvent` | namespace | `platform` | `for await (const ev of watch(dir, { signal })) if (ev.eventType === 'rename') …` | Create, update and remove collapse into Node's two event types; `stat` to tell them apart |
| `WatchBackend` | class | `out-of-scope` | `for await (const ev of watch(dir, { recursive: true, signal })) …`, or a file-watching library behind your own port | better-effect has no pluggable watcher; `fs.promises.watch` is the default |

## You already have this

A file-system interface over the file-system interface. Node's has been stable for a while.

**The platform already does it** (`platform`, 9)

- `FileSystem.FileSystem` → `node:fs/promises` module, or a narrow port interface you declare in deps
- `FileSystem.OpenFlag` → Node `flags` strings (`'r'`, `'w'`, `'a+'`, …) of `fs.promises.open`
- `FileSystem.DirectoryEntry` → `fs.Dirent` from `readdir(path, { withFileTypes: true })`
- `FileSystem.isFile` → `typeof (x as FileHandle)?.fd === 'number'`
- `FileSystem.File` → `FileHandle` from `fs.promises.open` (`read`, `write`, `stat`, `truncate`, `sync`, `Symbol.asyncDispose`)
- `FileSystem.File` → `fs.Stats` / `fs.BigIntStats`, `number` file descriptors
- `FileSystem.WatchOptions` → Options of `fs.promises.watch(path, { recursive, signal })`
- `FileSystem.WatchEvent` → `{ eventType: 'rename' | 'change', filename }` items of the `fs.promises.watch` async iterator
- `FileSystem.WatchEvent` → `for await (const ev of watch(dir, { signal })) if (ev.eventType === 'rename') …`

**The concept is gone; write this instead** (`not-needed`, 3)

- `FileSystem.make` → `const files: Files = { read: (p, signal) => readFile(p, { signal }) }`
- `FileSystem.FileTypeId` → Nothing to write; `FileHandle` is a class from `node:fs/promises`
- `FileSystem.SeekMode` → `position` argument of `FileHandle.read` / `write`

**Not ours to ship; use this instead** (`out-of-scope`, 1)

- `FileSystem.WatchBackend` → `for await (const ev of watch(dir, { recursive: true, signal })) …`, or a file-watching library behind your own port

## Use these instead

Optional, for when `fs.watch` is not enough.

- Nothing to install: `node:fs/promises` (`readFile`, `open`, `watch`, `glob`), `FileHandle[Symbol.asyncDispose]`
- [chokidar](https://www.npmjs.com/package/chokidar): cross-platform file watching. Fits because: smooths over `fs.watch` differences; events consumed with `for await` or `@better-effect/stream`.

## Notes and gaps

- better-effect ships no file-system abstraction (DL-03, PT-31 Native first). An op that touches files declares a small port in its deps (`{ files: { read(path, signal): Promise<Uint8Array> } }`) or calls `node:fs/promises` through `airlock({ classify: toFsError })((signal) => readFile(path, { signal }))`.
- Scoped helpers upstream (temp directory or file removed with the scope, open file closed with the scope) become `await using`: `FileHandle` already implements `Symbol.asyncDispose`, and `fs.promises.mkdtempDisposable` gives a disposable temp directory on current Node; otherwise `resource(acquire, release)` from `@better-effect/core`.
- Streaming reads and writes are Web Streams: `FileHandle.readableWebStream()`, `Readable.toWeb` / `Writable.toWeb`, consumed with `@better-effect/stream`.
- Edge runtimes have no file system; code there uses the platform's object store client behind the same kind of port.
- Open question Q-C09-03: should there be an the process-main recipe (`airlocks/main.ts`) that pre-lifts `node:fs/promises` (and later child processes, paths) into ops with one tagged `FsError { code, path, syscall }`, so every project does not write its own `mapError`? G2 5.1 lists framework and database recipes only. Batches C32–C35 (platform packages) will hit the same question.
- Sketch (example only): `const readText = (path: string) => airlock({ classify: (cause) => new FsError({ path, cause }) })((signal) => readFile(path, { encoding: 'utf8', signal }));`

---
<!-- file: api/packages/effect/Filter.md -->

# packages/effect/Filter → better-effect

Upstream purpose: A small abstraction for functions that either pass a (possibly transformed) value or reject the input, used upstream as the argument of filtering combinators and error-catching helpers. Includes ready-made filters by type or tag and ways to combine them.

Module disposition: not-needed → TypeScript type guards, `x.name` checks and `recover` in `@better-effect/core`

Package fate: see package summary

## Exports (31)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Filter` | interface | `platform` | A type guard `(x: A) => x is B`, or a function `(x: A) => B \| undefined` | No library type |
| `FilterEffect` | interface | `core` | A function returning an `Op` (`(x) => Op<B, E, R>`) | No separate effectful-filter type |
| `make` | const | `not-needed` | `const positive = (n: number) => (n > 0 ? n : undefined)` | Nothing to construct |
| `makeEffect` | const | `not-needed` | `const load = (id: string) => op<{ errors: NotFound }>('load')(async ({ fail }) => rows.get(id) ?? fail(new NotFound({ id })))` | Same |
| `map` | const | `not-needed` | `const y = positive(n); const z = y === undefined ? undefined : f(y)` | Ordinary expression |
| `mapFail` | const | `not-needed` | `const y = positive(n) ?? onReject(n)` | Same |
| `try` | re-export | `platform` | `try { … } catch { return undefined }` | Native control flow |
| `fromPredicate` | const | `not-needed` | `const isUser = (x: unknown): x is User => typeof x === 'object' && x !== null && 'id' in x` | A predicate already is the filter |
| `fromPredicateOption` | const | `not-needed` | `(x: A): B \\| undefined => …` | No Option type in the design |
| `toPredicate` | const | `not-needed` | `(x) => f(x) !== undefined` | One-liner |
| `string` | const | `platform` | `typeof x === 'string'` | Narrowing built into the language |
| `equalsStrict` | const | `platform` | `x === value` | Same |
| `has` | const | `platform` | `collection.has(key)` (Map, Set) | Same |
| `instanceOf` | const | `platform` | `x instanceof Ctor` | Same |
| `number` | const | `platform` | `typeof x === 'number'` | Same |
| `boolean` | const | `platform` | `typeof x === 'boolean'` | Same |
| `bigint` | const | `platform` | `typeof x === 'bigint'` | Same |
| `symbol` | const | `platform` | `typeof x === 'symbol'` | Same |
| `date` | const | `platform` | `x instanceof Date` | Same |
| `tagged` | const | `core` | `recover(op, { Tag: handler })`; elsewhere `x.name === 'Tag'` | `NamedError` gives every error a literal `name` |
| `reason` | const | `not-needed` | `recover(op, { AiError: (e) => (e.reason.name === 'RateLimit' ? retryLater() : giveUp(e)) })` | Nested "reason" errors are just a field on a `NamedError` class |
| `equals` | const | `not-needed` | `a.id === b.id`, or `isDeepStrictEqual(a, b)` from `node:util` | No structural-equality protocol in better-effect |
| `or` | const | `platform` | `a(x) \|\| b(x)` | Language operators |
| `zipWith` | const | `platform` | `a(x) && b(x)` then combine | Same |
| `zip` | const | `platform` | `a(x) && b(x)` | Same |
| `andLeft` | const | `platform` | `a(x) && b(x)` keeping the first value | Same |
| `andRight` | const | `platform` | `a(x) && b(x)` keeping the second value | Same |
| `compose` | const | `platform` | `const y = a(x); const z = y === undefined ? undefined : b(y)` | Ordinary function calls |
| `composePassthrough` | const | `platform` | `const y = a(x); const z = y === undefined ? x : (b(y) ?? x)` | Same |
| `toOption` | const | `not-needed` | `(x: A): B \\| undefined => …` | No Option type in the design |
| `toResult` | const | `core` | `ok(value)` / `err(input)` built by hand | `Result` is the only two-way carrier |

## You already have this

A predicate that had to become a data type so combinators could accept it. In an `async` body it can go back to being an `if`.

**The platform already does it** (`platform`, 18)

- `Filter.Filter` → A type guard `(x: A) => x is B`, or a function `(x: A) => B | undefined`
- `Filter.try` → `try { … } catch { return undefined }`
- `Filter.string` → `typeof x === 'string'`
- `Filter.equalsStrict` → `x === value`
- `Filter.has` → `collection.has(key)` (Map, Set)
- `Filter.instanceOf` → `x instanceof Ctor`
- `Filter.number` → `typeof x === 'number'`
- `Filter.boolean` → `typeof x === 'boolean'`
- `Filter.bigint` → `typeof x === 'bigint'`
- `Filter.symbol` → `typeof x === 'symbol'`
- `Filter.date` → `x instanceof Date`
- `Filter.or` → `a(x) || b(x)`
- `Filter.zipWith` → `a(x) && b(x)` then combine
- `Filter.zip` → `a(x) && b(x)`
- `Filter.andLeft` → `a(x) && b(x)` keeping the first value
- `Filter.andRight` → `a(x) && b(x)` keeping the second value
- `Filter.compose` → `const y = a(x); const z = y === undefined ? undefined : b(y)`
- `Filter.composePassthrough` → `const y = a(x); const z = y === undefined ? x : (b(y) ?? x)`

**The concept is gone; write this instead** (`not-needed`, 10)

- `Filter.make` → `const positive = (n: number) => (n > 0 ? n : undefined)`
- `Filter.makeEffect` → `const load = (id: string) => op<{ errors: NotFound }>('load')(async ({ fail }) => rows.get(id) ?? fail(new NotFound({ id })))`
- `Filter.map` → `const y = positive(n); const z = y === undefined ? undefined : f(y)`
- `Filter.mapFail` → `const y = positive(n) ?? onReject(n)`
- `Filter.fromPredicate` → `const isUser = (x: unknown): x is User => typeof x === 'object' && x !== null && 'id' in x`
- `Filter.fromPredicateOption` → `(x: A): B \| undefined => …`
- `Filter.toPredicate` → `(x) => f(x) !== undefined`
- `Filter.reason` → `recover(op, { AiError: (e) => (e.reason.name === 'RateLimit' ? retryLater() : giveUp(e)) })`
- `Filter.equals` → `a.id === b.id`, or `isDeepStrictEqual(a, b)` from `node:util`
- `Filter.toOption` → `(x: A): B \| undefined => …`

## Use these instead

A type for "a function that might say no".

- Nothing to install: type guards (`x is T`), `typeof`, `instanceof`, `??`

## Notes and gaps

- The concept exists upstream because combinators take "a predicate that can also transform" as data. In better-effect bodies are plain `async` code, so the same thing is an `if` with a type guard, or a function returning `B | undefined` (R3 section 3: most small combinators disappear).
- Selecting errors by tag is the handler map of `recover(op, { Tag: handler })`; selecting by anything else is an `if` inside a `recover` handler or on `result.error`.
- Combining filters (`or`, `zip`, `compose`) is `||`, `&&` and ordinary function calls.
- Structural equality (`equals`) has no better-effect counterpart: there is no equality protocol. Compare ids or use a deep-equal helper from your test or utility library.

---
<!-- file: api/packages/effect/Formatter.md -->

# packages/effect/Formatter → better-effect

Upstream purpose: Helpers that turn arbitrary values, property-key paths, dates and JSON into readable strings for diagnostics, safe against cycles and invalid dates.

Module disposition: platform → `util.inspect`, `JSON.stringify`, `String()`, `Date.prototype.toISOString`

Package fate: see package summary

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Formatter` | interface | `platform` | A plain function type `(value: T) => string` | No library type |
| `format` | function | `platform` | `util.inspect(value, { depth })` on Node/Bun/Deno; `String(value)` or `JSON.stringify` elsewhere | Diagnostics only; no better-effect helper |
| `formatPropertyKey` | function | `package` | Internal to `@better-effect/schema` `ParseError` message building | Not public API |
| `formatPath` | function | `package` | `@better-effect/schema` `ParseError` renders Standard Schema `issue.path` | Not a separate export |
| `formatDate` | function | `platform` | `Number.isNaN(d.getTime()) ? 'Invalid Date' : d.toISOString()`; `Temporal.Instant.prototype.toString` | One-liner Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `formatJson` | function | `platform` | `JSON.stringify(value, replacer, space)` with a `WeakSet` cycle guard | Loggers already do this |

## You already have this

**The platform already does it** (`platform`, 4)

- `Formatter.Formatter` → A plain function type `(value: T) => string`
- `Formatter.format` → `util.inspect(value, { depth })` on Node/Bun/Deno; `String(value)` or `JSON.stringify` elsewhere
- `Formatter.formatDate` → `Number.isNaN(d.getTime()) ? 'Invalid Date' : d.toISOString()`; `Temporal.Instant.prototype.toString` (Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`)
- `Formatter.formatJson` → `JSON.stringify(value, replacer, space)` with a `WeakSet` cycle guard

## Use these instead

Nothing to install.

- Nothing to install: `util.inspect`, `JSON.stringify`, `Date.prototype.toISOString`

## Notes and gaps

- Upstream needs these for its own logger and schema error messages. better-effect has no logger (CC-07) and `@better-effect/schema` passes through the validator's Standard Schema issues, so only the issue-path formatting has a home, inside `@better-effect/schema`'s `ParseError` message.
- Circular-safe JSON is a replacer with a `WeakSet`, or `util.inspect` on Node; the application's logger normally does this already.

---
<!-- file: api/packages/effect/Function.md -->

# packages/effect/Function → better-effect

Upstream purpose: General function utilities: left-to-right piping and composition, the helper that builds data-first/data-last dual APIs, constant functions, type-level helpers (identity, cast, satisfies, absurd, hole) and two WeakMap memoizers.

Module disposition: not-needed → plain function calls, arrow functions and TypeScript operators

Package fate: see package summary

## Exports (25)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FunctionTypeLambda` | interface | `not-needed` | `(a: A) => B`, written where it is used | No higher-kinded types (design stance) |
| `dual` | const | `not-needed` | `export const recover = (op, handlers) => …` (one signature, data first) | One call shape per function (CC-08). Two ways to call everything was one too many |
| `apply` | const | `platform` | `f(a)` | Direct call |
| `LazyArg` | type | `platform` | `() => A` | Inline function type |
| `FunctionN` | type | `platform` | `(...args: Args) => B` | Inline function type |
| `identity` | const | `platform` | `(x) => x` | Arrow function |
| `satisfies` | const | `platform` | TypeScript `satisfies` operator | Language feature |
| `cast` | const | `platform` | TypeScript `as` | Language feature |
| `constant` | const | `platform` | `() => value` | Arrow function |
| `constTrue` | const | `platform` | `() => true` | Arrow function |
| `constFalse` | const | `platform` | `() => false` | Arrow function |
| `constNull` | const | `platform` | `() => null` | Arrow function |
| `constUndefined` | const | `platform` | `() => undefined` | Arrow function |
| `constVoid` | const | `platform` | `() => {}` | Arrow function |
| `flip` | const | `platform` | `(b) => (a) => f(a)(b)` | Arrow function; currying is not a house style |
| `compose` | const | `platform` | `(a) => g(f(a))` | Arrow function |
| `absurd` | const | `platform` | `value satisfies never` in the `default` branch, then `throw` | Exhaustiveness check built into the language |
| `tupled` | const | `platform` | `(args) => f(...args)` | Spread |
| `untupled` | const | `platform` | `(...args) => f(args)` | Rest parameters |
| `pipe` | function | `not-needed` | `const b = f(a); const c = g(b)` or `g(f(a))` | No pipe style (CC-08, DL-04); codemod rewrites it |
| `flow` | function | `not-needed` | `const parseAndValidate = (s: string) => validate(parse(s))` | Same |
| `hole` | const | `not-needed` | `null as never` while sketching | Development placeholder, not an API |
| `SK` | const | `platform` | `(_, b) => b` | Arrow function |
| `memoize` | function | `platform` | `WeakMap` cache around the function; for ops `memo` in `@better-effect/cache` | Few lines by hand |
| `memoizeIdempotent` | function | `platform` | `WeakMap` cache that also maps each result to itself | Same |

## You already have this

`pipe`, `flow`, `dual`, `identity`, `constVoid`. JavaScript has had functions since 1995.

**The concept is gone; write this instead** (`not-needed`, 5)

- `Function.FunctionTypeLambda` → `(a: A) => B`, written where it is used
- `Function.dual` → `export const recover = (op, handlers) => …` (one signature, data first)
- `Function.pipe` → `const b = f(a); const c = g(b)` or `g(f(a))`
- `Function.flow` → `const parseAndValidate = (s: string) => validate(parse(s))`
- `Function.hole` → `null as never` while sketching

**The platform already does it** (`platform`, 20)

- `Function.apply` → `f(a)`
- `Function.LazyArg` → `() => A`
- `Function.FunctionN` → `(...args: Args) => B`
- `Function.identity` → `(x) => x`
- `Function.satisfies` → TypeScript `satisfies` operator
- `Function.cast` → TypeScript `as`
- `Function.constant` → `() => value`
- `Function.constTrue` → `() => true`
- `Function.constFalse` → `() => false`
- `Function.constNull` → `() => null`
- `Function.constUndefined` → `() => undefined`
- `Function.constVoid` → `() => {}`
- `Function.flip` → `(b) => (a) => f(a)(b)`
- `Function.compose` → `(a) => g(f(a))`
- `Function.absurd` → `value satisfies never` in the `default` branch, then `throw`
- `Function.tupled` → `(args) => f(...args)`
- `Function.untupled` → `(...args) => f(args)`
- `Function.SK` → `(_, b) => b`
- `Function.memoize` → `WeakMap` cache around the function; for ops `memo` in `@better-effect/cache`
- `Function.memoizeIdempotent` → `WeakMap` cache that also maps each result to itself

## Use these instead

A module of functions about functions.

- Nothing to install: arrow functions, `satisfies`, `as`, `WeakMap`

## Notes and gaps

- CC-08 bans data-first/data-last pairs, so `dual` and the `pipe`/`flow` style it supports have no role. Code is statements with `await`, and combinators are called directly: `recover(timeout(op, 500), { … })`.
- The constant and identity helpers are arrow functions. The type helpers are language features: `satisfies`, `as`, and `x satisfies never` in a `default` branch for exhaustiveness.
- Memoizing a pure function by object identity is a `WeakMap`; memoizing an op is `memo` in `@better-effect/cache`.
- `@better-effect/cli` (Effect → be) needs rules for `pipe(x, f, g)` → nested calls or statements; that is tooling work, not an API.

---
<!-- file: api/packages/effect/Glob.md -->

# packages/effect/Glob → better-effect

Upstream purpose: Compiles a glob pattern once and tests slash-separated paths against it; also escapes a string so it matches literally.

Module disposition: platform → `path.matchesGlob` and `fs.glob` in Node; a glob-matching library where the runtime has none

Package fate: see package summary

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Glob` | interface | `platform` | `const pattern = 'src/**/*.ts'` (a string), or `new Bun.Glob(pattern)` on Bun | Node's API takes the pattern per call |
| `make` | const | `platform` | `const pattern = 'src/**/*.ts'`; on Bun `new Bun.Glob(pattern)` | Runtime-specific: `Bun.Glob` on Bun |
| `match` | const | `platform` | `path.matchesGlob(path, pattern)` | Node ≥ 24; library elsewhere |
| `escape` | const | `platform` | `pattern.replace(/[\\*?[\]{}()!]/g, '\\$&')` | No built-in; one-line helper or the library's escape |

## You already have this

Node ships glob matching now. It only took until version 22.

**The platform already does it** (`platform`, 4)

- `Glob.Glob` → `const pattern = 'src/**/*.ts'` (a string), or `new Bun.Glob(pattern)` on Bun
- `Glob.make` → `const pattern = 'src/**/*.ts'`; on Bun `new Bun.Glob(pattern)`
- `Glob.match` → `path.matchesGlob(path, pattern)`
- `Glob.escape` → `pattern.replace(/[\\*?[\]{}()!]/g, '\\$&')`

## Use these instead

Optional, for runtimes where `path.matchesGlob` does not exist.

- Nothing to install: `path.matchesGlob`, `fs.promises.glob` (Node ≥ 24), `Bun.Glob`
- [picomatch](https://www.npmjs.com/package/picomatch): glob matcher that runs anywhere. Fits because: zero dependencies, compiles a pattern to a predicate; for browsers and edge workers.

## Notes and gaps

- Node ≥ 24 has `path.matchesGlob(path, pattern)` and `fs.promises.glob(pattern, { cwd, exclude })`; Bun has `Bun.Glob`. Browsers and edge workers have nothing built in, so code that must run there takes a small glob-matching library as an app dependency. better-effect adds no wrapper (DL-03).
- Glob dialects differ between implementations (brace expansion, `**` rules, dotfiles). Code migrating from upstream should re-test its patterns.

---
<!-- file: api/packages/effect/Graph.md -->

# packages/effect/Graph → better-effect

Upstream purpose: A general graph data structure (directed or undirected, immutable with scoped mutation) with node and edge payloads, set operations, lazy traversals, classic algorithms (shortest paths, components, flow, matching, spanning forest, cycles) and export to GraphViz and Mermaid text.

Module disposition: out-of-scope → a general-purpose graph library chosen by the application; `Map`-based adjacency for small cases

Package fate: see package summary

## Exports (136)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NodeIndex` | type | `out-of-scope` | `type Id = string` (your own node key) | Use domain ids instead of allocation indices |
| `EdgeIndex` | type | `out-of-scope` | `number` index into `edges`, or the library's edge key | Same |
| `Edge` | interface | `out-of-scope` | `type Edge<E> = { source: Id; target: Id; data: E }` | Plain object |
| `Kind` | type | `out-of-scope` | `'directed' \\| 'undirected'` option of the library's constructor | String literal |
| `IndexedNode` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `IndexedEdge` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `Snapshot` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `Graph` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `Graph` | namespace | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `MutableGraph` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `MutableGraph` | namespace | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `DirectedGraph` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `UndirectedGraph` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `MutableDirectedGraph` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `MutableUndirectedGraph` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `GraphError` | class | `out-of-scope` | `throw new Error('unknown node ' + id)`; `mapError` to a `NamedError` error only if a caller must handle it | Misuse of a graph is a defect (DL-27) |
| `isGraph` | const | `out-of-scope` | `g instanceof Map`, or `instanceof` the library's class | No runtime type-id brands |
| `fromSnapshot` | const | `out-of-scope` | `new Map(json.nodes.map((n) => [n.id, new Set(n.out)]))`, or the library's `import(json)` | Snapshot = plain JSON |
| `toSnapshot` | const | `out-of-scope` | `{ nodes: [...g].map(([id, out]) => ({ id, out: [...out] })) }`, or the library's `export()` | Same |
| `make` | const | `out-of-scope` | `const g = new Map<Id, Set<Id>>()` | Or the library's constructor with a `type` option |
| `directed` | const | `out-of-scope` | `const g = new Map<Id, Set<Id>>()` | Adjacency map, source → targets |
| `undirected` | const | `out-of-scope` | `const g = new Map<Id, Set<Id>>()` storing both directions: `g.get(a)!.add(b); g.get(b)!.add(a)` | Or the library's undirected class |
| `beginMutation` | const | `out-of-scope` | `const draft = structuredClone(g)` | A copy is the mutation scope. Transients, minus the ceremony |
| `endMutation` | const | `out-of-scope` | `return draft` (type it `ReadonlyMap<Id, ReadonlySet<Id>>`) | Same |
| `mutate` | const | `out-of-scope` | `const next = structuredClone(g); edit(next); return next` | Same |
| `IdentityOptions` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `compose` | const | `out-of-scope` | `for (const [id, out] of b) a.set(id, (a.get(id) ?? new Set()).union(out))`; library: `lib.union(a, b)` | Graph union by node id |
| `intersection` | const | `out-of-scope` | `a.get(id)!.intersection(b.get(id) ?? new Set())` per shared node; library operator add-on | ES2025 set methods do the edge part |
| `difference` | const | `out-of-scope` | `a.get(id)!.difference(b.get(id) ?? new Set())` per node | Same |
| `symmetricDifference` | const | `out-of-scope` | `a.get(id)!.symmetricDifference(b.get(id) ?? new Set())` per node | Same |
| `complement` | const | `out-of-scope` | `new Set(g.keys()).difference(g.get(id)!)` per node (drop `id` itself) | Same |
| `NeighborhoodConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `neighborhood` | const | `out-of-scope` | BFS to depth `r` (see `bfs`), then `inducedSubgraph` of the visited ids | Two steps |
| `inducedSubgraph` | const | `out-of-scope` | `new Map([...keep].map((id) => [id, g.get(id)!.intersection(keep)]))`; library: `lib.subgraph(g, keep)` | `keep` is a `Set<Id>` |
| `sum` | const | `out-of-scope` | `new Map([...a, ...b])` after prefixing ids so they cannot collide | Disjoint union |
| `addNode` | const | `out-of-scope` | `g.set(id, new Set()); nodes.set(id, data)` | You choose the id |
| `getNode` | const | `out-of-scope` | `nodes.get(id)` | Value or `undefined` |
| `hasNode` | const | `out-of-scope` | `g.has(id)` | Built-in |
| `nodeCount` | const | `out-of-scope` | `g.size` | Built-in |
| `findNode` | const | `out-of-scope` | `nodes.entries().find(([, d]) => pred(d))?.[0]` | Iterator helper |
| `findNodes` | const | `out-of-scope` | `nodes.entries().filter(([, d]) => pred(d)).map(([id]) => id).toArray()` | Iterator helper |
| `findEdge` | const | `out-of-scope` | `edges.find((e) => pred(e.data, e.source, e.target))` | Array method |
| `findEdges` | const | `out-of-scope` | `edges.filter((e) => pred(e.data, e.source, e.target))` | Array method |
| `updateNode` | const | `out-of-scope` | `nodes.set(id, f(nodes.get(id)!))` | Built-in |
| `updateEdge` | const | `out-of-scope` | `edges[i].data = f(edges[i].data)` | Assignment |
| `mapNodes` | const | `out-of-scope` | `for (const [id, d] of nodes) nodes.set(id, f(d))` | Loop |
| `mapEdges` | const | `out-of-scope` | `for (const e of edges) e.data = f(e.data)` | Loop |
| `reverse` | const | `out-of-scope` | `for (const e of edges) [e.source, e.target] = [e.target, e.source]` | Loop; rebuild the adjacency map afterwards |
| `filterMapNodes` | const | `out-of-scope` | `for (const [id, d] of nodes) { const x = f(d); x === undefined ? removeNode(id) : nodes.set(id, x); }` | `removeNode` as below |
| `filterMapEdges` | const | `out-of-scope` | `edges = edges.flatMap((e) => { const x = f(e.data); return x === undefined ? [] : [{ ...e, data: x }]; })` | Array method |
| `filterNodes` | const | `out-of-scope` | `for (const [id, d] of nodes) if (!pred(d)) removeNode(id)` | Loop |
| `filterEdges` | const | `out-of-scope` | `edges = edges.filter((e) => pred(e.data))` | Array method |
| `addEdge` | const | `out-of-scope` | `g.get(a)!.add(b); edges.push({ source: a, target: b, data })` | Built-in |
| `removeNode` | const | `out-of-scope` | `g.delete(id); nodes.delete(id); for (const out of g.values()) out.delete(id)` | Also drop its entries from `edges` |
| `removeNodes` | const | `out-of-scope` | `for (const id of ids) removeNode(id)` | Loop |
| `removeEdge` | const | `out-of-scope` | `g.get(a)?.delete(b)` | Built-in |
| `removeEdges` | const | `out-of-scope` | `for (const [a, b] of pairs) g.get(a)?.delete(b)` | Loop |
| `getEdge` | const | `out-of-scope` | `edges[i]` | Value or `undefined` |
| `hasEdge` | const | `out-of-scope` | `g.get(a)?.has(b) ?? false` | Built-in |
| `edgeCount` | const | `out-of-scope` | `g.values().reduce((n, out) => n + out.size, 0)` | Iterator helper |
| `incidentEdges` | const | `out-of-scope` | `edges.filter((e) => e.source === n \\|\\| e.target === n)` | Array method |
| `outgoingEdges` | const | `out-of-scope` | `edges.filter((e) => e.source === n)` | Array method |
| `incomingEdges` | const | `out-of-scope` | `edges.filter((e) => e.target === n)` | Array method |
| `edgesBetween` | const | `out-of-scope` | `edges.filter((e) => e.source === a && e.target === b)` | Array method |
| `degree` | const | `out-of-scope` | `g.get(n)!.size` (undirected map) | Built-in |
| `outDegree` | const | `out-of-scope` | `g.get(n)!.size` | Built-in |
| `inDegree` | const | `out-of-scope` | `g.values().reduce((k, out) => k + (out.has(n) ? 1 : 0), 0)` | Iterator helper |
| `neighbors` | const | `out-of-scope` | `g.get(n)` | The `Set` is the answer |
| `successors` | const | `out-of-scope` | `g.get(n)` | Same |
| `predecessors` | const | `out-of-scope` | `g.entries().filter(([, out]) => out.has(n)).map(([id]) => id).toArray()` | Keep a reverse map if this is hot |
| `neighborsDirected` | const | `out-of-scope` | `dir === 'out' ? g.get(n) : predecessors(n)` | Ternary |
| `GraphVizOptions` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `toGraphViz` | const | `out-of-scope` | `'digraph { ' + edges.map((e) => JSON.stringify(e.source) + ' -> ' + JSON.stringify(e.target)).join('; ') + ' }'` | One template literal; a DOT writer library for attributes |
| `MermaidNodeShape` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `MermaidDirection` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `MermaidDiagramType` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `MermaidOptions` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `toMermaid` | const | `out-of-scope` | `['flowchart LR', ...edges.map((e) => '  ' + e.source + ' --> ' + e.target)].join('\n')` | One template; better-effect docs use Mermaid but ship no generator |
| `Direction` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `TraversalDirection` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `CycleResult` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `findCycle` | const | `out-of-scope` | `lib.findCycle(g)`; small case: DFS with an "on stack" set | `@better-effect/wire` names a dependency cycle in its error, privately |
| `isAcyclic` | const | `out-of-scope` | `lib.hasCycle(g) === false` | `@better-effect/wire` checks this privately for factories |
| `isBipartite` | const | `out-of-scope` | `lib.isBipartite(g)` (BFS two-colouring) | Library algorithm |
| `BipartiteMatch` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `maximumBipartiteMatching` | const | `out-of-scope` | `lib.maximumMatching(g)` (Hopcroft–Karp in most libraries) | Library algorithm |
| `ReachabilityConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `unweightedDistances` | const | `out-of-scope` | BFS keeping a `Map<Id, number>` of depths; library: `lib.singleSourceLength(g, source)` | Library algorithm |
| `hasPath` | const | `out-of-scope` | `bfs(g, a).some((n) => n === b)` with the generator below | Iterator helper on the traversal |
| `connectedComponents` | const | `out-of-scope` | `lib.connectedComponents(g)` | Library algorithm |
| `bridges` | const | `out-of-scope` | `lib.bridges(g)` (Tarjan low-link) | Library algorithm |
| `articulationPoints` | const | `out-of-scope` | `lib.articulationPoints(g)` | Library algorithm |
| `biconnectedComponents` | const | `out-of-scope` | `lib.biconnectedComponents(g)` | Library algorithm |
| `MaximumFlowConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `MaximumFlowResult` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `MinimumCutResult` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `maximumFlow` | const | `out-of-scope` | `lib.maxFlow(g, source, sink, (e) => e.capacity)` | Library algorithm; few JS graph libraries ship it, check before choosing |
| `minimumCut` | const | `out-of-scope` | `lib.minCut(g, source, sink, (e) => e.capacity)` | Same |
| `weaklyConnectedComponents` | const | `out-of-scope` | `lib.connectedComponents(g)` on the undirected view | Library algorithm |
| `stronglyConnectedComponents` | const | `out-of-scope` | `lib.stronglyConnectedComponents(g)` | Library algorithm |
| `isConnected` | const | `out-of-scope` | `lib.connectedComponents(g).length <= 1` | One comparison |
| `isWeaklyConnected` | const | `out-of-scope` | `lib.connectedComponents(undirectedView).length <= 1` | Same |
| `isStronglyConnected` | const | `out-of-scope` | `lib.stronglyConnectedComponents(g).length <= 1` | Same |
| `isTree` | const | `out-of-scope` | `edgeCount === g.size - 1 && lib.connectedComponents(g).length === 1` | Textbook definition |
| `minimumSpanningForest` | const | `out-of-scope` | `lib.minimumSpanningTree(g, (e) => e.weight)` | Library algorithm |
| `transitiveReduction` | const | `out-of-scope` | `lib.transitiveReduction(dag)` | Library algorithm |
| `PathResult` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `DijkstraConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `dijkstra` | const | `out-of-scope` | `lib.dijkstra(g, source, target, (e) => e.weight)` | Library algorithm |
| `AllPairsResult` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `floydWarshall` | const | `out-of-scope` | `lib.allPairsShortestPaths(g, (e) => e.weight)` | Library algorithm |
| `AstarConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `astar` | const | `out-of-scope` | `lib.astar(g, source, target, { weight, heuristic })` | Library algorithm |
| `BellmanFordConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `bellmanFord` | const | `out-of-scope` | `lib.bellmanFord(g, source, (e) => e.weight)` | Library algorithm |
| `PathWalker` | interface | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `SimplePathsConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `AllShortestPathsConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `simplePaths` | const | `out-of-scope` | `lib.allSimplePaths(g, source, target, { maxDepth })` | Lazy in most libraries; cap the depth |
| `allShortestPaths` | const | `out-of-scope` | `lib.allShortestPaths(g, source, target)` | Library algorithm |
| `Walker` | class | `out-of-scope` | `Iterable<[Id, N]>`, e.g. `nodes.entries()` | No wrapper class needed with iterator helpers |
| `NodeWalker` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `EdgeWalker` | type | `out-of-scope` | The graph library's own types; for the small case `type G = Map<Id, Set<Id>>` | Data model of an area better-effect does not provide |
| `indices` | const | `out-of-scope` | `nodes.keys()` | Built-in |
| `values` | const | `out-of-scope` | `nodes.values()` | Built-in |
| `entries` | const | `out-of-scope` | `nodes.entries()` | Built-in |
| `SearchConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `dfs` | const | `out-of-scope` | `function* dfs(g: G, s: Id) { const seen = new Set([s]), stack = [s]; while (stack.length) { const n = stack.pop()!; yield n; for (const m of g.get(n) ?? []) if (!seen.has(m)) { seen.add(m); stack.push(m); } } }` | Lazy; `break` to stop |
| `bfs` | const | `out-of-scope` | `function* bfs(g: G, s: Id) { const seen = new Set([s]), queue = [s]; while (queue.length) { const n = queue.shift()!; yield n; for (const m of g.get(n) ?? []) if (!seen.has(m)) { seen.add(m); queue.push(m); } } }` | Lazy; `break` to stop |
| `TopoConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `topo` | const | `out-of-scope` | `lib.topologicalSort(dag)`; small case: Kahn's algorithm over in-degree counts | `@better-effect/wire` has a private one for factory order |
| `dfsPostOrder` | const | `out-of-scope` | `lib.dfs(g, start, { order: 'post' })`, or a recursive generator that yields after its children | Library traversal |
| `nodes` | const | `out-of-scope` | `nodes.entries()` | Built-in |
| `edges` | const | `out-of-scope` | `edges.entries()` | Built-in |
| `ExternalsConfig` | interface | `out-of-scope` | The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }` | Follows the function it configures |
| `externals` | const | `out-of-scope` | `g.entries().filter(([, out]) => out.size === 0).map(([id]) => id)` (sinks; use in-degree 0 for sources) | Iterator helper |

## You already have this

136 exports of graph theory inside an effect system. We keep the effect system; a graph library keeps the graph theory.

**Not ours to ship; use this instead** (`out-of-scope`, 134)

- `Graph.NodeIndex` → `type Id = string` (your own node key)
- `Graph.EdgeIndex` → `number` index into `edges`, or the library's edge key
- `Graph.Edge` → `type Edge<E> = { source: Id; target: Id; data: E }`
- `Graph.Kind` → `'directed' \| 'undirected'` option of the library's constructor
- `Graph.IndexedNode` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.IndexedEdge` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.Snapshot` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.Graph` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.MutableGraph` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.DirectedGraph` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.UndirectedGraph` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.MutableDirectedGraph` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.MutableUndirectedGraph` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.GraphError` → `throw new Error('unknown node ' + id)`; `mapError` to a `NamedError` error only if a caller must handle it
- `Graph.isGraph` → `g instanceof Map`, or `instanceof` the library's class
- `Graph.fromSnapshot` → `new Map(json.nodes.map((n) => [n.id, new Set(n.out)]))`, or the library's `import(json)`
- `Graph.toSnapshot` → `{ nodes: [...g].map(([id, out]) => ({ id, out: [...out] })) }`, or the library's `export()`
- `Graph.make` → `const g = new Map<Id, Set<Id>>()`
- `Graph.directed` → `const g = new Map<Id, Set<Id>>()`
- `Graph.undirected` → `const g = new Map<Id, Set<Id>>()` storing both directions: `g.get(a)!.add(b); g.get(b)!.add(a)`
- `Graph.beginMutation` → `const draft = structuredClone(g)`
- `Graph.endMutation` → `return draft` (type it `ReadonlyMap<Id, ReadonlySet<Id>>`)
- `Graph.mutate` → `const next = structuredClone(g); edit(next); return next`
- `Graph.IdentityOptions` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.compose` → `for (const [id, out] of b) a.set(id, (a.get(id) ?? new Set()).union(out))`; library: `lib.union(a, b)`
- `Graph.intersection` → `a.get(id)!.intersection(b.get(id) ?? new Set())` per shared node; library operator add-on
- `Graph.difference` → `a.get(id)!.difference(b.get(id) ?? new Set())` per node
- `Graph.symmetricDifference` → `a.get(id)!.symmetricDifference(b.get(id) ?? new Set())` per node
- `Graph.complement` → `new Set(g.keys()).difference(g.get(id)!)` per node (drop `id` itself)
- `Graph.NeighborhoodConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.neighborhood` → BFS to depth `r` (see `bfs`), then `inducedSubgraph` of the visited ids
- `Graph.inducedSubgraph` → `new Map([...keep].map((id) => [id, g.get(id)!.intersection(keep)]))`; library: `lib.subgraph(g, keep)`
- `Graph.sum` → `new Map([...a, ...b])` after prefixing ids so they cannot collide
- `Graph.addNode` → `g.set(id, new Set()); nodes.set(id, data)`
- `Graph.getNode` → `nodes.get(id)`
- `Graph.hasNode` → `g.has(id)`
- `Graph.nodeCount` → `g.size`
- `Graph.findNode` → `nodes.entries().find(([, d]) => pred(d))?.[0]`
- `Graph.findNodes` → `nodes.entries().filter(([, d]) => pred(d)).map(([id]) => id).toArray()`
- `Graph.findEdge` → `edges.find((e) => pred(e.data, e.source, e.target))`
- `Graph.findEdges` → `edges.filter((e) => pred(e.data, e.source, e.target))`
- `Graph.updateNode` → `nodes.set(id, f(nodes.get(id)!))`
- `Graph.updateEdge` → `edges[i].data = f(edges[i].data)`
- `Graph.mapNodes` → `for (const [id, d] of nodes) nodes.set(id, f(d))`
- `Graph.mapEdges` → `for (const e of edges) e.data = f(e.data)`
- `Graph.reverse` → `for (const e of edges) [e.source, e.target] = [e.target, e.source]`
- `Graph.filterMapNodes` → `for (const [id, d] of nodes) { const x = f(d); x === undefined ? removeNode(id) : nodes.set(id, x); }`
- `Graph.filterMapEdges` → `edges = edges.flatMap((e) => { const x = f(e.data); return x === undefined ? [] : [{ ...e, data: x }]; })`
- `Graph.filterNodes` → `for (const [id, d] of nodes) if (!pred(d)) removeNode(id)`
- `Graph.filterEdges` → `edges = edges.filter((e) => pred(e.data))`
- `Graph.addEdge` → `g.get(a)!.add(b); edges.push({ source: a, target: b, data })`
- `Graph.removeNode` → `g.delete(id); nodes.delete(id); for (const out of g.values()) out.delete(id)`
- `Graph.removeNodes` → `for (const id of ids) removeNode(id)`
- `Graph.removeEdge` → `g.get(a)?.delete(b)`
- `Graph.removeEdges` → `for (const [a, b] of pairs) g.get(a)?.delete(b)`
- `Graph.getEdge` → `edges[i]`
- `Graph.hasEdge` → `g.get(a)?.has(b) ?? false`
- `Graph.edgeCount` → `g.values().reduce((n, out) => n + out.size, 0)`
- `Graph.incidentEdges` → `edges.filter((e) => e.source === n \|\| e.target === n)`
- `Graph.outgoingEdges` → `edges.filter((e) => e.source === n)`
- `Graph.incomingEdges` → `edges.filter((e) => e.target === n)`
- `Graph.edgesBetween` → `edges.filter((e) => e.source === a && e.target === b)`
- `Graph.degree` → `g.get(n)!.size` (undirected map)
- `Graph.outDegree` → `g.get(n)!.size`
- `Graph.inDegree` → `g.values().reduce((k, out) => k + (out.has(n) ? 1 : 0), 0)`
- `Graph.neighbors` → `g.get(n)`
- `Graph.successors` → `g.get(n)`
- `Graph.predecessors` → `g.entries().filter(([, out]) => out.has(n)).map(([id]) => id).toArray()`
- `Graph.neighborsDirected` → `dir === 'out' ? g.get(n) : predecessors(n)`
- `Graph.GraphVizOptions` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.toGraphViz` → `'digraph { ' + edges.map((e) => JSON.stringify(e.source) + ' -> ' + JSON.stringify(e.target)).join('; ') + ' }'`
- `Graph.MermaidNodeShape` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.MermaidDirection` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.MermaidDiagramType` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.MermaidOptions` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.toMermaid` → `['flowchart LR', ...edges.map((e) => '  ' + e.source + ' --> ' + e.target)].join('\n')`
- `Graph.Direction` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.TraversalDirection` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.CycleResult` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.findCycle` → `lib.findCycle(g)`; small case: DFS with an "on stack" set
- `Graph.isAcyclic` → `lib.hasCycle(g) === false`
- `Graph.isBipartite` → `lib.isBipartite(g)` (BFS two-colouring)
- `Graph.BipartiteMatch` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.maximumBipartiteMatching` → `lib.maximumMatching(g)` (Hopcroft–Karp in most libraries)
- `Graph.ReachabilityConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.unweightedDistances` → BFS keeping a `Map<Id, number>` of depths; library: `lib.singleSourceLength(g, source)`
- `Graph.hasPath` → `bfs(g, a).some((n) => n === b)` with the generator below
- `Graph.connectedComponents` → `lib.connectedComponents(g)`
- `Graph.bridges` → `lib.bridges(g)` (Tarjan low-link)
- `Graph.articulationPoints` → `lib.articulationPoints(g)`
- `Graph.biconnectedComponents` → `lib.biconnectedComponents(g)`
- `Graph.MaximumFlowConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.MaximumFlowResult` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.MinimumCutResult` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.maximumFlow` → `lib.maxFlow(g, source, sink, (e) => e.capacity)`
- `Graph.minimumCut` → `lib.minCut(g, source, sink, (e) => e.capacity)`
- `Graph.weaklyConnectedComponents` → `lib.connectedComponents(g)` on the undirected view
- `Graph.stronglyConnectedComponents` → `lib.stronglyConnectedComponents(g)`
- `Graph.isConnected` → `lib.connectedComponents(g).length <= 1`
- `Graph.isWeaklyConnected` → `lib.connectedComponents(undirectedView).length <= 1`
- `Graph.isStronglyConnected` → `lib.stronglyConnectedComponents(g).length <= 1`
- `Graph.isTree` → `edgeCount === g.size - 1 && lib.connectedComponents(g).length === 1`
- `Graph.minimumSpanningForest` → `lib.minimumSpanningTree(g, (e) => e.weight)`
- `Graph.transitiveReduction` → `lib.transitiveReduction(dag)`
- `Graph.PathResult` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.DijkstraConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.dijkstra` → `lib.dijkstra(g, source, target, (e) => e.weight)`
- `Graph.AllPairsResult` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.floydWarshall` → `lib.allPairsShortestPaths(g, (e) => e.weight)`
- `Graph.AstarConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.astar` → `lib.astar(g, source, target, { weight, heuristic })`
- `Graph.BellmanFordConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.bellmanFord` → `lib.bellmanFord(g, source, (e) => e.weight)`
- `Graph.PathWalker` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.SimplePathsConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.AllShortestPathsConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.simplePaths` → `lib.allSimplePaths(g, source, target, { maxDepth })`
- `Graph.allShortestPaths` → `lib.allShortestPaths(g, source, target)`
- `Graph.Walker` → `Iterable<[Id, N]>`, e.g. `nodes.entries()`
- `Graph.NodeWalker` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.EdgeWalker` → The graph library's own types; for the small case `type G = Map<Id, Set<Id>>`
- `Graph.indices` → `nodes.keys()`
- `Graph.values` → `nodes.values()`
- `Graph.entries` → `nodes.entries()`
- `Graph.SearchConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.dfs` → `function* dfs(g: G, s: Id) { const seen = new Set([s]), stack = [s]; while (stack.length) { const n = stack.pop()!; yield n; for (const m of g.get(n) ?? []) if (!seen.has(m)) { seen.add(m); stack.push(m); } } }`
- `Graph.bfs` → `function* bfs(g: G, s: Id) { const seen = new Set([s]), queue = [s]; while (queue.length) { const n = queue.shift()!; yield n; for (const m of g.get(n) ?? []) if (!seen.has(m)) { seen.add(m); queue.push(m); } } }`
- `Graph.TopoConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.topo` → `lib.topologicalSort(dag)`; small case: Kahn's algorithm over in-degree counts
- `Graph.dfsPostOrder` → `lib.dfs(g, start, { order: 'post' })`, or a recursive generator that yields after its children
- `Graph.nodes` → `nodes.entries()`
- `Graph.edges` → `edges.entries()`
- `Graph.ExternalsConfig` → The options object of the graph library's matching function, e.g. `{ source, target, weight: (e) => e.cost }`
- `Graph.externals` → `g.entries().filter(([, out]) => out.size === 0).map(([id]) => id)` (sinks; use in-degree 0 for sources)

## Use these instead

Graph theory is a fine subject. It has its own libraries, and they have maintainers who think about graphs all day.

- Nothing to install: `Map<Id, Set<Id>>` plus ES2025 set methods and iterator helpers, for small graphs
- [@dagrejs/graphlib](https://www.npmjs.com/package/@dagrejs/graphlib): the default of the migration; a graph structure with topological sort, cycles, components, shortest paths and a spanning tree. Fits because: plain synchronous objects, no dependencies, MIT.
- A helper of your own in `src/migrated/` for an algorithm that graphlib lacks, such as A-star or maximum flow. Fits because: a pure function over the graph; call it inside an op and check `signal` in long loops.
- [ngraph.graph](https://www.npmjs.com/package/ngraph.graph): graph data structure only. Fits because: small, BSD-3-Clause; the algorithms come from other packages or your own helpers.

## Notes and gaps

- better-effect is a small core plus recipes to standards (RC-3, DL-03); a graph toolkit is unrelated to typed errors, deps, cancellation or resources. All 136 exports are out of scope and no recipe is planned: graph code is synchronous and pure, so it needs nothing from `Op`.
- Conventions used in the replacement column (example only, not an API): `const g = new Map<Id, Set<Id>>()` is a directed adjacency map, `nodes: Map<Id, N>` holds node payloads and `edges: Array<{ source: Id; target: Id; data: E }>` holds edge payloads. Simple accessors are shown on these. For anything algorithmic the row names the call you look for in a graph library (a mutable graph with attributes plus an algorithms add-on); `lib.` stands for that library.
- Internal use only: `@better-effect/wire` needs a topological order with cycle detection over factory dependencies to build and dispose deps in order. That is a private helper of a few lines, not a public graph API.
- Long-running graph algorithms inside an op should check `signal.throwIfAborted()` between iterations (CC-02); upstream's lazy walkers map to generator functions for the same reason.
- Immutable-with-scoped-mutation (begin/end mutation) has no counterpart: mutate a graph you own, or `structuredClone(g)` before editing a shared one.

---
<!-- file: api/packages/effect/HKT.md -->

# packages/effect/HKT → better-effect

Upstream purpose: The type-level encoding of higher-kinded types (type lambdas and their application) that upstream type classes and generic combinators are built on.

Module disposition: not-needed → no HKT encoding (design stance; CC-09 limits conditional-type depth to 2)

Package fate: see package summary

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `URI` | const | `not-needed` | No registration: write `interface Comparator<T> { (a: T, b: T): number }` and use it | No higher-kinded types (design stance, QG-05) |
| `TypeClass` | interface | `not-needed` | A plain interface, e.g. `interface Comparator<T> { (a: T, b: T): number }` | No type-class hierarchy |
| `TypeLambda` | interface | `not-needed` | A concrete generic: `type Loader<T> = (id: string) => Op<T, NotFound, {}>` | No type lambdas (CC-09) |
| `Kind` | type | `not-needed` | Write the type out: `Op<User, NotFound, { db: Db }>` | Nothing to apply |

## You already have this

Higher-kinded types, encoded by hand in a language that does not have them. `Op<A, E, R>` is just a type.

**The concept is gone; write this instead** (`not-needed`, 4)

- `HKT.URI` → No registration: write `interface Comparator<T> { (a: T, b: T): number }` and use it
- `HKT.TypeClass` → A plain interface, e.g. `interface Comparator<T> { (a: T, b: T): number }`
- `HKT.TypeLambda` → A concrete generic: `type Loader<T> = (id: string) => Op<T, NotFound, {}>`
- `HKT.Kind` → Write the type out: `Op<User, NotFound, { db: Db }>`

## Use these instead

An encoding of a feature TypeScript does not have, for abstractions better-effect does not want.

- Nothing to install: TypeScript generics and interfaces

## Notes and gaps

- better-effect has no type classes and no generic "works for any container" combinators, so there is nothing to abstract over. Public signatures use concrete types (`Op<A, E, R>`, `Result<A, E>`, arrays, iterables), which keeps hovers readable and the type checker fast (QG-05).

---
<!-- file: api/packages/effect/Hash.md -->

# packages/effect/Hash → better-effect

Upstream purpose: The hashing half of upstream's structural-equality protocol: a symbol objects implement to supply their own hash, plus non-cryptographic hash functions for primitives, structures and iterables that back the hash-based collections.

Module disposition: not-needed → no structural hashing; `Map`/`Set` with primitive keys or a key function

Package fate: see package summary

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `symbol` | const | `not-needed` | `class User { readonly id: string }` and key by `user.id` | No protocol symbol |
| `Hash` | interface | `not-needed` | `interface HasId { readonly id: string }` | No protocol interface |
| `hash` | const | `not-needed` | A key function you write (`(x) => x.id`), as in `memo(op, { key })` | Explicit keys replace generic hashing |
| `random` | const | `not-needed` | `const cache = new WeakMap<object, V>()` (object identity is the key) | Identity-keyed caches need no number |
| `combine` | const | `not-needed` | `${a}:${b}` (template-string key) | Composite key instead of combined hash |
| `optimize` | const | `not-needed` | Nothing to write; `Map` hashes its own keys | Engine internals |
| `isHash` | const | `not-needed` | `'id' in x` | No protocol |
| `number` | const | `not-needed` | `map.get(n)` (numbers are keys already) | No hash needed |
| `string` | const | `platform` | The string itself as a `Map` key; `crypto.subtle.digest` for a content hash | No 32-bit string hash helper |
| `structureKeys` | const | `not-needed` | `${x.tenant}:${x.id}` built from the fields that matter | Explicit key function |
| `structure` | const | `not-needed` | `JSON.stringify(x)` for small plain objects with a fixed key order | Explicit key function; prefer picking fields |
| `array` | const | `not-needed` | `xs.join('\u0000')` for arrays of strings | Explicit key function |

## You already have this

A hash protocol so that objects can be map keys. Or give the object an `id`.

**The concept is gone; write this instead** (`not-needed`, 11)

- `Hash.symbol` → `class User { readonly id: string }` and key by `user.id`
- `Hash.Hash` → `interface HasId { readonly id: string }`
- `Hash.hash` → A key function you write (`(x) => x.id`), as in `memo(op, { key })`
- `Hash.random` → `const cache = new WeakMap<object, V>()` (object identity is the key)
- `Hash.combine` → `${a}:${b}` (template-string key)
- `Hash.optimize` → Nothing to write; `Map` hashes its own keys
- `Hash.isHash` → `'id' in x`
- `Hash.number` → `map.get(n)` (numbers are keys already)
- `Hash.structureKeys` → `${x.tenant}:${x.id}` built from the fields that matter
- `Hash.structure` → `JSON.stringify(x)` for small plain objects with a fixed key order
- `Hash.array` → `xs.join('\u0000')` for arrays of strings

**The platform already does it** (`platform`, 1)

- `Hash.string` → The string itself as a `Map` key; `crypto.subtle.digest` for a content hash

## Use these instead

A hashing protocol whose main customer is the collection module next door.

- Nothing to install: `Map` / `Set` with primitive keys, template-string keys, `WeakMap`, `crypto.subtle.digest`
- [ohash](https://www.npmjs.com/package/ohash): stable hash and equality for plain objects. Fits because: optional, for the rare cache key that really is "this whole object"; one function, no protocol.

## Notes and gaps

- better-effect defines no equality or hash protocol. The places upstream relies on it are covered differently: caches take an explicit `key` function (`memo(op, { key })`, B-02), `batch(loader)` keys by the request value you choose, and collections are platform `Map`/`Set` keyed by primitives.
- A composite key is a string or a tuple joined by the caller (`${tenant}:${id}`); when a stable content hash of bytes is really needed, that is `crypto.subtle.digest('SHA-256', bytes)`.
- Consequence for migrants: classes that implemented the hash symbol only to be used as map keys need an explicit id field instead.

---
<!-- file: api/packages/effect/HashMap.md -->

# packages/effect/HashMap → better-effect

Upstream purpose: An immutable, persistent key-value map that finds keys by upstream's structural equality and hash, with a transient mutation mode for batches and the usual map, filter, fold and query operations.

Module disposition: platform → `Map` (copy with `new Map(m)` when an update must not be shared), iterator helpers on `entries()`

Package fate: see package summary

## Exports (40)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HashMap` | interface | `platform` | `Map<K, V>` / `ReadonlyMap<K, V>` | `ReadonlyMap` in signatures gives compile-time immutability |
| `HashMap` | namespace | `platform` | `K` and `V` written out, or `M extends Map<infer K, infer V>` | Type extractors |
| `isHashMap` | const | `platform` | `x instanceof Map` | Built-in |
| `empty` | const | `platform` | `new Map()` | Built-in |
| `make` | const | `platform` | `new Map([[k, v], …])` | Built-in |
| `fromIterable` | const | `platform` | `new Map(iterable)` | Built-in |
| `isEmpty` | const | `platform` | `m.size === 0` | Built-in |
| `get` | const | `platform` | `m.get(k)` (returns `V \| undefined`) | No Option |
| `getHash` | const | `not-needed` | `m.get(k)` | No custom hashes |
| `getUnsafe` | const | `platform` | `m.get(k)!` or throw when `undefined` | Built-in |
| `has` | const | `platform` | `m.has(k)` | Built-in |
| `hasHash` | const | `not-needed` | `m.has(k)` | No custom hashes |
| `hasBy` | const | `platform` | `m.entries().some(([k, v]) => pred(v, k))` | Iterator helper |
| `set` | const | `platform` | `new Map(m).set(k, v)` (or `m.set` on a map you own) | Copy on write |
| `keys` | const | `platform` | `m.keys()` | Built-in |
| `values` | const | `platform` | `m.values()` | Built-in |
| `toValues` | const | `platform` | `[...m.values()]` / `m.values().toArray()` | Built-in |
| `entries` | const | `platform` | `m.entries()` | Built-in |
| `toEntries` | const | `platform` | `[...m]` | Built-in |
| `size` | const | `platform` | `m.size` | Built-in |
| `beginMutation` | const | `not-needed` | `const draft = new Map(m)` | A copy is the transient |
| `endMutation` | const | `not-needed` | Use `draft` as `ReadonlyMap` afterwards | Same |
| `mutate` | const | `platform` | `const next = new Map(m); edit(next);` | Copy, edit, return |
| `modifyAt` | const | `platform` | Read with `get`, then `set` or `delete` on a copy | Three lines; `getOrInsert` (upsert proposal) where the engine has it |
| `modifyHash` | const | `not-needed` | `const next = new Map(m); const v = f(m.get(k)); v === undefined ? next.delete(k) : next.set(k, v)` | No custom hashes |
| `modify` | const | `platform` | `if (m.has(k)) next.set(k, f(m.get(k)!))` | Built-in |
| `union` | const | `platform` | `new Map([...a, ...b])` | Later entries win |
| `remove` | const | `platform` | `next.delete(k)` on a copy | Built-in |
| `removeMany` | const | `platform` | `for (const k of keys) next.delete(k)` | Built-in |
| `setMany` | const | `platform` | `new Map([...m, ...entries])` | Built-in |
| `map` | const | `platform` | `new Map(m.entries().map(([k, v]) => [k, f(v, k)]))` | Iterator helper |
| `flatMap` | const | `platform` | `new Map(m.entries().flatMap(([k, v]) => f(v, k)))` | Iterator helper |
| `forEach` | const | `platform` | `m.forEach((v, k) => …)` or `for…of` | Built-in |
| `reduce` | const | `platform` | `m.entries().reduce((acc, [k, v]) => …, zero)` | Iterator helper |
| `filter` | const | `platform` | `new Map(m.entries().filter(([k, v]) => pred(v, k)))` | Iterator helper |
| `compact` | const | `platform` | `new Map(m.entries().filter(([, v]) => v !== undefined))` | `undefined` replaces `None` |
| `filterMap` | const | `platform` | `flatMap` returning `[]` or `[[k, b]]` | Iterator helper |
| `findFirst` | const | `platform` | `m.entries().find(([k, v]) => pred(v, k))` | Iterator helper |
| `some` | const | `platform` | `m.entries().some(…)` | Iterator helper |
| `every` | const | `platform` | `m.entries().every(…)` | Iterator helper |

## You already have this

An immutable hash-array-mapped trie, for when `new Map(m)` felt too readable.

**The platform already does it** (`platform`, 35)

- `HashMap.HashMap` → `Map<K, V>` / `ReadonlyMap<K, V>`
- `HashMap.HashMap` → `K` and `V` written out, or `M extends Map<infer K, infer V>`
- `HashMap.isHashMap` → `x instanceof Map`
- `HashMap.empty` → `new Map()`
- `HashMap.make` → `new Map([[k, v], …])`
- `HashMap.fromIterable` → `new Map(iterable)`
- `HashMap.isEmpty` → `m.size === 0`
- `HashMap.get` → `m.get(k)` (returns `V | undefined`)
- `HashMap.getUnsafe` → `m.get(k)!` or throw when `undefined`
- `HashMap.has` → `m.has(k)`
- `HashMap.hasBy` → `m.entries().some(([k, v]) => pred(v, k))`
- `HashMap.set` → `new Map(m).set(k, v)` (or `m.set` on a map you own)
- `HashMap.keys` → `m.keys()`
- `HashMap.values` → `m.values()`
- `HashMap.toValues` → `[...m.values()]` / `m.values().toArray()`
- `HashMap.entries` → `m.entries()`
- `HashMap.toEntries` → `[...m]`
- `HashMap.size` → `m.size`
- `HashMap.mutate` → `const next = new Map(m); edit(next);`
- `HashMap.modifyAt` → Read with `get`, then `set` or `delete` on a copy
- `HashMap.modify` → `if (m.has(k)) next.set(k, f(m.get(k)!))`
- `HashMap.union` → `new Map([...a, ...b])`
- `HashMap.remove` → `next.delete(k)` on a copy
- `HashMap.removeMany` → `for (const k of keys) next.delete(k)`
- `HashMap.setMany` → `new Map([...m, ...entries])`
- `HashMap.map` → `new Map(m.entries().map(([k, v]) => [k, f(v, k)]))`
- `HashMap.flatMap` → `new Map(m.entries().flatMap(([k, v]) => f(v, k)))`
- `HashMap.forEach` → `m.forEach((v, k) => …)` or `for…of`
- `HashMap.reduce` → `m.entries().reduce((acc, [k, v]) => …, zero)`
- `HashMap.filter` → `new Map(m.entries().filter(([k, v]) => pred(v, k)))`
- `HashMap.compact` → `new Map(m.entries().filter(([, v]) => v !== undefined))`
- `HashMap.filterMap` → `flatMap` returning `[]` or `[[k, b]]`
- `HashMap.findFirst` → `m.entries().find(([k, v]) => pred(v, k))`
- `HashMap.some` → `m.entries().some(…)`
- `HashMap.every` → `m.entries().every(…)`

**The concept is gone; write this instead** (`not-needed`, 5)

- `HashMap.getHash` → `m.get(k)`
- `HashMap.hasHash` → `m.has(k)`
- `HashMap.beginMutation` → `const draft = new Map(m)`
- `HashMap.endMutation` → Use `draft` as `ReadonlyMap` afterwards
- `HashMap.modifyHash` → `const next = new Map(m); const v = f(m.get(k)); v === undefined ? next.delete(k) : next.set(k, v)`

## Use these instead

Optional, for the day a profiler proves `new Map(m)` is the bottleneck.

- Nothing to install: `Map`, `ReadonlyMap`, `Map.groupBy`, iterator helpers
- [immutable](https://www.npmjs.com/package/immutable): persistent immutable collections. Fits because: structural sharing and value-equal keys if you truly need them; plain synchronous data.

## Notes and gaps

- `Map` covers the API; what is lost is (1) structural key equality and (2) cheap persistent copies. For (1) use primitive or string keys (see Hash). For (2) copy on write is fine at typical sizes; an application that needs large persistent maps takes an immutable-collections library, outside better-effect.
- ES2025 iterator helpers give `map`, `filter`, `some`, `every`, `find`, `reduce`, `forEach`, `toArray` directly on `m.entries()`, `m.keys()`, `m.values()`. `Map.groupBy` builds maps from iterables.
- Lookups return `V | undefined` (no Option type). Use `m.has(k)` first when `undefined` is a valid value.
- Shared mutable state inside ops is a plain `Map` in a closure or a dep (G1 parity: no `Ref`, plain variables); guard cross-`await` read-modify-write with `semaphore` from `@better-effect/sync`.

---
<!-- file: api/packages/effect/HashRing.md -->

# packages/effect/HashRing → better-effect

Upstream purpose: A weighted consistent-hashing ring: add and remove nodes, find the node that owns a given input, and compute a balanced distribution of shards over nodes. Upstream uses it for cluster shard assignment.

Module disposition: out-of-scope → cluster sharding belongs to the platform or a consistent-hashing library (DL-05)

Package fate: see package summary

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HashRing` | interface | `out-of-scope` | `const ring = new lib.HashRing<Node>({ replicas: 100 })` from a consistent-hash library | Cluster sharding is not provided (DL-05) |
| `isHashRing` | const | `out-of-scope` | `x instanceof lib.HashRing` | No runtime brands |
| `make` | const | `out-of-scope` | `const ring = new lib.HashRing<Node>()`; small case: rendezvous hashing, `nodes.toSorted((a, b) => score(key, b) - score(key, a))[0]` | Rendezvous hashing needs no ring at all |
| `addMany` | const | `out-of-scope` | `for (const n of nodes) ring.add(n.id, n.weight)` | Library method |
| `add` | const | `out-of-scope` | `ring.add(node.id, node.weight)` | Library method |
| `remove` | const | `out-of-scope` | `ring.remove(node.id)` | Library method |
| `has` | const | `out-of-scope` | `ring.has(node.id)` | Library method |
| `get` | const | `out-of-scope` | `ring.get(key)` (node or `undefined`) | Library method |
| `getShards` | const | `out-of-scope` | `Array.from({ length: shards }, (_, i) => ring.get(String(i)))`; in production the cluster platform assigns shards | Only meaningful inside a cluster runtime, which better-effect does not ship |

## You already have this

Nine exports to answer "which node gets this key". The cluster they were written for is not coming along.

**Not ours to ship; use this instead** (`out-of-scope`, 9)

- `HashRing.HashRing` → `const ring = new lib.HashRing<Node>({ replicas: 100 })` from a consistent-hash library
- `HashRing.isHashRing` → `x instanceof lib.HashRing`
- `HashRing.make` → `const ring = new lib.HashRing<Node>()`; small case: rendezvous hashing, `nodes.toSorted((a, b) => score(key, b) - score(key, a))[0]`
- `HashRing.addMany` → `for (const n of nodes) ring.add(n.id, n.weight)`
- `HashRing.add` → `ring.add(node.id, node.weight)`
- `HashRing.remove` → `ring.remove(node.id)`
- `HashRing.has` → `ring.has(node.id)`
- `HashRing.get` → `ring.get(key)` (node or `undefined`)
- `HashRing.getShards` → `Array.from({ length: shards }, (_, i) => ring.get(String(i)))`; in production the cluster platform assigns shards

## Use these instead

Use a consistent-hashing library. We are not shipping a cluster in a utility belt.

- Nothing to install: the partition key of your queue, stream or edge platform, when it already shards for you
- [hashring](https://www.npmjs.com/package/hashring): weighted consistent-hash ring (ketama style). Fits because: synchronous lookup `ring.get(key)`; nothing to wrap.
- [consistent-hash](https://www.npmjs.com/package/consistent-hash): small consistent-hash ring with weights. Fits because: plain data structure, Apache-2.0.

## Notes and gaps

- Cluster and sharding are out of core and not reimplemented (G1 parity table, DL-05). Applications that route work by key use what their platform gives them (partition keys of the queue or stream, per-key actor or object ids on the edge platform, the load balancer's consistent hashing) or a small consistent-hash / rendezvous-hash library.
- No recipe is proposed: the structure is synchronous and has no relation to `Op`.

---
<!-- file: api/packages/effect/HashSet.md -->

# packages/effect/HashSet → better-effect

Upstream purpose: An immutable set that compares members by upstream's structural equality, with set algebra and map, filter and fold operations.

Module disposition: platform → `Set` with the ES2025 set methods (`union`, `intersection`, `difference`, `isSubsetOf`) and iterator helpers

Package fate: see package summary

## Exports (20)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HashSet` | interface | `platform` | `Set<T>` / `ReadonlySet<T>` | Built-in |
| `HashSet` | namespace | `platform` | `S extends Set<infer T>` | Type extractor |
| `empty` | const | `platform` | `new Set()` | Built-in |
| `make` | const | `platform` | `new Set([a, b, c])` | Built-in |
| `fromIterable` | const | `platform` | `new Set(iterable)` | Built-in |
| `isHashSet` | const | `platform` | `x instanceof Set` | Built-in |
| `add` | const | `platform` | `new Set(s).add(v)` (or `s.add` on a set you own) | Copy on write |
| `has` | const | `platform` | `s.has(v)` | Built-in |
| `remove` | const | `platform` | `const next = new Set(s); next.delete(v)` | Copy on write |
| `size` | const | `platform` | `s.size` | Built-in |
| `isEmpty` | const | `platform` | `s.size === 0` | Built-in |
| `union` | const | `platform` | `a.union(b)` | ES2025 set method |
| `intersection` | const | `platform` | `a.intersection(b)` | ES2025 set method |
| `difference` | const | `platform` | `a.difference(b)` | ES2025 set method |
| `isSubset` | const | `platform` | `a.isSubsetOf(b)` | ES2025 set method |
| `map` | const | `platform` | `new Set(s.values().map(f))` | Iterator helper |
| `filter` | const | `platform` | `new Set(s.values().filter(pred))` | Iterator helper |
| `some` | const | `platform` | `s.values().some(pred)` | Iterator helper |
| `every` | const | `platform` | `s.values().every(pred)` | Iterator helper |
| `reduce` | const | `platform` | `s.values().reduce(f, zero)` | Iterator helper |

## You already have this

**The platform already does it** (`platform`, 20)

- `HashSet.HashSet` → `Set<T>` / `ReadonlySet<T>`
- `HashSet.HashSet` → `S extends Set<infer T>`
- `HashSet.empty` → `new Set()`
- `HashSet.make` → `new Set([a, b, c])`
- `HashSet.fromIterable` → `new Set(iterable)`
- `HashSet.isHashSet` → `x instanceof Set`
- `HashSet.add` → `new Set(s).add(v)` (or `s.add` on a set you own)
- `HashSet.has` → `s.has(v)`
- `HashSet.remove` → `const next = new Set(s); next.delete(v)`
- `HashSet.size` → `s.size`
- `HashSet.isEmpty` → `s.size === 0`
- `HashSet.union` → `a.union(b)`
- `HashSet.intersection` → `a.intersection(b)`
- `HashSet.difference` → `a.difference(b)`
- `HashSet.isSubset` → `a.isSubsetOf(b)`
- `HashSet.map` → `new Set(s.values().map(f))`
- `HashSet.filter` → `new Set(s.values().filter(pred))`
- `HashSet.some` → `s.values().some(pred)`
- `HashSet.every` → `s.values().every(pred)`
- `HashSet.reduce` → `s.values().reduce(f, zero)`

## Use these instead

Optional, same story as HashMap.

- Nothing to install: `Set` with `union`, `intersection`, `difference`, `isSubsetOf` (ES2025)
- [immutable](https://www.npmjs.com/package/immutable): persistent immutable collections. Fits because: structural sharing and value-equal members if you truly need them.

## Notes and gaps

- Same trade-off as HashMap: members compare by `Set` identity rules, so sets of objects need ids or string keys. The ES2025 set methods return new sets, which gives the immutable style without a library.
- `ReadonlySet<T>` in signatures keeps callers from mutating a shared set.

---
<!-- file: api/packages/effect/IgnoreFile.md -->

# packages/effect/IgnoreFile → better-effect

Upstream purpose: Parses the text of `.gitignore` and `.dockerignore` files into path filters that say whether a path is ignored, with a typed error for patterns Docker rejects.

Module disposition: out-of-scope → an ignore-file parsing library chosen by the application

Package fate: see package summary

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ParseError` | class | `out-of-scope` | App-defined `NamedError('InvalidIgnorePattern')<{ line: number; pattern: string }>` if it must be handled | Not a library error; `@better-effect/schema` `ParseError` is unrelated |
| `gitignore` | const | `out-of-scope` | `const isIgnored = lib.gitignore(text); isIgnored('dist/app.js')` from an ignore-rules library | Returns a predicate `(path) => boolean` |
| `dockerignore` | const | `out-of-scope` | `const isIgnored = lib.dockerignore(text); isIgnored('node_modules/x')` from an ignore-rules library | The two dialects differ; pick a library that states which it implements |

## You already have this

A `.dockerignore` parser in the standard library. Of an effect system.

**Not ours to ship; use this instead** (`out-of-scope`, 3)

- `IgnoreFile.ParseError` → App-defined `NamedError('InvalidIgnorePattern')<{ line: number; pattern: string }>` if it must be handled
- `IgnoreFile.gitignore` → `const isIgnored = lib.gitignore(text); isIgnored('dist/app.js')` from an ignore-rules library
- `IgnoreFile.dockerignore` → `const isIgnored = lib.dockerignore(text); isIgnored('node_modules/x')` from an ignore-rules library

## Use these instead

Ignore-file dialects are subtle enough to deserve a dedicated package. They have one each.

- [ignore](https://www.npmjs.com/package/ignore): `.gitignore` rules matcher (the one linters and formatters use). Fits because: pure function `ig.ignores(path)`; no I/O, no async.
- [@balena/dockerignore](https://www.npmjs.com/package/@balena/dockerignore): `.dockerignore` rules matcher following Docker semantics. Fits because: same shape as `ignore`, with the Docker differences handled.

## Notes and gaps

- Tooling-specific parsing with no link to typed errors, deps or cancellation; not in G2 and not proposed. Tools built on better-effect that need it take a small ignore-rules library (gitignore semantics) and call it from plain code.
- If a caller must handle an invalid pattern, wrap the library's throw once: `mapError` to an app-defined `NamedError('InvalidIgnorePattern')`.

---
<!-- file: api/packages/effect/Inspectable.md -->

# packages/effect/Inspectable → better-effect

Upstream purpose: The convention upstream objects follow to print themselves: a `toJSON` method, a string form and the Node inspect hook, plus a base class and helpers that apply the convention to unknown values (with redaction support).

Module disposition: platform → `toJSON()`, `toString()` and `Symbol.for('nodejs.util.inspect.custom')` implemented directly where wanted

Package fate: see package summary

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NodeInspectSymbol` | const | `platform` | `Symbol.for('nodejs.util.inspect.custom')` (also `util.inspect.custom`) | Built-in registry symbol |
| `NodeInspectSymbol` | type | `platform` | `typeof util.inspect.custom` | Built-in |
| `Inspectable` | interface | `platform` | A class that defines `toJSON()` and optionally the inspect hook | No library interface |
| `toJson` | const | `platform` | `JSON.parse(JSON.stringify(value))` or the value's own `toJSON()` | Built-in |
| `toStringUnknown` | const | `platform` | `typeof v === 'string' ? v : util.inspect(v)` / `JSON.stringify(v)` | Built-in |
| `BaseProto` | const | `not-needed` | `class Money { toJSON() { return { amount: this.amount, currency: this.currency }; } }` | No shared prototype objects; plain classes |
| `Class` | class | `not-needed` | `class Money { toJSON() { return { amount: this.amount, currency: this.currency }; } }` | No base class to extend (C-07 keeps class patterns simple) |

## You already have this

A protocol for printing objects. `toJSON()` has been in the language since ES5.

**The platform already does it** (`platform`, 5)

- `Inspectable.NodeInspectSymbol` → `Symbol.for('nodejs.util.inspect.custom')` (also `util.inspect.custom`)
- `Inspectable.NodeInspectSymbol` → `typeof util.inspect.custom`
- `Inspectable.Inspectable` → A class that defines `toJSON()` and optionally the inspect hook
- `Inspectable.toJson` → `JSON.parse(JSON.stringify(value))` or the value's own `toJSON()`
- `Inspectable.toStringUnknown` → `typeof v === 'string' ? v : util.inspect(v)` / `JSON.stringify(v)`

**The concept is gone; write this instead** (`not-needed`, 2)

- `Inspectable.BaseProto` → `class Money { toJSON() { return { amount: this.amount, currency: this.currency }; } }`
- `Inspectable.Class` → `class Money { toJSON() { return { amount: this.amount, currency: this.currency }; } }`

## Use these instead

Nothing to install.

- Nothing to install: `toJSON()`, `toString()`, `Symbol.for("nodejs.util.inspect.custom")`, `util.inspect`

## Notes and gaps

- better-effect values are plain objects and classes; they print well without a protocol. `NamedError` errors are ordinary classes with fields, so `JSON.stringify`, `console.log` and error trackers show them as-is (DL-27).
- Redaction of secrets in output is handled where the value is logged (application logger or OTel attribute processors), not by a library-wide print protocol. A `Redacted`-style wrapper is discussed with that module (other batch).

---
<!-- file: api/packages/effect/Iterable.md -->

# packages/effect/Iterable → better-effect

Upstream purpose: Lazy operations over any `Iterable`: constructors (ranges, repetition, unfold), slicing, searching, zipping, grouping, mapping, filtering (including Option and Result aware variants), folding and cartesian products.

Module disposition: platform → ES2025 iterator helpers (`Iterator.from(x).map/filter/take/drop/flatMap/some/every/find/reduce/forEach/toArray`), `Iterator.concat`, and short generator functions for the rest

Package fate: see package summary

## Exports (50)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `makeBy` | const | `platform` | `Array.from({ length: n }, (_, i) => f(i))`; a generator for the unbounded case | Built-in |
| `range` | const | `platform` | `Array.from({ length: end - start + 1 }, (_, i) => start + i)`; a generator when lazy | `Iterator.range` proposal not shipped yet |
| `replicate` | const | `platform` | `Array(n).fill(value)` | Built-in |
| `repeat` | const | `platform` | `function* repeat<T>(it: Iterable<T>, n: number) { for (let i = 0; i < n; i++) yield* it; }` | Three lines |
| `forever` | const | `platform` | `function* forever<T>(it: Iterable<T>) { while (true) yield* it; }` | Consumer stops with `take` or `break` |
| `fromRecord` | const | `platform` | `Object.entries(record)` | Built-in |
| `prepend` | const | `platform` | `Iterator.concat([x], it)` or `[x, ...it]` | Iterator sequencing |
| `prependAll` | const | `platform` | `Iterator.concat(prefix, it)` | Iterator sequencing |
| `append` | const | `platform` | `Iterator.concat(it, [x])` | Iterator sequencing |
| `appendAll` | const | `platform` | `Iterator.concat(a, b)` | Iterator sequencing |
| `scan` | const | `platform` | `function* scan<A, B>(it: Iterable<A>, b: B, f: (b: B, a: A) => B) { yield b; for (const a of it) yield (b = f(b, a)); }` | Four lines |
| `isEmpty` | const | `platform` | `it[Symbol.iterator]().next().done === true` | One-liner |
| `size` | const | `platform` | `Iterator.from(it).reduce((n) => n + 1, 0)`; `.length` / `.size` on collections | Iterator helper |
| `head` | const | `platform` | `const [first] = it` (value or `undefined`) | No Option type |
| `headUnsafe` | const | `platform` | `const [first] = it; if (first === undefined) throw new Error('empty')` | Explicit throw |
| `take` | const | `platform` | `Iterator.from(it).take(n)` | Iterator helper |
| `takeWhile` | const | `platform` | `function* takeWhile<T>(it: Iterable<T>, p: (x: T) => boolean) { for (const x of it) { if (!p(x)) return; yield x; } }` | No built-in `takeWhile` |
| `drop` | const | `platform` | `Iterator.from(it).drop(n)` | Iterator helper |
| `findFirst` | const | `platform` | `Iterator.from(it).find(pred)` | Iterator helper |
| `findLast` | const | `platform` | `[...it].findLast(pred)` | Array method |
| `zip` | const | `platform` | `function* zip<A, B>(a: Iterable<A>, b: Iterable<B>) { const ib = b[Symbol.iterator](); for (const x of a) { const y = ib.next(); if (y.done) return; yield [x, y.value] as const; } }` | Joint-iteration proposal in progress |
| `zipWith` | const | `platform` | `Iterator.from(zip(a, b)).map(([x, y]) => f(x, y))` with the `zip` generator above | Same |
| `intersperse` | const | `platform` | `function* intersperse<T>(it: Iterable<T>, sep: T) { let first = true; for (const x of it) { if (!first) yield sep; first = false; yield x; } }` | Four lines |
| `containsWith` | const | `platform` | `Iterator.from(it).some((x) => same(x, value))` | Iterator helper |
| `contains` | const | `platform` | `Iterator.from(it).some((x) => x === value)`; `arr.includes(value)` | `===` semantics; no structural equality |
| `chunksOf` | const | `platform` | `function* chunksOf<T>(it: Iterable<T>, n: number) { let buf: T[] = []; for (const x of it) { buf.push(x); if (buf.length === n) { yield buf; buf = []; } } if (buf.length) yield buf; }` | Chunking proposal in progress |
| `groupWith` | const | `platform` | `function* groupWith<T>(it: Iterable<T>, same: (a: T, b: T) => boolean) { let g: T[] = []; for (const x of it) { if (g.length && !same(g.at(-1)!, x)) { yield g; g = []; } g.push(x); } if (g.length) yield g; }` | Six lines |
| `group` | const | `platform` | `groupWith(it, (a, b) => a === b)` with the generator above | Same |
| `groupBy` | const | `platform` | `Object.groupBy(it, f)` / `Map.groupBy(it, f)` | Built-in |
| `empty` | const | `platform` | `[]` | Built-in |
| `of` | const | `platform` | `[x]` | Built-in |
| `map` | const | `platform` | `Iterator.from(it).map(f)` | Iterator helper |
| `flatMap` | const | `platform` | `Iterator.from(it).flatMap(f)` | Iterator helper |
| `flatten` | const | `platform` | `Iterator.from(it).flatMap((x) => x)` | Iterator helper |
| `filterMap` | const | `platform` | `Iterator.from(it).flatMap((x) => { const y = f(x); return y === undefined ? [] : [y]; })` | `undefined` replaces the rejected case |
| `filterMapWhile` | const | `platform` | `function* filterMapWhile<A, B>(it: Iterable<A>, f: (a: A) => B \\| undefined) { for (const a of it) { const b = f(a); if (b === undefined) return; yield b; } }` | Four lines |
| `getSomes` | const | `platform` | `Iterator.from(it).filter((x) => x !== undefined)` | No Option type |
| `getFailures` | const | `platform` | `Iterator.from(results).filter((r) => r.kind !== 'ok').map((r) => r.error)` | On better-effect `Result` |
| `getSuccesses` | const | `platform` | `Iterator.from(results).filter((r) => r.kind === 'ok').map((r) => r.value)` | On better-effect `Result` |
| `filter` | const | `platform` | `Iterator.from(it).filter(pred)` | Iterator helper; type-guard predicates narrow |
| `flatMapNullishOr` | const | `platform` | `Iterator.from(it).map(f).filter((x) => x != null)` | Iterator helper |
| `some` | const | `platform` | `Iterator.from(it).some(pred)` | Iterator helper |
| `unfold` | const | `platform` | `function* unfold<S, A>(s: S, f: (s: S) => [A, S] \\| undefined) { for (let r = f(s); r; r = f(r[1])) yield r[0]; }` | Four lines |
| `forEach` | const | `platform` | `for (const x of it) …` | Language statement |
| `reduce` | const | `platform` | `Iterator.from(it).reduce(f, zero)` | Iterator helper |
| `dedupeAdjacentWith` | const | `platform` | `function* dedupe<T>(it: Iterable<T>, same: (a: T, b: T) => boolean) { let prev: [T] \\| undefined; for (const x of it) { if (!prev \\|\\| !same(prev[0], x)) yield x; prev = [x]; } }` | Four lines |
| `dedupeAdjacent` | const | `platform` | `dedupe(it, (a, b) => a === b)` with the generator above | Same |
| `cartesianWith` | const | `platform` | `function* cartesianWith<A, B, C>(as: Iterable<A>, bs: Iterable<B>, f: (a: A, b: B) => C) { for (const a of as) for (const b of bs) yield f(a, b); }` | Three lines |
| `cartesian` | const | `platform` | `function* cartesian<A, B>(as: Iterable<A>, bs: Iterable<B>) { for (const a of as) for (const b of bs) yield [a, b] as const; }` | Same |
| `countBy` | const | `platform` | `Iterator.from(it).reduce((n, x) => n + (pred(x) ? 1 : 0), 0)` | Iterator helper |

## You already have this

Fifty lazy iterable helpers. ES2025 shipped the popular ones; the rest are four-line generators.

**The platform already does it** (`platform`, 50)

- `Iterable.makeBy` → `Array.from({ length: n }, (_, i) => f(i))`; a generator for the unbounded case
- `Iterable.range` → `Array.from({ length: end - start + 1 }, (_, i) => start + i)`; a generator when lazy
- `Iterable.replicate` → `Array(n).fill(value)`
- `Iterable.repeat` → `function* repeat<T>(it: Iterable<T>, n: number) { for (let i = 0; i < n; i++) yield* it; }`
- `Iterable.forever` → `function* forever<T>(it: Iterable<T>) { while (true) yield* it; }`
- `Iterable.fromRecord` → `Object.entries(record)`
- `Iterable.prepend` → `Iterator.concat([x], it)` or `[x, ...it]`
- `Iterable.prependAll` → `Iterator.concat(prefix, it)`
- `Iterable.append` → `Iterator.concat(it, [x])`
- `Iterable.appendAll` → `Iterator.concat(a, b)`
- `Iterable.scan` → `function* scan<A, B>(it: Iterable<A>, b: B, f: (b: B, a: A) => B) { yield b; for (const a of it) yield (b = f(b, a)); }`
- `Iterable.isEmpty` → `it[Symbol.iterator]().next().done === true`
- `Iterable.size` → `Iterator.from(it).reduce((n) => n + 1, 0)`; `.length` / `.size` on collections
- `Iterable.head` → `const [first] = it` (value or `undefined`)
- `Iterable.headUnsafe` → `const [first] = it; if (first === undefined) throw new Error('empty')`
- `Iterable.take` → `Iterator.from(it).take(n)`
- `Iterable.takeWhile` → `function* takeWhile<T>(it: Iterable<T>, p: (x: T) => boolean) { for (const x of it) { if (!p(x)) return; yield x; } }`
- `Iterable.drop` → `Iterator.from(it).drop(n)`
- `Iterable.findFirst` → `Iterator.from(it).find(pred)`
- `Iterable.findLast` → `[...it].findLast(pred)`
- `Iterable.zip` → `function* zip<A, B>(a: Iterable<A>, b: Iterable<B>) { const ib = b[Symbol.iterator](); for (const x of a) { const y = ib.next(); if (y.done) return; yield [x, y.value] as const; } }`
- `Iterable.zipWith` → `Iterator.from(zip(a, b)).map(([x, y]) => f(x, y))` with the `zip` generator above
- `Iterable.intersperse` → `function* intersperse<T>(it: Iterable<T>, sep: T) { let first = true; for (const x of it) { if (!first) yield sep; first = false; yield x; } }`
- `Iterable.containsWith` → `Iterator.from(it).some((x) => same(x, value))`
- `Iterable.contains` → `Iterator.from(it).some((x) => x === value)`; `arr.includes(value)`
- `Iterable.chunksOf` → `function* chunksOf<T>(it: Iterable<T>, n: number) { let buf: T[] = []; for (const x of it) { buf.push(x); if (buf.length === n) { yield buf; buf = []; } } if (buf.length) yield buf; }`
- `Iterable.groupWith` → `function* groupWith<T>(it: Iterable<T>, same: (a: T, b: T) => boolean) { let g: T[] = []; for (const x of it) { if (g.length && !same(g.at(-1)!, x)) { yield g; g = []; } g.push(x); } if (g.length) yield g; }`
- `Iterable.group` → `groupWith(it, (a, b) => a === b)` with the generator above
- `Iterable.groupBy` → `Object.groupBy(it, f)` / `Map.groupBy(it, f)`
- `Iterable.empty` → `[]`
- `Iterable.of` → `[x]`
- `Iterable.map` → `Iterator.from(it).map(f)`
- `Iterable.flatMap` → `Iterator.from(it).flatMap(f)`
- `Iterable.flatten` → `Iterator.from(it).flatMap((x) => x)`
- `Iterable.filterMap` → `Iterator.from(it).flatMap((x) => { const y = f(x); return y === undefined ? [] : [y]; })`
- `Iterable.filterMapWhile` → `function* filterMapWhile<A, B>(it: Iterable<A>, f: (a: A) => B \| undefined) { for (const a of it) { const b = f(a); if (b === undefined) return; yield b; } }`
- `Iterable.getSomes` → `Iterator.from(it).filter((x) => x !== undefined)`
- `Iterable.getFailures` → `Iterator.from(results).filter((r) => r.kind !== 'ok').map((r) => r.error)`
- `Iterable.getSuccesses` → `Iterator.from(results).filter((r) => r.kind === 'ok').map((r) => r.value)`
- `Iterable.filter` → `Iterator.from(it).filter(pred)`
- `Iterable.flatMapNullishOr` → `Iterator.from(it).map(f).filter((x) => x != null)`
- `Iterable.some` → `Iterator.from(it).some(pred)`
- `Iterable.unfold` → `function* unfold<S, A>(s: S, f: (s: S) => [A, S] \| undefined) { for (let r = f(s); r; r = f(r[1])) yield r[0]; }`
- `Iterable.forEach` → `for (const x of it) …`
- `Iterable.reduce` → `Iterator.from(it).reduce(f, zero)`
- `Iterable.dedupeAdjacentWith` → `function* dedupe<T>(it: Iterable<T>, same: (a: T, b: T) => boolean) { let prev: [T] \| undefined; for (const x of it) { if (!prev \|\| !same(prev[0], x)) yield x; prev = [x]; } }`
- `Iterable.dedupeAdjacent` → `dedupe(it, (a, b) => a === b)` with the generator above
- `Iterable.cartesianWith` → `function* cartesianWith<A, B, C>(as: Iterable<A>, bs: Iterable<B>, f: (a: A, b: B) => C) { for (const a of as) for (const b of bs) yield f(a, b); }`
- `Iterable.cartesian` → `function* cartesian<A, B>(as: Iterable<A>, bs: Iterable<B>) { for (const a of as) for (const b of bs) yield [a, b] as const; }`
- `Iterable.countBy` → `Iterator.from(it).reduce((n, x) => n + (pred(x) ? 1 : 0), 0)`

## Use these instead

Nothing to install. The language caught up.

- Nothing to install: `Iterator.from`, iterator helpers (`map`, `filter`, `take`, `drop`, `flatMap`, `reduce`, `some`, `every`, `find`, `toArray`), `Iterator.concat`, generator functions

## Notes and gaps

- Iterator helpers are lazy and built in on every runtime in C-02's list, so no better-effect module is needed (DL-03). Start a chain with `Iterator.from(iterable)` or with a collection's own iterator (`arr.values()`, `map.entries()`).
- Operations without a built-in today (zip, chunking, scan, intersperse, adjacent de-duplication, cartesian product) are generator functions of three to six lines; TC39 proposals for joint iteration (`Iterator.zip`) and chunking are in progress and replace the hand-written versions when engines ship them. better-effect does not ship a helper pack: that would restart the "standard library for everything" problem (RC-3).
- Option- and Result-aware variants become `undefined` checks and `r.kind === 'ok'` checks.
- Async sequences are a different module: `@better-effect/stream` over `AsyncIterable` with `signal` and backpressure.
- Sketch (example only): `function* chunksOf<T>(it: Iterable<T>, n: number) { let buf: T[] = []; for (const x of it) { buf.push(x); if (buf.length === n) { yield buf; buf = []; } } if (buf.length) yield buf; }`

---
<!-- file: api/packages/effect/JsonPatch.md -->

# packages/effect/JsonPatch → better-effect

Upstream purpose: Computes a structural patch between two JSON values and applies a list of patch operations (a subset of JSON Patch) to a JSON document.

Module disposition: standard → RFC 6902 JSON Patch through a JSON Patch library chosen by the application

Package fate: see package summary

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `JsonPatchOperation` | type | `standard` | RFC 6902 operation object (`{ op, path, value? , from? }`) as typed by the chosen library | Upstream supports a subset of operations; the RFC has six |
| `JsonPatch` | type | `standard` | `type JsonPatch = Array<{ op: 'add' \\| 'remove' \\| 'replace' \\| 'move' \\| 'copy' \\| 'test'; path: string; value?: unknown; from?: string }>` | Plain JSON |
| `get` | function | `standard` | `const patch = lib.compare(oldValue, newValue)` from an RFC 6902 library | Diffing is not part of the RFC; libraries differ in the patches they produce |
| `apply` | function | `standard` | `const next = lib.applyPatch(structuredClone(doc), patch)` from an RFC 6902 library | Check whether it mutates or returns a copy |

## You already have this

RFC 6902 has been final since 2013. Any library that implements it will do.

**A standard already covers it** (`standard`, 4)

- `JsonPatch.JsonPatchOperation` → RFC 6902 operation object (`{ op, path, value? , from? }`) as typed by the chosen library
- `JsonPatch.JsonPatch` → `type JsonPatch = Array<{ op: 'add' \| 'remove' \| 'replace' \| 'move' \| 'copy' \| 'test'; path: string; value?: unknown; from?: string }>`
- `JsonPatch.get` → `const patch = lib.compare(oldValue, newValue)` from an RFC 6902 library
- `JsonPatch.apply` → `const next = lib.applyPatch(structuredClone(doc), patch)` from an RFC 6902 library

## Use these instead

An RFC from 2013, reimplemented once more.

- [fast-json-patch](https://www.npmjs.com/package/fast-json-patch): RFC 6902 apply, validate and diff. Fits because: plain functions on plain JSON; widely used.
- [rfc6902](https://www.npmjs.com/package/rfc6902): RFC 6902 apply and diff with TypeScript types. Fits because: small, typed, no dependencies.

## Notes and gaps

- JSON Patch is an IETF standard with several small ecosystem implementations; better-effect adds nothing to it (DL-03). Upstream ships its own because its schema and differ modules use it internally; better-effect has neither.
- Applying an untrusted patch can fail; if a caller must handle that, wrap the library call once and map its throw to an app-defined `NamedError('PatchRejected')`.

---
<!-- file: api/packages/effect/JsonPointer.md -->

# packages/effect/JsonPointer → better-effect

Upstream purpose: Escapes and unescapes JSON Pointer reference tokens and converts between token arrays and the URI-fragment form used in `$ref` values.

Module disposition: standard → RFC 6901 JSON Pointer; two `replaceAll` calls or the JSON Patch / JSON Schema library's pointer helper

Package fate: see package summary

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `escapeToken` | function | `standard` | `token.replaceAll('~', '~0').replaceAll('/', '~1')` (RFC 6901 section 3) | Order matters |
| `unescapeToken` | function | `standard` | `token.replaceAll('~1', '/').replaceAll('~0', '~')` | Order matters |
| `formatUriFragmentToken` | function | `standard` | `encodeURIComponent(escaped)` | RFC 6901 section 6 |
| `decodeUriFragment` | function | `standard` | `decodeURIComponent(fragment)` | Built-in does the percent-decoding |
| `parseUriFragment` | function | `standard` | Strip `#`, split on `/`, `decodeURIComponent`, unescape each token | Three lines, or the library's parser |
| `formatUriFragment` | function | `standard` | `'#/' + tokens.map(escape).map(encodeURIComponent).join('/')` | One line, or the library's formatter |

## You already have this

Two `replaceAll` calls, promoted to a module.

**A standard already covers it** (`standard`, 6)

- `JsonPointer.escapeToken` → `token.replaceAll('~', '~0').replaceAll('/', '~1')` (RFC 6901 section 3)
- `JsonPointer.unescapeToken` → `token.replaceAll('~1', '/').replaceAll('~0', '~')`
- `JsonPointer.formatUriFragmentToken` → `encodeURIComponent(escaped)`
- `JsonPointer.decodeUriFragment` → `decodeURIComponent(fragment)`
- `JsonPointer.parseUriFragment` → Strip `#`, split on `/`, `decodeURIComponent`, unescape each token
- `JsonPointer.formatUriFragment` → `'#/' + tokens.map(escape).map(encodeURIComponent).join('/')`

## Use these instead

Two string replacements with an RFC number.

- Nothing to install: `String.prototype.replaceAll`, `encodeURIComponent` / `decodeURIComponent`
- [@hyperjump/json-pointer](https://www.npmjs.com/package/@hyperjump/json-pointer): RFC 6901 get, set and parse. Fits because: small, maintained, plain functions.
- [jsonpointer](https://www.npmjs.com/package/jsonpointer): RFC 6901 get and set. Fits because: tiny and stable.

## Notes and gaps

- The escaping rule is tiny (`~` ↔ `~0`, `/` ↔ `~1`, plus percent-encoding in the fragment form). Applications that need it usually already have it inside their JSON Patch or JSON Schema library. `@better-effect/schema` does not need pointers: Standard Schema issues carry a `path` array.

---
<!-- file: api/packages/effect/JsonSchema.md -->

# packages/effect/JsonSchema → better-effect

Upstream purpose: Types for JSON Schema nodes and documents in several dialects, and converters that normalise Draft-07, Draft 2020-12 and OpenAPI 3.0/3.1 schemas to one canonical form and back, including definition extraction and `$ref` rewriting for OpenAPI components.

Module disposition: standard → JSON Schema Draft 2020-12 emitted by the Standard Schema validator; dialect conversion is out of scope

Package fate: see package summary

## Exports (23)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `JsonSchema` | interface | `standard` | A JSON Schema 2020-12 object (`Record<string, unknown>` or the type exported by the validator) | No better-effect type |
| `FromOpenApiOptions` | interface | `out-of-scope` | The options object of the conversion call, e.g. `lib.fromOpenApi(schema, { definitions })` | Dialect conversion is not provided |
| `Dialect` | type | `standard` | `schema.$schema` (the URI names the dialect) | No dialect enum |
| `Type` | type | `standard` | `'string' \\| 'number' \\| 'integer' \\| 'boolean' \\| 'object' \\| 'array' \\| 'null'` | Defined by the specification |
| `Definitions` | interface | `standard` | `schema.$defs` | Defined by the specification |
| `Document` | interface | `standard` | `{ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', $defs: { … } }` | No wrapper type |
| `MultiDocument` | interface | `out-of-scope` | `{ components: { schemas: Record<string, object> } }` assembled by the HTTP framework's OpenAPI tooling | Several roots sharing definitions is an OpenAPI concern |
| `META_SCHEMA_URI_DRAFT_04` | const | `standard` | `'http://json-schema.org/draft-04/schema#'` | Constant from the specification |
| `META_SCHEMA_URI_DRAFT_07` | const | `standard` | `'http://json-schema.org/draft-07/schema#'` | Same |
| `META_SCHEMA_URI_DRAFT_2020_12` | const | `standard` | `'https://json-schema.org/draft/2020-12/schema'` | Same |
| `fromSchemaDraft07` | function | `out-of-scope` | `lib.upgrade(schema, { from: 'draft-07', to: '2020-12' })` from a JSON Schema migration library | Dialect conversion is not provided |
| `fromSchemaDraft2020_12` | function | `out-of-scope` | `const doc = schema` (use the document as it is) | 2020-12 is the working dialect |
| `fromSchemaOpenApi3_1` | function | `out-of-scope` | `const doc = openapi.components.schemas.User` (3.1 schemas are 2020-12 already) | OpenAPI 3.1 schemas are already 2020-12 based |
| `fromSchemaOpenApi3_0` | function | `out-of-scope` | `lib.openapi30to31(document)` from an OpenAPI conversion library | Dialect conversion is not provided |
| `toDocumentDraft07` | function | `out-of-scope` | `validatorLib.toJSONSchema(schema, { target: 'draft-07' })` (the validator's own emitter) | Many emitters take a target-dialect option |
| `toDocumentDraft07WithDefinitionsPath` | function | `out-of-scope` | `validatorLib.toJSONSchema(schema, { target: 'draft-07', definitionsPath: 'definitions' })` where the emitter has the option; else rewrite `$ref` strings with `JSON.stringify` + `replaceAll` | Same |
| `toDocumentDraft04` | function | `out-of-scope` | `lib.downgrade(schema, { to: 'draft-04' })` from a JSON Schema migration library | Same |
| `toMultiDocumentOpenApi3_1` | function | `out-of-scope` | `app.doc('/openapi.json', { openapi: '3.1.0', info })` (the HTTP framework's OpenAPI generator) | HTTP is a recipe area (DL-05) |
| `toMultiDocumentComponents` | function | `out-of-scope` | `const components = { schemas: { User: userJsonSchema, Order: orderJsonSchema } }` | Same |
| `VALID_OPEN_API_COMPONENTS_SCHEMAS_KEY_REGEXP` | const | `out-of-scope` | `/^[a-zA-Z0-9._-]+$/` (OpenAPI component-name rule) inside the OpenAPI tooling | Constant from the OpenAPI specification |
| `sanitizeOpenApiComponentsSchemasKey` | function | `out-of-scope` | `name.replace(/[^a-zA-Z0-9._-]/g, '_')` | Same |
| `getReferenceKey` | function | `out-of-scope` | `ref.split('/').at(-1)` plus pointer unescape | Internal helper of OpenAPI tooling |
| `rewriteRefs` | function | `out-of-scope` | `JSON.parse(JSON.stringify(schema).replaceAll('"#/$defs/', '"#/components/schemas/'))` | Same |

## You already have this

Converting between JSON Schema drafts is a real job. It is the job of the tool that emits the schema.

**A standard already covers it** (`standard`, 8)

- `JsonSchema.JsonSchema` → A JSON Schema 2020-12 object (`Record<string, unknown>` or the type exported by the validator)
- `JsonSchema.Dialect` → `schema.$schema` (the URI names the dialect)
- `JsonSchema.Type` → `'string' \| 'number' \| 'integer' \| 'boolean' \| 'object' \| 'array' \| 'null'`
- `JsonSchema.Definitions` → `schema.$defs`
- `JsonSchema.Document` → `{ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', $defs: { … } }`
- `JsonSchema.META_SCHEMA_URI_DRAFT_04` → `'http://json-schema.org/draft-04/schema#'`
- `JsonSchema.META_SCHEMA_URI_DRAFT_07` → `'http://json-schema.org/draft-07/schema#'`
- `JsonSchema.META_SCHEMA_URI_DRAFT_2020_12` → `'https://json-schema.org/draft/2020-12/schema'`

**Not ours to ship; use this instead** (`out-of-scope`, 15)

- `JsonSchema.FromOpenApiOptions` → The options object of the conversion call, e.g. `lib.fromOpenApi(schema, { definitions })`
- `JsonSchema.MultiDocument` → `{ components: { schemas: Record<string, object> } }` assembled by the HTTP framework's OpenAPI tooling
- `JsonSchema.fromSchemaDraft07` → `lib.upgrade(schema, { from: 'draft-07', to: '2020-12' })` from a JSON Schema migration library
- `JsonSchema.fromSchemaDraft2020_12` → `const doc = schema` (use the document as it is)
- `JsonSchema.fromSchemaOpenApi3_1` → `const doc = openapi.components.schemas.User` (3.1 schemas are 2020-12 already)
- `JsonSchema.fromSchemaOpenApi3_0` → `lib.openapi30to31(document)` from an OpenAPI conversion library
- `JsonSchema.toDocumentDraft07` → `validatorLib.toJSONSchema(schema, { target: 'draft-07' })` (the validator's own emitter)
- `JsonSchema.toDocumentDraft07WithDefinitionsPath` → `validatorLib.toJSONSchema(schema, { target: 'draft-07', definitionsPath: 'definitions' })` where the emitter has the option; else rewrite `$ref` strings with `JSON.stringify` + `replaceAll`
- `JsonSchema.toDocumentDraft04` → `lib.downgrade(schema, { to: 'draft-04' })` from a JSON Schema migration library
- `JsonSchema.toMultiDocumentOpenApi3_1` → `app.doc('/openapi.json', { openapi: '3.1.0', info })` (the HTTP framework's OpenAPI generator)
- `JsonSchema.toMultiDocumentComponents` → `const components = { schemas: { User: userJsonSchema, Order: orderJsonSchema } }`
- `JsonSchema.VALID_OPEN_API_COMPONENTS_SCHEMAS_KEY_REGEXP` → `/^[a-zA-Z0-9._-]+$/` (OpenAPI component-name rule) inside the OpenAPI tooling
- `JsonSchema.sanitizeOpenApiComponentsSchemasKey` → `name.replace(/[^a-zA-Z0-9._-]/g, '_')`
- `JsonSchema.getReferenceKey` → `ref.split('/').at(-1)` plus pointer unescape
- `JsonSchema.rewriteRefs` → `JSON.parse(JSON.stringify(schema).replaceAll('"#/$defs/', '"#/components/schemas/'))`

## Use these instead

A JSON Schema dialect converter, kept next to the fiber runtime for safekeeping.

- [@standard-schema/spec](https://www.npmjs.com/package/@standard-schema/spec): Standard Schema and its JSON Schema companion types. Fits because: the contract `@better-effect/schema` consumes; the validator emits the JSON Schema.
- [ajv](https://www.npmjs.com/package/ajv): JSON Schema validator for Draft-07 / 2019-09 / 2020-12. Fits because: for validating documents against schemas you receive.
- [@openapi-contrib/openapi-schema-to-json-schema](https://www.npmjs.com/package/@openapi-contrib/openapi-schema-to-json-schema): OpenAPI 3.0 schema to JSON Schema conversion. Fits because: covers the one dialect gap that really bites.

## Notes and gaps

- better-effect owns no schema model (DL-03): `@better-effect/schema` adapts any Standard Schema v1 validator to `Op`. Where a JSON Schema is needed (OpenAPI documents, LLM tool definitions, config docs), it comes from the validator's own emitter, or from the Standard Schema project's JSON Schema companion interface where the validator implements it.
- Converting between dialects and assembling OpenAPI `components.schemas` is the job of the HTTP framework's OpenAPI integration or a JSON Schema conversion library. The the `airlocks/` recipes (DL-05) HTTP recipes (Hono, Fastify, oRPC) pass schemas through to those frameworks unchanged.
- Gap to watch, not a proposal yet: if the `airlocks/` recipes (DL-05) packages need one shared "give me JSON Schema for this Standard Schema" helper, it belongs in `@better-effect/schema` as a thin call to the validator. Recorded here so the HTTP and AI batches can confirm or drop it.

---
<!-- file: api/packages/effect/Latch.md -->

# packages/effect/Latch → better-effect

Upstream purpose: A reusable gate for coordinating concurrent work: fibers that wait on it suspend while it is closed and continue when it is opened; it can be closed again, and current waiters can be let through once without opening it.

Module disposition: new-in-be → `@better-effect/sync` `gate({ startOpen })` (proposal N-C09-03)

Package fate: see package summary

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Latch` | interface | `new-in-be` | `@better-effect/sync` `Gate` | N-C09-03 |
| `makeUnsafe` | const | `new-in-be` | `gate({ startOpen })` | N-C09-03; construction is synchronous, so one constructor |
| `isLatch` | const | `not-needed` | No check needed: `const g = gate()` is typed at the call | No brand |
| `make` | const | `new-in-be` | `gate({ startOpen })` | N-C09-03 |
| `open` | const | `new-in-be` | `g.open()` | N-C09-03 |
| `openUnsafe` | const | `new-in-be` | `g.open()` | N-C09-03; one synchronous method |
| `release` | const | `new-in-be` | `if (g.closed) g.pulse()` | N-C09-03; name avoids confusion with semaphore release |
| `await` | re-export | `new-in-be` | `await g.wait({ signal })` | N-C09-03; abortable |
| `close` | const | `new-in-be` | `g.close()` | N-C09-03 |
| `closeUnsafe` | const | `new-in-be` | `g.close()` | N-C09-03; one synchronous method |
| `whenOpen` | const | `new-in-be` | `await g.wait({ signal })` followed by the code or `use(op)` | N-C09-03; no combinator form |
| `isOpen` | const | `new-in-be` | `!g.closed` | N-C09-03 |

## You already have this

A door that opens and closes. Worth having; not worth twelve exports.

**The concept is gone; write this instead** (`not-needed`, 1)

- `Latch.isLatch` → No check needed: `const g = gate()` is typed at the call

## Notes and gaps

- Gap: `@better-effect/sync` in G2 lists `semaphore` and `channel` (`deferred` was dropped, DL-34: use `Promise.withResolvers()`). A `Promise.withResolvers()` handle resolves once; pausing and resuming workers (maintenance mode, back-pressure from a circuit breaker, "wait until config is loaded, and again after reload") needs a gate that can close again. It can be built from `Promise.withResolvers()` by swapping in a fresh handle on each close, which is exactly the kind of small, easy-to-get-wrong helper worth shipping once.
- Proposal N-C09-03: `const g = gate({ startOpen: false })` with `g.open()`, `g.close()`, `g.pulse()` (let current waiters through, stay closed), `g.closed`, and `g.wait({ signal }): Promise<void>` that rejects with the abort reason when the signal fires (CC-02). All methods are synchronous except `wait`; there are no sync/effect pairs.
- Sketch (example only): `await g.wait({ signal }); const row = await use(loadNext());`
- Alternative if the proposal is rejected: document the `Promise.withResolvers()`-swap recipe in the `@better-effect/sync` guide.

---
<!-- file: api/packages/effect/Layer.md -->

# packages/effect/Layer → better-effect

Upstream purpose: The dependency-injection builder of upstream: a value describing how to construct services from other services, with possible failure and scoped resources. Layers are merged, fed into each other, memoized so shared ones build once, built into a context, mocked in tests and wrapped in tracing spans.

Module disposition: package → `@better-effect/wire` `wire({ name: (deps) => service, … })` plus `lazy()`; fakes via `@better-effect/test`

Package fate: see package summary

## Exports (55)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Layer` | interface | `package` | `@better-effect/wire` factory entry `(deps) => service \\| Promise<service>` inside `wire({…})` | No layer type; the factory map is the composition root (CC-03) |
| `LayerUnify` | interface | `not-needed` | Nothing to write; a factory is `(deps) => service` | Type-level hook for union unification; declared specs need none (DL-02) |
| `LayerUnifyIgnore` | interface | `not-needed` | Nothing to write; a factory is `(deps) => service` | Same |
| `Variance` | interface | `not-needed` | No carrier: `(deps: { db: Db }) => UserRepo` has its variance built in | No phantom variance carriers |
| `Any` | interface | `not-needed` | `(deps: never) => unknown` if a constraint is ever needed | Constraint type for generic layer helpers that do not exist |
| `Services` | type | `package` | Parameter type of the factory (`Parameters<F>[0]`) | Rarely needed; deps are written out |
| `Error` | type | `open` | Today: `wire` factories throw; catch at the entry point: `try { deps = unwrap(await run(app)) } catch (e) { return unavailable(e) }`. Q-C09-04 | Do `wire` factories have typed errors (factory as `Op`, `wire` returns `Op<Deps, E>`), or do build failures throw? |
| `Success` | type | `package` | `Awaited<ReturnType<F>>`, or the `Deps<typeof op>` helper of `@better-effect/core` on the consuming side | Plain TypeScript utility types |
| `MemoMap` | interface | `not-needed` | `const app = wire({ … }, { onBuildFailure: 'keep' })` (built once, shared) | One `wire` call builds each key once; `lazy()` shares across invocations |
| `isLayer` | const | `not-needed` | `typeof factory === 'function'` | No brand |
| `fromBuild` | const | `not-needed` | `wire({ db: async ({ config }: { config: Config }) => openDb(config.url) })` | No low-level build protocol |
| `fromBuildMemo` | const | `not-needed` | `wire({ db: async ({ config }: { config: Config }) => openDb(config.url) })` | Same |
| `makeMemoMapUnsafe` | const | `not-needed` | `const app = wire({ … }, { onBuildFailure: 'keep' })` | No memo map; `lazy` is the sharing |
| `forkMemoMapUnsafe` | const | `not-needed` | `wire({ ...shared, cache: () => new Map() })` (reuse built values as constant factories) | Same |
| `makeMemoMap` | const | `not-needed` | `const app = wire({ … }, { onBuildFailure: 'keep' })` | Same |
| `forkMemoMap` | const | `not-needed` | `wire({ ...shared, cache: () => new Map() })` | Same |
| `CurrentMemoMap` | class | `not-needed` | Nothing to write; pass `unwrap(await run(app))` where it is needed | No ambient service references |
| `buildWithMemoMap` | const | `not-needed` | `await wire({ … })` | No memo map to pass |
| `build` | const | `package` | `await using deps = await wire({…})` | Deps plus async dispose; the `using` block is the scope |
| `buildWithScope` | const | `package` | `wire({…})` called inside a `scope`, registered with `resource` | Disposed LIFO with the scope (CC-05) |
| `succeed` | const | `package` | `wire({ name: () => value })` | Constant factory |
| `succeedContext` | const | `package` | `wire({ clock: () => clock, log: () => log })` | No context bundle; one key per dep |
| `empty` | const | `platform` | `{}` | Empty factory map |
| `sync` | const | `package` | `wire({ name: () => make() })` | Factories are lazy by nature |
| `syncContext` | const | `package` | `wire({ ...infra(), ...repos() })` where each helper returns a factory map | One key per dep |
| `effect` | const | `package` | `wire({ name: async (deps) => … })`; return a disposable for cleanup | Typed failure depends on Q-C09-04 |
| `effectContext` | const | `package` | `wire({ ...awsFactories(region), users: ({ db }: { db: Db }) => makeUsers(db) })` | One key per dep |
| `effectDiscard` | const | `package` | `wire({ warmup: async ({ db }: { db: Db }) => { await db.ping(); } })` | Give it a name; nothing is anonymous in the map |
| `suspend` | const | `not-needed` | `wire({ db: () => openDb() })` (a factory is already lazy) | Factories are already functions |
| `unwrap` | const | `package` | `wire({ db: async ({ config }: { config: Config }) => (config.replica ? openReplica() : openPrimary()) })` | No nesting to flatten |
| `mergeAll` | const | `platform` | Object spread of factory maps: `wire({ ...infra, ...repos })` | Building runs independent factories concurrently |
| `merge` | const | `platform` | `wire({ ...infra, ...repos })` | Same |
| `provide` | const | `not-needed` | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (the parameter is the wiring) | `wire` resolves by name; there is no feeding step |
| `provideMerge` | const | `not-needed` | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (both stay in the result) | Every built dep stays in the result unless the type you export omits it |
| `flatMap` | const | `package` | `wire({ store: ({ config }: { config: Config }) => (config.s3 ? makeS3Store(config) : makeDiskStore(config)) })` | Dynamic choice is ordinary code inside the factory |
| `tap` | const | `platform` | `wire({ db: async () => { const db = await openDb(); console.log('db ready'); return db; } })` | Ordinary code |
| `tapError` | const | `platform` | `wire({ db: async () => { try { return await openDb(); } catch (e) { console.error(e); throw e; } } })` | Shape depends on Q-C09-04 |
| `tapCause` | const | `platform` | `wire({ db: async () => { try { return await openDb(); } catch (e) { console.error(e); throw e; } } })` | No Cause (CC-01) |
| `orDie` | const | `platform` | `wire({ config: () => { if (!process.env.DB_URL) throw new Error('DB_URL missing'); return { url: process.env.DB_URL }; } })` | A throwing factory is a defect; under Q-C09-04 (a) this is the only mode |
| `catch` | re-export | `open` | Today: `wire({ cache: async () => { try { return await openRedis(); } catch { return inMemoryCache(); } } })`. Q-C09-04 | If factories have typed errors: `recover` on the `Op` returned by `wire`; else `try`/`catch` in the factory |
| `catchTag` | const | `open` | Today: same `try`/`catch` in the factory, testing `e instanceof RedisDown`. Q-C09-04 | Same question |
| `catchCause` | const | `platform` | `wire({ cache: async () => { try { return await openRedis(); } catch { return inMemoryCache(); } } })` | Works under either answer to Q-C09-04 |
| `updateService` | const | `package` | Override the key: `wire({ ...base, db: (deps) => wrap(base.db(deps)) })` | Later spread wins |
| `fresh` | const | `not-needed` | `wire({ dbA: () => openDb(), dbB: () => openDb() })`, or call `wire` twice | Sharing is per call, so "fresh" is explicit |
| `launch` | const | `package` | `await using deps = await wire({…}); await aborted(signal)` in the entry point | Keep-alive is waiting on the process signal; a tiny `aborted(signal)` promise helper is one line |
| `PartialEffectful` | type | `package` | `Partial<Port>` accepted by `@better-effect/test` `fakeDeps` | Fakes are plain objects |
| `mock` | const | `package` | `@better-effect/test` `fakeDeps({ db: { query: async () => [] } })` | Unimplemented members throw a clear defect when called |
| `satisfiesSuccessType` | const | `platform` | TypeScript `satisfies` on the factory map or the built deps | Language feature |
| `satisfiesErrorType` | const | `platform` | TypeScript `satisfies` | Language feature |
| `satisfiesServicesType` | const | `platform` | TypeScript `satisfies` | Language feature |
| `SpanOptions` | interface | `standard` | OpenTelemetry `SpanOptions` | CC-07 |
| `span` | const | `open` | Today: `tracer.startActiveSpan('wire', async (span) => { try { return await wire({ … }); } finally { span.end(); } })` (OTel API). Q-C09-05 | Should `wire` emit a span per factory build when `@better-effect/opentelemetry` is registered? |
| `parentSpan` | const | `standard` | OpenTelemetry `context.with(trace.setSpan(context.active(), span), fn)` around the `wire` call | OTel context propagation (ST-17) |
| `withSpan` | const | `open` | Today: `wire({ db: () => tracer.startActiveSpan('build db', async (s) => { try { return await openDb(); } finally { s.end(); } }) })`. Q-C09-05 | Same question |
| `withParentSpan` | const | `standard` | OpenTelemetry `context.with(…)` around the `wire` call | Same as `parentSpan` |

## You already have this

An algebra for calling constructors in the right order. `wire` takes an object of functions and works the order out.

**The concept is gone; write this instead** (`not-needed`, 18)

- `Layer.LayerUnify` → Nothing to write; a factory is `(deps) => service`
- `Layer.LayerUnifyIgnore` → Nothing to write; a factory is `(deps) => service`
- `Layer.Variance` → No carrier: `(deps: { db: Db }) => UserRepo` has its variance built in
- `Layer.Any` → `(deps: never) => unknown` if a constraint is ever needed
- `Layer.MemoMap` → `const app = wire({ … }, { onBuildFailure: 'keep' })` (built once, shared)
- `Layer.isLayer` → `typeof factory === 'function'`
- `Layer.fromBuild` → `wire({ db: async ({ config }: { config: Config }) => openDb(config.url) })`
- `Layer.fromBuildMemo` → `wire({ db: async ({ config }: { config: Config }) => openDb(config.url) })`
- `Layer.makeMemoMapUnsafe` → `const app = wire({ … }, { onBuildFailure: 'keep' })`
- `Layer.forkMemoMapUnsafe` → `wire({ ...shared, cache: () => new Map() })` (reuse built values as constant factories)
- `Layer.makeMemoMap` → `const app = wire({ … }, { onBuildFailure: 'keep' })`
- `Layer.forkMemoMap` → `wire({ ...shared, cache: () => new Map() })`
- `Layer.CurrentMemoMap` → Nothing to write; pass `unwrap(await run(app))` where it is needed
- `Layer.buildWithMemoMap` → `await wire({ … })`
- `Layer.suspend` → `wire({ db: () => openDb() })` (a factory is already lazy)
- `Layer.provide` → `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (the parameter is the wiring)
- `Layer.provideMerge` → `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (both stay in the result)
- `Layer.fresh` → `wire({ dbA: () => openDb(), dbB: () => openDb() })`, or call `wire` twice

**The platform already does it** (`platform`, 11)

- `Layer.empty` → `{}`
- `Layer.mergeAll` → Object spread of factory maps: `wire({ ...infra, ...repos })`
- `Layer.merge` → `wire({ ...infra, ...repos })`
- `Layer.tap` → `wire({ db: async () => { const db = await openDb(); console.log('db ready'); return db; } })`
- `Layer.tapError` → `wire({ db: async () => { try { return await openDb(); } catch (e) { console.error(e); throw e; } } })`
- `Layer.tapCause` → `wire({ db: async () => { try { return await openDb(); } catch (e) { console.error(e); throw e; } } })`
- `Layer.orDie` → `wire({ config: () => { if (!process.env.DB_URL) throw new Error('DB_URL missing'); return { url: process.env.DB_URL }; } })`
- `Layer.catchCause` → `wire({ cache: async () => { try { return await openRedis(); } catch { return inMemoryCache(); } } })`
- `Layer.satisfiesSuccessType` → TypeScript `satisfies` on the factory map or the built deps
- `Layer.satisfiesErrorType` → TypeScript `satisfies`
- `Layer.satisfiesServicesType` → TypeScript `satisfies`

**A standard already covers it** (`standard`, 3)

- `Layer.SpanOptions` → OpenTelemetry `SpanOptions`
- `Layer.parentSpan` → OpenTelemetry `context.with(trace.setSpan(context.active(), span), fn)` around the `wire` call
- `Layer.withParentSpan` → OpenTelemetry `context.with(…)` around the `wire` call

## Notes and gaps

- No layer algebra (G1 parity table, CC-08). A "layer" becomes one entry of the factory map passed to `wire`: the key is the dep's name (ST-09 addressing by name), the function receives the already-built deps it destructures, and it may be async and may return a disposable. `wire` orders the factories, builds each once, and returns the deps object with async dispose in reverse order (CC-05). Merging layers is object spread; "providing" one layer to another is just the parameter list.
- Build-once sharing (upstream's memo map) is a property of one `wire` call; sharing across invocations in a warm container is `wire({…}, { onBuildFailure: 'keep' })` (B-05, RT-04). A "fresh" copy is a second entry or a second `wire` call.
- Open question Q-C09-04: can a `wire` factory fail with typed errors? Upstream layers carry an error type and have `catch`, `catchTag`, `orDie`, `tapError`. G2 only says `lazy()` retries if building failed. Options: (a) factories throw and a build failure is a defect of the composition root; (b) a factory may be an `Op`, and `wire` returns `Op<Deps, E>` so the handler can `recover` (for example answer 503 when a secret store is down). Rows marked Q-C09-04 follow whichever is chosen; under (a) they are `try`/`catch` inside the factory.
- Open question Q-C09-05: should `wire` emit a span per factory build when `@better-effect/opentelemetry` is registered (cold-start cost per dependency is a common question), given that `traced(name, op)` takes an op and factories are plain functions?
- Sketch (example only): `const app = wire({ config: () => config(AppConfig, envSource(process.env)), db: async ({ config }: { config: Config }) => openDb(config.dbUrl), users: ({ db }: { db: Db }) => makeUserRepo(db) }, { onBuildFailure: 'keep' });`
- Test overrides: `wire({ ...production, db: () => fakeDb })`, or skip `wire` and pass a plain object of fakes to `run` (`fakeDeps` from `@better-effect/test` fills the rest with throwing stubs).

---
<!-- file: api/packages/effect/LayerMap.md -->

# packages/effect/LayerMap → better-effect

Upstream purpose: A keyed, reference-counted map of layer-built service sets: a lookup function turns a key into a layer, the built services are shared by concurrent users of the same key, released after an idle time, and can be invalidated. Used for per-tenant or per-region resources.

Module disposition: new-in-be → `@better-effect/wire` `keyed((key) => wire({…}), { idleTtl, capacity })` (proposal N-C09-04)

Package fate: see package summary

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `LayerMap` | interface | `new-in-be` | `@better-effect/wire` `Keyed<K, Deps>` returned by `keyed(…)` | N-C09-04 |
| `make` | const | `new-in-be` | `keyed((key) => wire({…}), { idleTtl, capacity })` | N-C09-04; `idleTtl` may be a function of the key |
| `fromRecord` | const | `new-in-be` | `keyed((key) => table[key]())` over a record of factories | N-C09-04; a typed lookup, no separate constructor |
| `TagClass` | interface | `not-needed` | `wire({ tenants: () => keyed(…) })` and `deps.tenants` in ops | No class-expression service pattern (C-07) |
| `Service` | const | `not-needed` | A dep entry: `wire({ tenants: () => keyed(…) })` | The keyed map is an ordinary dep with a name |
| `Service` | namespace | `not-needed` | `Awaited<ReturnType<typeof tenants.get>>['deps']` if the deps type is needed | Helper types for the service-class pattern |

## You already have this

A map of layers of services, with a tag class on top. The need under it is real: one set of deps per tenant.

**The concept is gone; write this instead** (`not-needed`, 3)

- `LayerMap.TagClass` → `wire({ tenants: () => keyed(…) })` and `deps.tenants` in ops
- `LayerMap.Service` → A dep entry: `wire({ tenants: () => keyed(…) })`
- `LayerMap.Service` → `Awaited<ReturnType<typeof tenants.get>>['deps']` if the deps type is needed

## Notes and gaps

- Gap: `lazy()` gives one composition root per warm container. Multi-tenant services need one set of deps per key (tenant database, per-region client), built on first use, shared while in use, disposed when idle. `memo` in `@better-effect/cache` caches values but has no disposal or in-use counting, so it is not a safe home for connections.
- Proposal N-C09-04: `const tenants = keyed((tenantId: string) => wire({ db: () => openTenantDb(tenantId) }), { idleTtl: 60_000, capacity: 100 })`. `await using lease = await tenants.get(tenantId, signal)` gives `lease.deps`; disposal of the lease decrements the count; an entry with no leases is disposed after `idleTtl`. `tenants.invalidate(key)` disposes after the last lease returns. In-flight builds for the same key are shared; a failed build is not cached (same rule as `lazy`, B-05).
- Keys are compared with `Map` rules, so use strings or numbers.
- The same primitive covers upstream's reference-counted map module (other batch).
- Sketch (example only): `await using lease = await tenants.get(event.tenantId, signal); const r = await run(handle(event), lease.deps, { signal });`

---
<!-- file: api/packages/effect/LayerRef.md -->

# packages/effect/LayerRef → better-effect

Upstream purpose: A refreshable holder of one layer-built service set: consumers get the current build, and the holder can be invalidated (rebuild lazily on next use) or refreshed (rebuild now), with the old build released once nobody uses it.

Module disposition: new-in-be → `@better-effect/wire` `lazy()` handle with `refresh()` and `invalidate()` (proposal N-C09-05)

Package fate: see package summary

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `LayerRef` | interface | `new-in-be` | `@better-effect/wire` `Lazy<Deps>` handle returned by `lazy(…)` | N-C09-05 |
| `make` | const | `new-in-be` | `lazy(() => wire({…}, { onBuildFailure: 'keep' }))` with `refresh()` / `invalidate()` / `lease()` on the handle | N-C09-05 |
| `TagClass` | interface | `not-needed` | `const app = wire({ … }, { onBuildFailure: 'keep' })` at module level | No class-expression service pattern (C-07) |
| `Service` | const | `not-needed` | A module-level `const app = wire(…, { onBuildFailure: 'keep' })` | No service class; the handle is a value |

## You already have this

A reference to a layer that can be rebuilt. Proposed as two methods on `lazy`.

**The concept is gone; write this instead** (`not-needed`, 2)

- `LayerRef.TagClass` → `const app = wire({ … }, { onBuildFailure: 'keep' })` at module level
- `LayerRef.Service` → A module-level `const app = wire(…, { onBuildFailure: 'keep' })`

## Notes and gaps

- Gap: `lazy()` in G2 builds once per warm container and retries only if building failed. Rotated credentials, a config reload or a broken connection need "build again while old users finish". Today that would mean restarting the container.
- Proposal N-C09-05: `lazy` returns a callable handle. Reading the deps stays `unwrap(await run(app))`, as in RT-04. Added: `getDeps.invalidate()` (next call rebuilds; the previous deps are disposed when their in-flight users finish) and `await getDeps.refresh()` (rebuild now, swap on success, keep the old deps if the rebuild fails). In-use tracking uses the same lease idea as `keyed` (N-C09-04): `await using lease = await getDeps.lease()` for callers that must hold deps across a refresh.
- Sketch (example only): `secrets.onRotate(() => getDeps.invalidate());`
- The same primitive covers upstream's refreshable resource, scoped reference and reference-counted reference modules (other batches).

---
<!-- file: api/packages/effect/Logger.md -->

# packages/effect/Logger → better-effect

Upstream purpose: Upstream's logging backend: a logger turns a log event (message, level, cause, annotations, spans, fiber id, time) into output. Ships formatters (plain, logfmt, structured, JSON, pretty), console writers, batching, a logger that writes span events, a file writer and the layer that installs loggers.

Module disposition: standard → no own logger: the application's logger as a declared dep, or OpenTelemetry Logs (CC-07)

Package fate: see package summary

## Exports (25)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Logger` | interface | `standard` | `interface Log { info(msg: string, fields?: object): void; error(msg: string, fields?: object): void }` in deps, or OTel `logs.getLogger(name)` | No library logger (CC-07) |
| `Options` | interface | `standard` | OTel `LogRecord` (body, severity, attributes, timestamp) or the app logger's record | Fiber id and cause fields have no counterpart |
| `isLogger` | const | `not-needed` | Nothing to write; `deps.log` is typed by your port | No brand |
| `CurrentLoggers` | const | `open` | Today: `op<{ deps: { log: Log } }>('logDelivery')(async ({ deps }) => deps.log.info('started'))`. Q-C09-06 | R3 mentions an ambient logger next to the ambient clock; G2/G3 do not. Confirm: no ambient `ctx.log`? R6: becomes `standard` once ⚑ D-41 (recommended, not decided) is confirmed. |
| `LogToStderr` | const | `platform` | `console.error`, or the app logger's stream setting | Configuration of the chosen logger |
| `map` | const | `not-needed` | `const child = { info: (m: string, f?: object) => log.info(m, { ...f, service: 'billing' }) }` | No logger values to transform |
| `withConsoleLog` | const | `platform` | `console.log` | Built-in |
| `withConsoleError` | const | `platform` | `console.error` | Built-in |
| `withLeveledConsole` | const | `platform` | `console.debug` / `info` / `warn` / `error` | Built-in |
| `make` | const | `not-needed` | `const log: Log = { info: (m, f) => console.log(JSON.stringify({ level: 'info', m, ...f })) }` | Nothing to construct |
| `defaultLogger` | const | `not-needed` | `console` (nothing logs unless your code does) | No default logger; nothing logs unless the app does |
| `formatSimple` | const | `out-of-scope` | `console.log(new Date().toISOString() + ' ' + level + ' ' + message)`, or the logging library's text formatter | Formatting is not provided |
| `formatLogFmt` | const | `out-of-scope` | `Object.entries(fields).map(([k, v]) => k + '=' + JSON.stringify(v)).join(' ')`, or the logging library's logfmt formatter | Same |
| `formatStructured` | const | `out-of-scope` | `{ level, message, time: Date.now(), ...fields }` (an object literal), or the logging library's default record | Same |
| `formatJson` | const | `out-of-scope` | `JSON.stringify({ level, message, time: Date.now(), ...fields })` | Same |
| `batched` | const | `standard` | OTel SDK `BatchLogRecordProcessor`, or the logging library's async transport | Batching is an exporter concern |
| `consolePretty` | const | `out-of-scope` | `lib.logger({ transport: 'pretty' })` from the logging library, in development only | Formatting is not provided |
| `consolePrettyBrowser` | const | `platform` | Browser `console` with `%c` styling and `console.group` | Built-in |
| `consolePrettyTty` | const | `out-of-scope` | `console.log(styleText('red', message))` with `styleText` from `node:util`, or the logging library's pretty transport | Formatting is not provided |
| `consoleLogFmt` | const | `out-of-scope` | `console.log(Object.entries(fields).map(([k, v]) => k + '=' + JSON.stringify(v)).join(' '))` | Same |
| `consoleStructured` | const | `platform` | `console.log(object)` | Built-in |
| `consoleJson` | const | `platform` | `console.log(JSON.stringify(record))` | Enough for Lambda and container logs |
| `tracerLogger` | const | `standard` | OTel `trace.getActiveSpan()?.addEvent(name, attributes)` | Span events are part of the Trace API |
| `layer` | const | `package` | `@better-effect/wire` entry `wire({ log: () => makeLogger(…) })` | The logger is a dep like any other |
| `toFile` | const | `out-of-scope` | `lib.logger({ destination: '/var/log/app.log' })` from the logging library; in containers `console.log` and let the platform collect | File rotation and flushing are not provided |

## You already have this

Seven formatters and five console writers. Your logging library already has opinions about all of them.

**A standard already covers it** (`standard`, 4)

- `Logger.Logger` → `interface Log { info(msg: string, fields?: object): void; error(msg: string, fields?: object): void }` in deps, or OTel `logs.getLogger(name)`
- `Logger.Options` → OTel `LogRecord` (body, severity, attributes, timestamp) or the app logger's record
- `Logger.batched` → OTel SDK `BatchLogRecordProcessor`, or the logging library's async transport
- `Logger.tracerLogger` → OTel `trace.getActiveSpan()?.addEvent(name, attributes)`

**The concept is gone; write this instead** (`not-needed`, 4)

- `Logger.isLogger` → Nothing to write; `deps.log` is typed by your port
- `Logger.map` → `const child = { info: (m: string, f?: object) => log.info(m, { ...f, service: 'billing' }) }`
- `Logger.make` → `const log: Log = { info: (m, f) => console.log(JSON.stringify({ level: 'info', m, ...f })) }`
- `Logger.defaultLogger` → `console` (nothing logs unless your code does)

**The platform already does it** (`platform`, 7)

- `Logger.LogToStderr` → `console.error`, or the app logger's stream setting
- `Logger.withConsoleLog` → `console.log`
- `Logger.withConsoleError` → `console.error`
- `Logger.withLeveledConsole` → `console.debug` / `info` / `warn` / `error`
- `Logger.consolePrettyBrowser` → Browser `console` with `%c` styling and `console.group`
- `Logger.consoleStructured` → `console.log(object)`
- `Logger.consoleJson` → `console.log(JSON.stringify(record))`

**Not ours to ship; use this instead** (`out-of-scope`, 8)

- `Logger.formatSimple` → `console.log(new Date().toISOString() + ' ' + level + ' ' + message)`, or the logging library's text formatter
- `Logger.formatLogFmt` → `Object.entries(fields).map(([k, v]) => k + '=' + JSON.stringify(v)).join(' ')`, or the logging library's logfmt formatter
- `Logger.formatStructured` → `{ level, message, time: Date.now(), ...fields }` (an object literal), or the logging library's default record
- `Logger.formatJson` → `JSON.stringify({ level, message, time: Date.now(), ...fields })`
- `Logger.consolePretty` → `lib.logger({ transport: 'pretty' })` from the logging library, in development only
- `Logger.consolePrettyTty` → `console.log(styleText('red', message))` with `styleText` from `node:util`, or the logging library's pretty transport
- `Logger.consoleLogFmt` → `console.log(Object.entries(fields).map(([k, v]) => k + '=' + JSON.stringify(v)).join(' '))`
- `Logger.toFile` → `lib.logger({ destination: '/var/log/app.log' })` from the logging library; in containers `console.log` and let the platform collect

## Use these instead

A logger with seven output formats, so it can agree with nobody in particular.

- Nothing to install: `console` (JSON lines to stdout are enough on Lambda and in containers)
- [pino](https://www.npmjs.com/package/pino): fast structured JSON logger with transports. Fits because: a plain object you put in deps; child loggers, redaction and pretty-printing included.
- [@opentelemetry/api-logs](https://www.npmjs.com/package/@opentelemetry/api-logs): OpenTelemetry Logs API. Fits because: logs correlated with the spans `@better-effect/opentelemetry` creates (CC-07).
- [consola](https://www.npmjs.com/package/consola): console logger for CLIs and development. Fits because: friendly output for tools; still just an object in deps.

## Notes and gaps

- G3 CC-07: observability is OpenTelemetry only, and there is no bespoke logger. Two supported shapes: (1) the app's logging library behind a small port in deps (`{ log: { info(msg, fields), error(msg, fields) } }`), which keeps platform formats such as CloudWatch EMF under the app's control (R3 section 2, Logging row); (2) OTel Logs API with the SDK's processors and exporters.
- Formatting, batching, console and file output are features of the chosen logger or of the OTel SDK; none is reimplemented.
- Correlation with traces: `@better-effect/opentelemetry` makes the active span available through OTel context, and logging libraries with OTel instrumentation add `trace_id` / `span_id` themselves.
- Open question Q-C09-06: R3 section 3 (Clock row) says gap B-03 is an "ambient clock (and logger) with explicit override", but B-03's resolution in R3 section 4, G2 5.2 (context block) and G3 CC-04 list only `signal`, `now` and `sleep`. Confirm that there is no ambient `ctx.log` and that logging is always a declared dep or OTel. If an ambient logger is wanted, it needs a row in G2 5.2 and counts against the 60-export budget.
- Sketch (example only): `op<{ deps: { log: Log } }>('logDelivery')(async ({ deps }) => { deps.log.info('delivered', { target }); })`

---
<!-- file: api/packages/effect/index.md -->

# packages/effect/index → better-effect

Upstream purpose: The package entry point of `effect`: re-exports six function helpers by name and every public module as a namespace (`Effect`, `Layer`, `Stream`, …), so users can import everything from one place.

Module disposition: not-needed → no namespace barrel; each `@better-effect/*` package exposes per-function entry points (C-06)

Package fate: merged into `@better-effect/core` plus the `@better-effect/*` packages of G2 5.1 (split by concern); large parts replaced by platform built-ins or out of scope

## Exports (154)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `absurd` | re-export | `platform` | `value satisfies never` in a `default` branch | See Function |
| `cast` | re-export | `platform` | TypeScript `as` | See Function |
| `flow` | re-export | `not-needed` | `const parseAndValidate = (s: string) => validate(parse(s))` | No pipe style (CC-08); see Function |
| `hole` | re-export | `not-needed` | `null as never` while sketching | See Function |
| `identity` | re-export | `platform` | `(x) => x` | See Function |
| `pipe` | re-export | `not-needed` | Nested calls or intermediate `const`s | No pipe style (CC-08, DL-04); see Function |
| `Arbitrary` | namespace-re-export | `out-of-scope` | `fc.assert(fc.property(fc.string(), (s) => decode(encode(s)) === s))` with a property-testing library | Provisional (other batch). Test-data generation from schemas is not a better-effect area |
| `Array` | namespace-re-export | `platform` | `Array.prototype` methods incl. `toSorted`, `toSpliced`, `findLast`, `Object.groupBy`, `Array.fromAsync` | Provisional (other batch) |
| `BigDecimal` | namespace-re-export | `out-of-scope` | `new Decimal('0.1').plus('0.2')` with an arbitrary-precision decimal library; `bigint` minor units for money | Provisional (other batch). No numeric tower in better-effect |
| `BigInt` | namespace-re-export | `platform` | `bigint` operators and `BigInt` statics | Provisional (other batch) |
| `Boolean` | namespace-re-export | `platform` | `&&`, `\|\|`, `!` | Provisional (other batch) |
| `Brand` | namespace-re-export | `standard` | `type UserId = string & { readonly __brand: 'UserId' }`, produced by the validator's brand feature through `@better-effect/schema` `decode(schema)` | Aligned with Brand.md (batch C08) |
| `Bytes` | namespace-re-export | `platform` | `Uint8Array` with `toBase64` / `toHex`, `TextEncoder` / `TextDecoder` | Provisional (other batch) |
| `ByteSize` | namespace-re-export | `not-needed` | `const bytes = 5 * 1024 ** 2`; display with `new Intl.NumberFormat('en', { style: 'unit', unit: 'megabyte' })` | Aligned with ByteSize.md (batch C08) |
| `Cache` | namespace-re-export | `package` | `@better-effect/cache` `memo(op, { key, ttl(result), inFlight, capacity })` | G1 parity table (B-02) |
| `Cause` | namespace-re-export | `not-needed` | `Result` + `settle` outcome; `AggregateError` for concurrent failures | No cause tree (CC-01, DL-27) |
| `Channel` | namespace-re-export | `not-needed` | `async function* (source) { for await (const x of source) yield f(x); }` or a `TransformStream` | Aligned with Channel.md (batch C08). Upstream's stream substrate; not the `channel` queue of `@better-effect/sync` |
| `ChannelSchema` | namespace-re-export | `package` | `@better-effect/schema` `decode(schema)` applied per item in a `@better-effect/stream` pipeline | Provisional (other batch) |
| `Chunk` | namespace-re-export | `not-needed` | `readonly T[]` with native array methods | Aligned with Chunk.md (batch C08) |
| `Clock` | namespace-re-export | `core` | Ambient `now()` / `sleep()` on the op context, overridable per `run` | G1 parity table (CC-04, DL-08) |
| `Codegen` | namespace-re-export | `tooling` | Nothing at runtime; `@better-effect/cli` uses a TypeScript AST library internally, app generators stay ecosystem tooling | Aligned with Codegen.md (batch C08) |
| `Combiner` | namespace-re-export | `not-needed` | A plain function `(a, b) => a` | Provisional (other batch). No type classes |
| `Config` | namespace-re-export | `package` | `@better-effect/config` `config(schema, source)` | G1 parity table |
| `ConfigProvider` | namespace-re-export | `package` | `@better-effect/config` sources (env, files) | Provisional (other batch) |
| `Console` | namespace-re-export | `platform` | `console` | Provisional (other batch). No console service; inject a port only if tests need it |
| `Context` | namespace-re-export | `not-needed` | `op<{ deps: { db: Db; log: Log } }>()`; `provide(op, { db })` narrows what is still required | Aligned with Context.md (batch C08); CC-03. No service tags |
| `Cron` | namespace-re-export | `out-of-scope` | `lib.parse('0 9 * * 1').next()` from a cron-expression library; the platform scheduler triggers the run | Aligned with Cron.md (batch C08) |
| `Data` | namespace-re-export | `core` | `NamedError('X')<{…}>` for errors; plain classes and object literals for data | G1 parity table. No structural-equality data classes |
| `DateTime` | namespace-re-export | `platform` | `Temporal` (`Instant`, `ZonedDateTime`, `PlainDate`) and `Intl.DateTimeFormat` | Provisional (other batch) |
| `Deferred` | namespace-re-export | `platform` | `Promise.withResolvers()` (DL-34) | G1 parity table |
| `Differ` | namespace-re-export | `not-needed` | `const patch = lib.compare(before, after)` (see JsonPatch) when a diff is really needed | Provisional (other batch). Patch/diff type class used by upstream internals |
| `Duration` | namespace-re-export | `platform` | Milliseconds as `number` in options; `Temporal.Duration` for calendar-aware values | Provisional (other batch) |
| `Effect` | namespace-re-export | `core` | `Op<A, E, R>`, `op`, `use`, `fail`, `run`, `recover`, `all`, `race`, `timeout`, … | G1 parity table (DL-01, DL-02) |
| `Effectable` | namespace-re-export | `not-needed` | `const myOp = op<{ errors: E; deps: R }>('myOp')(async (ctx) => …)` (an op is a function, not a protocol) | Provisional (other batch). No "make your class an effect" protocol; an op is a function |
| `Equal` | namespace-re-export | `not-needed` | `===`, `Object.is`, explicit ids | Provisional (other batch). No structural-equality protocol (see Hash) |
| `Equivalence` | namespace-re-export | `not-needed` | A plain function `(a, b) => boolean` | Provisional (other batch) |
| `ErrorReporter` | namespace-re-export | `not-needed` | Defects reach platform handlers; failures recorded by `@better-effect/opentelemetry` | This batch |
| `ExecutionPlan` | namespace-re-export | `new-in-be` | `@better-effect/schedule` `fallback(op, steps)` | This batch (N-C09-01) |
| `Exit` | namespace-re-export | `not-needed` | `Result` and the `settle` outcome | This batch |
| `Fiber` | namespace-re-export | `not-needed` | `scope` / `spawn` | This batch (DL-01) |
| `FiberHandle` | namespace-re-export | `new-in-be` | `@better-effect/sync` `taskSlot(group)` | This batch (N-C09-02) |
| `FiberMap` | namespace-re-export | `new-in-be` | `@better-effect/sync` `taskMap(group)` | This batch (N-C09-02) |
| `FiberSet` | namespace-re-export | `core` | `scope` | This batch |
| `FileSystem` | namespace-re-export | `platform` | `node:fs/promises` via `airlock` | This batch (Q-C09-03) |
| `Filter` | namespace-re-export | `not-needed` | Type guards and `recover` | This batch |
| `Formatter` | namespace-re-export | `platform` | `util.inspect`, `JSON.stringify` | This batch |
| `Function` | namespace-re-export | `not-needed` | `(x) => x`, `() => value`, `value satisfies T`, `g(f(a))` | This batch |
| `Glob` | namespace-re-export | `platform` | `path.matchesGlob`, `fs.glob` | This batch |
| `Graph` | namespace-re-export | `out-of-scope` | `new Map<Id, Set<Id>>()` for small cases; a graph library otherwise (see Graph) | This batch |
| `Hash` | namespace-re-export | `not-needed` | `map.get(user.id)`; composite keys as `${tenant}:${id}` | This batch |
| `HashMap` | namespace-re-export | `platform` | `Map` | This batch |
| `HashRing` | namespace-re-export | `out-of-scope` | `ring.get(key)` from a consistent-hash library (see HashRing) | This batch |
| `HashSet` | namespace-re-export | `platform` | `Set` | This batch |
| `HKT` | namespace-re-export | `not-needed` | `Op<A, E, R>` written out; no type lambdas | This batch |
| `IgnoreFile` | namespace-re-export | `out-of-scope` | `lib.gitignore(text)` from an ignore-rules library (see IgnoreFile) | This batch |
| `Inspectable` | namespace-re-export | `platform` | `toJSON()` and the Node inspect symbol | This batch |
| `Iterable` | namespace-re-export | `platform` | `Iterator.from(xs).filter(p).map(f).take(10).toArray()` | This batch |
| `JsonPatch` | namespace-re-export | `standard` | `lib.applyPatch(doc, patch)` from an RFC 6902 library (see JsonPatch) | This batch |
| `JsonPointer` | namespace-re-export | `standard` | `token.replaceAll('~', '~0').replaceAll('/', '~1')` (RFC 6901) | This batch |
| `JsonSchema` | namespace-re-export | `standard` | `validatorLib.toJSONSchema(schema)` (the validator emits JSON Schema 2020-12) | This batch |
| `Latch` | namespace-re-export | `new-in-be` | `@better-effect/sync` `gate()` | This batch (N-C09-03) |
| `Layer` | namespace-re-export | `package` | `@better-effect/wire` `wire({ …factories })` | This batch |
| `LayerMap` | namespace-re-export | `new-in-be` | `@better-effect/wire` `keyed(factory, { idleTtl })` | This batch (N-C09-04) |
| `LayerRef` | namespace-re-export | `new-in-be` | `@better-effect/wire` `lazy()` handle with `refresh()` / `invalidate()` | This batch (N-C09-05) |
| `Logger` | namespace-re-export | `standard` | `deps.log.info('delivered', { target })` with a logger port in deps, or OTel `logs.getLogger(name).emit(record)` | This batch (CC-07) |
| `LogLevel` | namespace-re-export | `standard` | OpenTelemetry `SeverityNumber` or the application logger's levels | Provisional (other batch) |
| `ManagedRuntime` | namespace-re-export | `package` | `@better-effect/wire` `wire({…}, { onBuildFailure: 'keep' })` + `run(op, unwrap(await run(app)))` | G1 parity table (B-05, RT-04) |
| `Match` | namespace-re-export | `platform` | `switch (x.name)` with a `satisfies never` default | Provisional (other batch) |
| `Metric` | namespace-re-export | `standard` | OpenTelemetry Metrics API (`meter.createCounter`, …) | G1 parity table (CC-07) |
| `MutableHashMap` | namespace-re-export | `platform` | `Map` | Provisional (other batch) |
| `MutableHashSet` | namespace-re-export | `platform` | `Set` | Provisional (other batch) |
| `MutableList` | namespace-re-export | `platform` | `const q: T[] = []; q.push(x); q.shift()` | Provisional (other batch) |
| `MutableRef` | namespace-re-export | `platform` | A `let` variable or `{ current }` object | G1 parity table (no `Ref`) |
| `Newtype` | namespace-re-export | `platform` | `type UserId = string & { readonly __brand: 'UserId' }` | Provisional (other batch) |
| `NonEmptyIterable` | namespace-re-export | `platform` | `readonly [T, ...T[]]` where non-emptiness matters | Provisional (other batch) |
| `Number` | namespace-re-export | `platform` | `Number` and `Math` | Provisional (other batch) |
| `Optic` | namespace-re-export | `not-needed` | `{ ...user, address: { ...user.address, city } }` | Provisional (other batch) |
| `Option` | namespace-re-export | `platform` | `T \| undefined` with `??` and `?.` | Provisional (other batch). No Option type |
| `Order` | namespace-re-export | `platform` | Comparator `(a, b) => number` for `toSorted`; `Intl.Collator` for text | Provisional (other batch) |
| `Ordering` | namespace-re-export | `platform` | `-1 \| 0 \| 1` numbers | Provisional (other batch) |
| `PartitionedSemaphore` | namespace-re-export | `package` | `@better-effect/sync` `semaphore` per key (a `Map` of semaphores) | Provisional (other batch). Question for that module: keyed option on `semaphore`? |
| `Path` | namespace-re-export | `platform` | `node:path` (`path.posix` for portable strings), `URL` | Provisional (other batch) |
| `PathFilter` | namespace-re-export | `out-of-scope` | `lib.gitignore(text)` / `path.matchesGlob(p, pattern)` (see IgnoreFile, Glob) | Provisional (other batch); see Glob and IgnoreFile |
| `Pipeable` | namespace-re-export | `not-needed` | `recover(timeout(op, 500), handlers)` (call the function; there is no `v.pipe()`) | No `v.pipe()` method (CC-08) |
| `PlatformError` | namespace-re-export | `core` | App-defined `NamedError` errors created in `airlock({ classify: mapError })(…)` | Provisional (other batch); linked to Q-C09-03 |
| `Pool` | namespace-re-export | `open` | `@better-effect/sync` pool vs the driver's own pool | Provisional (other batch). Question for that module: does better-effect ship a resource pool or rely on client libraries' pools? |
| `Predicate` | namespace-re-export | `platform` | `(x: unknown): x is string => typeof x === 'string'` | Provisional (other batch) |
| `PrimaryKey` | namespace-re-export | `not-needed` | An explicit `key` function option | Provisional (other batch) |
| `PubSub` | namespace-re-export | `package` | `@better-effect/sync` `channel` with multiple subscribers; `EventTarget` for in-process events | G1 parity table |
| `Pull` | namespace-re-export | `not-needed` | `AsyncIterator.next()` | Provisional (other batch). Stream internals |
| `Queue` | namespace-re-export | `package` | `@better-effect/sync` `channel` (bounded, sliding, dropping) | G1 parity table |
| `Random` | namespace-re-export | `platform` | `crypto.getRandomValues`, `crypto.randomUUID`, `Math.random` | Provisional (other batch). Question for that module: ambient seedable random for tests, like the clock? |
| `Rational` | namespace-re-export | `out-of-scope` | `{ num: 1n, den: 3n }` with a rational-number library when exact fractions matter | Provisional (other batch) |
| `RcMap` | namespace-re-export | `new-in-be` | `@better-effect/wire` `keyed(factory, { idleTtl })` | Provisional (other batch); same proposal as LayerMap (N-C09-04) |
| `RcRef` | namespace-re-export | `new-in-be` | `@better-effect/wire` `lazy()` handle with `refresh()` / `invalidate()` | Provisional (other batch); same proposal as LayerRef (N-C09-05) |
| `Record` | namespace-re-export | `platform` | `Object.entries`, `Object.fromEntries`, `Object.groupBy` | Provisional (other batch) |
| `Redactable` | namespace-re-export | `not-needed` | `log.info('login', { user: u.id })` (log the fields you mean to log; redact in the logger's config) | Provisional (other batch) |
| `Redacted` | namespace-re-export | `open` | A tiny secret wrapper in `@better-effect/config`? | Provisional (other batch). Question for that module: does `@better-effect/config` wrap secrets so they do not print? |
| `Reducer` | namespace-re-export | `not-needed` | `Array.prototype.reduce` with a plain function | Provisional (other batch). No type classes |
| `Ref` | namespace-re-export | `platform` | A plain variable; `semaphore` from `@better-effect/sync` around cross-`await` updates | G1 parity table (no `Ref`) |
| `References` | namespace-re-export | `not-needed` | Options on `run`, OTel context, application logger settings | Provisional (other batch). No ambient fiber references |
| `RegExp` | namespace-re-export | `platform` | `RegExp`, `RegExp.escape` | Provisional (other batch) |
| `Request` | namespace-re-export | `package` | `@better-effect/cache` `batch(loader)` | G1 parity table |
| `RequestResolver` | namespace-re-export | `package` | `@better-effect/cache` `batch(loader)` loader function | G1 parity table |
| `Resource` | namespace-re-export | `new-in-be` | `@better-effect/wire` `lazy()` handle with `refresh()` | Provisional (other batch); same proposal as LayerRef (N-C09-05). Not the `resource(acquire, release)` of `@better-effect/core` |
| `Result` | namespace-re-export | `core` | `Result<A, E>`, `ok`, `err` | G2 5.2 |
| `Runtime` | namespace-re-export | `not-needed` | `run(op, deps, { signal, clock })` | No runtime object (DL-01) |
| `Schedule` | namespace-re-export | `package` | `@better-effect/schedule` policies (`exponential`, jitter, `maxElapsed`) | G1 parity table |
| `Scheduler` | namespace-re-export | `not-needed` | The JS event loop; deterministic scheduler only in `@better-effect/test` | No own scheduler (G2 3.1) |
| `Schema` | namespace-re-export | `standard` | Standard Schema v1 validator of your choice, through `@better-effect/schema` `decode` | G1 parity table (DL-03) |
| `SchemaAST` | namespace-re-export | `not-needed` | `schema['~standard'].vendor` and the validator's own introspection API | Provisional (other batch) |
| `SchemaGetter` | namespace-re-export | `not-needed` | `validatorLib.pipe(validatorLib.string(), validatorLib.transform(Number))` (the validator's transforms) | Provisional (other batch) |
| `SchemaIssue` | namespace-re-export | `standard` | Standard Schema `issues` carried by `@better-effect/schema` `ParseError` | Provisional (other batch) |
| `SchemaParser` | namespace-re-export | `package` | `@better-effect/schema` `decode(schema)` → `Op<A, ParseError>` | Provisional (other batch) |
| `SchemaRepresentation` | namespace-re-export | `not-needed` | `validatorLib.toJSONSchema(schema)` (JSON Schema is the portable representation) | Provisional (other batch) |
| `SchemaTransformation` | namespace-re-export | `not-needed` | `validatorLib.transform(fn)` (the validator's transforms) | Provisional (other batch) |
| `Scope` | namespace-re-export | `core` | `scope`, `resource`, `using` / `await using` | G1 parity table (CC-05) |
| `ScopedCache` | namespace-re-export | `package` | `@better-effect/wire` `keyed` (lease counting; dispose hook on eviction), not `memo` | A scoped cache hands out values with a lifetime: that is `keyed` (N-C09-04), which counts leases and disposes an entry when the last lease ends. `memo` has no lease and disposes nothing |
| `ScopedRef` | namespace-re-export | `new-in-be` | `@better-effect/wire` `lazy()` handle with `refresh()` | Provisional (other batch); same proposal as LayerRef (N-C09-05) |
| `Semaphore` | namespace-re-export | `package` | `@better-effect/sync` `semaphore` | G1 parity table |
| `SemVer` | namespace-re-export | `out-of-scope` | `lib.gt('1.2.3', '1.2.0')` from a semver library | Provisional (other batch) |
| `SemVerRange` | namespace-re-export | `out-of-scope` | `lib.satisfies('1.2.3', '^1.2.0')` from a semver library | Provisional (other batch) |
| `Sink` | namespace-re-export | `package` | `@better-effect/stream` terminal operators; `WritableStream` | G1 parity table |
| `StandardSchema` | namespace-re-export | `standard` | Standard Schema v1, consumed directly by `@better-effect/schema` | No conversion layer needed |
| `Stdio` | namespace-re-export | `platform` | `process.stdin` / `stdout` / `stderr` (as Web Streams via `Readable.toWeb`) | Provisional (other batch) |
| `Stream` | namespace-re-export | `package` | `@better-effect/stream` over `AsyncIterable` / `ReadableStream` | G1 parity table |
| `String` | namespace-re-export | `platform` | `String.prototype` methods, `Intl.Segmenter` | Provisional (other batch) |
| `Struct` | namespace-re-export | `platform` | Object spread, destructuring, `Object.entries` | Provisional (other batch) |
| `SubscriptionRef` | namespace-re-export | `open` | `@better-effect/sync` observable value? | Provisional (other batch). Question for that module: a "current value + change stream" primitive, or `EventTarget` / signals from the UI framework? |
| `Supervisor` | namespace-re-export | `not-needed` | `await scope(async (group) => { group.spawn(a); group.spawn(b); }, { onExit: 'join' })` (the scope is the supervisor) | No fibers to supervise (DL-01) |
| `Symbol` | namespace-re-export | `platform` | `typeof x === 'symbol'` | Provisional (other batch) |
| `SynchronizedRef` | namespace-re-export | `package` | A variable guarded by `@better-effect/sync` `semaphore(1)` | Provisional (other batch) |
| `Take` | namespace-re-export | `not-needed` | `IteratorResult` | Provisional (other batch). Stream internals |
| `Terminal` | namespace-re-export | `platform` | `node:readline/promises` | Provisional (other batch); CLI is a recipe area (DL-05) |
| `TextDiff` | namespace-re-export | `out-of-scope` | `lib.diffLines(before, after)` from a text-diff library | Provisional (other batch) |
| `Tracer` | namespace-re-export | `standard` | OpenTelemetry Trace API via `@better-effect/opentelemetry` `traced(name, op)` | G1 parity table (CC-07) |
| `Trie` | namespace-re-export | `out-of-scope` | `keys.toSorted().filter((k) => k.startsWith(prefix))` for small sets; a trie library for large ones | Provisional (other batch) |
| `Tuple` | namespace-re-export | `platform` | Tuple types, destructuring, `as const` | Provisional (other batch) |
| `TxChunk` | namespace-re-export | `not-needed` | `items.push(x)` (code between two `await`s is already atomic) | Provisional (other batch). No transactional memory: code between two `await`s is already atomic |
| `TxDeferred` | namespace-re-export | `not-needed` | `Promise.withResolvers()` (DL-34) | Provisional (other batch); same reason |
| `TxHashMap` | namespace-re-export | `not-needed` | `Map` updated in a synchronous block | Provisional (other batch); same reason |
| `TxHashSet` | namespace-re-export | `not-needed` | `Set` updated in a synchronous block | Provisional (other batch); same reason |
| `TxPriorityQueue` | namespace-re-export | `not-needed` | A heap or sorted array; `@better-effect/sync` `channel` for waiting consumers | Provisional (other batch); same reason |
| `TxPubSub` | namespace-re-export | `not-needed` | `@better-effect/sync` `channel` | Provisional (other batch); same reason |
| `TxQueue` | namespace-re-export | `not-needed` | `@better-effect/sync` `channel` | Provisional (other batch); same reason |
| `TxReentrantLock` | namespace-re-export | `not-needed` | `@better-effect/sync` `semaphore(1)` | Provisional (other batch). Question for that module: is a read/write lock needed in `@better-effect/sync`? |
| `TxRef` | namespace-re-export | `not-needed` | `let count = 0; count += 1` | Provisional (other batch); same reason |
| `TxSemaphore` | namespace-re-export | `not-needed` | `@better-effect/sync` `semaphore` | Provisional (other batch); same reason |
| `TxSubscriptionRef` | namespace-re-export | `not-needed` | `const changes = new EventTarget(); changes.dispatchEvent(new Event('change'))` (see SubscriptionRef) | Provisional (other batch); same reason |
| `Types` | namespace-re-export | `platform` | `Pick`, `Omit`, `Awaited`, `ReturnType`, `NoInfer` and friends, used directly | Provisional (other batch). Core keeps a few named aliases (CC-09) |
| `UndefinedOr` | namespace-re-export | `platform` | `??`, `?.`, `if (x === undefined)` | Provisional (other batch) |
| `Unify` | namespace-re-export | `not-needed` | `op<{ errors: NotFound \\| DbError }>()` (the union is declared, nothing to unify) | Provisional (other batch). Declared specs need no union-unification tricks (DL-02) |
| `Utils` | namespace-re-export | `not-needed` | `await use(sub)` (no generator `adapter` argument; native `await`) | Provisional (other batch). Generator `adapter` argument and internal call helpers; no generators (native `await`) |
| `Version` | namespace-re-export | `package` | `traced` spans carry the version as the instrumentation scope version (S-otel-03, ⚑ D-42), not as a span attribute; `api-manifest.json` per release | Provisional (other batch). No runtime version registry |

## You already have this

**The platform already does it** (`platform`, 43)

- `Deferred` → `Promise.withResolvers()` (DL-34)
- `absurd` → `value satisfies never` in a `default` branch
- `cast` → TypeScript `as`
- `identity` → `(x) => x`
- `Array` → `Array.prototype` methods incl. `toSorted`, `toSpliced`, `findLast`, `Object.groupBy`, `Array.fromAsync`
- `BigInt` → `bigint` operators and `BigInt` statics
- `Boolean` → `&&`, `||`, `!`
- `Bytes` → `Uint8Array` with `toBase64` / `toHex`, `TextEncoder` / `TextDecoder`
- `Console` → `console`
- `DateTime` → `Temporal` (`Instant`, `ZonedDateTime`, `PlainDate`) and `Intl.DateTimeFormat`
- `Duration` → Milliseconds as `number` in options; `Temporal.Duration` for calendar-aware values
- `FileSystem` → `node:fs/promises` via `airlock`
- `Formatter` → `util.inspect`, `JSON.stringify`
- `Glob` → `path.matchesGlob`, `fs.glob`
- `HashMap` → `Map`
- `HashSet` → `Set`
- `Inspectable` → `toJSON()` and the Node inspect symbol
- `Iterable` → `Iterator.from(xs).filter(p).map(f).take(10).toArray()`
- `Match` → `switch (x.name)` with a `satisfies never` default
- `MutableHashMap` → `Map`
- `MutableHashSet` → `Set`
- `MutableList` → `const q: T[] = []; q.push(x); q.shift()`
- `MutableRef` → A `let` variable or `{ current }` object
- `Newtype` → `type UserId = string & { readonly __brand: 'UserId' }`
- `NonEmptyIterable` → `readonly [T, ...T[]]` where non-emptiness matters
- `Number` → `Number` and `Math`
- `Option` → `T | undefined` with `??` and `?.`
- `Order` → Comparator `(a, b) => number` for `toSorted`; `Intl.Collator` for text
- `Ordering` → `-1 | 0 | 1` numbers
- `Path` → `node:path` (`path.posix` for portable strings), `URL`
- `Predicate` → `(x: unknown): x is string => typeof x === 'string'`
- `Random` → `crypto.getRandomValues`, `crypto.randomUUID`, `Math.random`
- `Record` → `Object.entries`, `Object.fromEntries`, `Object.groupBy`
- `Ref` → A plain variable; `semaphore` from `@better-effect/sync` around cross-`await` updates
- `RegExp` → `RegExp`, `RegExp.escape`
- `Stdio` → `process.stdin` / `stdout` / `stderr` (as Web Streams via `Readable.toWeb`)
- `String` → `String.prototype` methods, `Intl.Segmenter`
- `Struct` → Object spread, destructuring, `Object.entries`
- `Symbol` → `typeof x === 'symbol'`
- `Terminal` → `node:readline/promises`
- `Tuple` → Tuple types, destructuring, `as const`
- `Types` → `Pick`, `Omit`, `Awaited`, `ReturnType`, `NoInfer` and friends, used directly
- `UndefinedOr` → `??`, `?.`, `if (x === undefined)`

**The concept is gone; write this instead** (`not-needed`, 48)

- `flow` → `const parseAndValidate = (s: string) => validate(parse(s))`
- `hole` → `null as never` while sketching
- `pipe` → Nested calls or intermediate `const`s
- `ByteSize` → `const bytes = 5 * 1024 ** 2`; display with `new Intl.NumberFormat('en', { style: 'unit', unit: 'megabyte' })`
- `Cause` → `Result` + `settle` outcome; `AggregateError` for concurrent failures
- `Channel` → `async function* (source) { for await (const x of source) yield f(x); }` or a `TransformStream`
- `Chunk` → `readonly T[]` with native array methods
- `Combiner` → A plain function `(a, b) => a`
- `Context` → `op<{ deps: { db: Db; log: Log } }>()`; `provide(op, { db })` narrows what is still required
- `Differ` → `const patch = lib.compare(before, after)` (see JsonPatch) when a diff is really needed
- `Effectable` → `const myOp = op<{ errors: E; deps: R }>('myOp')(async (ctx) => …)` (an op is a function, not a protocol)
- `Equal` → `===`, `Object.is`, explicit ids
- `Equivalence` → A plain function `(a, b) => boolean`
- `ErrorReporter` → Defects reach platform handlers; failures recorded by `@better-effect/opentelemetry`
- `Exit` → `Result` and the `settle` outcome
- `Fiber` → `scope` / `spawn`
- `Filter` → Type guards and `recover`
- `Function` → `(x) => x`, `() => value`, `value satisfies T`, `g(f(a))`
- `Hash` → `map.get(user.id)`; composite keys as `${tenant}:${id}`
- `HKT` → `Op<A, E, R>` written out; no type lambdas
- `Optic` → `{ ...user, address: { ...user.address, city } }`
- `Pipeable` → `recover(timeout(op, 500), handlers)` (call the function; there is no `v.pipe()`)
- `PrimaryKey` → An explicit `key` function option
- `Pull` → `AsyncIterator.next()`
- `Redactable` → `log.info('login', { user: u.id })` (log the fields you mean to log; redact in the logger's config)
- `Reducer` → `Array.prototype.reduce` with a plain function
- `References` → Options on `run`, OTel context, application logger settings
- `Runtime` → `run(op, deps, { signal, clock })`
- `Scheduler` → The JS event loop; deterministic scheduler only in `@better-effect/test`
- `SchemaAST` → `schema['~standard'].vendor` and the validator's own introspection API
- `SchemaGetter` → `validatorLib.pipe(validatorLib.string(), validatorLib.transform(Number))` (the validator's transforms)
- `SchemaRepresentation` → `validatorLib.toJSONSchema(schema)` (JSON Schema is the portable representation)
- `SchemaTransformation` → `validatorLib.transform(fn)` (the validator's transforms)
- `Supervisor` → `await scope(async (group) => { group.spawn(a); group.spawn(b); }, { onExit: 'join' })` (the scope is the supervisor)
- `Take` → `IteratorResult`
- `TxChunk` → `items.push(x)` (code between two `await`s is already atomic)
- `TxDeferred` → `Promise.withResolvers()` (DL-34)
- `TxHashMap` → `Map` updated in a synchronous block
- `TxHashSet` → `Set` updated in a synchronous block
- `TxPriorityQueue` → A heap or sorted array; `@better-effect/sync` `channel` for waiting consumers
- `TxPubSub` → `@better-effect/sync` `channel`
- `TxQueue` → `@better-effect/sync` `channel`
- `TxReentrantLock` → `@better-effect/sync` `semaphore(1)`
- `TxRef` → `let count = 0; count += 1`
- `TxSemaphore` → `@better-effect/sync` `semaphore`
- `TxSubscriptionRef` → `const changes = new EventTarget(); changes.dispatchEvent(new Event('change'))` (see SubscriptionRef)
- `Unify` → `op<{ errors: NotFound \| DbError }>()` (the union is declared, nothing to unify)
- `Utils` → `await use(sub)` (no generator `adapter` argument; native `await`)

**Not ours to ship; use this instead** (`out-of-scope`, 12)

- `Arbitrary` → `fc.assert(fc.property(fc.string(), (s) => decode(encode(s)) === s))` with a property-testing library
- `BigDecimal` → `new Decimal('0.1').plus('0.2')` with an arbitrary-precision decimal library; `bigint` minor units for money
- `Cron` → `lib.parse('0 9 * * 1').next()` from a cron-expression library; the platform scheduler triggers the run
- `Graph` → `new Map<Id, Set<Id>>()` for small cases; a graph library otherwise (see Graph)
- `HashRing` → `ring.get(key)` from a consistent-hash library (see HashRing)
- `IgnoreFile` → `lib.gitignore(text)` from an ignore-rules library (see IgnoreFile)
- `PathFilter` → `lib.gitignore(text)` / `path.matchesGlob(p, pattern)` (see IgnoreFile, Glob)
- `Rational` → `{ num: 1n, den: 3n }` with a rational-number library when exact fractions matter
- `SemVer` → `lib.gt('1.2.3', '1.2.0')` from a semver library
- `SemVerRange` → `lib.satisfies('1.2.3', '^1.2.0')` from a semver library
- `TextDiff` → `lib.diffLines(before, after)` from a text-diff library
- `Trie` → `keys.toSorted().filter((k) => k.startsWith(prefix))` for small sets; a trie library for large ones

**A standard already covers it** (`standard`, 11)

- `Brand` → `type UserId = string & { readonly __brand: 'UserId' }`, produced by the validator's brand feature through `@better-effect/schema` `decode(schema)`
- `JsonPatch` → `lib.applyPatch(doc, patch)` from an RFC 6902 library (see JsonPatch)
- `JsonPointer` → `token.replaceAll('~', '~0').replaceAll('/', '~1')` (RFC 6901)
- `JsonSchema` → `validatorLib.toJSONSchema(schema)` (the validator emits JSON Schema 2020-12)
- `Logger` → `deps.log.info('delivered', { target })` with a logger port in deps, or OTel `logs.getLogger(name).emit(record)`
- `LogLevel` → OpenTelemetry `SeverityNumber` or the application logger's levels
- `Metric` → OpenTelemetry Metrics API (`meter.createCounter`, …)
- `Schema` → Standard Schema v1 validator of your choice, through `@better-effect/schema` `decode`
- `SchemaIssue` → Standard Schema `issues` carried by `@better-effect/schema` `ParseError`
- `StandardSchema` → Standard Schema v1, consumed directly by `@better-effect/schema`
- `Tracer` → OpenTelemetry Trace API via `@better-effect/opentelemetry` `traced(name, op)`

**Tooling** (`tooling`, 1)

- `Codegen` → Nothing at runtime; `@better-effect/cli` uses a TypeScript AST library internally, app generators stay ecosystem tooling

## Use these instead

One import to bring in a hundred and forty-eight namespaces. better-effect has per-function entry points, and for the rest the platform.

- Nothing to install: ESM named imports from `@better-effect/core` and friends; the JS standard library for everything in the "platform" group above
- [@standard-schema/spec](https://www.npmjs.com/package/@standard-schema/spec): the validator contract `@better-effect/schema` consumes. Fits because: types only, any compliant validator plugs in (DL-03).
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): tracing, metrics and context API. Fits because: called directly by `@better-effect/opentelemetry` and by your code (CC-07).

## Notes and gaps

- better-effect has no single barrel and no `Namespace.member` style: ESM only, `sideEffects: false`, per-function entry points (C-06), and names are plain verbs imported directly (`import { op, recover } from '@better-effect/core'`). So each re-export row below records the fate of the namespace it points to, not a new re-export.
- Rows for modules outside this batch are provisional one-line fates taken from the G1 parity table and the design stance; the authoritative row-by-row mapping is that module's own file under `conversion/api/packages/effect/` (batches C08, C10–C12). Rows for batch C08 modules were aligned with the files already written. If a fate here disagrees with the module file, the module file wins.
- Where the 148 namespaces go, in one picture: the effect type, errors, deps, concurrency, resources and time fold into `@better-effect/core`; composition into `@better-effect/wire`; retry into `@better-effect/schedule`; caching and batching into `@better-effect/cache`; queues and locks into `@better-effect/sync`; streams into `@better-effect/stream`; schema modules into `@better-effect/schema` over Standard Schema; logging, metrics and tracing into OpenTelemetry via `@better-effect/opentelemetry`; data-structure and utility namespaces into platform built-ins; transactional memory, optics, type classes and runtime internals disappear; graph, decimal, rational, semver, diff and ignore-file toolkits are out of scope.
- Three provisional rows are `open` because the target design does not settle them and their modules are in other batches: `Pool` (own resource pool or the client library pool), `Redacted` (secret wrapper in `@better-effect/config`), `SubscriptionRef` (observable value primitive). The questions are stated in the rows. Open questions of this batch itself are Q-C09-01 to Q-C09-06 in the module files.

> Synced from Google Drive (master) at H12, 2026-12-01; do not edit here — edit on Drive. (Placed at the end, not the top: lint mapping provenance tests refer to line numbers of these files.)
