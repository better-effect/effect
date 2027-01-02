# Conversion bundle P02-docs-v4 (P02-docs-v4 (R6 ledger fixes 29 Nov))


---
<!-- file: web/content/docs/v4/error-management/timing-out.mdx.md -->

# Timing Out → better-effect

Upstream page: content/docs/v4/error-management/timing-out.mdx

What it teaches:
- Putting a deadline on an operation; the operation is cancelled when the deadline wins
- Three outcomes for the deadline: a typed timeout error, an "absent" value, or a fallback operation
- Turning a timeout into a domain error or a defect through the fallback
- Work that cannot be cancelled delays the timeout; detaching work to return early is discouraged

Page disposition: merge into better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "Timeouts (upstream: Effect.timeout, timeoutOption, timeoutOrElse)"

Target: better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "Timeouts (upstream: Effect.timeout, timeoutOption, timeoutOrElse)". Reason: One function `timeout(op, ms, { orElse })` covers all three upstream variants (G1 parity row, CC-02).

## better-effect page outline

- `timeout(op, ms)`: aborts the op through its signal and fails with a tagged timeout error
- `timeout(op, ms, { orElse })`: fallback value or op; return `undefined` for "absent"; `fail(new RequestTimeout(...))` for a domain error
- Failures that happen before the deadline pass through unchanged
- Cooperative cancellation: code that ignores `signal` keeps running (RISK-02, lint `forward-signal`)
- Timeouts and retries: never retry a timed-out non-idempotent call (CC-06)
- Testing deadlines with `fakeClock`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.timeout` | core | `timeout(op, ms)` | on `AbortSignal.timeout` + `AbortSignal.any` (CC-02) |
| `Cause.TimeoutError` | open | a `NamedError("Timeout")` error exported by `@better-effect/core` and added to `E` by `timeout` | name and shape not fixed in G2; see open question |
| `Effect.timeoutOption` | core | `timeout(op, ms, { orElse: () => undefined })` | `T \| undefined` replaces Option |
| `Effect.timeoutOrElse` | core | `timeout(op, ms, { orElse })` | R3 §3 |
| `Effect.never` | platform | `await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)))` | only useful in tests and servers |
| `Effect.flip` | not-needed | `const r = await run(op, deps); if (r.kind !== 'ok') r.error` | no channel swap; read the error from the `Result` |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.die` | platform | `throw new Error(...)` | defects are native throws (DL-27) |
| `Effect.failCause` | not-needed | `return fail(error)` for a failure, `throw defect` for a defect | no Cause value (DL-27, CC-01) |
| `Cause.die` | platform | `throw new Error(...)` inside `orElse` | defect = native throw (DL-27) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |
| `Exit.fail` | core | `err(error)` |  |
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |
| `Option.none` | platform | `undefined` |  |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `uninterruptible region (concept)` | not-needed | do not pass `signal` to the call that must finish: `await db.commit()` instead of `await db.commit({ signal })` | cooperative cancellation (RISK-02) |
| `detached / supervised fork (concept)` | open | `appScope.spawn(op)` on a `scope` held by the composition root | same open question as P01 fibers page (detached work) |

## You already have this

Three timeout operators upstream; one function with an option here. The clock does not care how many names it has.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Effect.never` → `await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)))` (only useful in tests and servers)
- `Effect.die` → `throw new Error(...)` (defects are native throws (DL-27))
- `Cause.die` → `throw new Error(...)` inside `orElse` (defect = native throw (DL-27))
- `Option.none` → `undefined`
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)

Gone by design:

- `Effect.flip` → `const r = await run(op, deps); if (r.kind !== 'ok') r.error` (no channel swap; read the error from the `Result`)
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.failCause` → `return fail(error)` for a failure, `throw defect` for a defect (no Cause value (DL-27, CC-01))
- `uninterruptible region (concept)` → do not pass `signal` to the call that must finish: `await db.commit()` instead of `await db.commit({ signal })` (cooperative cancellation (RISK-02))


## Notes and gaps

- OPEN: What does a bare `timeout(op, ms)` fail with? Proposal: a core `TimeoutError` tagged error (`class Timeout extends NamedError("Timeout")<{ ms: number }>`) added to `E`; G2 lists `timeout` but not the error type.
- OPEN: When the deadline fires and the body ignores `signal`, does `timeout` return at the deadline (leaving the body running, unobserved) or wait for the body to settle? Upstream waits; G2 BP-02 does not say.

---
<!-- file: web/content/docs/v4/error-management/two-error-types.mdx.md -->

# Two Types of Errors → better-effect

Upstream page: content/docs/v4/error-management/two-error-types.mdx

What it teaches:
- Expected errors are part of the domain and visible in the type
- Unexpected errors (defects) are bugs or broken invariants and are not in the type
- Defects are normally only inspected or reported at application boundaries

Page disposition: merge into better-effect page "Errors" (`@better-effect/core`), opening section "Failures and defects (upstream: expected errors vs defects)"

Target: better-effect page "Errors" (`@better-effect/core`), opening section "Failures and defects (upstream: expected errors vs defects)". Reason: Same two-way split, stated by CC-01 and DL-27; a short intro rather than a page of its own.

## better-effect page outline

- Failure: a `NamedError` value in the declared `errors` of an Op, returned inside `Result`
- Defect: a thrown `Error` with a native stack; never caught by the library
- Third outcome: aborted (signal)
- Where to look at defects: `settle` for compensation, the host error reporter otherwise

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.catch` | core | `recover(op, handlers)` covering every tag, or `orElse(op, fallback)` |  |
| `Effect.catchTag` | core | `recover(op, { Tag: handler })` | removes the tag from `E` |
| `Effect.exit` | core | `settle(op)` | ok / failure / defect / aborted (B-04) |
| `Effect.catchDefect` | platform | `try { await use(sub) } catch (defect) { … }` | defects are ordinary throws (DL-27); aligned to API ledger packages/effect/Effect#catchDefect (R-B) |
| `Effect.catchCause` | core | `settle(op)` then branch on the outcome kind | PT-22 compensation |
| `Cause` | not-needed | `r.error` (failure), a caught `Error` (defect), `signal.reason` (abort) | no cause tree (DL-27, CC-01) |

## You already have this

What the upstream page reaches for, and what you write instead:

Gone by design:

- `Cause` → `r.error` (failure), a caught `Error` (defect), `signal.reason` (abort) (no cause tree (DL-27, CC-01))


---
<!-- file: web/content/docs/v4/error-management/unexpected-errors.mdx.md -->

# Unexpected Errors → better-effect

Upstream page: content/docs/v4/error-management/unexpected-errors.mdx

What it teaches:
- Creating a defect on purpose for impossible states
- Promoting a typed failure to a defect when it cannot be handled
- Looking at the full outcome (success, failure, defect, interruption) as a value
- Recovering from defects only, or from any cause, at a boundary

Page disposition: merge into better-effect page "Errors" (`@better-effect/core`), section "Failures, defects, aborts (upstream: Effect.die, orDie, catchDefect, catchCause)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Failures, defects, aborts (upstream: Effect.die, orDie, catchDefect, catchCause)". Reason: Defects are thrown values that `run` reports as `kind: 'defect'` (DL-27); inspection is `settle`, recovery is `try/catch` (B-04).

## better-effect page outline

- Raising a defect: `throw new Error(...)`
- Failure → defect: `throw new Error(msg, { cause: r.error })` after `settle`/`run`, or the same kind check at the edge
- `settle(op)`: ok, failure, defect, aborted
- Boundary recovery from a defect: `try/catch` or `settle` in the recipe, never in domain ops
- Prefer `recover` for domain errors

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const safePlugin = op<{ deps: { plugin: Plugin } }>('safePlugin')(async ({ use, deps }) => {
  const outcome = await use(settle(deps.plugin.start));
  if (outcome.kind === "defect") return `disabled plugin: ${String(outcome.defect)}`;
  if (outcome.kind === "aborted") throw outcome.reason; // let cancellation pass
  return "started";
});
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.die` | platform | `throw new Error(...)` | defects are native throws (DL-27) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.orDie` | core | `orElse(sub, (e) => { throw new Error('unexpected', { cause: e }) })` | turning a failure into a defect is a visible `throw`; aligned to API ledger packages/effect/Effect#orDie (R-B) |
| `Effect.mapError` | core | `mapError(op, f)` |  |
| `Effect.exit` | core | `settle(op)` | ok / failure / defect / aborted (B-04) |
| `Effect.result` | open | `settle(op)` inside an op; `run(op, …)` at the edge | failure becomes a value; Q-C08-02 (`attempt(sub)` vs only `settle`); `settle` is the answer today |
| `Effect.catchDefect` | platform | `try { await use(sub) } catch (defect) { … }` | defects are ordinary throws (DL-27); aligned to API ledger packages/effect/Effect#catchDefect (R-B) |
| `Effect.catchCause` | core | `settle(op)` then branch on the outcome kind | PT-22 compensation |
| `Effect.failCause` | not-needed | `return fail(error)` for a failure, `throw defect` for a defect | no Cause value (DL-27, CC-01) |
| `Effect.catch` | core | `recover(op, handlers)` covering every tag, or `orElse(op, fallback)` |  |
| `Effect.catchTag` | core | `recover(op, { Tag: handler })` | removes the tag from `E` |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |
| `Effect.runSyncExit` | not-needed | `await run(op, deps)` → `Result`; `settle(op)` for defect/aborted | no sync runner, no Exit |
| `Exit.isFailure` | core | `result.kind !== 'ok'`; `settle` outcome kind for defect/aborted |  |
| `Exit.Exit` | core | `Result<A, E>`; the four-way outcome of `settle` | banned name (CC-08) |
| `Cause.isDieReason` | core | `outcome.kind === "defect"` on a `settle` outcome |  |
| `Cause.hasDies` | core | `outcome.kind === "defect"` |  |
| `cause.reasons` | not-needed | `outcome.defect instanceof AggregateError ? outcome.defect.errors : [outcome.defect]` | CC-01 |
| `Predicate.isError` | platform | `Error.isError(x)` (ES2026) or `x instanceof Error` |  |

## You already have this

`Effect.die(new Error("boom"))`. JavaScript has had a keyword for this since 1999.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Effect.die` → `throw new Error(...)` (defects are native throws (DL-27))
- `Effect.orDie` → `const r = await run(op, deps); if (r.kind !== 'ok') throw new Error(..., { cause: r.error })`, or the same kind check at the edge (turning a failure into a defect is a visible `throw`)
- `Predicate.isError` → `Error.isError(x)` (ES2026) or `x instanceof Error`

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)
- `Effect.failCause` → `return fail(error)` for a failure, `throw defect` for a defect (no Cause value (DL-27, CC-01))
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)
- `Effect.runSyncExit` → `await run(op, deps)` → `Result`; `settle(op)` for defect/aborted (no sync runner, no Exit)
- `cause.reasons` → `outcome.defect instanceof AggregateError ? outcome.defect.errors : [outcome.defect]` (CC-01)


## Notes and gaps

- OPEN: Exact shape of the `settle` outcome is not in G2. Proposed: `{ kind: "ok", value } | { kind: "failure", error } | { kind: "defect", defect: unknown } | { kind: "aborted", reason: unknown }`. P01 pages and this one assume it.

---
<!-- file: web/content/docs/v4/error-management/yieldable-errors.mdx.md -->

# Yieldable Errors → better-effect

Upstream page: content/docs/v4/error-management/yieldable-errors.mdx

What it teaches:
- Error classes from the data module can be raised directly inside a generator body
- Untagged vs tagged error base classes
- Tag strings must be unique or handlers cannot tell errors apart

Page disposition: merge into better-effect page "Errors" (`@better-effect/core`), section "Defining errors with NamedError (upstream: yieldable errors, Data.Error, Data.TaggedError)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Defining errors with NamedError (upstream: yieldable errors, Data.Error, Data.TaggedError)". Reason: No generators; raising is `return fail(new X())`. Only the tagged base and the uniqueness warning carry over.

## better-effect page outline

- `class NotFound extends NamedError("NotFound")<{ id: string }> {}`
- Raising: `return fail(new NotFound({ id }))`; the error must be declared
- Handling: `recover(op, { NotFound: … })`
- Tags must be unique across the app; suggest a `Domain/Name` convention

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Data.Error` | platform | `class ConfigMissing extends Error { override name = 'ConfigMissing' }` for defects; use `NamedError` when it is an expected failure | untagged expected errors cannot be handled by `recover`; aligned to API ledger packages/effect/Data#Error (R-B) |
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `yield* new X()` | core | `return fail(new X({...}))` | no yieldable protocol |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.catchTag` | core | `recover(op, { Tag: handler })` | removes the tag from `E` |
| `Effect.catchTags` | core | `recover(op, { A: …, B: … })` | exhaustive when all tags handled |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |
| `Effect.runSyncExit` | not-needed | `await run(op, deps)` → `Result`; `settle(op)` for defect/aborted | no sync runner, no Exit |
| `Exit.fail` | core | `err(error)` |  |

## You already have this

An error you can `yield*` is a neat trick. `return fail(x)` reads fine without it.

What the upstream page reaches for, and what you write instead:

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)
- `Effect.runSyncExit` → `await run(op, deps)` → `Result`; `settle(op)` for defect/aborted (no sync runner, no Exit)


## Notes and gaps

- OPEN: Duplicate tag strings are as undetectable in better-effect as upstream. Should `@better-effect/lint` get a `no-duplicate-error-name` rule (cheap, project-wide), or is a naming convention enough?

---
<!-- file: web/content/docs/v4/getting-started.mdx.md -->

# Getting Started → better-effect

Upstream page: content/docs/v4/getting-started.mdx

What it teaches:
- How the guide section is organised and where newcomers should start
- Links to the guide areas and the API reference
- Advice for coding with LLMs and the language-service plugin; community link

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Getting started" (docs index). Reason: Every doc set needs an entry page; contents are rewritten around the better-effect page list.

## better-effect page outline

- Start here: "Writing ops" → "Errors" → "Dependencies and wiring" → "Concurrency and cancellation"
- Guide map by package: core, wire, schedule, cache, test, otel, schema, config, stream, sync, recipes
- For AI agents: `llms.txt` and `api-manifest.json` per version (CC-12)
- Tooling is optional: stock `tsc`/`tsgo`; `@better-effect/lint` rules are conveniences (CC-10)
- Coming from Effect: mapping table and `@better-effect/cli`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect LSP plugin / tsgo fork` | tooling | `npx tsc --noEmit` (stock); optional `@better-effect/lint` rules | C-01: no compiler fork or required plugin |
| `LLM guidance (article, sample repo)` | tooling | point the agent at `node_modules/@better-effect/core/llms.txt` and `api-manifest.json` | CC-12, QG-07 |
| `API reference` | tooling | reference pages generated from `api-manifest.json` |  |

## You already have this

What the upstream page reaches for, and what you write instead:

Tooling:

- `Effect LSP plugin / tsgo fork` → `npx tsc --noEmit` (stock); optional `@better-effect/lint` rules (C-01: no compiler fork or required plugin)
- `LLM guidance (article, sample repo)` → point the agent at `node_modules/@better-effect/core/llms.txt` and `api-manifest.json` (CC-12, QG-07)
- `API reference` → reference pages generated from `api-manifest.json`


---
<!-- file: web/content/docs/v4/getting-started/building-pipelines.mdx.md -->

# Building Pipelines → better-effect

Upstream page: content/docs/v4/getting-started/building-pipelines.mdx

What it teaches:
- Composing transformations left to right with a pipe function or method
- Why the library exposes functions rather than methods (tree shaking, extension)
- The basic sequencing operators: transform, replace, chain, observe, combine
- Optional and result values can be chained as if they were effects

Page disposition: platform-note: section "Pipelines (upstream: pipe, map, flatMap, andThen, tap): statements in an async body" in better-effect page "Writing ops" (`@better-effect/core`), upstream and JS shown side by side

Target: section "Pipelines (upstream: pipe, map, flatMap, andThen, tap): statements in an async body" in better-effect page "Writing ops" (`@better-effect/core`), upstream and JS shown side by side. Reason: Sequencing is native `await use(...)` in an async body; pipe-style composition is not part of the design (DL-01, DL-04, CC-08).

## better-effect page outline

- Sequence with statements: `const a = await use(x); const b = await use(f(a));`
- The few combinators that exist (`map`, `tap`, `all`, `recover`, `mapError`, `orElse`) take the op as first argument; one call shape
- Per-function entry points keep tree shaking (C-06)
- A `Result` from plain code enters an op with `if (r.kind !== 'ok') return fail(r.error)`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const charge = op<{ errors: ZeroRate; deps: { db: Db } }>('charge')(async ({ use }) => {
  const [amount, rate] = await use(all([fetchAmount, fetchRate]));
  const discounted = await use(applyDiscount(amount, rate));
  return `Final amount to charge: ${discounted + 1}`;
});
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `pipe` | not-needed | `subtractTen(double(increment(5)))` or three `const` lines | no pipe-heavy style (DL-04) |
| `.pipe() method` | not-needed | `map(all([a, b]), f)` or `const x = await use(all([a, b]))` | an Op is a plain function, it has no methods |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Effect.flatMap` | core | `const a = await use(first); const b = await use(next(a))` | banned name (CC-08); aligned to API ledger packages/effect/Effect#flatMap (R-B) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | two statements, in order, like the name says; aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Effect.tap` | core | `tap(op, f)` or a statement after `await use(op)` |  |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Effect.tryPromise` | core | `airlock({ classify: mapError })((signal) => …)` | same shape (R3 §3) |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.fromOption` | platform | `if (x === undefined) return fail(new Missing())` | no Option; absence that is an error becomes a `NamedError` failure |
| `Effect.fromResult` | core | `if (r.kind !== 'ok') return fail(r.error); r.value` | a possible tiny helper; see open question |
| `Option.some` | platform | `x` (the value itself) | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Option` | platform | `T \| undefined` |  |
| `Result.Result` | core | `Result<A, E>` |  |
| `Result.succeed` | core | `ok(value)` |  |
| `Result.fail` | core | `err(error)` |  |
| `UnknownError` | core | `airlock({ classify: (cause) => new FetchFailed({ cause }) })((signal) => fetch(url, { signal }))`: you name the error | `airlock` never invents an error type |
| `NoSuchElementError` | not-needed | `class Missing extends NamedError("Missing") {}` then `if (x === undefined) return fail(new Missing())` |  |

## You already have this

`pipe(5, increment, double)`. For when calling three functions needed a fourth.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Console.log` → `console.log("Hello, World!")`
- `Effect.fromOption` → `if (x === undefined) return fail(new Missing())` (no Option; absence that is an error becomes a `NamedError` failure)
- `Option.some` → `x` (the value itself) (`T | undefined` replaces Option)
- `Option.none` → `undefined`
- `Option` → `T | undefined`

Gone by design:

- `pipe` → `subtractTen(double(increment(5)))` or three `const` lines (no pipe-heavy style (DL-04))
- `.pipe() method` → `map(all([a, b]), f)` or `const x = await use(all([a, b]))` (an Op is a plain function, it has no methods)
- `Effect.as` → `await use(op); return "new value";`
- `Effect.flatMap` → `const a = await use(x); const b = await use(f(a))` (banned name (CC-08))
- `Effect.andThen` → `const a = await use(x); const b = await use(f(a));` (two statements, in order, like the name says)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `NoSuchElementError` → `class Missing extends NamedError("Missing") {}` then `if (x === undefined) return fail(new Missing())`


## Use these instead

A function for calling functions in order. The language shipped with one: the semicolon.

- Nothing to install: `const` bindings, `await`, and Array / Iterator helper methods (`map`, `filter`, `toSorted`, `Iterator.prototype.map`) for data pipelines

## Notes and gaps

- OPEN: Should `use` accept a plain `Result<A, E>` as well as an Op (`await use(parse(input))`), so sync helpers returning `Result` compose without an `if`? It costs one overload on `use` (type depth, QG-05) and saves a three-line pattern.

---
<!-- file: web/content/docs/v4/getting-started/creating-effects.mdx.md -->

# Creating Effects → better-effect

Upstream page: content/docs/v4/getting-started/creating-effects.mdx

What it teaches:
- Why thrown exceptions are invisible in signatures, and how success/failure constructors make them explicit
- Wrapping synchronous code, with and without a failure mapping
- Wrapping promises and callback APIs, including cleanup on cancellation
- Deferring construction for laziness, recursion and return-type unification

Page disposition: merge into better-effect page "Writing ops" (`@better-effect/core`), sections "Your first op (upstream: Effect.succeed, fail, sync, try)" and "Lifting existing code (upstream: Effect.promise, tryPromise, callback, suspend)"

Target: better-effect page "Writing ops" (`@better-effect/core`), sections "Your first op (upstream: Effect.succeed, fail, sync, try)" and "Lifting existing code (upstream: Effect.promise, tryPromise, callback, suspend)". Reason: An Op body is a native async function, so most constructors vanish; `op`, `fail` and `airlock` remain.

## better-effect page outline

- Why declare errors: a thrown exception is not in the type
- Your first op: `op<{ errors }>('loadUser')(async ({ fail }) => …)`; success is `return`
- Sync code that may throw: `try/catch` → `fail(new X({ cause }))`
- Promises: `airlock({ classify: mapError })((signal) => fetch(url, { signal }))`; without `mapError` a rejection is a defect
- Callback APIs: `new Promise` or `Promise.withResolvers` inside `airlock`, cleanup on `signal`
- Ops are lazy by construction: nothing runs until `run`/`use`; recursion needs no trampoline helper
- Cheat sheet: upstream constructor → better-effect

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
class BadJson extends NamedError("BadJson")<{ cause: unknown }> {}

const parse = (input: string) =>
  op<{ errors: BadJson }>('parse')(async ({ fail }) => {
    try { return JSON.parse(input) as unknown; }
    catch (cause) { return fail(new BadJson({ cause })); }
  });

const readFile = (name: string) =>
  airlock({ classify: (cause) => new ReadFailed({ name, cause }) })((signal) => fs.promises.readFile(name, { signal }));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.try` | platform | `try { … } catch (e) { return fail(new X({ cause: e })) }` in the op body |  |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Effect.tryPromise` | core | `airlock({ classify: mapError })((signal) => …)` | same shape (R3 §3) |
| `Effect.callback` | platform | `await new Promise<T>((resolve, reject) => { const req = start(resolve, reject); signal.addEventListener('abort', () => req.destroy(signal.reason), { once: true }) })` | cleanup through `signal` (R3 §3); aligned to API ledger packages/effect/Effect#callback (R-B) |
| `Effect.suspend` | not-needed | `const good = op()(async () => i++)`: the body runs on every call | a function is already suspended |
| `Effect.zipWith` | core | `all([x, y])` then a plain expression |  |
| `Effect.void` | platform | `return` | aligned to API ledger packages/effect/Effect#void (R-B) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Fiber.interrupt` | open | `controller.abort()` on the `AbortController` whose signal the op was started with | Q-C09-01 (abort handle on spawn) |
| `Effect.flip` | not-needed | `const r = await run(op, deps); if (r.kind !== 'ok') r.error` | no channel swap; read the error from the `Result` |
| `Effect.catch` | core | `recover(op, handlers)` covering every tag, or `orElse(op, fallback)` |  |
| `Effect.catchTag` | core | `recover(op, { Tag: handler })` | removes the tag from `E` |
| `Effect.catchDefect` | platform | `try { await use(sub) } catch (defect) { … }` | defects are ordinary throws (DL-27); aligned to API ledger packages/effect/Effect#catchDefect (R-B) |
| `Effect.isEffect` | not-needed | `typeof x === 'function'`; no API accepts "value or op", so there is nothing to tell apart | see open question on the getting-started page; runtime brand still asked in Q-U-P02-06 |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |
| `Exit.fail` | core | `err(error)` |  |
| `UnknownError` | core | `airlock({ classify: (cause) => new FetchFailed({ cause }) })(f)`; omit the mapper and the rejection stays a defect | forces a deliberate choice of error type |
| `resume (callback argument)` | platform | `resolve` / `reject` of `new Promise` or `Promise.withResolvers()` |  |
| `callback cleanup effect / AbortSignal argument` | platform | `signal.addEventListener("abort", cleanup, { once: true })` | CC-02 |

## You already have this

`Effect.succeed(42)`. A constructor for the concept of returning.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Effect.try` → `try { … } catch (e) { return fail(new X({ cause: e })) }` in the op body
- `Fiber.interrupt` → `controller.abort()` on the `AbortController` whose signal the op was started with
- `resume (callback argument)` → `resolve` / `reject` of `new Promise` or `Promise.withResolvers()`
- `callback cleanup effect / AbortSignal argument` → `signal.addEventListener("abort", cleanup, { once: true })` (CC-02)

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)
- `Effect.suspend` → `const good = op()(async () => i++)`: the body runs on every call (a function is already suspended)
- `Effect.void` → `return;`
- `Effect.flip` → `const r = await run(op, deps); if (r.kind !== 'ok') r.error` (no channel swap; read the error from the `Result`)
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)


## Notes and gaps

- OPEN: Is there any runtime way to tell an Op from another function (upstream `isEffect`)? An Op is a bare function; `@better-effect/lint` `no-floating-op` relies on types. If recipes need a runtime check, `op` would have to attach a symbol.
- OPEN: Deep sync recursion: an Op that calls itself through `await use` is stack-safe (each await unwinds), but each level costs a promise. Document as a caveat, or provide nothing (pure recursion needs no Op)?

---
<!-- file: web/content/docs/v4/getting-started/devtools.mdx.md -->

# Devtools → better-effect

Upstream page: content/docs/v4/getting-started/devtools.mdx

What it teaches:
- A patched TypeScript-Go build with a language-service plugin adds library-specific diagnostics, hovers, completions and refactors
- The same diagnostics at build time and through a patched oxlint / Vite Plus
- An editor extension that shows fibers, context and span stacks while debugging

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Tooling" (`@better-effect/lint`, `@better-effect/cli`). Reason: Tooling is optional by rule (C-01, CC-10) and much smaller, but a page listing what exists is still needed.

## better-effect page outline

- Nothing to install: stock `tsc`/`tsgo`, stock debugger; breakpoints and stacks are native (QG-02)
- `@better-effect/lint`: oxlint/ESLint rules `no-floating-op`, `forward-signal`, `exhaustive-recover`
- Editor quick-fix "declare missing error/dep" (G2 BP-01)
- `@better-effect/cli`: Effect → be, version upgrades, `eject`
- Debugging: ordinary async stack, `signal.aborted`, OTel spans for the span stack

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `@effect/tsgo (patched TypeScript-Go + language service)` | not-needed | stock `tsc` / `tsgo` | C-01: no compiler fork, no required plugin |
| `@effect/language-service plugin: quick info` | not-needed | plain hovers show `Op<A, E, R>` with named aliases | QG-05, CC-09 |
| `diagnostic: floating effect` | tooling | `@better-effect/lint` `no-floating-op` |  |
| `diagnostic: layer requirement leaks / scope violations` | not-needed | compile error at `use` / `wire` from declared deps | DL-02 |
| `diagnostic: unnecessary gen / pipe` | not-needed | nothing to flag: bodies are `async` functions and calls are `f(x)` |  |
| `diagnostic: catch on an effect that cannot fail` | tooling | type error: `recover` handlers are keyed by tags in `E`; `exhaustive-recover` lint |  |
| `diagnostic: multiple library versions` | open | `npm ls @better-effect/core` (see open question) | see open question |
| `completions / scaffolds` | tooling | editor snippets for `op`, `NamedError`; quick-fix "declare missing error/dep" | G2 BP-01 |
| `refactor: async → Effect` | tooling | `@better-effect/cli` async → op (and `eject` for the way back) | CC-13 |
| `refactor: generate tagged errors` | tooling | quick-fix that creates a `NamedError` class | proposal, not in G2 |
| `refactor: pipe conversion / pipe styles / layer composition` | not-needed | nothing to convert: `f(g(x))` and one `wire({...})` object |  |
| `oxlint / Vite Plus integration (patched)` | tooling | `@better-effect/lint` as a normal oxlint/ESLint plugin, no patching | CC-10 |
| `VS Code / Cursor extension: fibers, context, span stack, pause on defect` | not-needed | the stock debugger: enable "pause on uncaught exceptions" for defects; inspect `deps` and `signal.aborted` as locals | DL-01, DL-27 |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `recommended (oxlint preset from @effect/tsgo/oxlint-presets)` | tooling | `{ "plugins": ["@better-effect/lint"], "rules": { "@better-effect/no-floating-op": "error" } }` in `.oxlintrc.json` | preset name open |
| `Effect.gen` | core | `op<…>('loadUser')(async …)` |  |
| `Context.Service` | not-needed | field in the declared `deps` type | disposition aligned to API ledger (R-B) |
| `Data.TaggedError` | core | `NamedError("X")<{…}>` |  |

## You already have this

A patched compiler to tell you an effect was left floating. Here the stock compiler and a lint rule have to do.

What the upstream page reaches for, and what you write instead:

Open standards:

- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))

Tooling:

- `diagnostic: floating effect` → `@better-effect/lint` `no-floating-op`
- `diagnostic: catch on an effect that cannot fail` → type error: `recover` handlers are keyed by tags in `E`; `exhaustive-recover` lint
- `completions / scaffolds` → editor snippets for `op`, `NamedError`; quick-fix "declare missing error/dep" (G2 BP-01)
- `refactor: async → Effect` → `@better-effect/cli` async → op (and `eject` for the way back) (CC-13)
- `refactor: generate tagged errors` → quick-fix that creates a `NamedError` class (proposal, not in G2)
- `oxlint / Vite Plus integration (patched)` → `@better-effect/lint` as a normal oxlint/ESLint plugin, no patching (CC-10)
- `recommended (oxlint preset from @effect/tsgo/oxlint-presets)` → `{ "plugins": ["@better-effect/lint"], "rules": { "@better-effect/no-floating-op": "error" } }` in `.oxlintrc.json` (preset name open)

Gone by design:

- `@effect/tsgo (patched TypeScript-Go + language service)` → stock `tsc` / `tsgo` (C-01: no compiler fork, no required plugin)
- `@effect/language-service plugin: quick info` → plain hovers show `Op<A, E, R>` with named aliases (QG-05, CC-09)
- `diagnostic: layer requirement leaks / scope violations` → compile error at `use` / `wire` from declared deps (DL-02)
- `diagnostic: unnecessary gen / pipe` → nothing to flag: bodies are `async` functions and calls are `f(x)`
- `refactor: pipe conversion / pipe styles / layer composition` → nothing to convert: `f(g(x))` and one `wire({...})` object
- `VS Code / Cursor extension: fibers, context, span stack, pause on defect` → the stock debugger: enable "pause on uncaught exceptions" for defects; inspect `deps` and `signal.aborted` as locals (DL-01, DL-27)


## Use these instead

A forked compiler build to lint one library. The unforked one still works.

- [typescript](https://www.npmjs.com/package/typescript) (Apache-2.0): the stock compiler (TS 7 native or 5.8+). C-01: better-effect needs no fork, transformer or plugin.
- [oxlint](https://www.npmjs.com/package/oxlint) (MIT): fast linter with type-aware rules. Hosts the optional `@better-effect/lint` rules unpatched.
- [typescript-eslint](https://www.npmjs.com/package/typescript-eslint) (MIT): ESLint tooling for TypeScript. `no-floating-promises` already catches an un-awaited `use(...)`.

## Notes and gaps

- OPEN: Two copies of `@better-effect/core` in one bundle: since an Op is a plain function and `Result` a plain object, do they interoperate by design (no `instanceof`, no symbols)? If yes, state it as a guarantee and no version-conflict diagnostic is needed; the internal short-circuit sentinel is the one thing that must not be identity-checked across copies.
- OPEN: G2 lists three lint rules. This page suggests two more candidates: `no-duplicate-error-name` and "generate NamedError error" quick-fix. Accept, or keep `@better-effect/lint` at three rules?

---
<!-- file: web/content/docs/v4/getting-started/importing-effect.mdx.md -->

# Importing Effect → better-effect

Upstream page: content/docs/v4/getting-started/importing-effect.mdx

What it teaches:
- One package gives the core; named vs namespace imports
- Tree shaking depends on the bundler for the named-import barrel
- Functions over methods for tree shaking and extension

Page disposition: merge into better-effect page "Installation and imports", section "Imports (upstream: importing the Effect module, named vs namespace)"

Target: better-effect page "Installation and imports", section "Imports (upstream: importing the Effect module, named vs namespace)". Reason: Half a page: named imports from `@better-effect/core` and per-function entry points (C-06).

## better-effect page outline

- `import { op, run, NamedError } from "@better-effect/core"`
- Per-function entry points for bundlers without deep scope analysis
- No namespace objects: functions are imported by name, so there is one import style
- Other packages are separate installs (`@better-effect/wire`, `@better-effect/schedule`, …)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `import { Effect } from "effect"` | core | `import { op, run, … } from "@better-effect/core"` | named function imports only |
| `import * as Effect from "effect/Effect"` | core | per-function entry points, e.g. `@better-effect/core/recover` | C-06 |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.Effect` | core | `Op<A, E, R>` |  |

## You already have this

What the upstream page reaches for, and what you write instead:

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Notes and gaps

- OPEN: Exact subpath naming for per-function entry points (`@better-effect/core/recover` vs `@better-effect/core/fn/recover`) is not fixed in G1 C-06.

---
<!-- file: web/content/docs/v4/getting-started/installation.mdx.md -->

# Installation → better-effect

Upstream page: content/docs/v4/getting-started/installation.mdx

What it teaches:
- Requirements (TypeScript and runtime versions) and strict mode
- Creating a project on Node, Bun or Deno and running a hello-world from `.ts`
- Adding the library to a Vite + React app

Page disposition: merge into better-effect page "Installation and imports", section "Install and hello world (upstream: Installation)"

Target: better-effect page "Installation and imports", section "Install and hello world (upstream: Installation)". Reason: Same job with better-effect requirements (C-01, C-02, C-09).

## better-effect page outline

- Requirements: TypeScript ≥ 5.8 or TS 7, `strict`, ESM; Node ≥ 24, Bun, Deno, browsers, edge
- Install `@better-effect/core` from npm or JSR
- tsconfig: `strict`, `erasableSyntaxOnly` (recommended so sources run under type stripping)
- Hello world run with `node src/index.ts` (no build step)
- React: the React recipe (open, Q-P3-16) `useOp(op, deps)`
- Lambda / Workers pointers (RT-04)

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { op, run } from "@better-effect/core";

const hello = op()(async () => "Hello, World!");
console.log(unwrap(await run(hello, {})));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `React usage (useMemo + runSync in a handler)` | out-of-scope | the React recipe (open, Q-P3-16) `useOp(op, deps)` | aborts on unmount (G2 §7); recipe: airlocks/ (React recipe; open, Q-P3-16) (Q-P3-18 open: disposition word) |
| `tsx fallback for old Node` | not-needed | `node src/index.ts` on Node ≥ 24 (type stripping) | C-02, C-09 |

## You already have this

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Console.log` → `console.log("Hello, World!")`

Gone by design:

- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)
- `tsx fallback for old Node` → `node src/index.ts` on Node ≥ 24 (type stripping) (C-02, C-09)


## Notes and gaps

- OPEN: Does `op()` accept no type argument for the "no errors, no deps" case (as the sketch assumes), and may `run` omit the deps argument when `R` is `{}`?

---
<!-- file: web/content/docs/v4/getting-started/running-effects.mdx.md -->

# Running Effects → better-effect

Upstream page: content/docs/v4/getting-started/running-effects.mdx

What it teaches:
- Runner functions: synchronous, promise-returning, outcome-returning, and background (fiber)
- What happens when a synchronous runner meets async work
- Run at the edge of the program, async by default

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Running ops" (`@better-effect/core`). Reason: Direct equivalents `run`; the sync and fiber runners disappear.

## better-effect page outline

- `run(op, deps, { signal, clock })` → `Promise<Result<A, E>>`
- `unwrap(await run(op, deps, opts))` → `Promise<A>`, throws `E`
- Defects reject the promise with their native stack in both
- Run at the edge: one call per request / job / CLI command; `runMain` for processes
- Background work: keep the promise and an `AbortController`, or use `scope` + `spawn`
- Calling an Op directly: it is a function taking one options object `({ deps, signal })`
- No sync runner: pure code needs no Op
- Cheat sheet

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |
| `Effect.runSyncExit` | not-needed | `await run(op, deps)` → `Result`; `settle(op)` for defect/aborted | no sync runner, no Exit |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |
| `Effect.runFork` | core | `run(op, deps, { signal: controller.signal })` without awaiting, or `scope` + `spawn` | no fiber handle; the promise plus an `AbortController` play that role |
| `Fiber.interrupt` | open | `controller.abort()` on the `AbortController` whose signal the op was started with | Q-C09-01 (abort handle on spawn) |
| `Effect.repeat` | package | `@better-effect/schedule` `repeat(op, { times, delay \| policy })` |  |
| `Schedule.spaced` | package | `@better-effect/schedule` `delay: ms` |  |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Exit.succeed` | core | `ok(value)` | `Result` replaces Exit for typed outcomes |
| `Exit.fail` | core | `err(error)` |  |
| `AsyncFiberError` | not-needed | `await run(op, deps)`: there is no sync runner to misuse |  |
| `Fiber` | not-needed | `const c = new AbortController(); const p = run(op, deps, { signal: c.signal });` | DL-01 |
| `Exit / Cause` | core | `Result<A, E>` from `run`; `settle` for defect/aborted |  |

## You already have this

Five runners upstream, one of which throws when it meets a promise. Two here; both return one.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Fiber.interrupt` → `controller.abort()` on the `AbortController` whose signal the op was started with
- `Console.log` → `console.log("Hello, World!")`

Gone by design:

- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)
- `Effect.runSyncExit` → `await run(op, deps)` → `Result`; `settle(op)` for defect/aborted (no sync runner, no Exit)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `AsyncFiberError` → `await run(op, deps)`: there is no sync runner to misuse
- `Fiber` → `const c = new AbortController(); const p = run(op, deps, { signal: c.signal });` (DL-01)


## Notes and gaps

- DECIDED 1 Dec late (DL-136, D-36): an op called directly takes ONE options object, `op({ deps, signal, now, sleep, random })`, every field optional; `eject` writes `({ deps, signal })`. Whether `run` follows the same shape is open (Q-P3-54).

---
<!-- file: web/content/docs/v4/getting-started/the-effect-type.mdx.md -->

# The Effect Type → better-effect

Upstream page: content/docs/v4/getting-started/the-effect-type.mdx

What it teaches:
- The central type has three parameters: success, expected error, requirements
- Values of the type are lazy, immutable descriptions executed by a runtime
- Helper types extract each parameter

Page disposition: merge into better-effect page "Writing ops" (`@better-effect/core`), section "The Op type (upstream: the Effect type, Effect<Success, Error, Requirements>)"

Target: better-effect page "Writing ops" (`@better-effect/core`), section "The Op type (upstream: the Effect type, Effect<Success, Error, Requirements>)". Reason: Same three parameters; an Op is a real function, not a description (DL-01).

## better-effect page outline

- `Op<A, E, R>` = `(deps: R, ctx) => Promise<Result<A, E>>`
- `A` success, `E` declared tagged errors (`never` = cannot fail), `R` a plain deps object type (`{}` = none)
- Lazy because it is a function: nothing happens until it is called by `run` or `use`
- No interpreter: the JS engine runs it
- Type helpers: `Success<typeof op>`, `Failure<typeof op>`, `Deps<typeof op>`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.Success` | new-in-be | `ValueOf<typeof op>` | N-C08-03 |
| `Effect.Error` | new-in-be | `ErrorOf<typeof op>` | N-C08-03 |
| `Effect.Services` | core | `Deps<O>` | G2 §5.2 |
| `Context` | core | `{ db, clock }`: the deps object | CC-03 |
| `Context.Service` | not-needed | `deps: { db: Db }` in the op spec, with `interface Db { … }` | no service tags (CC-03); disposition aligned to API ledger (R-B) |
| `runtime system` | not-needed | `await op({ deps, signal })`: the JS engine is the runtime | DL-01 |

## You already have this

What the upstream page reaches for, and what you write instead:

Gone by design:

- `runtime system` → `await op({ deps, signal })`: the JS engine is the runtime (DL-01)


## Notes and gaps

- OPEN: Add `Success<O>` and `Failure<O>` type helpers next to `Deps<O>`? They are type-only (zero bytes) but count toward the 60-export budget if the budget counts types.

---
<!-- file: web/content/docs/v4/getting-started/using-generators.mdx.md -->

# Using Generators → better-effect

Upstream page: content/docs/v4/getting-started/using-generators.mdx

What it teaches:
- Generator syntax gives sequential-looking code with the same short-circuit on failure
- Side-by-side with async/await
- Ordinary control flow works inside the body
- Raising errors and the need to `return` after failing for type narrowing
- Binding `this` into the body

Page disposition: merge into better-effect page "Writing ops" (`@better-effect/core`), section "The op body (upstream: Effect.gen and yield*)"

Target: better-effect page "Writing ops" (`@better-effect/core`), section "The op body (upstream: Effect.gen and yield*)". Reason: The body is real async/await; `use` replaces `yield*` (DL-01, DL-02).

## better-effect page outline

- `const x = await use(sub)`: value on success, short-circuit on failure
- Declare, then check: a sub-op error or dep that is not declared is a compile error
- `if`/`for`/`while`/`try` are just JavaScript
- `return fail(new X())`: `fail` returns `never`, so narrowing works; keep the `return` for readability
- Do not stop on failure: `settle(sub)` or `run` gives the outcome as a value
- `this`: arrow functions capture it, nothing special

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `yield*` | core | `await use(sub)` | G4 glossary |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.result` | open | `settle(op)` inside an op; `run(op, …)` at the edge | failure becomes a value; Q-C08-02 (`attempt(sub)` vs only `settle`); `settle` is the answer today |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.gen({ self: this }, …)` | not-needed | `compute = op()(async () => this.local + 1)`: arrows capture `this` |  |
| `downlevelIteration / es2015 target note` | not-needed | `"target": "es2022"` or newer; `async`/`await` only |  |

## You already have this

Generators that look almost like async/await. Or: async/await.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Console.log` → `console.log("Hello, World!")`

Open standards:

- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.gen({ self: this }, …)` → `compute = op()(async () => this.local + 1)`: arrows capture `this`
- `downlevelIteration / es2015 target note` → `"target": "es2022"` or newer; `async`/`await` only


## Use these instead

Generator functions dressed as async functions. The original is still in stock.

- Nothing to install: `async` / `await` (every supported runtime, every debugger, every stack trace)

## Notes and gaps

- OPEN: Lint: should `no-floating-op` also flag `use(sub)` without `await` (a floating promise whose failure would be lost), or is `@typescript-eslint/no-floating-promises` / oxlint equivalent recommended instead?

---
<!-- file: web/content/docs/v4/getting-started/why-effect.mdx.md -->

# Why Effect? → better-effect

Upstream page: content/docs/v4/getting-started/why-effect.mdx

What it teaches:
- Exceptions are invisible to the type system
- The core idea: track errors and context in types as well as success
- One ecosystem instead of many dependencies; practical aims; adopt piece by piece

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Why better-effect". Reason: A motivation page is needed; the argument changes to "same guarantees, native async, small core" (G1 §1.1, R2).

## better-effect page outline

- The problem: `Promise<T>` hides failures and dependencies
- The idea: `Op<A, E, R>` with declared errors and deps, written as plain async
- What you keep from the platform: stacks, breakpoints, AbortSignal, `using`
- Small core + standards + recipes, not an ecosystem (DL-03, DL-05)
- Adopt one function at a time; `eject` to leave (QG-03, QG-04)
- Quality goals with their proofs (QG-01..10)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |

## You already have this

What the upstream page reaches for, and what you write instead:

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)


---
<!-- file: web/content/docs/v4/observability/logging.mdx.md -->

# Logging → better-effect

Upstream page: content/docs/v4/observability/logging.mdx

What it teaches:
- A built-in logger with levels, dynamic minimum level per region, and several output formats
- Key/value annotations and timing labels that follow nested work
- Replacing, combining and silencing loggers through layers or a custom runtime
- Reading the minimum level from configuration

Page disposition: platform-note: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Logging (upstream: Effect.log*, Logger, References.MinimumLogLevel): bring your own logger", upstream and platform shown side by side

Target: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Logging (upstream: Effect.log*, Logger, References.MinimumLogLevel): bring your own logger", upstream and platform shown side by side. Reason: better-effect ships no logger (CC-07, DL-03); the application logger is an ordinary dep, or OTel Logs is used directly.

## better-effect page outline

- The rule: no bespoke logger; pass yours as a dep (`deps.log`) or use `@opentelemetry/api-logs`
- Levels and minimum level: the logger's own setting, read through `@better-effect/config`
- Context that follows nested work: `provide(op, { log: deps.log.child({ requestId }) })`
- Durations: `traced(name, op)` gives a span; no log-span labels
- Logs and traces together: OTel log records carry the active trace and span ids
- Tests: a fake logger object that pushes to an array; silence = a no-op logger
- Output formats (JSON, logfmt, pretty) are the logger library's job

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
interface Log { info(msg: string, f?: object): void; warn(msg: string, f?: object): void; child(f: object): Log }

const handle = (req: Req) =>
  op<{ deps: { log: Log; db: Db } }>('handle')(async ({ use, deps }) => {
    const log = deps.log.child({ requestId: req.id });
    log.info("start");
    await use(provide(work(req), { log })); // nested ops log with requestId
    log.info("done");
  });

// test
const lines: string[] = [];
const log: Log = { info: (m) => void lines.push(m), warn: (m) => void lines.push(m), child: () => log };
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.logDebug` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | aligned to API ledger packages/effect/Effect#logDebug (R-B) |
| `Effect.logInfo` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | your logger as a dep; no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#logInfo (R-B) |
| `Effect.logWarning` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | aligned to API ledger packages/effect/Effect#logWarning (R-B) |
| `Effect.logError` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | aligned to API ledger packages/effect/Effect#logError (R-B) |
| `Effect.logFatal` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | aligned to API ledger packages/effect/Effect#logFatal (R-B) |
| `Effect.annotateLogs` | platform | `provide(op, { log: deps.log.child({ key: "value" }) })` | child loggers are how every JS logger does this |
| `Effect.annotateLogsScoped` | platform | `const log = deps.log.child({ key: "value" })` used inside one block | lexical scope is the scope |
| `Effect.withLogSpan` | package | `traced("myspan", op)` from `@better-effect/opentelemetry`; or `const t = now(); …; log.info("done", { ms: now() - t })` |  |
| `References.MinimumLogLevel` | not-needed | `pino({ level: process.env.LOG_LEVEL ?? "info" })` | per-region level: `provide(op, { log: quietLog })`; aligned to API ledger packages/effect/References#MinimumLogLevel (R-B) |
| `References.CurrentLogAnnotations` | not-needed | `log.bindings()` (logger API) or the fields you passed to `child` | no fiber refs |
| `References.CurrentLogSpans` | not-needed | `trace.getActiveSpan()` from `@opentelemetry/api` |  |
| `Logger.make` | not-needed | `const log: Log = { info: (m, f) => console.log(JSON.stringify({ level: 'info', m, ...f })) }` | aligned to API ledger packages/effect/Logger#make (R-B) |
| `Logger.layer` | package | `@better-effect/wire` entry `wire({ log: () => makeLogger(…) })` | a logger is one more dep; aligned to API ledger packages/effect/Logger#layer (R-B) |
| `Logger.isLogger` | not-needed | `typeof log.info === "function"` |  |
| `Logger.defaultLogger` | not-needed | `console` (nothing logs unless your code does) | aligned to API ledger packages/effect/Logger#defaultLogger (R-B) |
| `Logger.tracerLogger` | standard | OTel Logs SDK attaches trace context to records; span events via `trace.getActiveSpan()?.addEvent("Hello")` |  |
| `Logger.formatSimple / formatLogFmt / formatStructured / formatJson` | platform | `JSON.stringify({ level, msg, ...fields, time: new Date().toISOString() })`, or the logger library's formatter |  |
| `Logger.consoleLogFmt / consolePretty / consoleStructured / consoleJson` | platform | `console.log(JSON.stringify(record))` in production, `util.inspect(record, { colors: true })` in development | or a logger library transport |
| `Config.LogLevel` | standard | `z.enum(['debug', 'info', 'warn', 'error'])` | `@better-effect/config`; aligned to API ledger packages/effect/Config#LogLevel (R-B) |
| `ConfigProvider.fromUnknown` | platform | the object itself | P01 configuration page; aligned to API ledger packages/effect/ConfigProvider#fromUnknown (R-B) |
| `ConfigProvider.layer` | not-needed | `config(schema, source)`: the source is an argument |  |
| `Layer.unwrap` | package | `wire({ log: async ({ config }: { config: Config }) => makeLog(config.logLevel) })` | a factory may be async and read other entries |
| `Layer.succeed` | package | `wire({ name: () => value })` or the plain value in the deps object |  |
| `Layer.merge` | platform | `wire({ ...infra, ...repos })` | no layer algebra; aligned to API ledger packages/effect/Layer#merge (R-B) |
| `ManagedRuntime.make` | package | `wire({...}, { onBuildFailure: 'keep' })` | B-05, RT-04 |
| `Cause.die` | platform | `new Error("Oh no!")` passed to the logger as `{ err }` |  |
| `Cause.hasDies` | core | `outcome.kind === "defect"` on a `settle` outcome |  |
| `Cause.Cause` | not-needed | `r.error` (failure), a caught `Error` (defect), `signal.reason` (abort) | three native channels (DL-27) |
| `Result.isFailure` | platform | `r.kind !== 'ok'` | aligned to API ledger packages/effect/Result#isFailure (R-B) |
| `Effect.result` | open | `settle(op)` inside an op; `run(op, …)` at the edge | failure becomes a value; Q-C08-02 (`attempt(sub)` vs only `settle`); `settle` is the answer today |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.delay` | core | `await sleep(ms); await use(op);` |  |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | two statements, in order, like the name says; aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Effect.scoped` | core | `scope(async (group) => …, { onExit: 'abort' })` | joins children, disposes LIFO |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.provideService` | core | `provide(op, { name: impl })` |  |
| `Effect.runFork` | core | `run(op, deps, { signal: controller.signal })` without awaiting, or `scope` + `spawn` | no fiber handle; the promise plus an `AbortController` play that role |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |
| `Effect.isEffect` | not-needed | `typeof x === 'function'`; no API accepts "value or op", so there is nothing to tell apart | see open question on the getting-started page; runtime brand still asked in Q-U-P02-06 |
| `fiber id in log lines` | not-needed | `trace.getActiveSpan()?.spanContext().spanId` when correlation is needed | no fibers (DL-01) |

## You already have this

A logger, five formatters, a level reference and a layer to install them. Or the logger your platform team already chose.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Effect.annotateLogs` → `provide(op, { log: deps.log.child({ key: "value" }) })` (child loggers are how every JS logger does this)
- `Effect.annotateLogsScoped` → `const log = deps.log.child({ key: "value" })` used inside one block (lexical scope is the scope)
- `References.MinimumLogLevel` → `pino({ level: "debug" })` / `log.level = "silent"`: the logger's own level (per-region level: `provide(op, { log: quietLog })`)
- `Logger.make` → `const log: Log = { info: (m, f) => sink(m, f), … }`: an object that satisfies your logger interface
- `Logger.defaultLogger` → `console`
- `Logger.formatSimple / formatLogFmt / formatStructured / formatJson` → `JSON.stringify({ level, msg, ...fields, time: new Date().toISOString() })`, or the logger library's formatter
- `Logger.consoleLogFmt / consolePretty / consoleStructured / consoleJson` → `console.log(JSON.stringify(record))` in production, `util.inspect(record, { colors: true })` in development (or a logger library transport)
- `Cause.die` → `new Error("Oh no!")` passed to the logger as `{ err }`

Open standards:

- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))
- `Effect.logDebug` → `deps.log.debug("task1 done")`
- `Effect.logInfo` → `deps.log.info("start")` (your logger as a dep; no logger shipped (CC-07))
- `Effect.logWarning` → `deps.log.warn("slow", { ms })`
- `Effect.logError` → `deps.log.error("failed", { err })`
- `Effect.logFatal` → `deps.log.fatal(msg)` or an OTel log record with `severityNumber: SeverityNumber.FATAL`
- `Logger.tracerLogger` → OTel Logs SDK attaches trace context to records; span events via `trace.getActiveSpan()?.addEvent("Hello")`

Gone by design:

- `References.CurrentLogAnnotations` → `log.bindings()` (logger API) or the fields you passed to `child` (no fiber refs)
- `References.CurrentLogSpans` → `trace.getActiveSpan()` from `@opentelemetry/api`
- `Logger.isLogger` → `typeof log.info === "function"`
- `ConfigProvider.layer` → `config(schema, source)`: the source is an argument
- `Cause.Cause` → `r.error` (failure), a caught `Error` (defect), `signal.reason` (abort) (three native channels (DL-27))
- `Effect.as` → `await use(op); return "new value";`
- `Effect.andThen` → `const a = await use(x); const b = await use(f(a));` (two statements, in order, like the name says)
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)
- `fiber id in log lines` → `trace.getActiveSpan()?.spanContext().spanId` when correlation is needed (no fibers (DL-01))


## Use these instead

A logging framework inside the effect system, so your log lines can depend on a fiber runtime. Loggers existed before.

- Nothing to install: `console` with `JSON.stringify` covers small services and Lambda (CloudWatch reads JSON lines)
- [pino](https://www.npmjs.com/package/pino) (MIT): fast structured JSON logger with child loggers and levels. A plain object you pass as `deps.log`; `child()` gives the annotation behaviour.
- [@opentelemetry/api-logs](https://www.npmjs.com/package/@opentelemetry/api-logs) (Apache-2.0): OpenTelemetry Logs API. Vendor-neutral standard (ST-16); records carry trace context.
- [consola](https://www.npmjs.com/package/consola) (MIT): pretty console logger for CLIs and dev. Zero-config output for the cases upstream covers with its pretty logger.

## Notes and gaps

- OPEN: G3 CC-04 says ambient context holds `now`/`sleep`; R3 B-03 says "ambient clock (and logger)". Is a logger ambient on the context (`ctx.log`, overridable per `run`) or always a declared dep? This page assumes a dep, per CC-07.
- OPEN: Should `@better-effect/opentelemetry` export a tiny `Log` interface plus `otelLog()` (an implementation over `@opentelemetry/api-logs`) so recipes and examples share one logger shape, or is even the interface left to the app?
- OPEN: Annotations that follow nested ops need `provide(op, { log: child })` at each boundary. Is that acceptable ergonomics, or should `@better-effect/opentelemetry` use AsyncContext (G3 BP-01) for log attributes when available?

---
<!-- file: web/content/docs/v4/observability/metrics.mdx.md -->

# Metrics → better-effect

Upstream page: content/docs/v4/observability/metrics.mdx

What it teaches:
- Five metric kinds: counter, gauge, histogram (and timer), summary, frequency
- Attaching a metric to an effect so its successes or duration feed the metric
- Reading the current state of a metric in-process
- Attributes on one metric or on every metric in a region

Page disposition: platform-note: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Metrics (upstream: Metric.counter, gauge, histogram, summary, frequency): use the OpenTelemetry Metrics API", upstream and OTel shown side by side

Target: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Metrics (upstream: Metric.counter, gauge, histogram, summary, frequency): use the OpenTelemetry Metrics API", upstream and OTel shown side by side. Reason: Metrics go through `@opentelemetry/api` directly (G1 parity row, CC-07, DL-03); no Metric module.

## better-effect page outline

- Get a meter once: `metrics.getMeter("app")`, pass instruments as deps or module constants
- Counter / UpDownCounter / Gauge / Histogram with attributes
- Timing an op: `const t = now(); try { … } finally { hist.record(now() - t) }`
- Summary → histogram (percentiles are computed by the backend); frequency → counter with an attribute
- Shared attributes: a plain object spread into each call, or OTel Views / resource attributes
- Tests: OTel in-memory metric reader, or a fake instrument object

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { metrics } from "@opentelemetry/api";

const meter = metrics.getMeter("shop");
const requests = meter.createCounter("request_count");
const latency = meter.createHistogram("request_latency", { unit: "ms" });

const timed = <A, E, R>(inner: Op<A, E, R>) =>
  op<{ errors: E; deps: R }>('timed')(async ({ use, now }) => {
    const t = now();
    try { return await use(inner); }
    finally { requests.add(1); latency.record(now() - t); }
  });
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Metric.counter` | standard | `meter.createCounter("request_count", { description })` then `.add(1)`; `createUpDownCounter` when it may decrease |  |
| `Metric.counter({ incremental: true })` | standard | `meter.createCounter(name)`: OTel counters are increase-only |  |
| `Metric.counter({ bigint: true })` | standard | `meter.createCounter(name, { valueType: ValueType.INT })` | no bigint instruments in OTel JS |
| `Metric.gauge` | standard | `meter.createGauge("temperature").record(t)` or `createObservableGauge` with a callback |  |
| `Metric.histogram` | standard | `meter.createHistogram("request_latency", { advice: { explicitBucketBoundaries: [0, 10, 20] } })` |  |
| `Metric.linearBoundaries` | platform | `Array.from({ length: 11 }, (_, i) => i * 10)` |  |
| `Metric.timer` | standard | `meter.createHistogram("timer", { unit: "ms" })` + `hist.record(now() - t)` |  |
| `Metric.summary` | standard | `meter.createHistogram(name)`; quantiles come from the backend (`histogram_quantile`) | client-side quantile windows are not in OTel |
| `Metric.frequency` | standard | `meter.createCounter("errors").add(1, { code })` | one counter, one attribute |
| `Metric.withConstantInput` | platform | `counter.add(1)` |  |
| `Metric.withAttributes` | platform | `const hit = (extra?: Attributes) => requests.add(1, { service: 'billing', ...extra })` | aligned to API ledger packages/effect/Metric#withAttributes (R-B) |
| `Metric.CurrentMetricAttributes` | not-needed | `counter.add(1, { tenant })` | no ambient region attributes; aligned to API ledger packages/effect/Metric#CurrentMetricAttributes (R-B) |
| `Metric.value` | standard | `InMemoryMetricExporter` / a metric reader in tests | instruments are write-only by design |
| `Metric.isMetric` | not-needed | `typeof counter.add === "function"` |  |
| `Effect.trackSuccesses` | standard | `const o = await use(settle(sub)); counter.add(1, { outcome: o.kind })` with `metrics.getMeter('svc').createCounter('jobs')` | aligned to API ledger packages/effect/Effect#trackSuccesses (R-B) |
| `Effect.trackDuration` | standard | `const t0 = now(); try { return await use(sub) } finally { histogram.record(now() - t0) }` | ambient `now()` keeps it testable (CC-04); aligned to API ledger packages/effect/Effect#trackDuration (R-B) |
| `Random.nextIntBetween` | platform | `Math.floor(Math.random() * (max - min)) + min` | P01 open question: ambient `random()` |
| `Array.range` | platform | `Array.from({ length: 10 }, (_, i) => i + 1)` | upstream `Array.range`; the page also uses the built-in `Array.from` |
| `Array.from` | platform | `Array.from(map.values())` | already the built-in |
| `Effect.repeat` | package | `@better-effect/schedule` `repeat(op, { times, delay \| policy })` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.delay` | core | `await sleep(ms); await use(op);` |  |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.provideService` | core | `provide(op, { name: impl })` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

Five metric kinds and an in-process registry you can read back. OpenTelemetry already had a meeting about this.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Metric.linearBoundaries` → `Array.from({ length: 11 }, (_, i) => i * 10)`
- `Metric.withConstantInput` → `counter.add(1)`
- `Effect.trackSuccesses` → `const v = await use(op); counter.add(1);`
- `Effect.trackDuration` → `const t = now(); try { await use(op) } finally { hist.record(now() - t) }` (ambient `now()` keeps it testable (CC-04))
- `Random.nextIntBetween` → `Math.floor(Math.random() * (max - min)) + min` (P01 open question: ambient `random()`)
- `Array.range` → `Array.from({ length: 10 }, (_, i) => i + 1)` (upstream `Array.range`; the page also uses the built-in `Array.from`)
- `Array.from` → `Array.from(map.values())` (already the built-in)

Open standards:

- `Metric.counter` → `meter.createCounter("request_count", { description })` then `.add(1)`; `createUpDownCounter` when it may decrease
- `Metric.counter({ incremental: true })` → `meter.createCounter(name)`: OTel counters are increase-only
- `Metric.counter({ bigint: true })` → `meter.createCounter(name, { valueType: ValueType.INT })` (no bigint instruments in OTel JS)
- `Metric.gauge` → `meter.createGauge("temperature").record(t)` or `createObservableGauge` with a callback
- `Metric.histogram` → `meter.createHistogram("request_latency", { advice: { explicitBucketBoundaries: [0, 10, 20] } })`
- `Metric.timer` → `meter.createHistogram("timer", { unit: "ms" })` + `hist.record(now() - t)`
- `Metric.summary` → `meter.createHistogram(name)`; quantiles come from the backend (`histogram_quantile`) (client-side quantile windows are not in OTel)
- `Metric.frequency` → `meter.createCounter("errors").add(1, { code })` (one counter, one attribute)
- `Metric.withAttributes` → `counter.add(1, { environment: "production" })`
- `Metric.CurrentMetricAttributes` → `const base = { environment }; counter.add(1, base)`; or SDK resource attributes for process-wide ones (no ambient region attributes)
- `Metric.value` → `InMemoryMetricExporter` / a metric reader in tests (instruments are write-only by design)

Gone by design:

- `Metric.isMetric` → `typeof counter.add === "function"`
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

A metrics module with its own registry, so the numbers can be exported to the thing that already had an API for them.

- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api) (Apache-2.0): the vendor-neutral metrics, tracing and context API. Called directly from an op body; no-op until an SDK is registered, so libraries can instrument freely.
- [@opentelemetry/sdk-metrics](https://www.npmjs.com/package/@opentelemetry/sdk-metrics) (Apache-2.0): meter provider, readers and exporters. Standard SDK; includes the in-memory reader used in tests.

## Notes and gaps

- OPEN: Should `@better-effect/opentelemetry` offer `timed(op, histogram)` / `counted(op, counter)` wrappers (about 10 lines each, as in the sketch) so duration and outcome metrics are one call, or is the OTel API alone the documented way? RT-03 already has `traced` recording attempts.
- OPEN: Upstream summaries and `Metric.value` allow in-process reads (e.g. for a /health endpoint). Document "use an OTel metric reader" or accept that as a deliberate loss?

---
<!-- file: web/content/docs/v4/observability/tracing.mdx.md -->

# Tracing → better-effect

Upstream page: content/docs/v4/observability/tracing.mdx

What it teaches:
- What spans and traces are
- Wrapping an effect in a span, nesting spans, annotating the current span
- Failures set the span status and add an exception event; log lines become span events
- Wiring an OpenTelemetry SDK and exporter; a local Grafana stack tutorial; Sentry integration

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`). Reason: Direct equivalent: `traced(name, op)` over `@opentelemetry/api` (G2 `@better-effect/opentelemetry`, CC-07, RT-03).

## better-effect page outline

- Spans and traces in two paragraphs, link to OTel docs
- `traced(name, op)`; named ops get spans automatically once `@better-effect/opentelemetry` is registered
- Outcome → span status: failure sets ERROR with the error tag, defect records the exception, abort is marked cancelled
- Attributes and events: `trace.getActiveSpan()?.setAttribute(...)` / `addEvent(...)`
- Nesting: child ops run inside the parent's active span
- Setup: the standard OTel SDK (`NodeSDK` or `TracerProvider`) with any exporter; nothing better-effect specific
- Retry: one span per attempt (RT-03); ST-42 version attribute
- Local stack tutorial (collector + Grafana) and Sentry via its OTel provider
- Edge runtimes: fetch-based OTLP exporter

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { trace } from "@opentelemetry/api";
import { traced } from "@better-effect/opentelemetry";

new NodeSDK({ serviceName: "example", traceExporter: new OTLPTraceExporter() }).start();

const child = traced("child", op()(async ({ sleep }) => { await sleep(100); }));
const parent = traced("parent", op()(async ({ use, sleep }) => {
  await sleep(20);
  trace.getActiveSpan()?.setAttribute("key", "value");
  await use(child);
}));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.withSpan` | package | `@better-effect/opentelemetry` `traced(name, op)` | CC-07 |
| `Effect.annotateCurrentSpan` | standard | `trace.getActiveSpan()?.setAttribute(k, v)` (OTel API) |  |
| `NodeSdk.layer (@effect/opentelemetry)` | standard | `new NodeSDK({ serviceName, traceExporter }).start()` from `@opentelemetry/sdk-node` | no wrapper package |
| `@effect/opentelemetry (package)` | package | `@better-effect/opentelemetry` (`traced`, auto span names); SDK setup is plain OTel |  |
| `OtelTracer.layerGlobal` | standard | `trace.getTracer("app")`: `@better-effect/opentelemetry` always uses the global provider | so Sentry's provider works without glue |
| `BatchSpanProcessor / ConsoleSpanExporter / OTLPTraceExporter` | standard | `new BatchSpanProcessor(new ConsoleSpanExporter())` from `@opentelemetry/sdk-trace`, unchanged |  |
| `Sentry.init({ enableOpenTelemetrySetup })` | standard | `Sentry.init({ dsn, enableOpenTelemetrySetup: true, tracesSampleRate: 1 })`, unchanged |  |
| `logs as span events` | standard | `trace.getActiveSpan()?.addEvent("Hello", { level: "INFO" })` | explicit, not automatic |
| `failed effect → span status` | package | `traced` sets `SpanStatusCode.ERROR` and `error.type = error.name`; defects go through `span.recordException(e)` | RT-03 |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.logError` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | aligned to API ledger packages/effect/Effect#logError (R-B) |
| `Effect.catchCause` | core | `settle(op)` then branch on the outcome kind | PT-22 compensation |
| `Effect.void` | platform | `return` | aligned to API ledger packages/effect/Effect#void (R-B) |
| `Effect.delay` | core | `await sleep(ms); await use(op);` |  |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.tap` | core | `tap(op, f)` or a statement after `await use(op)` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.isEffect` | not-needed | `typeof x === 'function'`; no API accepts "value or op", so there is nothing to tell apart | see open question on the getting-started page; runtime brand still asked in Q-U-P02-06 |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |
| `effect.fiberId span attribute` | not-needed | `span.spanContext().spanId` | no fibers |

## You already have this

A tracer abstraction over OpenTelemetry, plus a package to plug OpenTelemetry back in. Here the recipe is the API.

What the upstream page reaches for, and what you write instead:

Open standards:

- `Effect.annotateCurrentSpan` → `trace.getActiveSpan()?.setAttribute(k, v)` (OTel API)
- `NodeSdk.layer (@effect/opentelemetry)` → `new NodeSDK({ serviceName, traceExporter }).start()` from `@opentelemetry/sdk-node` (no wrapper package)
- `OtelTracer.layerGlobal` → `trace.getTracer("app")`: `@better-effect/opentelemetry` always uses the global provider (so Sentry's provider works without glue)
- `BatchSpanProcessor / ConsoleSpanExporter / OTLPTraceExporter` → `new BatchSpanProcessor(new ConsoleSpanExporter())` from `@opentelemetry/sdk-trace`, unchanged
- `Sentry.init({ enableOpenTelemetrySetup })` → `Sentry.init({ dsn, enableOpenTelemetrySetup: true, tracesSampleRate: 1 })`, unchanged
- `logs as span events` → `trace.getActiveSpan()?.addEvent("Hello", { level: "INFO" })` (explicit, not automatic)
- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))
- `Effect.logError` → `deps.log.error("failed", { err })`

Gone by design:

- `Effect.void` → `return;`
- `effect.fiberId span attribute` → `span.spanContext().spanId` (no fibers)


## Use these instead

`@effect/opentelemetry`: a recipe from a tracer abstraction back to the tracer it abstracted. `@opentelemetry/api` was already right there.

- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api) (Apache-2.0): tracing API (`trace`, `context`, span status). What `@better-effect/opentelemetry` `traced` calls; an optional peer dependency.
- [@opentelemetry/sdk-node](https://www.npmjs.com/package/@opentelemetry/sdk-node) (Apache-2.0): one-call SDK setup for Node. Stock setup, any exporter; nothing better-effect specific to learn.
- [@opentelemetry/exporter-trace-otlp-http](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http) (Apache-2.0): OTLP over HTTP exporter. Works with any OTLP backend, including the local Grafana stack in the tutorial.

## Notes and gaps

- OPEN: How does `traced` make the span active for nested ops without AsyncContext being standard? Options: (a) OTel `context.with` + `AsyncLocalStorage` context manager (Node, Bun, Deno, Workers with nodejs_compat), (b) carry the OTel context on the Op `ctx` and have `use` forward it. (b) is portable (C-02) but spans started by third-party instrumentation inside the body would not nest. G3 BP-01 raises this but leaves it undecided.
- OPEN: Abort outcome on a span: status UNSET with an attribute (`better_effect.aborted = true`), or ERROR? Upstream marks interruption separately.
- OPEN: Typed failure on a span: is every failure ERROR, or only failures not recovered by the caller? A recovered `NotFound` shown as a red span is noise.

---
<!-- file: web/content/docs/v4/observability/tracking-fibers.mdx.md -->

# Tracking Fibers → better-effect

Upstream page: content/docs/v4/observability/tracking-fibers.mdx

What it teaches:
- A collection that owns background fibers, drops them when they finish and interrupts the rest when its scope closes
- Counting live fibers for monitoring
- A keyed variant where starting work under an existing key cancels the previous one

Page disposition: merge into better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "Groups of running ops (upstream: FiberSet, FiberMap)"

Target: better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "Groups of running ops (upstream: FiberSet, FiberMap)". Reason: A `scope` already owns and joins its children (DL-01, RT-02); the keyed variant is a small addition.

## better-effect page outline

- A scope is the set: `scope(async (group) => { group.spawn(a); group.spawn(b); }, { onExit: 'join' })` joins or aborts all
- Counting live children: `s.size` (proposed) or a counter around `spawn`
- Keyed children: `group.spawn(op, { key })` (proposed) aborts the previous child under that key; today a `Map<string, AbortController>`
- Waiting for all: leaving the scope body; failing fast: first failure aborts siblings

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
// keyed children with today's primitives
const running = new Map<string, AbortController>();
const startFor = (s: Scope, clientId: string, work: Op<void, never, Deps>) => {
  running.get(clientId)?.abort();
  const c = new AbortController();
  running.set(clientId, c);
  return group.spawn(work, { signal: c.signal });
};
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `FiberSet.make` | core | `scope(async (group) => …, { onExit: 'abort' })` | the scope owns its children |
| `FiberSet.run` | core | `group.spawn(op)` |  |
| `FiberSet.add` | not-needed | `group.spawn(op)`: children are born inside their scope | no adopting of stray fibers |
| `FiberSet.size` | not-needed | `let running = 0; group.spawn(tap(op, () => running--)); running++` | see proposal; aligned to API ledger packages/effect/FiberSet#size (R-B) |
| `FiberSet.join` | core | `await` the end of the `scope` body: the first failure aborts the rest and fails the scope | RT-02 |
| `FiberSet.awaitEmpty` | core | the `scope(..., { onExit: 'abort' })` promise resolves when every child has settled |  |
| `FiberSet.FiberSet` | core | the `s` scope handle |  |
| `FiberMap` | new-in-be | `group.spawn(op, { key })` | see proposal; today `Map<K, AbortController>` as in the sketch |
| `Scope (owner of the set)` | core | `scope` |  |
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Fiber.join` | core | `await` the handle returned by `group.spawn` | typed failure propagates to the scope |
| `Fiber.interrupt` | open | `controller.abort()` on the `AbortController` whose signal the op was started with | Q-C09-01 (abort handle on spawn) |
| `Effect.repeat` | package | `@better-effect/schedule` `repeat(op, { times, delay \| policy })` |  |
| `Schedule.spaced` | package | `@better-effect/schedule` `delay: ms` |  |
| `Effect.scoped` | core | `scope(async (group) => …, { onExit: 'abort' })` | joins children, disposes LIFO |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

A set of fibers and a map of fibers. Also known as a scope, and a `Map`.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Fiber.interrupt` → `controller.abort()` on the `AbortController` whose signal the op was started with

Gone by design:

- `FiberSet.add` → `group.spawn(op)`: children are born inside their scope (no adopting of stray fibers)


## Use these instead

Collections for keeping track of fibers. Without fibers there is less to keep track of.

- Nothing to install: `Map<string, AbortController>` and `Promise.allSettled` cover the keyed case by hand
- [p-queue](https://www.npmjs.com/package/p-queue) (MIT): promise queue with concurrency limit, size and idle events. Plain promises and AbortSignal support; useful when you want a long-lived work queue rather than a scope.

## Notes and gaps

- OPEN: Does `group.spawn` accept a per-child `signal` (as the sketch assumes) so one child can be aborted without aborting the scope? G2 only says each child gets a linked signal.
- NEW-IN-BE: `@better-effect/core` scope handle additions `s.size` and `group.spawn(op, { key })`: `size` reports live children; a `key` aborts and replaces the previous child spawned under the same key. Rationale: the keyed "one task per client/resource, newest wins" pattern (upstream FiberMap) recurs in servers and UIs and is easy to get wrong by hand; costs no new export, only two members.

---
<!-- file: web/content/docs/v4/onboarding.mdx.md -->

# Welcome to Effect → better-effect

Upstream page: content/docs/v4/onboarding.mdx

What it teaches:
- The pitch: types describe data but not what a program can fail with, need, or how it is cancelled
- One building block gives typed errors, retries, concurrency, resources, DI, observability, streaming, schema, config and an ecosystem
- A five-step learning path and links to guides, reference, playground, community

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Welcome" (docs landing). Reason: A landing page is needed; the capability grid becomes the G1 parity table by package and the path points at better-effect pages.

## better-effect page outline

- One paragraph: `Op<A, E, R>` is a typed async function; errors and deps are declared and checked
- Capability grid by package: core, wire, schedule, cache, test, otel, schema, config, stream, sync, recipes
- What is deliberately not here: HTTP, SQL, CLI, AI, cluster (recipes, DL-05), with links to the "Use these instead" lists
- For AI agents: small stable API, `llms.txt`, manifest (QG-07)
- Learning path: Why → Install → Writing ops → Errors → Concurrency and cancellation (target ≤ 1 hour, QG-01)
- First program
- Coming from Effect: mapping table and codemod

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { op, run } from "@better-effect/core";

const program = op()(async () => {
  const name = "world";
  console.log(`Hello, ${name}!`);
});

unwrap(await run(program, {}));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect (the type)` | core | `Op<A, E, R>` |  |
| `ecosystem packages (HTTP, SQL, CLI, AI, platform)` | out-of-scope | the `airlocks/` recipes (DL-05) over an existing library, e.g. the Hono recipe (`airlocks/hono.ts`) | DL-05; each product-area page lists its picks; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `Playground` | open | `node --watch src/index.ts` | see open question |

## You already have this

What the upstream page reaches for, and what you write instead:

Open standards:

- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Notes and gaps

- OPEN: Is a browser playground wanted for the better-effect docs? Since sources run under type stripping with zero dependencies, a link to any online TypeScript sandbox with `@better-effect/core` preinstalled may be enough.

---
<!-- file: web/content/docs/v4/platform/file-system.mdx.md -->

# FileSystem → better-effect

Upstream page: content/docs/v4/platform/file-system.mdx

What it teaches:
- A file-system service with the usual operations, including scoped temp files and stream/sink access
- Programs declare the service and get an implementation from the platform layer
- A no-op test layer where chosen operations are overridden

Page disposition: platform-note: better-effect page "Files, paths and terminals: use the runtime", section "Files (upstream: FileSystem service)", upstream operation and `node:fs/promises` call side by side

Target: better-effect page "Files, paths and terminals: use the runtime", section "Files (upstream: FileSystem service)", upstream operation and `node:fs/promises` call side by side. Reason: File I/O is the runtime's job (DL-03); better-effect adds typed errors via `airlock` and cancellation via `signal`.

## better-effect page outline

- Reading and writing with typed errors: `airlock({ classify: toFsError })((signal) => fs.readFile(p, { encoding: "utf8", signal }))`
- Operation table: upstream name → `node:fs/promises` call
- Temp files and directories that clean up: `await using` with `fs.mkdtempDisposable` (Node ≥ 24.4) or `resource(acquire, release)`
- Streams: `Readable.toWeb(fs.createReadStream(p))` into `@better-effect/stream`
- Testing: declare `deps.fs` as the subset you use; fake with an object literal or `memfs`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import fs from "node:fs/promises";

class FsError extends NamedError("FsError")<{ path: string; cause: unknown }> {}

const readText = (path: string) =>
  airlock({ classify: (cause) => new FsError({ path, cause }) })((signal) => fs.readFile(path, { encoding: "utf8", signal }));

// test double: the dep is just the functions you call
type Files = Pick<typeof fs, "readFile" | "access">;
const fake: Files = { readFile: async () => "mocked content", access: async () => undefined } as Files;
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `FileSystem.FileSystem` | platform | `import fs from "node:fs/promises"`; as a dep: `deps: { fs: Pick<typeof fs, "readFile"> }` |  |
| `access` | platform | `await fs.access(path, fs.constants.R_OK)` |  |
| `copy` | platform | `await fs.cp(from, to, { recursive: true })` |  |
| `copyFile` | platform | `await fs.copyFile(from, to)` |  |
| `chmod / chown` | platform | `await fs.chmod(path, 0o644)`; `await fs.chown(path, uid, gid)` |  |
| `exists` | platform | `await fs.access(path).then(() => true, () => false)` |  |
| `link / symlink / readLink / realPath` | platform | `fs.link(a, b)`, `fs.symlink(a, b)`, `fs.readlink(p)`, `fs.realpath(p)` |  |
| `makeDirectory` | platform | `await fs.mkdir(path, { recursive: true })` |  |
| `makeTempDirectory / makeTempFile` | platform | `await fs.mkdtemp(path.join(os.tmpdir(), "app-"))` |  |
| `makeTempDirectoryScoped / makeTempFileScoped` | platform | `await using dir = await fs.mkdtempDisposable(prefix)`; older Node: `resource(() => fs.mkdtemp(prefix), (d) => fs.rm(d, { recursive: true, force: true }))` | R3 §3 (temp dir) |
| `open` | platform | `await using fh = await fs.open(path, "r")` | `FileHandle` is `AsyncDisposable` |
| `readDirectory` | platform | `await fs.readdir(path, { recursive: true })` |  |
| `readFile / readFileString` | platform | `await fs.readFile(path, { signal })`; `await fs.readFile(path, { encoding: "utf8", signal })` |  |
| `remove` | platform | `await fs.rm(path, { recursive: true, force: true })` |  |
| `rename` | platform | `await fs.rename(from, to)` |  |
| `sink` | standard | `Writable.toWeb(createWriteStream(path))`: a `WritableStream` | Web Streams |
| `stream` | standard | `Readable.toWeb(createReadStream(path))`, or `(await fs.open(path)).readableWebStream()` | feeds `@better-effect/stream` |
| `stat` | platform | `await fs.stat(path)` |  |
| `truncate / utimes` | platform | `fs.truncate(path, 0)`; `fs.utimes(path, atime, mtime)` |  |
| `watch` | platform | `for await (const ev of fs.watch(path, { signal })) { … }` | async iterable with `signal` |
| `writeFile / writeFileString` | platform | `await fs.writeFile(path, data, { signal })` |  |
| `FileSystem.layerNoop` | package | `@better-effect/test` `fakeDeps({ files: fake })` passed to `run` | fakes are plain objects (CC-03); aligned to API ledger packages/effect/FileSystem#layerNoop (R-B) |
| `PlatformError` | core | `class FsError extends NamedError("FsError")<{ path: string; cause: unknown }> {}` via `airlock`'s mapper | you choose the error; `cause.code` keeps `ENOENT` etc. |
| `NodeRuntime.runMain` | new-in-be | `runMain(op, deps)` from the process-main recipe (`airlocks/main.ts`) | proposal recorded in P01 (guidelines page) |
| `NodeServices.layer` | not-needed | `import fs from "node:fs/promises"; import path from "node:path"` | the runtime is the platform layer |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.die` | platform | `throw new Error(...)` | defects are native throws (DL-27) |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.isEffect` | not-needed | `typeof x === 'function'`; no API accepts "value or op", so there is nothing to tell apart | see open question on the getting-started page; runtime brand still asked in Q-U-P02-06 |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

Thirty file operations re-exported as a service, so that reading a file can have requirements.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `FileSystem.FileSystem` → `import fs from "node:fs/promises"`; as a dep: `deps: { fs: Pick<typeof fs, "readFile"> }`
- `access` → `await fs.access(path, fs.constants.R_OK)`
- `copy` → `await fs.cp(from, to, { recursive: true })`
- `copyFile` → `await fs.copyFile(from, to)`
- `chmod / chown` → `await fs.chmod(path, 0o644)`; `await fs.chown(path, uid, gid)`
- `exists` → `await fs.access(path).then(() => true, () => false)`
- `link / symlink / readLink / realPath` → `fs.link(a, b)`, `fs.symlink(a, b)`, `fs.readlink(p)`, `fs.realpath(p)`
- `makeDirectory` → `await fs.mkdir(path, { recursive: true })`
- `makeTempDirectory / makeTempFile` → `await fs.mkdtemp(path.join(os.tmpdir(), "app-"))`
- `makeTempDirectoryScoped / makeTempFileScoped` → `await using dir = await fs.mkdtempDisposable(prefix)`; older Node: `resource(() => fs.mkdtemp(prefix), (d) => fs.rm(d, { recursive: true, force: true }))` (R3 §3 (temp dir))
- `open` → `await using fh = await fs.open(path, "r")` (`FileHandle` is `AsyncDisposable`)
- `readDirectory` → `await fs.readdir(path, { recursive: true })`
- `readFile / readFileString` → `await fs.readFile(path, { signal })`; `await fs.readFile(path, { encoding: "utf8", signal })`
- `remove` → `await fs.rm(path, { recursive: true, force: true })`
- `rename` → `await fs.rename(from, to)`
- `stat` → `await fs.stat(path)`
- `truncate / utimes` → `fs.truncate(path, 0)`; `fs.utimes(path, atime, mtime)`
- `watch` → `for await (const ev of fs.watch(path, { signal })) { … }` (async iterable with `signal`)
- `writeFile / writeFileString` → `await fs.writeFile(path, data, { signal })`
- `FileSystem.layerNoop` → `const fake = { readFile: async () => "mocked content" }` passed as `deps.fs` (fakes are plain objects (CC-03))
- `Effect.die` → `throw new Error(...)` (defects are native throws (DL-27))

Open standards:

- `sink` → `Writable.toWeb(createWriteStream(path))`: a `WritableStream` (Web Streams)
- `stream` → `Readable.toWeb(createReadStream(path))`, or `(await fs.open(path)).readableWebStream()` (feeds `@better-effect/stream`)

Gone by design:

- `NodeServices.layer` → `import fs from "node:fs/promises"; import path from "node:path"` (the runtime is the platform layer)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

A file-system service you must provide before you can read a file. `node:fs/promises` was already provided.

- Nothing to install: `node:fs/promises` (every operation, `AbortSignal` on `readFile`/`writeFile`/`watch`, `await using` on file handles)
- [memfs](https://www.npmjs.com/package/memfs) (Apache-2.0): in-memory `fs` implementation for tests. Drop-in fake for the `fs` dep; no disk, same API.
- [chokidar](https://www.npmjs.com/package/chokidar) (MIT): reliable cross-platform file watching. For when `fs.watch` quirks matter; event emitter you can wrap in an async iterable.

## Notes and gaps

- OPEN: Should the process-main recipe (`airlocks/main.ts`) ship a ready `FsError` tagged error plus `fsOp(fn)` lifter (maps `ENOENT`/`EACCES` to tags), so every project does not write its own mapper? It is small, but it is the first step toward re-growing a platform package.

---
<!-- file: web/content/docs/v4/platform/introduction.mdx.md -->

# Introduction to Effect Platform → better-effect

Upstream page: content/docs/v4/platform/introduction.mdx

What it teaches:
- Platform modules (file system, path, terminal, file logger, main runner) are abstract services
- A per-runtime package supplies the implementations as a layer at the entry point
- The same program runs on Node, Deno or Bun by swapping that layer

Page disposition: platform-note: better-effect page "Files, paths and terminals: use the runtime" (upstream: Effect Platform, @effect/platform-node, -bun, -browser), runtime built-ins shown side by side

Target: better-effect page "Files, paths and terminals: use the runtime" (upstream: Effect Platform, @effect/platform-node, -bun, -browser), runtime built-ins shown side by side. Reason: No platform abstraction package: Node-compatible built-ins already run on Node, Bun and Deno (C-02, C-03, DL-03); anything that must be faked in tests is an ordinary dep.

## better-effect page outline

- The rule: import the runtime module; wrap I/O in `airlock` with `signal`
- What works where: `node:*` on Node/Bun/Deno; Web APIs on browsers and edge
- Making I/O testable: declare the few functions you use as a dep (`deps.fs.readFile`) and pass a fake
- Entry point: `runMain` from the process-main recipe (`airlocks/main.ts`)
- Table: upstream platform module → built-in

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import path from "node:path";

const mypath = path.join("tmp", "file.txt"); // no service, no layer, no runner
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Path.Path` | platform | `import path from "node:path"` |  |
| `Path.layer` | not-needed | `import path from "node:path"`: nothing to provide |  |
| `FileSystem` | platform | `import fs from "node:fs/promises"` | see the file-system page |
| `Terminal` | platform | `import readline from "node:readline/promises"` | see the terminal page |
| `PlatformLogger` | platform | `fs.createWriteStream(file, { flags: "a" })` or a logger transport | see the platformlogger page |
| `Runtime (runMain)` | new-in-be | `runMain(op, deps)` from the process-main recipe (`airlocks/main.ts`) | P01 proposal |
| `NodeRuntime.runMain` | new-in-be | `runMain(op, deps)` from the process-main recipe (`airlocks/main.ts`) | proposal recorded in P01 (guidelines page) |
| `NodeServices.layer` | not-needed | `import fs from "node:fs/promises"; import path from "node:path"` | the runtime is the platform layer |
| `BunServices.layer` | not-needed | `import fs from "node:fs/promises"` (Bun implements `node:*`) |  |
| `BunRuntime.runMain` | new-in-be | `runMain(op, deps)`: same function, Bun exposes `process` signals | P01 proposal |
| `@effect/platform-node / -bun / -browser (packages)` | not-needed | `node:*` built-ins and Web APIs | package fate: not needed |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |
| `tsx` | not-needed | `node index.ts` (Node ≥ 24 type stripping) | C-09 |

## You already have this

An abstraction layer so `path.join` can be provided as a service. Node, Bun and Deno all answer to `node:path` already.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Path.Path` → `import path from "node:path"`
- `FileSystem` → `import fs from "node:fs/promises"` (see the file-system page)
- `Terminal` → `import readline from "node:readline/promises"` (see the terminal page)
- `PlatformLogger` → `fs.createWriteStream(file, { flags: "a" })` or a logger transport (see the platformlogger page)

Gone by design:

- `Path.layer` → `import path from "node:path"`: nothing to provide
- `NodeServices.layer` → `import fs from "node:fs/promises"; import path from "node:path"` (the runtime is the platform layer)
- `BunServices.layer` → `import fs from "node:fs/promises"` (Bun implements `node:*`)
- `@effect/platform-node / -bun / -browser (packages)` → `node:*` built-ins and Web APIs (package fate: not needed)
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)
- `tsx` → `node index.ts` (Node ≥ 24 type stripping) (C-09)


## Use these instead

A portability layer over runtimes that spent the last three years converging on the same `node:` modules.

- Nothing to install: `node:fs/promises`, `node:path`, `node:readline/promises`, `node:process` work on Node, Bun and Deno; Web APIs (`fetch`, `URL`, streams) work everywhere
- [pathe](https://www.npmjs.com/package/pathe) (MIT): path utilities with identical behaviour on every OS and in browsers. Pure functions, no service to provide; fills the one gap `node:path` has outside Node-compatible runtimes.
- [std-env](https://www.npmjs.com/package/std-env) (MIT): runtime and environment detection. Tiny, dependency-free; for the rare branch on runtime.

## Notes and gaps

- OPEN: Browser and edge story for files: document OPFS (`navigator.storage.getDirectory()`) and object storage SDKs as the alternatives, or say nothing because it is outside better-effect?

---
<!-- file: web/content/docs/v4/platform/path.mdx.md -->

# Path → better-effect

Upstream page: content/docs/v4/platform/path.mdx

What it teaches:
- Path helpers (join, resolve, parse, relative, file-URL conversion) offered as a service
- The service comes from the platform layer

Page disposition: platform-note: better-effect page "Files, paths and terminals: use the runtime", section "Paths (upstream: Path service)", upstream operation and `node:path` call side by side

Target: better-effect page "Files, paths and terminals: use the runtime", section "Paths (upstream: Path service)", upstream operation and `node:path` call side by side. Reason: Path helpers are pure functions in the runtime; no service or dep is needed (DL-03).

## better-effect page outline

- `import path from "node:path"`: pure, so not a dep and not an Op
- Operation table: upstream → built-in
- File URLs: `fileURLToPath(import.meta.url)`, `import.meta.dirname`
- Outside Node-compatible runtimes: `URL` or `pathe`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Path.Path` | platform | `import path from "node:path"` |  |
| `basename / dirname / extname` | platform | `path.basename(p, ".ts")`, `path.dirname(p)`, `path.extname(p)` |  |
| `format / parse` | platform | `path.format(obj)`, `path.parse(p)` |  |
| `fromFileUrl / toFileUrl` | platform | `fileURLToPath(url)`, `pathToFileURL(p)` from `node:url` |  |
| `isAbsolute / normalize / relative / resolve` | platform | `path.isAbsolute(p)`, `path.normalize(p)`, `path.relative(a, b)`, `path.resolve(a, b)` |  |
| `join` | platform | `path.join("tmp", "file.txt")` |  |
| `sep` | platform | `path.sep` |  |
| `toNamespacedPath` | platform | `path.toNamespacedPath(p)` |  |
| `NodeRuntime.runMain` | new-in-be | `runMain(op, deps)` from the process-main recipe (`airlocks/main.ts`) | proposal recorded in P01 (guidelines page) |
| `NodeServices.layer` | not-needed | `import fs from "node:fs/promises"; import path from "node:path"` | the runtime is the platform layer |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |

## You already have this

A service you must yield before you may join two strings with a slash.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Path.Path` → `import path from "node:path"`
- `basename / dirname / extname` → `path.basename(p, ".ts")`, `path.dirname(p)`, `path.extname(p)`
- `format / parse` → `path.format(obj)`, `path.parse(p)`
- `fromFileUrl / toFileUrl` → `fileURLToPath(url)`, `pathToFileURL(p)` from `node:url`
- `isAbsolute / normalize / relative / resolve` → `path.isAbsolute(p)`, `path.normalize(p)`, `path.relative(a, b)`, `path.resolve(a, b)`
- `join` → `path.join("tmp", "file.txt")`
- `sep` → `path.sep`
- `toNamespacedPath` → `path.toNamespacedPath(p)`

Gone by design:

- `NodeServices.layer` → `import fs from "node:fs/promises"; import path from "node:path"` (the runtime is the platform layer)


## Use these instead

`yield* Path.Path` to reach `join`. Or one import.

- Nothing to install: `node:path` (Node, Bun, Deno) and `node:url` `fileURLToPath` / `pathToFileURL`
- [pathe](https://www.npmjs.com/package/pathe) (MIT): normalised, cross-OS path utilities that also run in browsers and workers. Pure functions with the `node:path` shape; no runtime dependency on Node.

---
<!-- file: web/content/docs/v4/platform/platformlogger.mdx.md -->

# PlatformLogger → better-effect

Upstream page: content/docs/v4/platform/platformlogger.mdx

What it teaches:
- Turning a string logger into one that appends to a file, optionally batching writes
- Opening the file can fail with a platform error; the logger needs the file-system service
- Sending logs to console and file at once

Page disposition: platform-note: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Logging to a file (upstream: PlatformLogger, Logger.toFile)", upstream and logger-library way side by side

Target: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Logging to a file (upstream: PlatformLogger, Logger.toFile)", upstream and logger-library way side by side. Reason: No logger in better-effect (CC-07); file output is a logger transport or a write stream.

## better-effect page outline

- Prefer stdout; the platform ships logs
- When a file is required: logger transport (`pino.destination`) or `createWriteStream` closed by `await using`
- Two destinations: `pino.multistream([...])`
- Flush on shutdown: the stream is a resource in `wire`, disposed LIFO

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import pino from "pino";

const app = wire({
  log: () => pino(pino.multistream([{ stream: process.stdout }, { stream: pino.destination("/tmp/log.txt") }])),
}, { onBuildFailure: 'keep' });
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Logger.toFile` | out-of-scope | `lib.logger({ destination: '/var/log/app.log' })` from the logging library; in containers `console.log` and let the platform collect | `minLength` buffers writes, like the batch window; aligned to API ledger packages/effect/Logger#toFile (R-B) |
| `batchWindow option` | platform | `pino.destination({ dest, minLength: 4096, sync: false })` |  |
| `Logger.formatLogFmt` | out-of-scope | `Object.entries(fields).map(([k, v]) => k + '=' + JSON.stringify(v)).join(' ')`, or the logging library's logfmt formatter | aligned to API ledger packages/effect/Logger#formatLogFmt (R-B) |
| `Logger.consolePretty` | out-of-scope | `lib.logger({ transport: 'pretty' })` from the logging library, in development only | aligned to API ledger packages/effect/Logger#consolePretty (R-B) |
| `Logger.layer` | package | `@better-effect/wire` entry `wire({ log: () => makeLogger(…) })` | aligned to API ledger packages/effect/Logger#layer (R-B) |
| `NodeFileSystem.layer` | not-needed | `import fs from "node:fs"` |  |
| `FileSystem.FileSystem` | platform | `import fs from "node:fs/promises"` |  |
| `fs.readFileString` | platform | `await fs.readFile(path, "utf8")` |  |
| `PlatformError` | platform | the stream's `"error"` event / a rejected `open`: `stream.on("error", onLogError)` |  |
| `Layer.provide` | not-needed | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (the parameter is the wiring) | `wire` orders factories by the names they read; aligned to API ledger packages/effect/Layer#provide (R-B) |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

A file logger that needs a file-system layer provided to a logger layer. Appending a line to a file has rarely had this much ceremony.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Logger.toFile` → `pino(pino.destination({ dest: "/tmp/log.txt", minLength: 4096 }))` (`minLength` buffers writes, like the batch window)
- `batchWindow option` → `pino.destination({ dest, minLength: 4096, sync: false })`
- `Logger.formatLogFmt` → `JSON.stringify(record)` (JSON lines); logfmt via a logger formatter
- `Logger.consolePretty` → `pino({ transport: { target: "pino-pretty" } })`
- `FileSystem.FileSystem` → `import fs from "node:fs/promises"`
- `fs.readFileString` → `await fs.readFile(path, "utf8")`
- `PlatformError` → the stream's `"error"` event / a rejected `open`: `stream.on("error", onLogError)`

Open standards:

- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))

Gone by design:

- `NodeFileSystem.layer` → `import fs from "node:fs"`


## Use these instead

File logging as a layer on a layer. Or a write stream.

- Nothing to install: `fs.createWriteStream(file, { flags: "a" })`, or log to stdout and let the platform collect it (containers, Lambda, systemd)
- [pino](https://www.npmjs.com/package/pino) (MIT): structured logger with file and multi-destination transports. `pino.destination(file)` and `pino.multistream` cover file, console and batching; the logger is a plain dep.
- [pino-pretty](https://www.npmjs.com/package/pino-pretty) (MIT): human-readable formatter for development. Covers the "pretty to console, structured to file" case.

---
<!-- file: web/content/docs/v4/platform/runtime.mdx.md -->

# Runtime (runMain) → better-effect

Upstream page: content/docs/v4/platform/runtime.mdx

What it teaches:
- A main-runner that sets the exit code, reports errors, and turns SIGINT/SIGTERM into interruption with teardown
- Options to silence error reporting or supply a custom teardown

Page disposition: merge into better-effect page "Running ops" (`@better-effect/core`), section "runMain for processes (upstream: NodeRuntime.runMain, BunRuntime.runMain)"

Target: better-effect page "Running ops" (`@better-effect/core`), section "runMain for processes (upstream: NodeRuntime.runMain, BunRuntime.runMain)". Reason: Covered by the `runMain` proposal recorded in P01 (the process-main recipe (`airlocks/main.ts`)).

## better-effect page outline

- `runMain(op, deps, options)`: links SIGINT/SIGTERM to an `AbortController`, awaits disposal, sets the exit code
- Exit codes: 0 ok, 1 typed failure or defect, 130/143 on signal (proposed)
- Reporting: failure and defect are printed once to stderr; `report: false` to silence
- Custom ending: `onShutdown(result)` returning the exit code
- What it looks like by hand (side by side)

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
// by hand
const c = new AbortController();
process.once("SIGINT", () => c.abort(new Error("SIGINT")));
process.once("SIGTERM", () => c.abort(new Error("SIGTERM")));
const r = await run(main, deps, { signal: c.signal });
if (r.kind !== 'ok') { console.error(r.error); process.exitCode = 1; }

// proposed
runMain(main, deps);
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `NodeRuntime.runMain` | new-in-be | `runMain(op, deps)` from the process-main recipe (`airlocks/main.ts`) | proposal recorded in P01 |
| `disableErrorReporting option` | new-in-be | `runMain(op, deps, { report: false })` | option name proposed here |
| `teardown option` | new-in-be | `runMain(op, deps, { onShutdown: (r) => (r.kind === 'ok' ? 0 : 1) })` | receives the `Result` (or defect/abort) and returns the exit code |
| `Exit (teardown argument)` | core | `settle` outcome: `{ kind: "ok" \| "failure" \| "defect" \| "aborted" }` |  |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |

## You already have this

What the upstream page reaches for, and what you write instead:

Gone by design:

- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

Signal handling is twenty lines everyone gets subtly wrong, which is the one honest reason to ship it.

- Nothing to install: `process.on("SIGTERM", () => controller.abort())`, `process.exitCode = 1`, `AbortSignal.any`
- [close-with-grace](https://www.npmjs.com/package/close-with-grace) (MIT): graceful shutdown on signals and uncaught errors with a timeout. Plain callback; pair it with an `AbortController` if you do not use `runMain`.

## Notes and gaps

- OPEN: `runMain` option names and exit codes: `{ report?: boolean; onShutdown?: (outcome) => number }`, exit 1 for failure/defect, and 128+signal for aborts? P01 proposed only `{ exitCode? }`.
- OPEN: Is `runMain` Node-only (the process-main recipe (`airlocks/main.ts`)), or does it belong in a runtime-neutral place since Bun and Deno expose the same `process` signals?

---
<!-- file: web/content/docs/v4/platform/terminal.mdx.md -->

# Terminal → better-effect

Upstream page: content/docs/v4/platform/terminal.mdx

What it teaches:
- A terminal service for writing to stdout and reading a line from stdin
- A recursive interactive loop (number guessing) built from those two operations

Page disposition: platform-note: better-effect page "Files, paths and terminals: use the runtime", section "Terminal I/O (upstream: Terminal service)", upstream and `node:readline/promises` side by side

Target: better-effect page "Files, paths and terminals: use the runtime", section "Terminal I/O (upstream: Terminal service)", upstream and `node:readline/promises` side by side. Reason: Terminal I/O is a runtime built-in; CLI frameworks are out of core (G1 parity row "CLI", DL-05).

## better-effect page outline

- Write: `process.stdout.write(text)`; read a line: `await rl.question("> ", { signal })`
- Ctrl+C is an abort: the `signal` from `runMain` rejects the pending question
- A prompt loop is a `while` loop, not recursion
- Testing: pass `{ ask, say }` as a dep and fake it
- Rich prompts and argument parsing: ecosystem libraries

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import readline from "node:readline/promises";

type Term = { ask(q: string, signal: AbortSignal): Promise<string>; say(s: string): void };

const game = op<{ deps: { term: Term } }>('game')(async ({ deps, signal }) => {
  const secret = 1 + Math.floor(Math.random() * 100);
  for (;;) {
    const n = Number.parseInt(await deps.term.ask("Enter a guess: ", signal), 10);
    if (!(n >= 1 && n <= 100)) { deps.term.say("Enter an integer from 1 to 100\n"); continue; }
    if (n === secret) return deps.term.say("You guessed it!\n");
    deps.term.say(n > secret ? "Too high\n" : "Too low\n");
  }
});

await using rl = readline.createInterface({ input: process.stdin, output: process.stdout });
runMain(game, { term: { ask: (q, signal) => rl.question(q, { signal }), say: (s) => void process.stdout.write(s) } });
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Terminal.Terminal` | platform | `readline.createInterface({ input: process.stdin, output: process.stdout })`; as a dep: `{ ask, say }` |  |
| `terminal.display` | platform | `process.stdout.write("a message\n")` |  |
| `terminal.readLine` | platform | `await rl.question("", { signal })` |  |
| `Terminal.QuitError` | core | `class Quit extends NamedError("Quit") {}` | quit is cancellation, not a domain error; aligned to API ledger packages/effect/Terminal#QuitError (R-B) |
| `NodeTerminal.layer` | not-needed | `import readline from "node:readline/promises"` |  |
| `PlatformError` | platform | a rejected promise from the stream; map it in `airlock` if you need it typed |  |
| `Random.nextIntBetween` | platform | `1 + Math.floor(Math.random() * 100)` | P01 open question: ambient `random()` |
| `Option.some / Option.none / Option.isNone` | platform | `Number.isNaN(n) ? undefined : n` then `if (guess === undefined)` |  |
| `Effect.suspend` | not-needed | `const good = op()(async () => i++)`: the body runs on every call | a function is already suspended |
| `recursive effect loop` | platform | `for (;;) { … }` in the op body |  |
| `NodeRuntime.runMain` | new-in-be | `runMain(op, deps)` from the process-main recipe (`airlocks/main.ts`) | P01 proposal |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.isEffect` | not-needed | `typeof x === 'function'`; no API accepts "value or op", so there is nothing to tell apart | see open question on the getting-started page; runtime brand still asked in Q-U-P02-06 |

## You already have this

stdin and stdout, now with a service key and a quit error.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Terminal.Terminal` → `readline.createInterface({ input: process.stdin, output: process.stdout })`; as a dep: `{ ask, say }`
- `terminal.display` → `process.stdout.write("a message\n")`
- `terminal.readLine` → `await rl.question("", { signal })`
- `Terminal.QuitError` → the `AbortError` rejection when `signal` aborts (Ctrl+C via `runMain`) (quit is cancellation, not a domain error)
- `PlatformError` → a rejected promise from the stream; map it in `airlock` if you need it typed
- `Random.nextIntBetween` → `1 + Math.floor(Math.random() * 100)` (P01 open question: ambient `random()`)
- `Option.some / Option.none / Option.isNone` → `Number.isNaN(n) ? undefined : n` then `if (guess === undefined)`
- `recursive effect loop` → `for (;;) { … }` in the op body

Gone by design:

- `NodeTerminal.layer` → `import readline from "node:readline/promises"`
- `Effect.suspend` → `const good = op()(async () => i++)`: the body runs on every call (a function is already suspended)


## Use these instead

A terminal abstraction for programs that, by definition, run in a terminal.

- Nothing to install: `node:readline/promises` (`rl.question(prompt, { signal })`), `process.stdout.write`, `util.parseArgs`, `util.styleText`
- [@clack/prompts](https://www.npmjs.com/package/@clack/prompts) (MIT): styled interactive prompts (text, select, confirm, spinners). Promise-based; lifts with `airlock`, cancel maps to a tagged error.
- [@inquirer/prompts](https://www.npmjs.com/package/@inquirer/prompts) (MIT): the long-standing prompt collection. Each prompt is an async function that accepts an `AbortSignal`.

---
<!-- file: web/content/docs/v4/requirements-management/default-services.mdx.md -->

# Default Services → better-effect

Upstream page: content/docs/v4/requirements-management/default-services.mdx

What it teaches:
- Clock, config provider, console, random and tracer are available without being declared as requirements
- Each can be overridden for a region of the program; random has a seeding helper

Page disposition: merge into better-effect page "Writing ops" (`@better-effect/core`), section "Ambient context: now, sleep, signal (upstream: default services Clock, Console, Random, ConfigProvider, Tracer)"

Target: better-effect page "Writing ops" (`@better-effect/core`), section "Ambient context: now, sleep, signal (upstream: default services Clock, Console, Random, ConfigProvider, Tracer)". Reason: Only time is ambient in better-effect (CC-04, DL-08); the other four are platform globals, a function argument, or the OTel global.

## better-effect page outline

- Ambient on the context: `now()`, `sleep(ms)`, `signal`; not in `R`
- Override per run: `run(op, deps, { clock })`; in tests `fakeClock` from `@better-effect/test`
- Console: `console`, or your logger as a dep
- Random: `Math.random()` / `crypto`; pass a seeded generator as a dep when determinism matters
- Config source: an argument to `config(schema, source)`
- Tracer: the OTel global provider

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const stamp = op()(async ({ now }) => `Application started at ${new Date(now()).toISOString()}`);

const clock = fakeClock(Date.UTC(2026, 0, 1));
await run(stamp, {}, { clock }); // deterministic
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Clock.currentTimeMillis` | core | `now()` from the op context | CC-04 |
| `Clock.Clock` | core | `run(op, deps, { clock })`; `fakeClock()` from `@better-effect/test` | DL-08 |
| `Console.Console` | platform | `console`; to capture output in tests pass a logger dep |  |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Random.Random` | open | `Math.random()`; or `deps.random` when it must be seeded | P01 open question: ambient `random()` |
| `Random.next` | platform | `Math.random()` |  |
| `Random.withSeed` | open | `provide(op, { random: seeded("myseed") })` with a seedable PRNG as a dep | same open question; Q-C10-05 |
| `ConfigProvider.ConfigProvider` | package | `config(schema, fromEnv(process.env))`: the source is an argument | `@better-effect/config` |
| `Tracer.Tracer` | standard | `trace.getTracer("app")` from `@opentelemetry/api` | global provider; swap via the OTel SDK |
| `Context.Reference` | not-needed | `run(op, deps, { clock })` for time; ordinary deps for everything else | no references with defaults |
| `Effect.provideService` | core | `provide(op, { name: impl })` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.runFork` | core | `run(op, deps, { signal: controller.signal })` without awaiting, or `scope` + `spawn` | no fiber handle; the promise plus an `AbortController` play that role |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |

## You already have this

Five services provided so implicitly they do not appear in the type. One might call them globals.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Console.Console` → `console`; to capture output in tests pass a logger dep
- `Console.log` → `console.log("Hello, World!")`
- `Random.next` → `Math.random()`

Open standards:

- `Tracer.Tracer` → `trace.getTracer("app")` from `@opentelemetry/api` (global provider; swap via the OTel SDK)

Gone by design:

- `Context.Reference` → `run(op, deps, { clock })` for time; ordinary deps for everything else (no references with defaults)
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)


## Use these instead

Default services: dependency injection for things you were never going to inject.

- Nothing to install: `console`, `Math.random()` / `crypto.getRandomValues()`, `Date.now()` (through ambient `now()`), `process.env`
- [pure-rand](https://www.npmjs.com/package/pure-rand) (MIT): fast seedable PRNG with pure, reproducible generators. A plain function you pass as a dep (`deps.random`) when a test needs determinism.
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api) (Apache-2.0): the global tracer provider. Replaces the default Tracer service; no-op until an SDK is registered.

## Notes and gaps

- OPEN: This page sharpens the P01 question: upstream gives seeded randomness without touching `R`. In better-effect, is `random()` ambient next to `now()`/`sleep()` (needed anyway for jitter in `@better-effect/schedule` to be deterministic under `@better-effect/test`), or a declared dep?

---
<!-- file: web/content/docs/v4/requirements-management/layer-memoization.mdx.md -->

# Layer Memoization → better-effect

Upstream page: content/docs/v4/requirements-management/layer-memoization.mdx

What it teaches:
- A layer used in several places of one dependency graph is built once when provided globally
- How to opt out and get a separate instance per consumer
- Providing the same layer locally twice builds it twice
- Manual sharing across separate builds with a memo map

Page disposition: merge into better-effect page "Dependencies and wiring" (`@better-effect/core`, `@better-effect/wire`), section "Each factory runs once (upstream: layer memoization, Layer.fresh, MemoMap)"

Target: better-effect page "Dependencies and wiring" (`@better-effect/core`, `@better-effect/wire`), section "Each factory runs once (upstream: layer memoization, Layer.fresh, MemoMap)". Reason: `wire` builds each named entry once per call and `lazy()` once per warm container (B-05); there is no layer value to compare by reference.

## better-effect page outline

- One `wire({...})` call builds each entry once; every factory that reads `db` gets the same `db`
- Two instances on purpose: two entries (`readDb`, `writeDb`) calling the same factory
- Per-call overrides: `provide(op, { a: makeA() })` builds when you call it, as often as you call it
- Once per process or warm container: `wire({...}, { onBuildFailure: 'keep' })`; a migrated `wire` does not retry a failed build, as upstream does not (new code retries by default, RT-04)
- Disposal order: LIFO of construction

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
let initCount = 0;
const makeA = () => { initCount++; return { a: 5 }; };

const deps = await wire({
  a: makeA,
  b: ({ a }: { a: A }) => ({ b: String(a.a) }),
  c: ({ a }: { a: A }) => ({ c: a.a > 0 }),
});
// initCount === 1: b and c received the same a

const fresh = await wire({
  aForB: makeA, aForC: makeA,             // two instances, visibly
  b: ({ aForB }: { aForB: AForB }) => ({ b: String(aForB.a) }),
  c: ({ aForC }: { aForC: AForC }) => ({ c: aForC.a > 0 }),
});
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Layer memoization (global provide)` | package | `wire({ a: makeA, b: ({ a }: { a: A }) => …, c: ({ a }: { a: A }) => … })`: `makeA` runs once | `@better-effect/wire` |
| `Layer.fresh` | not-needed | `wire({ dbA: () => openDb(), dbB: () => openDb() })`, or call `wire` twice | no flag; the second instance has a name; aligned to API ledger packages/effect/Layer#fresh (R-B) |
| `Layer.makeMemoMap` | not-needed | `const app = wire({...}, { onBuildFailure: 'keep' })` | B-05 |
| `Layer.buildWithMemoMap` | not-needed | `const deps = unwrap(await run(app))` wherever the deps are needed |  |
| `Layer.MemoMap` | not-needed | `const deps = unwrap(await run(app))`: the built deps object is the memo |  |
| `local provide (no memoization)` | core | `provide(op, { a: makeA() })`: runs `makeA` each time this line runs | ordinary evaluation order |
| `Layer.effect` | package | `wire({ repo: async ({ db }: { db: Db }) => makeRepo(db) })` | no layer algebra |
| `Layer.merge` | platform | `wire({ ...infra, ...repos })` | no layer algebra; aligned to API ledger packages/effect/Layer#merge (R-B) |
| `Layer.provide` | not-needed | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (the parameter is the wiring) | `wire` orders factories by the names they read; aligned to API ledger packages/effect/Layer#provide (R-B) |
| `Context.Service` | not-needed | `deps: { db: Db }` in the op spec, with `interface Db { … }` | no service tags (CC-03); disposition aligned to API ledger (R-B) |
| `Effect.scope` | core | `scope(async (group) => …, { onExit: 'abort' })`; for wiring, the `await using deps = await wire({...})` block |  |
| `Effect.scoped` | core | `scope(async (group) => …, { onExit: 'abort' })` | joins children, disposes LIFO |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.tap` | core | `tap(op, f)` or a statement after `await use(op)` |  |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

Memoization by reference equality of layer values, with an escape hatch and a manual memo map. Or: a factory runs once because you call it once.

What the upstream page reaches for, and what you write instead:

Open standards:

- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))

Gone by design:

- `Layer.makeMemoMap` → `const app = wire({...}, { onBuildFailure: 'keep' })` (B-05)
- `Layer.buildWithMemoMap` → `const deps = unwrap(await run(app))` wherever the deps are needed
- `Layer.MemoMap` → `const deps = unwrap(await run(app))`: the built deps object is the memo
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)


## Use these instead

A memo map for constructors. `const x = make()` has been memoizing since the language got variables.

- Nothing to install: a module-level `const`, or `lazy()` from `@better-effect/wire`; the object you pass around is the single instance
- [awilix](https://www.npmjs.com/package/awilix) (MIT): DI container with explicit singleton / scoped / transient lifetimes. Only if you want a container; plain-object registrations, no decorators, and its cradle can be handed to `run` as deps.

## Notes and gaps

- OPEN: Are `wire` factories built lazily (on first read by another factory or first use) or eagerly in dependency order? It decides whether an unused entry's factory runs, and the disposal order.
- OPEN: How does `wire` learn what a factory needs: from the destructured parameter at type level only (then order must be resolved at runtime by proxy/lazy getters), or by declaration order in the object literal?

---
<!-- file: web/content/docs/v4/requirements-management/layers.mdx.md -->

# Managing Layers → better-effect

Upstream page: content/docs/v4/requirements-management/layers.mdx

What it teaches:
- Layers are typed constructors for services: output, construction error, inputs
- Building a three-service graph (config → logger → database) without leaking dependencies into interfaces
- Combining layers side by side and feeding one into another; providing the result to a program
- Running a layer as the application, observing or recovering from construction failures
- A class pattern that bundles the service key, its constructor effect and ready-made layers; test and mock variants; scoped construction

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Dependencies and wiring" (`@better-effect/core`, `@better-effect/wire`), part two "The composition root: wire and lazy". Reason: Direct equivalent with no layer algebra: `wire({...factories})` builds deps with `await using` lifetimes, `lazy()` per warm container (G1 parity row, CC-03, B-05).

## better-effect page outline

- One composition root: `wire({ config, log, db })`; a factory takes what it needs by name
- Keep ports clean: a factory closes over its inputs, the port exposes none of them
- Async and failing factories; what `wire` returns when a factory fails
- Fallback during construction: `try/catch` or `orElse` inside the factory
- Resources: a factory may return a disposable (`resource(acquire, release)`); `await using deps = await wire({...})` disposes LIFO
- Composing groups: object spread of factory maps
- Test wiring: `wire({ ...live, db: () => fakeDb })` or skip `wire` and pass a literal
- Long-running apps: `runMain` with an op that waits on `signal`
- Warm containers: `wire({...}, { onBuildFailure: 'keep' })` (RT-04)
- Upstream → better-effect table: succeed, effect, merge, provide, provideMerge, launch, tap, catch

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const factories = {
  config: () => ({ logLevel: "INFO", connection: "mysql://…" }),
  log: ({ config }: { config: Config }) => ({ info: (m: string) => console.log(`[${config.logLevel}] ${m}`) }),
  db: async ({ config, log }: { config: Config; log: Log }) => {
    const pool = await connect(config.connection);
    return resource(pool, () => pool.end()); // disposed when deps are disposed
  },
};

await using deps = await wire(factories);
const result = await run(listUsers, deps);

// test: replace one entry
await using testDeps = await wire({ ...factories, db: () => fakeDb });
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Layer.Layer` | package | a factory map passed to `wire` | banned name (CC-08) |
| `Layer<RequirementsOut, Error, RequirementsIn>` | package | `(inputs: In) => Out \| Promise<Out>`: a factory function | construction failure: see open question |
| `Layer.succeed` | package | `wire({ name: () => value })` or the plain value in the deps object |  |
| `Layer.effect` | package | `wire({ repo: async ({ db }: { db: Db }) => makeRepo(db) })` | no layer algebra |
| `Layer.merge` | platform | `wire({ ...infra, ...repos })` | no layer algebra; aligned to API ledger packages/effect/Layer#merge (R-B) |
| `Layer.provide` | not-needed | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (the parameter is the wiring) | `wire` orders factories by the names they read; aligned to API ledger packages/effect/Layer#provide (R-B) |
| `Layer.provideMerge` | not-needed | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (both stay in the result) | aligned to API ledger packages/effect/Layer#provideMerge (R-B) |
| `Layer.launch` | package | `await using deps = await wire({…}); await aborted(signal)` in the entry point | proposal recorded in P01; aligned to API ledger packages/effect/Layer#launch (R-B) |
| `Layer.build` | package | `await using deps = await wire({...})` |  |
| `Layer.tap` | platform | a statement at the end of the factory: `log.info("db ready")` |  |
| `Layer.tapError` | platform | `try { … } catch (e) { log.error("db failed", e); throw e }` in the factory |  |
| `Layer.catch` | open | `db: async (d) => { try { return await pg(d) } catch { return inMemoryDb() } }` | fallback is a `catch` block; Q-C09-04 (typed wire failures) |
| `Context.Service` | not-needed | `deps: { db: Db }` in the op spec, with `interface Db { … }` | no service tags (CC-03); disposition aligned to API ledger (R-B) |
| `Context.Service with make (class + construction effect)` | package | an exported factory function: `export const makeCache = ({ fs }: { fs: Files }) => ({ lookup })` | C-07: no class-expression service patterns |
| `Config.of / Database.of / Cache.of (Service.of)` | not-needed | `const fake: Cache = { lookup: async () => "Cache Content..." }` (a type annotation) |  |
| `static layer / layerWithoutDependencies` | package | `wire({ fs: () => nodeFs, cache: makeCache })` vs `makeCache({ fs: fakeFs })` | the factory is the "without dependencies" form |
| `Context.get` | platform | `deps.httpServer` |  |
| `Live / Test naming convention` | not-needed | `makeDb` and `fakeDb`: functions and objects, no suffix needed |  |
| `Config.String` | standard | `z.string()` | `@better-effect/config`; aligned to API ledger packages/effect/Config#String (R-B) |
| `FileSystem.FileSystem` | platform | `import fs from "node:fs/promises"`; as a dep `Pick<typeof fs, "readFile">` |  |
| `fs.readFileString` | platform | `fs.readFile(path, "utf8")` |  |
| `FileSystem.layerNoop` | package | `@better-effect/test` `fakeDeps({ files: fake })` passed to `run` | aligned to API ledger packages/effect/FileSystem#layerNoop (R-B) |
| `NodeFileSystem.layer` | not-needed | `import fs from "node:fs/promises"` |  |
| `Random.nextInt` | platform | `crypto.getRandomValues(new Uint32Array(1))[0]` | Q-C10-05 only concerns ambient/seeded random |
| `Effect.acquireRelease` | core | `resource(acquire, release)` used with `await using` | CC-05 |
| `Effect.addFinalizer` | platform | `await using` / `DisposableStack.defer`, or `resource(acquire, release)` | CC-05 |
| `Effect.scoped` | core | `scope(async (group) => …, { onExit: 'abort' })` | joins children, disposes LIFO |
| `Effect.catchCause` | core | `settle(op)` then branch on the outcome kind | PT-22 compensation |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.provideService` | core | `provide(op, { name: impl })` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | two statements, in order, like the name says; aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runFork` | core | `run(op, deps, { signal: controller.signal })` without awaiting, or `scope` + `spawn` | no fiber handle; the promise plus an `AbortController` play that role |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## You already have this

`Layer.merge`, `Layer.provide`, `Layer.provideMerge`: an algebra for calling constructors in the right order. `wire` reads the parameter names.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Layer.tap` → a statement at the end of the factory: `log.info("db ready")`
- `Layer.tapError` → `try { … } catch (e) { log.error("db failed", e); throw e }` in the factory
- `Layer.catch` → `db: async (d) => { try { return await pg(d) } catch { return inMemoryDb() } }` (fallback is a `catch` block)
- `Context.get` → `deps.httpServer`
- `FileSystem.FileSystem` → `import fs from "node:fs/promises"`; as a dep `Pick<typeof fs, "readFile">`
- `fs.readFileString` → `fs.readFile(path, "utf8")`
- `FileSystem.layerNoop` → `{ readFile: async () => "File Content..." }`
- `Random.nextInt` → `Math.floor(Math.random() * Number.MAX_SAFE_INTEGER)`
- `Effect.addFinalizer` → `await using` / `DisposableStack.defer`, or `resource(acquire, release)` (CC-05)
- `Console.log` → `console.log("Hello, World!")`

Gone by design:

- `Config.of / Database.of / Cache.of (Service.of)` → `const fake: Cache = { lookup: async () => "Cache Content..." }` (a type annotation)
- `Live / Test naming convention` → `makeDb` and `fakeDb`: functions and objects, no suffix needed
- `NodeFileSystem.layer` → `import fs from "node:fs/promises"`
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)
- `Effect.andThen` → `const a = await use(x); const b = await use(f(a));` (two statements, in order, like the name says)
- `Effect.as` → `await use(op); return "new value";`


## Use these instead

A layer algebra with memoization rules, to do what a composition root does in twenty lines of ordinary code.

- Nothing to install: a `main.ts` that constructs things in order and `await using` to tear them down; `AsyncDisposableStack` when the order is dynamic
- [awilix](https://www.npmjs.com/package/awilix) (MIT): DI container with explicit lifetimes and disposal. Plain factories, no decorators or reflection; an alternative composition root whose output is still a plain deps object.
- [close-with-grace](https://www.npmjs.com/package/close-with-grace) (MIT): graceful shutdown hook. Triggers disposal of the wired deps on signals when you are not using `runMain`.

## Notes and gaps

- OPEN: Construction errors: upstream types them (`Layer<Out, E, In>`). Does `wire` return `Promise<Deps>` and reject (a failed factory is a defect at startup), or an `Op<Deps, E>` whose `E` is the union of factory errors so startup failures can be `recover`ed? G2 shows only "deps + async dispose".
- OPEN: How does a factory register cleanup: return an `AsyncDisposable`/`resource(...)` value (as sketched), or receive a `defer` callback? And is the port the disposable itself or is the cleanup tracked separately so ports stay plain interfaces?
- OPEN: Composing wiring across modules: is spreading factory maps (`wire({ ...infra, ...repos })`) the whole story, and does `wire` type-check that every factory's inputs exist in the combined map (a missing entry = compile error naming the key)?

---
<!-- file: web/content/docs/v4/requirements-management/services.mdx.md -->

# Managing Services → better-effect

Upstream page: content/docs/v4/requirements-management/services.mdx

What it teaches:
- A service is a reusable capability identified by a key; effects list the keys they need in their requirements type
- Reading a service inside a program, and supplying an implementation to discharge the requirement
- Several services, a combined context, optional services
- A service's own dependencies must not leak into its interface; construction handles them

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Dependencies and wiring" (`@better-effect/core`, `@better-effect/wire`). Reason: Core capability with a simpler model: deps are a declared plain-object type per Op, checked at `use`, supplied to `run` or narrowed with `provide` (CC-03, DL-02).

## better-effect page outline

- Ports are interfaces: `interface Random { next(): number }`
- Declaring deps in the spec: `op<{ deps: { random: Random } }>()`; reading them: `deps.random`
- A missing dep is a compile error at `use` and at `run`
- Supplying deps: `run(op, { random })`; partially: `provide(op, { random })` narrows `R`
- Many deps: one object; composing ops merges their dep types (`Deps<typeof a> & Deps<typeof b>`)
- Optional deps: an optional field, `deps.metrics?.count()`
- A port's own needs stay out of its interface: its factory in `wire` takes them
- Tests: pass an object literal fake
- Naming: by name only (ST-09); no identifiers or tags

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
interface Random { next(): number }
interface Log { info(msg: string): void }

const program = op<{ deps: { random: Random; log: Log } }>('program')(async ({ deps }) => {
  deps.log.info(`random number: ${deps.random.next()}`);
});

await run(program, { random: { next: Math.random }, log: console });
await run(program, { random: { next: () => 42 }, log: { info: () => {} } }); // test
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Context.Service` | not-needed | `deps: { db: Db }` in the op spec, with `interface Db { … }` | no service tags (CC-03); disposition aligned to API ledger (R-B) |
| `Random.key / Logger.key (service key / identifier)` | not-needed | `random`, `log`: the property names in the deps object | ST-09: addressing by name only |
| `yield* Random (service access)` | core | `deps.random` |  |
| `Context (the collection)` | core | `{ random, log }`: a plain object |  |
| `Context.empty` | platform | `{}` |  |
| `Context.add` | platform | `{ ...ctx, log }` (object spread) |  |
| `Context.Service.Shape` | platform | `Random` (the interface itself) or `Deps<typeof program>["random"]` |  |
| `Effect.provideService` | core | `provide(op, { name: impl })` |  |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.serviceOption` | core | `deps.cache?.get(key)` with `cache?: Cache` in the declared deps | optional property, not Option; aligned to API ledger packages/effect/Effect#serviceOption (R-B) |
| `Option.isNone` | platform | `x === undefined` |  |
| `Option.none` | platform | `undefined` |  |
| `Requirements type parameter` | core | `R` in `Op<A, E, R>`: an object type, e.g. `{ random: Random; log: Log }` | intersection of sub-op deps, not a union of tags |
| `Layer (for service dependencies)` | package | `wire({ config: makeConfig, log: ({ config }: { config: Config }) => makeLog(config) })` | see the layers page |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.sync` | platform | the statement itself, inside the body | the body is already deferred; wrapping a statement in a thunk adds nothing; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | two statements, in order, like the name says; aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |

## You already have this

The page opens by rejecting "an environment object that bundles services", then spends 400 lines building a typed map of services. We kept the object.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Context.empty` → `{}`
- `Context.add` → `{ ...ctx, log }` (object spread)
- `Context.Service.Shape` → `Random` (the interface itself) or `Deps<typeof program>["random"]`
- `Effect.serviceOption` → `deps: { random?: Random }` then `deps.random?.next() ?? -1` (optional property, not Option)
- `Option.isNone` → `x === undefined`
- `Option.none` → `undefined`
- `Console.log` → `console.log("Hello, World!")`

Gone by design:

- `Random.key / Logger.key (service key / identifier)` → `random`, `log`: the property names in the deps object (ST-09: addressing by name only)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)
- `Effect.sync` → `console.log(message)`: a statement in the op body (the body is already deferred; wrapping a statement in a thunk adds nothing)
- `Effect.andThen` → `const a = await use(x); const b = await use(f(a));` (two statements, in order, like the name says)
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)


## Use these instead

Service keys, a context map and a class-expression pattern, to pass an object to a function.

- Nothing to install: a TypeScript `interface` per port and one object literal of implementations; the compiler checks the rest
- [awilix](https://www.npmjs.com/package/awilix) (MIT): DI container with lifetimes, for teams that want a container at the composition root. Registrations are plain functions and values; its resolved cradle is an object you can pass to `run` as deps. Optional: `@better-effect/wire` covers the common case.

## Notes and gaps

- OPEN: Port methods: plain async functions (`query(sql, signal): Promise<Row[]>`, as in the G2 sample) or Ops (`query(sql): Op<Row[], DbError, {}>`)? Plain functions keep ports library-free (QG-03) but lose typed errors at the port boundary; the docs need one recommended convention.
- OPEN: Does `provide(op, partial)` accept extra keys not in `R`, and does `run` accept a deps object with more fields than `R` (structural subtyping says yes, excess-property checks on literals say no)? This matters for passing one app-wide deps object to every op.

---
<!-- file: web/content/docs/v4/resource-management/introduction.mdx.md -->

# Resource Management: Introduction → better-effect

Upstream page: content/docs/v4/resource-management/introduction.mdx

What it teaches:
- Cleanup that always runs, whether the work succeeds, fails or is interrupted
- Cleanup that sees the outcome, and cleanup that runs only on failure
- The acquire / use / release bracket for one resource

Page disposition: merge into better-effect page "Resources and cleanup" (`@better-effect/core` + `using`), section "Cleanup that always runs (upstream: Effect.ensuring, onExit, onError, acquireUseRelease)"

Target: better-effect page "Resources and cleanup" (`@better-effect/core` + `using`), section "Cleanup that always runs (upstream: Effect.ensuring, onExit, onError, acquireUseRelease)". Reason: Native `try/finally` and `await using` do this (CC-05); `settle` supplies the outcome when cleanup needs it.

## better-effect page outline

- Always: `try { … } finally { … }`; abort included, because an aborted `await` rejects and `finally` runs
- Outcome-aware: `const o = await use(settle(op))` then branch on `o.kind`
- Only on failure: `catch (e) { cleanup(); throw e }` for defects, `r.kind !== 'ok'` for typed failures
- One resource: `await using r = await use(resource(acquire, release))`
- Cleanup is not auto-protected from abort: do not pass `signal` into release code

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const withResource = op<{ errors: OpenFailed }>('withResource')(async ({ use }) => {
  await using res = await use(resource(openMyResource, (r) => r.close()));
  console.log(`content is ${res.contents}`);
}); // res.close() has run here: on success, failure, defect or abort
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.ensuring` | platform | `try { … } finally { … }` or `await using` |  |
| `Effect.onExit` | core | `settle(op)` then branch, or `try/finally` |  |
| `Effect.onError` | core | `const o = await use(settle(op)); if (o.kind !== "ok") await cleanup(o)` | covers failure, defect and abort |
| `Effect.acquireUseRelease` | platform | `await using dir = await tempDir(); return work(dir.path)` | R3 §3; aligned to API ledger packages/effect/Effect#acquireUseRelease (R-B) |
| `Exit.match` | platform | `if (r.kind === 'ok') … else …` or `switch (outcome.kind)` | aligned to API ledger packages/effect/Exit#match (R-B) |
| `identity` | platform | `(x) => x` |  |
| `Exit.hasInterrupts` | core | `outcome.kind === "aborted"` (or `signal.aborted`) |  |
| `Exit.fail` | core | `err(error)` |  |
| `Exit.die` | platform | `throw new Error(…)` | aligned to API ledger packages/effect/Exit#die (R-B) |
| `Effect.interrupt` | platform | `controller.abort(reason)` | cancellation is cooperative (RISK-02) |
| `Effect.die` | platform | `throw new Error(...)` | defects are native throws (DL-27) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | two statements, in order, like the name says; aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Effect.tryPromise` | core | `airlock({ classify: mapError })((signal) => …)` | same shape (R3 §3) |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runFork` | core | `run(op, deps, { signal: controller.signal })` without awaiting, or `scope` + `spawn` | no fiber handle; the promise plus an `AbortController` play that role |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |
| `uninterruptible cleanup` | open | `finally { await release() }` without forwarding `signal` | see open question |

## You already have this

`Effect.ensuring`. In some circles this is called `finally`.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Effect.ensuring` → `try { … } finally { … }` or `await using`
- `identity` → `(x) => x`
- `Effect.interrupt` → `controller.abort(reason)` (cancellation is cooperative (RISK-02))
- `Effect.die` → `throw new Error(...)` (defects are native throws (DL-27))
- `Console.log` → `console.log("Hello, World!")`

Gone by design:

- `Exit.die` → a thrown `Error`; `settle` reports it as `defect`
- `Effect.as` → `await use(op); return "new value";`
- `Effect.andThen` → `const a = await use(x); const b = await use(f(a));` (two statements, in order, like the name says)


## Use these instead

Finalizers, scopes and a three-argument bracket. TC39 shipped a keyword for this.

- Nothing to install: `try/finally`, `using` / `await using`, `DisposableStack` / `AsyncDisposableStack` (ES2026 explicit resource management; Node ≥ 24, TypeScript ≥ 5.2 downlevels the syntax)
- [disposablestack](https://www.npmjs.com/package/disposablestack) (MIT): spec-compliant polyfill for `DisposableStack`, `AsyncDisposableStack` and the dispose symbols. Fills the gap on Node 22 (C-02) with the standard API, so nothing to migrate later.
- [core-js](https://www.npmjs.com/package/core-js) (MIT): standard-library polyfills including explicit resource management. For browser targets that lack the built-ins.

## Notes and gaps

- OPEN: Upstream finalizers are uninterruptible. In better-effect a `finally` block runs after abort, but code inside it that awaits something signal-aware could be cut short. Does `resource(acquire, release)` call `release` with a fresh, non-aborted signal (and a grace timeout?), and is that stated as a guarantee (QG-10: LIFO disposal on abort)?

---
<!-- file: web/content/docs/v4/resource-management/scope.mdx.md -->

# Scope → better-effect

Upstream page: content/docs/v4/resource-management/scope.mdx

What it teaches:
- A scope collects finalizers and runs them in reverse order when closed; finalizers can see how the scope ended
- Effects that add finalizers carry a Scope requirement until wrapped; nested scoped effects share one scope by default
- Creating and closing scopes by hand to control lifetimes separately
- Defining a resource as acquire + release, and using several for all-or-nothing sequences with rollback

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Resources and cleanup" (`@better-effect/core` + `using`). Reason: Capability kept on native explicit resource management: `await using`, `resource(acquire, release)`, and `scope` for LIFO disposal on success, failure and abort (CC-05, QG-10).

## better-effect page outline

- Lifetime = block: `await using x = …` disposes at the closing brace, LIFO
- `resource(acquire, release)` turns a pair into an `AsyncDisposable`; release sees the value
- Deferred cleanup without a resource: `stack.defer(fn)` on an `AsyncDisposableStack`
- Separate lifetimes: two stacks, disposed when you choose
- Handing a resource to a longer lifetime: `stack.move()`
- Outcome-aware release: rollback only on failure (the workspace example) with `stack.move()` on success or `settle`
- Resources and concurrency: a `scope` disposes after its children have settled (RT-02)
- Resources that live as long as the app belong in `wire`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
// all-or-nothing: undo completed steps unless every step succeeded
const makeWorkspace = op<{ errors: S3Error | EsError | DbError; deps: { s3: S3; es: Es; db: Db } }>('makeWorkspace')(
  async ({ use, deps }) => {
    await using undo = new AsyncDisposableStack();
    const bucket = await use(deps.s3.createBucket);
    undo.defer(() => deps.s3.deleteBucket(bucket));
    const index = await use(deps.es.createIndex);
    undo.defer(() => deps.es.deleteIndex(index));
    const entry = await use(deps.db.createEntry(bucket, index));
    undo.move(); // success: nothing left to undo
    return entry;
  },
); // on failure, defect or abort: index deleted, then bucket
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Scope.make` | platform | `new AsyncDisposableStack()` |  |
| `Scope.addFinalizer` | platform | `stack.defer(fn)` |  |
| `Scope.close` | platform | `await stack.disposeAsync()` or leaving the `await using` block |  |
| `Scope.provide` | not-needed | Nothing to provide; pass `s` (or the stack) as an argument to the function that needs it | extending a lifetime is moving ownership; aligned to API ledger packages/effect/Scope#provide (R-B) |
| `Effect.addFinalizer` | platform | `await using` / `DisposableStack.defer`, or `resource(acquire, release)` | CC-05 |
| `finalizer receiving Exit` | core | `const o = await use(settle(body)); if (o.kind !== "ok") await rollback()`; or `defer` + `stack.move()` on success | a disposer does not see the outcome; see open question |
| `Effect.scoped` | core | `scope(async (group) => …, { onExit: 'abort' })` | joins children, disposes LIFO |
| `Effect.acquireRelease` | core | `resource(acquire, release)` used with `await using` | CC-05 |
| `Effect.acquireUseRelease` | platform | `await using dir = await tempDir(); return work(dir.path)` | R3 §3; aligned to API ledger packages/effect/Effect#acquireUseRelease (R-B) |
| `Scope (in the requirements type)` | not-needed | `{ await using r = …; }`: the block is the scope | no type-level Scope |
| `Exit.void / Exit.succeed (close argument)` | not-needed | `await stack.disposeAsync()`: no outcome argument |  |
| `Exit.isFailure` | core | `result.kind !== 'ok'`; `settle` outcome kind for defect/aborted |  |
| `Exit.fail` | core | `err(error)` |  |
| `Exit.hasInterrupts` | core | `outcome.kind === "aborted"` |  |
| `exit._tag` | core | `outcome.kind` |  |
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |
| `Context.Service` | not-needed | `deps: { db: Db }` in the op spec, with `interface Db { … }` | no service tags (CC-03); disposition aligned to API ledger (R-B) |
| `Layer.effect` | package | `wire({ repo: async ({ db }: { db: Db }) => makeRepo(db) })` | no layer algebra |
| `Layer.succeed` | package | `wire({ name: () => value })` or the plain value in the deps object |  |
| `Layer.mergeAll` | platform | Object spread of factory maps: `wire({ ...infra, ...repos })` | aligned to API ledger packages/effect/Layer#mergeAll (R-B) |
| `FailureCase test service` | platform | `const fakeS3 = (fail: boolean): S3 => ({ … })`: a function argument | test knobs are parameters |
| `Result.succeed / Result.Success / Result.Failure` | core | `ok(value)`; `r.kind === 'ok'` / `r.kind !== 'ok'` |  |
| `Effect.result` | open | `settle(op)` inside an op; `run(op, …)` at the edge | failure becomes a value; Q-C08-02 (`attempt(sub)` vs only `settle`); `settle` is the answer today |
| `Effect.interrupt` | platform | `controller.abort(reason)` | cancellation is cooperative (RISK-02) |
| `Effect.void` | platform | `return` | aligned to API ledger packages/effect/Effect#void (R-B) |
| `Effect.tap` | core | `tap(op, f)` or a statement after `await use(op)` |  |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | two statements, in order, like the name says; aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.tryPromise` | core | `airlock({ classify: mapError })((signal) => …)` | same shape (R3 §3) |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.provideService` | core | `provide(op, { name: impl })` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |

## You already have this

A Scope requirement that appears in your types until you wrap the effect in `scoped`. A block with `await using` has the same lifetime and no type parameter.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Scope.make` → `new AsyncDisposableStack()`
- `Scope.addFinalizer` → `stack.defer(fn)`
- `Scope.close` → `await stack.disposeAsync()` or leaving the `await using` block
- `Scope.provide` → `outer.use(resourceValue)` on the stack that should own it, or `const moved = inner.move()` (extending a lifetime is moving ownership)
- `Effect.addFinalizer` → `await using` / `DisposableStack.defer`, or `resource(acquire, release)` (CC-05)
- `FailureCase test service` → `const fakeS3 = (fail: boolean): S3 => ({ … })`: a function argument (test knobs are parameters)
- `Effect.interrupt` → `controller.abort(reason)` (cancellation is cooperative (RISK-02))
- `Console.log` → `console.log("Hello, World!")`

Gone by design:

- `Scope (in the requirements type)` → `{ await using r = …; }`: the block is the scope (no type-level Scope)
- `Exit.void / Exit.succeed (close argument)` → `await stack.disposeAsync()`: no outcome argument
- `Effect.void` → `return;`
- `Effect.andThen` → `const a = await use(x); const b = await use(f(a));` (two statements, in order, like the name says)
- `Effect.succeed` → `return 42` from the op body (no lifting of plain values)


## Use these instead

Finalizers, scopes and a three-argument bracket. TC39 shipped a keyword for this.

- Nothing to install: `try/finally`, `using` / `await using`, `DisposableStack` / `AsyncDisposableStack` (ES2026 explicit resource management; Node ≥ 24, TypeScript ≥ 5.2 downlevels the syntax)
- [disposablestack](https://www.npmjs.com/package/disposablestack) (MIT): spec-compliant polyfill for `DisposableStack`, `AsyncDisposableStack` and the dispose symbols. Fills the gap on Node 22 (C-02) with the standard API, so nothing to migrate later.
- [core-js](https://www.npmjs.com/package/core-js) (MIT): standard-library polyfills including explicit resource management. For browser targets that lack the built-ins.

## Notes and gaps

- OPEN: Exact shape of `resource`: G1 writes `resource(acquire, release)`; is the result an Op yielding an `AsyncDisposable` wrapper (then how is the value reached: `r.value`, or the value itself augmented with `Symbol.asyncDispose`)? The sketches here assume the value itself is usable and disposable.
- OPEN: Should `release` receive the outcome (`(value, outcome) => …`) so rollback-on-failure is expressible on `resource` directly, or is the `defer` + `stack.move()` pattern the documented way? A native disposer gets no outcome, so this would need the enclosing `scope` to pass it.
- OPEN: C-02 says Node ≥ 24, but `using` syntax and `AsyncDisposableStack` are native only from Node 24. Does `@better-effect/core` ship a minimal internal stack and document the polyfill, or raise the floor to Node 24?

---
<!-- file: web/content/docs/v4/runtime.mdx.md -->

# Introduction to Runtime → better-effect

Upstream page: content/docs/v4/runtime.mdx

What it teaches:
- An effect is a description; a runtime system interprets it step by step on fibers and produces an outcome
- Running with an explicit, already-built context
- Overriding configuration (such as the logger) for a region of the program
- A managed runtime built once from a layer, reused across calls and disposed at the end; use inside frameworks

Page disposition: merge into better-effect page "Running ops" (`@better-effect/core`), section "There is no runtime (upstream: runtime system, run*With, ManagedRuntime)"

Target: better-effect page "Running ops" (`@better-effect/core`), section "There is no runtime (upstream: runtime system, run*With, ManagedRuntime)". Reason: No interpreter or fibers (DL-01); explicit context is the `deps` argument; `ManagedRuntime` is `wire({...}, { onBuildFailure: 'keep' })` (B-05, RT-04).

## better-effect page outline

- What runs an Op: the JS engine; `run` only builds the context (signal, clock) and awaits
- Deps are always explicit: `run(op, deps)`
- Region overrides: `provide(op, { log: simpleLog })`; time: `run(op, deps, { clock })`
- Reuse across calls: build deps once (`wire({...}, { onBuildFailure: 'keep' })`) and pass them to every `run`
- Like upstream, a migrated `wire` with `{ onBuildFailure: 'keep' }` does not retry a failed first build; new code retries by default (RT-04)
- Inside frameworks: the React recipe (open, Q-P3-16) `useOp`, HTTP recipes; dispose with `await deps[Symbol.asyncDispose]()`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const app = wire({ notifications: () => ({ notify: async (m: string) => console.log(m) }) }, { onBuildFailure: 'keep' });

export async function main() {
  const deps = unwrap(await run(app));
  return unwrap(await run(notifyHello, deps));
}
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.runPromiseWith / runForkWith / runSyncWith` | core | `run(op, deps)` / `unwrap(await run(op, deps))` | deps are always an argument |
| `Context.make` | platform | `{ math: { add: (a, b) => a + b } }` |  |
| `ManagedRuntime.make` | package | `wire({...}, { onBuildFailure: 'keep' })` | B-05, RT-04 |
| `runtime.runPromise / runSync / runFork` | core | `unwrap(await run(op, unwrap(await run(app))))` |  |
| `runtime.dispose / disposeEffect` | package | `await deps[Symbol.asyncDispose]()` or `await using deps = await wire({...})` |  |
| `ManagedRuntime caches a failed build` | package | `wire(…)` retries on the next call by default; a migrated one sets `{ onBuildFailure: 'keep' }` | B-05: failure is not cached |
| `runtime system / root fiber / fiber-local state` | not-needed | `await op({ deps, signal })`: the engine runs it | DL-01 |
| `cooperative yielding` | platform | `await scheduler.yield()` in a long loop, where available | RISK-02: no automatic fairness |
| `Logger.layer / Logger.make (region override)` | core | `provide(op, { log: { info: (m) => console.log(m) } })` |  |
| `Logger.layer([]) (remove logger)` | package | `@better-effect/wire` entry `wire({ log: () => makeLogger(…) })` | aligned to API ledger packages/effect/Logger#layer (R-B) |
| `Context.Service` | not-needed | `deps: { db: Db }` in the op spec, with `interface Db { … }` | no service tags (CC-03); disposition aligned to API ledger (R-B) |
| `Notifications.key` | not-needed | `notifications`: the property name |  |
| `Notifications.use(fn)` | core | `deps.notifications.notify("Hello, world!")` |  |
| `Layer.succeed` | package | `wire({ name: () => value })` or the plain value in the deps object |  |
| `Layer` | package | `wire({...})` factory map |  |
| `Exit` | core | `Result<A, E>` |  |
| `Exit.succeed` | core | `ok(value)` | `Result` replaces Exit for typed outcomes |
| `Fiber.await` | core | `await` the promise returned by `run` |  |
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Effect.retry` | package | `@better-effect/schedule` `retry(op, { times, delay \| policy, retryIf, retryOnError })` | always bounded; default jittered exponential (CC-06) |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.void` | platform | `return` | aligned to API ledger packages/effect/Effect#void (R-B) |
| `Console.log` | platform | `console.log("Hello, World!")` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runFork` | core | `run(op, deps, { signal: controller.signal })` without awaiting, or `scope` + `spawn` | no fiber handle; the promise plus an `AbortController` play that role |
| `Effect.runSync` | not-needed | `const r = await run(op, deps)`; for pure code just call the function | every Op is async |
| `React integration` | out-of-scope | `useOp(op, deps)` from the React recipe (open, Q-P3-16) | aborts on unmount; recipe: airlocks/ (React recipe; open, Q-P3-16) (Q-P3-18 open: disposition word) |

## You already have this

A page on the interpreter loop, fibers and fiber-local state that run your program. The better-effect equivalent is called V8 and has its own documentation.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Context.make` → `{ math: { add: (a, b) => a + b } }`
- `cooperative yielding` → `await scheduler.yield()` in a long loop, where available (RISK-02: no automatic fairness)
- `Console.log` → `console.log("Hello, World!")`

Open standards:

- `Effect.log` → `deps.log.info("msg", { key })` (your logger as a dep) or `logs.getLogger("app").emit({ body: "msg" })` from `@opentelemetry/api-logs` (no logger shipped (CC-07))

Gone by design:

- `runtime system / root fiber / fiber-local state` → `await op({ deps, signal })`: the engine runs it (DL-01)
- `Notifications.key` → `notifications`: the property name
- `Effect.void` → `return;`
- `Effect.runSync` → `const r = await run(op, deps)`; for pure code just call the function (every Op is async)


## Use these instead

A managed runtime, so the dependency container can have a lifecycle of its own. An object and `await using` were available.

- Nothing to install: the JS event loop; a module-level `const deps` (or `lazy`) reused across calls; `Symbol.asyncDispose` for shutdown
- [close-with-grace](https://www.npmjs.com/package/close-with-grace) (MIT): graceful shutdown on signals. Disposes the wired deps when the host owns the entry point.
- [awilix](https://www.npmjs.com/package/awilix) (MIT): DI container, if the host framework expects one. Its resolved registrations are a plain object usable as deps.

---
<!-- file: web/content/docs/v4/scheduling/choosing-and-combining-schedules.mdx.md -->

# Choosing and combining schedules → better-effect

Upstream page: content/docs/v4/scheduling/choosing-and-combining-schedules.mdx

What it teaches:
- Five starting rules: count-limited, spaced, fixed cadence, exponential, cron
- Modifiers on one schedule: limit by count or elapsed time, stop on a condition, change or jitter the delay, observe decisions
- Combining schedules: all must agree (largest delay), any may continue (smallest delay), or one phase after another

Page disposition: merge into better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Policies (upstream: choosing and combining Schedules)"

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Policies (upstream: choosing and combining Schedules)". Reason: `retry`/`repeat` options and policies cover the common rules (G2 `@better-effect/schedule`, CC-06); the combining algebra becomes a plain policy function.

## better-effect page outline

- Pick by need: `times`, `delay` (spaced), `exponential`, `jitter`, `maxElapsed`; default is jittered exponential (PT-20)
- Limits are mandatory: every retry is bounded (CC-06)
- Custom policy: `(info) => delayMs | undefined` (proposed)
- Largest of two rules: `Math.max(a(info), b(info))`; phases: `info.attempt <= 3 ? 100 : 5000`
- Fixed cadence vs spaced delay for `repeat`
- Cron: not here; compute the next time with a cron library and `sleep`
- Observing attempts: `traced` spans (RT-03) or a line in the policy

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
// backoff with a 1 s floor, at most 5 retries
await use(retry(call, {
  times: 5,
  policy: ({ attempt }) => Math.max(250 * 2 ** (attempt - 1), 1000),
}));

// reconnect: three quick tries, then up to ten slow ones
await use(retry(connect, {
  times: 13,
  policy: ({ attempt }) => (attempt <= 3 ? 100 : 5000),
}));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schedule.recurs` | package | `@better-effect/schedule` `{ times: n }` |  |
| `Schedule.spaced` | package | `repeat(op, { delay: 300_000 })` / `retry(op, { times, delay })` | delay counted from the end of the previous run |
| `Schedule.fixed` | platform | `policy: (i) => interval - (i.elapsed % interval)` | aligned cadence is not in G2; see open question; an `every: ms` option is Q-U-P02-40 |
| `Schedule.exponential` | package | `@better-effect/schedule` `exponential({ base, factor, max })` |  |
| `Schedule.cron` | open | `await sleep(new Cron("0 3 * * *", { timezone: "UTC" }).msToNext() ?? 0)` with a cron library, in a loop | calendar scheduling is a product area; see picks; Q-C08-08 (cron policy vs library + platform scheduler) |
| `Schedule.upTo` | package | `{ times: 5, policy: maxElapsed(30_000, exponential({ base: 250 })) }` | `times` and `maxElapsed` from G2 |
| `Schedule.while` | package | `retryIf: (value) => …` / `retryOnError: "Tag"`; for metadata, return `undefined` from a custom policy | B-01 |
| `Schedule.modifyDelay` | platform | `(i) => { const d = base(i); return d === undefined ? d : Math.min(d, 10_000); }` | needs the policy-as-function shape; see proposal; aligned to API ledger packages/effect/Schedule#modifyDelay (R-B) |
| `Schedule.jittered` | package | `jitter(exponential({ base: 250 }))`; on by default | PT-20 |
| `Schedule.tap` | package | `retry(op, { times: 3, onAttempt: (event) => log.warn({ kind: event.kind, attempt: event.position.attempt, step: event.position.step, stepAttempt: event.position.stepAttempt, duration: event.kind === 'start' ? undefined : event.duration }) })` | or `traced` spans per attempt (RT-03); aligned to API ledger packages/effect/Schedule#tap (R-B) |
| `Schedule.max` | platform | `(i) => { const a = p(i), b = q(i); return a === undefined \|\| b === undefined ? undefined : Math.max(a, b); }` | stops when either stops (`undefined`); aligned to API ledger packages/effect/Schedule#max (R-B) |
| `Schedule.min` | platform | `(i) => { const a = p(i), b = q(i); return a === undefined ? b : b === undefined ? a : Math.min(a, b); }` | continues while either continues; aligned to API ledger packages/effect/Schedule#min (R-B) |
| `Schedule.concat` | platform | `(i) => (i.attempt <= 3 ? 100 : i.attempt <= 6 ? 5_000 : undefined)` | phases are an `if` on `attempt`; aligned to API ledger packages/effect/Schedule#concat (R-B) |
| `Schedule.concatResult` | platform | `(i) => (i.attempt <= 3 ? 100 : i.attempt <= 6 ? 5_000 : undefined)` | policies have no output channel; aligned to API ledger packages/effect/Schedule#concatResult (R-B) |
| `Effect.repeat` | package | `@better-effect/schedule` `repeat(op, { times, delay \| policy })` |  |
| `Effect.retry` | package | `@better-effect/schedule` `retry(op, { times, delay \| policy, retryIf, retryOnError })` | always bounded; default jittered exponential (CC-06) |
| `Effect.schedule` | package | `repeat(op, { delay, times })` preceded by `await sleep(delay)` when the first run must wait too |  |
| `Duration strings ("5 minutes", "250 millis")` | platform | `5 * 60_000`, `250` | milliseconds; P01 open question on Temporal input |

## You already have this

A schedule algebra with `max`, `min` and `concat`. The delays it produces are numbers; `Math.max` works on those.

What the upstream page reaches for, and what you write instead:

Platform built-ins:

- `Duration strings ("5 minutes", "250 millis")` → `5 * 60_000`, `250` (milliseconds; P01 open question on Temporal input)

Gone by design:

- `Schedule.concatResult` → `attempt <= 3 ? "quick" : "slow"`: the phase is derivable from `attempt` (policies have no output channel)

Out of scope:

- `Schedule.cron` → `await sleep(new Cron("0 3 * * *", { timezone: "UTC" }).msToNext() ?? 0)` with a cron library, in a loop (calendar scheduling is a product area; see picks)


## Use these instead

Composable schedule values for what is, at the end, "how many milliseconds until the next try".

- Nothing to install: a policy is a function returning a delay; `Math.max`, `Math.min`, `Math.random` and an `if` combine them
- [croner](https://www.npmjs.com/package/croner) (MIT): cron expression parser and scheduler with time zones. For calendar schedules, which `@better-effect/schedule` does not cover; `nextRun()` gives the delay to `sleep`.
- [p-retry](https://www.npmjs.com/package/p-retry) (MIT): standalone promise retry with backoff. If all you need is retry on a plain promise without adopting `@better-effect/schedule`; supports `AbortSignal`.
- [cockatiel](https://www.npmjs.com/package/cockatiel) (MIT): resilience policies (retry, circuit breaker, bulkhead). Covers circuit breakers (PT-23), which `@better-effect/schedule` does not list; plain promises and `AbortSignal`.

## Notes and gaps

- OPEN: `repeat` on a fixed, aligned cadence (start times at multiples of the interval, no catch-up): add `every: ms` next to `delay: ms`, or leave it to a custom policy that reads `info.startedAt` and `now()`?
- OPEN: Unbounded `repeat` (health checks that run for the life of the process): CC-06 bounds every retry; is `repeat` exempt when it runs under a `signal` that ends it?
- NEW-IN-BE: `@better-effect/schedule` custom policy as a plain function: `type Policy = (info: { attempt: number; elapsed: number; error?: unknown; value?: unknown }) => number | undefined` (delay in ms, `undefined` = stop), with `exponential`, `jitter`, `maxElapsed` being functions of that shape. Rationale: G2 names the built-in policies but not their type; making it a function replaces upstream modifyDelay, tap, max, min and concat with ordinary expressions and adds no exports.
