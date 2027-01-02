# Conversion bundle P05-docs-v3 (Effect v3 docs mapped to v4 / better-effect pages (R6 ledger fixes 29 Nov))


---
<!-- file: web/content/docs/v3/additional-resources/coming-from-zio.mdx.md -->

# Coming From ZIO → better-effect

Upstream page: content/docs/v3/additional-resources/coming-from-zio.mdx

v4 equivalent: none

What it teaches:
- Effect models the environment as a union of required services, ZIO as an intersection
- The union exists so services need no wrapper type: TypeScript collapses conflicting intersections to `never`
- There are no predefined aliases such as `UIO`, `URIO`, `RIO`, `Task`, `IO`; unused parameters are `never`

Page disposition: new page "Coming from ZIO" (migration and comparison section)

Target: new better-effect page "Coming from ZIO" (migration and comparison section). Reason: No v4 equivalent: v4 docs dropped the additional-resources section. The page is a vocabulary bridge for ZIO users, which DL-04 says migrants need as a mapping table; R2 F-01, F-10 and RC-4 (Scala vocabulary) are the reasons the page exists

## better-effect page outline

- What carries over: typed errors, typed dependencies, interruption, resources (RC-4 in R2: the ideas are fine, the vocabulary is the tax)
- Table: ZIO concept to better-effect spelling (`ZIO[R,E,A]` is `Op<A, E, R>`, `ZLayer` is `wire`, `Ref` is a variable, `Fiber` is a promise plus a scope)
- Environment: a declared deps object, not a union or intersection; `deps: { db: Db } & { log: Log }` merges by plain TypeScript
- No `UIO` / `RIO` / `Task` aliases here either: `Op<A, never, {}>` is the whole story
- What you give up and what you keep (preemptive fairness is gone: DL-01, RISK-02)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect<A, E, R> (union environment)` | core | `Op<A, E, R>` where `R` is a plain deps object type, e.g. `{ db: Db; log: Log }` | R2 F-15: no variance puzzle; object types merge by `&` and conflicts are caught by the compiler, not hidden in `never` |
| `Has<A> wrapper (ZIO 1.0)` | not-needed | Nothing to write: deps are looked up by property name (ST-09 Dependency addressing: by name only) | The wrapper that was removed from ZIO 2.0 never existed here |
| `UIO / URIO / RIO / Task / IO` | not-needed | `Op<A, never, {}>`, `Op<A, never, R>`, `Op<A, unknown, R>` written out, or a local `type` alias if you must | Three type arguments; aliases are lost on composition, and the upstream page says so itself |
| `ZLayer` | not-needed | `wire({ db: () => connect(config) })` at the composition root (CC-03) | Factory map instead of a layer graph; see "Dependencies and wiring" |
| `ZIO.service / ZIO.serviceWith` | not-needed | `deps.db` inside the op body | Property access instead of a lookup effect |
| `Ref / Promise / Queue / Semaphore` | package | `let` variable / `Promise.withResolvers()` / `channel` / `semaphore` from `@better-effect/sync` | See "Coordination primitives" |
| `ZIO Fiber` | not-needed | a `Promise` started with `group.spawn(op)` inside `scope(async s => …, { onExit: 'abort' })` | No fibers (DL-01) |
| `ZIO Cause` | not-needed | typed failure in `Result`, defect as a thrown `Error`, `AggregateError` for concurrent failures (CC-01) | Cause tree is not modelled (DL-27) |
| `ZIO Schedule` | package | `retry(op, { times, delay \| policy })` from `@better-effect/schedule` | Policy is a plain function |

## Notes and gaps

- The page is short upstream; the better-effect page keeps the type-system explanation but shortens it, because there is no variance argument left to make: a deps object is just an object type.
- R2 RC-4 (ZIO/Scala heritage) is the central F-theme; the page should not argue ZIO is wrong, only that TypeScript developers should not have to learn it first.

---
<!-- file: web/content/docs/v3/additional-resources/effect-vs-fp-ts.mdx.md -->

# Effect vs fp-ts → better-effect

Upstream page: content/docs/v3/additional-resources/effect-vs-fp-ts.mdx

v4 equivalent: none

What it teaches:
- Announces fp-ts merging into the Effect project and calls Effect the successor of fp-ts v2
- FAQ on bundle size and Micro as the lightweight alternative
- A 21-row feature table (typed services, built-ins, typed errors, pipeable and dual APIs, testability, resources, interruption, defects, fibers, supervision, retry, logging, scheduling, caching, batching, metrics, tracing, config, immutable data, streams)
- One paragraph per row on how fp-ts lacks or limits it

Page disposition: new page "Coming from fp-ts" (migration and comparison section)

Target: new better-effect page "Coming from fp-ts" (migration and comparison section). Reason: No v4 equivalent. fp-ts users are a migration audience (F-01, F-12: FP vocabulary is the tax). The page re-runs the 21-row table for better-effect and fp-ts, mapping each feature to the package or platform feature that provides it

## better-effect page outline

- What fp-ts users already know (`pipe`, `TaskEither`, `ReaderTaskEither`) and the better-effect shape: `Op<A, E, R>` is `ReaderTaskEither<R, E, A>` written as an async function
- Feature table, 21 rows, better-effect column filled with the package (see rows)
- Bundle size FAQ: no runtime; per-function entry points (C-06), budget in G1
- Micro: not needed, because the core already has no fiber runtime
- Honest section: pure sync FP code in fp-ts needs no replacement

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `ReaderTaskEither<R, E, A>` | core | `Op<A, E, R>` | declared errors and deps |
| `Typed services (Tag, Context, Layer)` | core | deps object and `wire` (CC-03) | by-name addressing (ST-09) |
| `Built-in services (Clock, Random, Tracer)` | core | ambient `now`, `sleep` on the context (CC-04); random is Q-C10-05; tracing is `traced` over OTel | Q-C10-05 ambient random |
| `Typed errors` | core | declared `errors` union checked by `use` (DL-02) |  |
| `Pipeable and dual APIs` | not-needed | statements and one calling convention (CC-08) | no data-first/data-last pairs |
| `Testability (TestClock, TestRandom, ConfigProvider.fromMap)` | package | `fakeClock` in `@better-effect/test` (Q-P03-05); fake deps object; plain object config | random: Q-C10-05 |
| `Resource management` | core | `await using`, `resource`, `scope` |  |
| `Interruptions` | core | `AbortSignal` on every Op (CC-02) |  |
| `Defects` | core | thrown `Error` as defect, `settle` tells it apart (CC-01, DL-27) |  |
| `Fiber-based concurrency` | not-needed | `all`, `race`, `scope` over native promises (DL-01) |  |
| `Fiber supervision` | not-needed | `scope`, `s.size`, OTel spans |  |
| `Retry and retry policies` | package | `retry(op, { times, delay, policy })` in `@better-effect/schedule` |  |
| `Built-in logging` | standard | your logger or OTel Logs (CC-07) |  |
| `Built-in scheduling` | package | `@better-effect/schedule`; cron is Q-C08-08 |  |
| `Built-in caching` | package | `memo` in `@better-effect/cache` |  |
| `Built-in batching` | package | `batch(loader)` in `@better-effect/cache` |  |
| `Metrics` | standard | `@opentelemetry/api` metrics |  |
| `Tracing` | standard | `traced("loadUser", op)` plus the OTel SDK |  |
| `Configuration` | package | `config()` in `@better-effect/config` |  |
| `Immutable data structures (Chunk, HashSet, HashMap)` | platform | `ReadonlyArray`, `ReadonlySet`, `ReadonlyMap`, `Object.freeze`, `structuredClone` | optional `immutable` if you need persistent structures |
| `Stream processing` | package | `@better-effect/stream` on async iterables / Web Streams |  |
| `Micro module` | not-needed | the core already has no fiber runtime | nothing to opt into |
| `TaskEither.tryCatch` | core | `airlock({ classify: mapError })((signal) => p(signal))` |  |
| `pipe(a, f, g)` | platform | `g(f(a))` or statements; no pipe operator in TS yet |  |

## Use these instead

fp-ts keeps working next to better-effect; `pipe(either, E.fold(f, g))` is a function call to us. Sarcasm quota: 21 checkmarks is a lot of surface for something TypeScript can do with `async`.

- [`fp-ts`](https://www.npmjs.com/package/fp-ts) (2.16.11): FP toolkit for sync code. keep it for pure data work; interop is plain values and `Result`
- [`remeda`](https://www.npmjs.com/package/remeda) (2.62.4): data-first/last utilities with real types. a typed utility belt without a runtime
- [`ts-pattern`](https://www.npmjs.com/package/ts-pattern) (5.9.2): exhaustive pattern matching. replaces `fold` / `match` helpers

## Notes and gaps

- The merger announcement is context, not API; the better-effect page should not repeat project politics.
- F-07 bundle claims for Effect are unverified in R2; we publish ours per CC-14.

---
<!-- file: web/content/docs/v3/additional-resources/effect-vs-neverthrow.mdx.md -->

# Effect vs neverthrow → better-effect

Upstream page: content/docs/v3/additional-resources/effect-vs-neverthrow.mdx

v4 equivalent: content/docs/v4/data-types/result.mdx (Result page only; no v4 comparison page)

What it teaches:
- Side-by-side of neverthrow methods (ok, err, map, mapErr, unwrapOr, andThen, asyncAndThen, orElse, match, asyncMap, combine, combineWithAllErrors, okAsync, errAsync, fromThrowable, safeTry) with Either and Effect spellings
- neverthrow uses instance methods, Effect uses functions and pipe
- Effect has no exact combineWithAllErrors; collect lefts and rights
- safeTry maps to Either.gen or Effect.gen

Page disposition: new page "Comparison: better-effect and neverthrow" (migration and comparison section)

Target: new better-effect page "Comparison: better-effect and neverthrow" (migration and comparison section). Reason: neverthrow is the closest ecosystem neighbour to `Result<A, E>`; better-effect keeps a plain data `Result` and omits method chains, so the page maps each method to narrowing or an op statement (R2 F-13: plain TS plus a small helper covers most needs; F-16 checked-error fatigue)

## better-effect page outline

- Shared idea: errors as values; difference: ours is only the outcome of an Op, not a wrapper you chain
- Sync API table: neverthrow method, better-effect spelling
- Async API table: `ResultAsync` becomes `Promise<Result>` or an `Op`
- safeTry becomes the op body with `await use`
- Interop: wrap an existing neverthrow function with `airlock` or by narrowing `r.isOk()` into `ok()` / `err()`
- Where neverthrow is enough and better-effect would be too much (honest answer for F-13)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `ok(v)` | core | `ok(v)` | same name, plain object `{ ok: true, value }` |
| `err(e)` | core | `err(e)` | plain object `{ ok: false, error }` |
| `result.map(f)` | platform | `r.kind === 'ok' ? ok(f(r.value)) : r` | method chains disappear; inside an op: `f(await use(a))` |
| `result.mapErr(f)` | platform | `r.kind === 'ok' ? r : err(f(r.error))` | or `recover` / `mapError` on an Op |
| `result.unwrapOr(d)` | platform | `r.kind === 'ok' ? r.value : d` |  |
| `result.andThen(f)` | platform | `if (r.kind !== 'ok') return r; return f(r.value)` | no public flatMap (CC-08) |
| `result.asyncAndThen(f)` | platform | `if (r.kind !== 'ok') return r; return await f(r.value)` | `f` returns `Promise<Result>` |
| `result.orElse(f)` | platform | `r.kind === 'ok' ? r : f(r.error)` | Op version: `recover(op, f)` |
| `result.match(ok, err)` | platform | `r.kind === 'ok' ? onOk(r.value) : onErr(r.error)` | `switch (r.error.name)` for tagged errors |
| `resultAsync.asyncMap(f)` | platform | `const v = await use(a); return await f(v)` | promises are awaited, no widening to `UnknownException` |
| `Result.combine(list)` | core | `all(ops)` for ops; for plain results `results.find((r) => r.kind !== 'ok') ?? ok(results.map((r) => r.value))` | first failure wins |
| `Result.combineWithAllErrors(list)` | new-in-be | `allSettled(ops)` then partition by `r.kind === 'ok'` (core, accepted from pages) | upstream has no exact twin either |
| `okAsync / errAsync` | platform | `Promise.resolve(ok(v))` / `Promise.resolve(err(e))` or an async function returning `ok`/`err` |  |
| `ResultAsync.fromThrowable(fn, mapErr)` | core | `airlock({ classify: mapErr })((signal) => fn(signal))` | abort-aware |
| `Result.fromThrowable(fn, mapErr)` | platform | `try { return ok(fn()) } catch (c) { return err(mapErr(c)) }` |  |
| `safeTry(function* () { … yield* … })` | core | `op<…>('loadUser')(async ({ use }) => { const a = await use(x); … })` | no generators |
| `Either.right / Either.left` | core | `ok` / `err` | v3 Either; see data-types/either page |
| `Either.map / mapLeft / match / getOrElse / orElse / andThen / isLeft / isRight / try / all / gen` | platform | narrowing with `r.kind === 'ok'`; see rows above | Either is not a better-effect type |
| `Array.getLefts / getRights` | platform | `rs.filter((r) => r.kind !== 'ok').map((r) => r.error)` / `rs.filter((r) => r.kind === 'ok').map((r) => r.value)` |  |
| `Effect.validateAll` | new-in-be | `allSettled(ops)` | collect every failure |
| `Effect.either` | core | `settle(op)` or `run(op, deps)` |  |
| `Effect.orElse` | core | `recover(op, () => fallback)` | v4 name orElse; see "Errors" |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.map` | core | `map(sub, f)`; in a body: `f(await use(sub))` | G2 5.2 combinators |
| `Effect.mapError` | core | `mapError(sub, (e) => new Wrapped({ cause: e }))` | G2 5.2 combinators |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Effect.tryPromise` | core | `airlock({ classify: (cause) => new AwsCallFailed({ cause }), retry: false })((signal) => client.send(cmd, { abortSignal: signal }))` (`retry: false` keeps Effect's no-retry behaviour; new code gets the airlock default retry only for errors flagged `transient`, DL-54) | R3 mapping |

## Use these instead

We do not ship a chainable Result, on purpose (CC-08). If you want one, these are maintained and plain.

- [`neverthrow`](https://www.npmjs.com/package/neverthrow) (8.2.0): Result type with method chains. keep it where a team already uses it; `r.isOk()` narrows into our `Result` with a two-line recipe
- [`ts-results-es`](https://www.npmjs.com/package/ts-results-es) (7.1.0): Rust-style Result/Option. alternative if you prefer `unwrap` vocabulary; MIT
- [`ts-pattern`](https://www.npmjs.com/package/ts-pattern) (5.9.2): exhaustive matching on tagged errors. `match(e).with({ name: "NotFound" }, …).exhaustive()` works on any union

## Notes and gaps

- The upstream page is the one place where Effect itself says "plain Result is enough"; better-effect agrees for the synchronous half and adds the Op only where cancellation, dependencies or concurrency appear.

---
<!-- file: web/content/docs/v3/additional-resources/effect-vs-promise.mdx.md -->

# Effect vs Promise → better-effect

Upstream page: content/docs/v3/additional-resources/effect-vs-promise.mdx

v4 equivalent: none

What it teaches:
- Contrasts eager one-shot Promises with lazy repeatable Effects on evaluation, interruption, structured concurrency, typed errors and runtime behaviour
- Side-by-side create, fail, constructor, map, flatMap, gen versus async/await
- Maps Promise.all / allSettled / any / race to Effect.all, either-mode, raceAll, race
- FAQ: starting work without waiting is fork plus Fiber.join

Page disposition: new page "Comparison: better-effect and Promise" (migration and comparison section)

Target: new better-effect page "Comparison: better-effect and Promise" (migration and comparison section). Reason: No v4 equivalent in P01-P03. This is the most natural comparison for us: an Op is a function returning a Promise, so the page shows where `Result`, `use`, `scope` and `AbortSignal` add something to plain Promises (R2 F-02, F-04, F-13)

## better-effect page outline

- Key differences table: lazy vs eager (an Op is a function, so lazy by construction), one-shot vs repeatable (call it again), interruption (one `AbortSignal` per invocation, CC-02), structured concurrency (`scope`), typed errors (declared `errors`, DL-02), runtime (the engine)
- Type safety: `Promise<A>` vs `Op<A, E, R>`
- Creating: success, failure, constructor
- Chaining: `.then` vs `await use(...)`
- Concurrency: `all`, `allSettled`, `race`, `any` with their `Promise` twins side by side
- FAQ: starting without waiting is `group.spawn(op)` in a scope, or just not awaiting a Promise, and what scope guarantees on exit

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
// Promise.all with typed failures and a shared abort
const both = op<{ errors: NotFound; deps: { db: Db } }>('both')(async ({ use }) => {
  const [a, b] = await use(all([loadUser("a"), loadUser("b")], { concurrency: 2 }));
  return { a, b };
});
// Promise.race: first settled wins, losers get an aborted signal
const fastest = await use(race([primary, replica]));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Promise<A> vs Effect<A, E, R>` | core | `Promise<A>` vs `Op<A, E, R>` | three parameters, but you only write the spec; see "Writing ops" |
| `Effect.succeed / Promise.resolve` | platform | `return value` in the body; outside an op `ok(value)` | no lifting |
| `Effect.fail / Promise.reject` | core | `return fail(new X({...}))` | typed, declared |
| `Effect.promise` | platform | `airlock({ classify: mapError })((signal) => p(signal))` | typed mapping of rejection required |
| `Effect.map / flatMap / andThen` | platform | `const b = f(await use(a))` | no public flatMap (CC-08) |
| `Effect.gen` | core | `op<…>('loadUser')(async ({ use }) => …)` | native await |
| `Effect.all` | core | `all(ops, { concurrency })` | Promise.all with signal links |
| `Effect.forEach` | core | `all(items.map(f), { concurrency })` |  |
| `Effect.all (either mode / Promise.allSettled)` | new-in-be | `allSettled(ops, { concurrency })` (core, accepted from pages) | `Result<A, E>[]` |
| `Effect.either` | core | `settle(op)` and branch on `kind`, or `run(op, deps)` for a `Result` | either-mode exposes failure as a value |
| `Effect.exit` | core | `settle(op)` returns `{ kind }` (ok, failure, defect, aborted) |  |
| `Effect.raceAll / Promise.any` | core | `race([a, b])` first success; Q-C08-03 decides what happens to failures | Q-C08-03 race semantics |
| `Effect.race` | core | `race([a, b])` | losers are aborted by the scope; Q-C08-03 |
| `Effect.sleep` | core | `await sleep(ms)` from the op context | ambient, fake-able (DL-08) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` |  |
| `Effect.fork / Fiber.join` | core | `const child = group.spawn(op)` then `await child` inside `scope(async s => …, { onExit: 'abort' })` | children are aborted when the scope exits |

## Notes and gaps

- Upstream says effects are multi-shot because they are values; ours are multi-shot because they are functions. Same property, one less concept.
- Runtime behaviour bullet (stay synchronous as long as possible) has no counterpart: ops are always async, pure code needs no Op (see Effect.runSync rows).
- Race semantics are not final: Q-C08-03.

---
<!-- file: web/content/docs/v3/additional-resources/myths.mdx.md -->

# Myths About Effect → better-effect

Upstream page: content/docs/v3/additional-resources/myths.mdx

v4 equivalent: none

What it teaches:
- Rebuttals of claims that generators are slow, that Effect is 500x slower, that overhead and bundle size are huge, that it is impossible to learn, that it equals RxJS, and that it should be a language or be replaced by one
- Offers a starter list of about 15 functions and 7 modules to get productive
- Admits the micro-benchmark gap is real and says app-level coordination is where the library applies

Page disposition: merge into "Why not a runtime (FAQ)" (site page created by P04), section "Myths and fair answers (upstream: Myths about Effect)"

Target: new better-effect page "Why not a runtime (FAQ)" (migration and comparison section; merged with P04, the section keeps the heading "Myths and fair answers (upstream: Myths)"). Reason: No v4 equivalent in P01-P03 (v4 keeps the myths page outside docs). Each myth is a negative-feedback theme in R2: speed and size are F-07, learning curve F-01, API surface F-03, RxJS and value for cost F-13, positioning F-17. The better-effect page answers the same questions for better-effect, with proofs (CC-14) instead of assertions

## better-effect page outline

- "Do generators make it slow?" There are none; `await` is native (DL-01, F-02)
- "Is it 500x slower than `1 + 1`?" Show the benchmark we publish (CC-14, QG-04) and the honest answer: an Op call costs a promise and a context object
- "Is the bundle huge?" Budget per package (QG numbers in G1), tree shaking by per-function entry points (C-06)
- "Is it impossible to learn?" The 60-export core and a starter list of 10 names (R2 section 4, point 4)
- "Is it RxJS?" No; streams are Web Streams / async iterators in `@better-effect/stream`, ops are single-shot async functions
- "Should it be a language?" Same answer as upstream, in fewer words: it is a library and ejectable (CC-13)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.succeed` | platform | `return value` | starter list item 1: not needed, nothing to lift; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` | starter list item 2 |
| `Effect.sync` | platform | a plain function call inside the body | no lifting of sync code |
| `Effect.tryPromise` | core | `airlock({ classify: (cause) => new HttpError({ cause }) })((signal) => fetch(url, { signal }))` | starter list item 4 |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal }) => …)` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | never rejects: check `r.kind` (DL-27) |
| `Effect.catchTag` | core | `recover(op, { NotFound: (e) => … })` | see "Errors" |
| `Effect.catchAll` | core | `recover(op, (e) => …)` or `settle(op)` and branch on `kind` | v4 name: catch |
| `Effect.acquireRelease` | core | `await using conn = await use(resource(open, close))` (see "Resources and cleanup") | starter list |
| `Effect.acquireUseRelease` | platform | `await using x = …; …` block | try/finally with `using` |
| `Effect.provide / provideService` | core | `provide(op, { db })` or `run(op, { db })` | explicit deps object |
| `Effect.andThen / map / tap` | platform | statements in the async body; `tap(op, f)` where a wrapper reads better | pipelines are statements |
| `Context / Layer` | not-needed | a deps object and `wire({ … })` | CC-03 |
| `Option / Either` | platform | `T \| undefined` and `Result<A, E>` | see "Plain data" and "Result" |
| `Array module` | platform | `Array.prototype` methods, `Object.groupBy`, `toSorted` | see "Plain data: use the platform" |
| `Match module` | platform | `switch (x.kind)` with `satisfies never` | see pattern matching row |

## Use these instead

The page answers "is it RxJS?" and "is it slow?"; if you actually want push-based streams or profiling, these are the usual tools. Sarcasm quota: "everything is a stream" was true for RxJS too, right up until someone needed `await`.

- [`rxjs`](https://www.npmjs.com/package/rxjs) (7.8.2): observable streams for UI events. keeps reactive-extension work out of the Op model; async iterators bridge both ways
- [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api) (1.10.0): measure your own overhead with spans. standard spans replace bespoke benchmarks of "framework cost"

## Open questions

- Which benchmark numbers do we publish on the Myths page, and under which hardware profile (CC-14 says every measure is reproducible)? Needs the benchmark suite from G6 before the claims are written.

## Notes and gaps

- The "500x slower" rebuttal in upstream is a correct statement about micro-benchmarks; our page should say the same about `await use(op)` versus a bare call rather than claim parity.

---
<!-- file: web/content/docs/v3/ai/getting-started.mdx.md -->

# AI Getting Started → better-effect

Upstream page: content/docs/v3/ai/getting-started.mdx

v4 equivalent: none

What it teaches:
- Install the base AI package and one provider integration
- Write provider-agnostic generation logic against the LanguageModel service
- Create a provider-specific Model value (provider name, provided services, required client) and provide it to programs
- Reuse one model across programs, mix providers, lift a Model`s dependencies into a service

Page disposition: merge: section "First model call (upstream: LanguageModel service, Model, provide)" in better-effect page "AI: models, tools and structured output" (recipes over the AI SDK, proposed the AI recipe (`airlocks/ai.ts`), N-C07-01)

Target: section "First model call (upstream: LanguageModel service, Model, provide)" in better-effect page "AI: models, tools and structured output" (recipes over the AI SDK, proposed the AI recipe (`airlocks/ai.ts`), N-C07-01). Reason: The Model data type exists to track which service a provider needs; with a plain deps object the provider is just a wired value, so the section is shorter than upstream

## better-effect page outline

- Install: `npm i ai @ai-sdk/openai`
- Write the op: `generate({ prompt })` reading `deps.model`
- Select a provider at the composition root with `wire`
- Reuse and mixing: two named deps (`fast`, `smart`), or `provide(op, { model: anthropic(...) })` for one call
- Config: API key through `@better-effect/config` `redacted` secret (see Configuration page)
- Test: pass a fake model implementing `doGenerate`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const dadJoke = op<{ errors: AiFailure; deps: { model: LanguageModel } }>('dadJoke')(async ({ use }) => {
  const r = await use(generate({ prompt: "Tell me a dad joke" }));
  return r.text;
});
const deps = await wire({ model: () => openai("gpt-4o") });
const joke = unwrap(await run(dadJoke, deps, { signal }));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `LanguageModel.LanguageModel (service)` | out-of-scope | `deps: { model: LanguageModel }` | type from `ai`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `LanguageModel.generateText` | new-in-be | `generate({ prompt })` op over `generateText` | N-C07-02 |
| `Model (AiModel data type)` | not-needed | a value in `deps`: `openai("gpt-4o")` | no provider-name/provides/requires triple |
| `OpenAiLanguageModel.model("gpt-4o")` | out-of-scope | `openai("gpt-4o")` from `@ai-sdk/openai` | recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `AnthropicLanguageModel.model(...)` | out-of-scope | `anthropic("claude-...")` from `@ai-sdk/anthropic` | recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `OpenAiClient.layerConfig / AnthropicClient.layerConfig` | not-needed | `createOpenAI({ apiKey: reveal(config.openaiKey) })` at the composition root | `redacted` / `reveal` from `@better-effect/config` |
| `Effect.provide(model)` | core | `provide(op, { model })` or deps at `run` |  |
| `NodeHttpClient.layerUndici` | platform | global `fetch` (undici on Node) | nothing to provide |
| `Config.redacted` | package | `config({ openaiKey: redactedString() })` | `@better-effect/config`, see Configuration page |
| `ProviderName service (introspect provider)` | not-needed | read the `model.provider` string property of the AI SDK model |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Use these instead



- [`ai`](https://www.npmjs.com/package/ai) (7.0.184): provider-neutral LLM SDK (generateText, streamText, tools). plain async with `abortSignal`; model is a value in `deps`; Apache-2.0
- [`@ai-sdk/openai`](https://www.npmjs.com/package/@ai-sdk/openai) (4.0.125): OpenAI provider for the AI SDK. swap providers by changing one wiring line; Apache-2.0
- [`@ai-sdk/anthropic`](https://www.npmjs.com/package/@ai-sdk/anthropic) (4.0.111): Anthropic provider for the AI SDK. same model interface, no Effect service layer; Apache-2.0

## Notes and gaps

- Mixing providers is the page`s selling point upstream; here it is two properties in a deps object.

---
<!-- file: web/content/docs/v3/ai/introduction.mdx.md -->

# AI Introduction → better-effect

Upstream page: content/docs/v3/ai/introduction.mdx

v4 equivalent: none (v4 ai pages were mapped by API batches C01-C07, not by a docs page)

What it teaches:
- Experimental provider-agnostic AI packages: a base package plus provider integrations
- Core services: text generation, embeddings, tool calling, streaming
- Pitch: provider-agnostic, testable, structured concurrency, built-in observability

Page disposition: merge into "AI: models, tools and structured output" (page proposed by C07, N-C07-01), section "Introduction (upstream: Effect AI introduction)"

Target: new better-effect page "AI: models, tools and structured output" (recipes over the AI SDK, proposed the AI recipe (`airlocks/ai.ts`), N-C07-01). Reason: DL-05 makes AI a recipe area. C07 decided: the model is `deps: { model: LanguageModel }` (type from `ai`, N-C07-02), providers come from `@ai-sdk/*` through a proposed the AI recipe (`airlocks/ai.ts`) (N-C07-01), failures via `toAiFailure` (N-C07-03). The v3 introduction becomes the landing section of that recipe page

## better-effect page outline

- What the area is: model calls need typed failures, abort, retries, streaming
- Port in deps: `deps: { model: LanguageModel }`, `deps: { embedder: EmbeddingModel }`
- Provider swap and test fakes (a fake model object in `fakeDeps`)
- Concurrency: `all`, `race`, `scope` with linked abort for stale requests
- Observability: `traced("llm.generate", op)` with GenAI semantic attributes via OTel
- Experimental in upstream; ours inherits the `ai` package stability (R2 F-08 note)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `@effect/ai (LanguageModel, EmbeddingModel services)` | out-of-scope | `deps: { model: LanguageModel }` with `import type { LanguageModel } from "ai"` | N-C07-02; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `@effect/ai-openai, @effect/ai-anthropic (provider integrations)` | out-of-scope | `@ai-sdk/openai`, `@ai-sdk/anthropic` wired once: `wire({ model: () => openai("gpt-4o") })` | N-C07-01 recipe vs recipe is Q-C07-01; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Generating text` | new-in-be | `await use(generate({ prompt }))` | N-C07-02 helper over `generateText` |
| `Generating embeddings` | new-in-be | `await use(embed(values))` | N-C07-02 |
| `Streaming` | new-in-be | `for await (const part of await use(stream({ prompt }))) …` | N-C07-05; failure typing needs Q-C08-10 |
| `Tool calling` | new-in-be | `toTool({ description, inputSchema, op }, { deps, failures })` | N-C07-04 |

## Use these instead

Upstream sells provider-agnosticism as a feature; the AI SDK already is the neutral layer, so we call it directly. Sarcasm quota: a service interface to hide a function that takes a string.

- [`ai`](https://www.npmjs.com/package/ai) (7.0.184): provider-neutral LLM SDK (generateText, streamText, tools). plain async with `abortSignal`; model is a value in `deps`; Apache-2.0
- [`@ai-sdk/openai`](https://www.npmjs.com/package/@ai-sdk/openai) (4.0.125): OpenAI provider for the AI SDK. swap providers by changing one wiring line; Apache-2.0
- [`@ai-sdk/anthropic`](https://www.npmjs.com/package/@ai-sdk/anthropic) (4.0.111): Anthropic provider for the AI SDK. same model interface, no Effect service layer; Apache-2.0

## Open questions

- Q-C07-01 (reused): is the AI recipe (`airlocks/ai.ts`) a package or only this recipe page? Needs the user decision with the other package-or-recipe questions (H1 section 6).

## Notes and gaps

- Alpha upstream; the page keeps the framing but states plainly that AI SDK versions move quickly, so snippets are pinned to the verified versions in the picks list.

---
<!-- file: web/content/docs/v3/ai/planning-llm-interactions.mdx.md -->

# AI Planning LLM Interactions → better-effect

Upstream page: content/docs/v3/ai/planning-llm-interactions.mdx

v4 equivalent: none (ExecutionPlan API mapped in API batch: ExecutionPlan.make -> `@better-effect/schedule` fallback, N-C09-01)

What it teaches:
- ExecutionPlan describes retries, backoff, and fallbacks as steps instead of one hopeful call
- A step provides a model, a number of attempts, a schedule, and a predicate on error
- Several steps give provider fallback (OpenAI then Anthropic) and the plan is applied with a single call on the program

Page disposition: merge: section "Retries and fallback models (upstream: ExecutionPlan, Effect.withExecutionPlan)" in better-effect page "AI: models, tools and structured output" (recipes over the AI SDK, proposed the AI recipe (`airlocks/ai.ts`), N-C07-01), backed by `@better-effect/schedule` `fallback` (N-C09-01)

Target: section "Retries and fallback models (upstream: ExecutionPlan, Effect.withExecutionPlan)" in better-effect page "AI: models, tools and structured output" (recipes over the AI SDK, proposed the AI recipe (`airlocks/ai.ts`), N-C07-01), backed by `@better-effect/schedule` `fallback` (N-C09-01). Reason: The behaviour is exactly the accepted `fallback` proposal plus `retry`: ordered steps, each with its own attempts and retry predicate

## better-effect page outline

- Domain failures `NetworkError`, `ProviderOutage` as flat NamedError (CC-01)
- One step: `retry(op, { times: 3, delay: exponential(100), retryOnError: ["NetworkError"] })`
- Two steps: `fallback(primary, [secondary])` with per-step retry options
- Bounded by default (CC-06); no unbounded retries
- Telemetry: one span per attempt through `traced` (Q-C01-03 knows the next-delay question)

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const primary = retry(withModel(openaiModel, dadJoke), { times: 3, delay: backoff(100), retryOnError: ["NetworkError"] });
const secondary = retry(withModel(anthropicModel, dadJoke), { times: 2, delay: backoff(100), retryOnError: ["ProviderOutage"] });
const resilient = fallback(primary, [secondary]);
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `ExecutionPlan.make` | new-in-be | `fallback(primary, [secondary])` (N-C09-01) | accepted proposal |
| `Effect.withExecutionPlan` | package | `fallback(makeOp, steps)` from `@better-effect/schedule` (sibling proposal N-C09-01); without it: `orElse(retry(provide(sub, a), p), () => retry(provide(sub, b), p))` | no separate application step; aligned to API ledger packages/effect/Effect#withExecutionPlan (R-B) |
| `plan step: provide model` | core | `provide(op, { model })` |  |
| `plan step: attempts` | core | `retry(op, { times })` |  |
| `plan step: schedule (exponential backoff 100ms)` | package | `delay: (info) => 100 * 2 ** (info.attempt - 1)` policy function | policy is a plain function; attempt starts at 1 (to confirm) |
| `plan step: while predicate on error` | core | `retryOnError: ["NetworkError"]` or `retryIf` |  |
| `Data.TaggedError (NetworkError, ProviderOutage)` | core | `class NetworkError extends NamedError("NetworkError")<{ cause: unknown }> {}` |  |
| `Layer.provide / NodeHttpClient.layerUndici` | not-needed | global `fetch`; deps object |  |
| `Config.redacted` | package | `redacted` from `@better-effect/config` |  |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |

## Use these instead



- [`p-retry`](https://www.npmjs.com/package/p-retry) (9.0.0): retry with backoff for any promise-returning function. alternative when only one call needs retry; MIT
- [`cockatiel`](https://www.npmjs.com/package/cockatiel) (4.0.0): retry, timeout, circuit breaker and fallback policies. policy objects around async functions; MIT
- [`ai`](https://www.npmjs.com/package/ai) (7.0.184): provider-neutral LLM SDK (generateText, streamText, tools). plain async with `abortSignal`; model is a value in `deps`; Apache-2.0

## Open questions

- Q-P03-06 (reused): is `retryOnError` over a generic `Policy<E, A>` enough for per-step predicates in a fallback chain, or do steps need their own typed policy?

## Notes and gaps

- The AI SDK has its own `maxRetries`; our recipes set it to 0 (as in C07) so the Op retry policy is the only one in play.

---
<!-- file: web/content/docs/v3/ai/tool-use.mdx.md -->

# AI Tool Use → better-effect

Upstream page: content/docs/v3/ai/tool-use.mdx

v4 equivalent: none (Tool / Toolkit mapped in API batches: Tool.make -> `toTool`, N-C07-04)

What it teaches:
- Tool use lets the model call application functions; the app runs them and returns results
- Define a tool with description, success, failure and parameter schemas, group tools in a Toolkit, implement handlers via a layer, pass the toolkit to the model
- Tool handlers can use app services; swapping the handler layer makes tests simple
- Benefits: schema-described inputs and outputs, Effect-native handlers

Page disposition: merge: section "Tools (upstream: Tool.make, Toolkit.make, toLayer, handlers)" in better-effect page "AI: models, tools and structured output" (recipes over the AI SDK, proposed the AI recipe (`airlocks/ai.ts`), N-C07-01)

Target: section "Tools (upstream: Tool.make, Toolkit.make, toLayer, handlers)" in better-effect page "AI: models, tools and structured output" (recipes over the AI SDK, proposed the AI recipe (`airlocks/ai.ts`), N-C07-01). Reason: Tools are an object of AI SDK tool definitions; `toTool` (N-C07-04) exposes an Op as a tool, with typed failures rendered by an exhaustive record. A toolkit is an object literal and a handler layer is the deps already in the op

## better-effect page outline

- Define: `toTool({ description, inputSchema: z.object({ searchTerm: z.string() }), op: searchJokes }, { deps, failures })`
- Toolkit: an object `{ getDadJoke }`
- Handlers read deps like any op; tests pass fake deps
- Give tools to the model: `generate({ prompt, tools })`
- Failure rendering: Q-C07-04

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const getDadJoke = toTool({
  description: "Search for a dad joke",
  inputSchema: z.object({ searchTerm: z.string() }),
  op: ({ searchTerm }) => searchJokes(searchTerm),
}, { deps, failures: {} });
const tools = { getDadJoke };
const r = await use(generate({ prompt: "Tell me a joke about cats", tools }));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Tool.make` | new-in-be | `toTool({ description, inputSchema, op }, { deps, failures })` | N-C07-04 |
| `Toolkit.make` | platform | `{ getDadJoke, other }` object literal; the key is the tool name |  |
| `Toolkit.toLayer / .handle("GetDadJoke", ...)` | not-needed | the `op` passed to `toTool`; deps captured by the `deps` argument |  |
| `tool parameters / success / failure schemas` | standard | Standard Schema validator with JSON Schema (valibot `z.object`, zod) | Q-C11-08 jsonSchema() |
| `Tool failure mode (return vs error)` | open | `failures` record by `name`; defect handling is Q-C07-04 |  |
| `Layer for handlers in tests` | platform | `fakeDeps({ jokes: stubJokes })` from `@better-effect/test` |  |
| `Service ICanHazDadJoke (HTTP client service)` | platform | port in deps `jokes: { search(term, signal): Promise<Joke[]> }` over `fetch` |  |

## Use these instead



- [`ai`](https://www.npmjs.com/package/ai) (7.0.184): tool() helper and tool loop. the tool format `toTool` produces; Apache-2.0
- [`@modelcontextprotocol/sdk`](https://www.npmjs.com/package/@modelcontextprotocol/sdk) (1.32.2): expose the same ops as MCP tools. one Op, two protocols; MIT
- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): input schemas that carry JSON Schema via `@valibot/to-json-schema`. Standard Schema, tiny; MIT

## Open questions

- Q-C07-04 (reused): when a tool op fails with a defect, does the helper tell the model, abort the run, or leave it to the AI SDK? C07 assumes (b): defect aborts, typed failures are rendered.

## Notes and gaps

- The upstream "Effect native" benefit (handlers can use retries, tracing and services) is simply a property of an Op.

---
<!-- file: web/content/docs/v3/batching.mdx.md -->

# Batching → better-effect

Upstream page: content/docs/v3/batching.mdx

v4 equivalent: content/docs/v4/batching.mdx

What it teaches:
- Naive per-item API calls cause N+1 traffic
- Request and RequestResolver declare batched queries; Effect.request; disabling batching; resolvers with context
- Request caching: final program, custom cache, direct cache application

Page disposition: merge: better-effect page "Batching and caching" (`@better-effect/cache`), batching half (`batch(loader)`)

Target: better-effect page "Batching and caching" (`@better-effect/cache`), batching half (`batch(loader)`). Reason: Same as v4: `batch(loader)` with DataLoader semantics (Q-C11-02 options and loader contract); caching half is `memo`

## better-effect page outline

- Loader: `(keys: readonly K[], { signal }) => Promise<Result<V, E>[]>`, one `Result` per key in key order
- `const getUser = batch(loadUsers)`; calls in one tick coalesce
- Disable: call the loader directly
- Context: close over deps when building the loader
- Cache: per-run vs `memo` (open in v4 notes)

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const users = batch<string, User, NotFound>(async (ids, { signal }) => {
  const rows = await deps.db.users.byIds(ids, { signal });
  const byId = new Map(rows.map((u) => [u.id, u]));
  return ids.map((id) => (byId.has(id) ? ok(byId.get(id)!) : err(new NotFound({ id }))));
});
const [a, b] = await use(all([users("1"), users("2")]));  // one query
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.withRequestBatching` | package | call the loader directly to skip batching |  |
| `Effect.withRequestCache / withRequestCaching / Layer.setRequestCache` | package | `batch(loader)` keeps no cache; wrap it in `memo` to add one | open in v4 notes |
| `Request.makeCache` | package | `memo` options `{ capacity, ttl }` |  |
| `RequestResolver.makeBatched` | package | `batch(loader)` | Q-C11-02 |
| `RequestResolver.contextFromServices` | not-needed | close over `deps` |  |
| `Context.Tag` | not-needed | property name in the deps object (ST-09 by name only) |  |
| `Effect.catchAll` | core | `recover(op, (e) => …)`; both outcomes at once: `settle(op)` | v4 name: catch; see "Errors" |
| `Request.Request` | not-needed | No request object: `getUser(id)` where `const getUser = batch(loadUsers)` | The key is the request |
| `Request.tagged` | not-needed | `get({ kind: "user", id })` with `type Key = { kind: "user"; id: string } \| { kind: "team"; id: string }` | A discriminated union replaces tagged requests |
| `Request.completeEffect` | package | Inside the loader: `return run(allSettled(ids.map(loadOne), { concurrency: 8 }), deps, { signal })` | `allSettled` is the existing `@better-effect/core` proposal: one `Result` per input |
| `RequestResolver.fromEffect` | package | `batch((ids: readonly string[], { signal }) => run(allSettled(ids.map(loadOne), { concurrency: 8 }), deps, { signal }))` | One op per key; `allSettled` is the existing proposal |
| `Effect.request` | package | `const loadUser = batch(async (ids: readonly string[]) => (await fetchUsers(ids)).map(ok)); await use(loadUser(id))` from `@better-effect/cache` | DataLoader semantics (G1 parity table) |
| `Effect.forEach` | core | `await use(all(xs.map(f), { concurrency: 1 }))` (migration writes `concurrency: 1` where Effect had no option, DL-59); parallel: `await use(all(xs.map(f)))`; same as `for (const x of xs) await use(f(x))` when sequential | R3 mapping |
| `Layer.effect` | package | `wire({ name: async (deps) => … })`; return a disposable for cleanup | Typed failure depends on Q-C09-04 |
| `Data.TaggedError` | core | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |
| `Effect.tryPromise` | core | `airlock({ classify: (cause) => new AwsCallFailed({ cause }), retry: false })((signal) => client.send(cmd, { abortSignal: signal }))` (`retry: false` keeps Effect's no-retry behaviour; new code gets the airlock default retry only for errors flagged `transient`, DL-54) | R3 mapping |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.repeat` | package | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `Schedule.fixed` | platform | `policy: (i) => interval - (i.elapsed % interval)` | Fixed-rate ticks aligned to the start; an `every: ms` option is Q-U-P02-40 |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.void` | platform | `return` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |

## Use these instead

`batch` is the wrapper; `dataloader` is the ground truth.

- [`dataloader`](https://www.npmjs.com/package/dataloader) (2.2.3): batching and per-request cache. the reference batching library; MIT

## Open questions

- Q-C11-02 (reused): batch options and loader contract.

## Notes and gaps



---
<!-- file: web/content/docs/v3/behaviour/equivalence.mdx.md -->

# Equivalence → better-effect

Upstream page: content/docs/v3/behaviour/equivalence.mdx

v4 equivalent: content/docs/v4/behaviour/equivalence.mdx

What it teaches:
- Equivalence<A> is a function deciding whether two values are equivalent
- Built-ins and deriving with mapInput

Page disposition: platform-note: short section in better-effect page "Plain data: use the platform"

Target: short section in better-effect page "Plain data: use the platform". Reason: Same as v4: a comparison is a plain function `(a, b) => boolean`

## better-effect page outline

- `const byId = (a: User, b: User) => a.id === b.id`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Equivalence.number / string` | platform | `(a, b) => a === b` |  |
| `Equivalence.Date` | platform | `a.getTime() === b.getTime()`; Temporal: `Temporal.Instant.compare(a, b) === 0` | Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `Equivalence.mapInput` | platform | `(a, b) => eq(f(a), f(b))`, e.g. `(a, b) => a.id === b.id` |  |

## Notes and gaps



---
<!-- file: web/content/docs/v3/behaviour/order.mdx.md -->

# Order → better-effect

Upstream page: content/docs/v3/behaviour/order.mdx

v4 equivalent: content/docs/v4/behaviour/order.mdx

What it teaches:
- Order<A> compares two values returning -1, 0, 1
- Built-in orders, sorting, deriving, combining, reverse, min/max, clamp, between

Page disposition: platform-note: short section in better-effect page "Plain data: use the platform"

Target: short section in better-effect page "Plain data: use the platform". Reason: Same as v4: comparators and `toSorted`

## better-effect page outline

- `xs.toSorted((a, b) => a.age - b.age || a.name.localeCompare(b.name))`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Order.number / string / bigint` | platform | `(a, b) => a - b`; `a.localeCompare(b)`; `a < b ? -1 : a > b ? 1 : 0` |  |
| `Order.reverse` | platform | swap arguments |  |
| `Order.lessThan / greaterThan / …/ between` | platform | `<`, `>`, `<=`, `>=`, `a >= lo && a <= hi` |  |
| `Array.prototype.toSorted` | platform | `xs.toSorted(cmp)` |  |
| `Array.sort` | platform | `a.toSorted(compare)` |  |
| `Order.clamp` | platform | `cmp(x, lo) < 0 ? lo : cmp(x, hi) > 0 ? hi : x` | Conditional |
| `Order.combine` | platform | `(a, b) => byLast(a, b) \|\| byFirst(a, b)` | First non-zero wins |
| `Order.mapInput` | platform | `(a: User, b: User) => a.age - b.age` | Compare by a key: read the key inside the comparator |
| `Order.max` | platform | `cmp(a, b) >= 0 ? a : b` | Conditional |
| `Order.min` | platform | `cmp(a, b) <= 0 ? a : b` | Conditional |

## Notes and gaps



---
<!-- file: web/content/docs/v3/caching/cache.mdx.md -->

# Cache → better-effect

Upstream page: content/docs/v3/caching/cache.mdx

v4 equivalent: content/docs/v4/caching/cache.mdx

What it teaches:
- Cache avoids redundant concurrent work with a lookup function
- Concurrent access (single flight), capacity, TTL, methods

Page disposition: merge: better-effect page "Batching and caching" (`@better-effect/cache`), section `memo`

Target: better-effect page "Batching and caching" (`@better-effect/cache`), section `memo`. Reason: Same as v4: `memo(op, { key, ttl, capacity })`; single flight is the default behaviour

## better-effect page outline

- `const getUser = memo(loadUser, { key: (id) => id, ttl: () => 60_000, capacity: 1000 })`
- Concurrent callers share one in-flight call
- Methods: `invalidate`, `invalidateAll`, `refresh`, `peek`, `set` (N-C08-01)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Duration.DurationInput (ttl)` | platform | milliseconds |  |
| `Cache.get / refresh / invalidate / contains / size` | package | handle methods from N-C08-01 (`peek`, `refresh`, `invalidate`, `invalidateAll`) |  |
| `Cache.make` | package | `memo(op, { key, ttl: () => ms, capacity })` | Fixed TTL is the constant-function case |
| `Duration.infinity` | platform | `Infinity` |  |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.map` | core | `map(sub, f)`; in a body: `f(await use(sub))` | G2 5.2 combinators |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |

## Use these instead



- [`quick-lru`](https://www.npmjs.com/package/quick-lru) (8.0.0): tiny LRU cache. if you want an in-process LRU only; MIT

## Notes and gaps

- `lru-cache` is BlueOak-1.0.0, excluded by the licence rule.

---
<!-- file: web/content/docs/v3/caching/caching-effects.mdx.md -->

# Caching Effects → better-effect

Upstream page: content/docs/v3/caching/caching-effects.mdx

v4 equivalent: content/docs/v4/caching/caching-effects.mdx

What it teaches:
- cachedFunction memoizes by input; once runs an effect one time
- cached, cachedWithTTL, cachedInvalidateWithTTL return a cached effect (and an invalidator)

Page disposition: merge: better-effect page "Batching and caching" (`@better-effect/cache`), section `memo`

Target: better-effect page "Batching and caching" (`@better-effect/cache`), section `memo`. Reason: Same as v4: one primitive, `memo`

## better-effect page outline

- `once`: `memo(op, { key: () => "x" })`
- TTL: `ttl: () => ms`
- Invalidate: `handle.invalidate()`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.cachedFunction` | package | `memo(fn, { key: (arg) => String(arg) })` |  |
| `Effect.once` | package | `lazy(() => build())` or `memo` with constant key |  |
| `Effect.repeatN` | package | `repeat(op, { times: n })` (Q-P03-07) |  |
| `Effect.cached` | package | `memo(sub, { key: () => 'only' })` from `@better-effect/cache`; for deps built once per container: `lazy()` from `@better-effect/wire` |  |
| `Effect.cachedWithTTL` | package | `memo(sub, { key: () => 'only', ttl: () => 60_000, inFlight: 'share' })` | B-02 |
| `Effect.cachedInvalidateWithTTL` | package | `const cached = memo(sub, { key: () => 'only', ttl: () => 60_000 }); cached.invalidate('only')` | `invalidate` is proposal N-C08-01 (Cache module) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Random.nextIntBetween` | platform | `Math.floor(Math.random() * (max - min + 1)) + min` (inclusive), or `crypto.randomInt(min, max + 1)` on Node | State whether `max` is inclusive at the call site |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/code-style/branded-types.mdx.md -->

# Branded Types → better-effect

Upstream page: content/docs/v3/code-style/branded-types.mdx

v4 equivalent: content/docs/v4/code-style/branded-types.mdx

What it teaches:
- Structural typing lets a UserId and a ProductId mix; a brand tag makes them distinct
- Brand.Brand, nominal (no runtime check), refined (with a check and error), and combining brands

Page disposition: merge: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Branded values"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Branded values". Reason: Same section as v4: a brand is a type-level tag; refinement is a validator check (`z.uuid().brand<"UserId">()`)

## better-effect page outline

- The problem: structural typing
- Nominal brand: `type UserId = string & { readonly __brand: "UserId" }` plus a cast function
- Refined brand: validator `brand` (valibot) or `.brand()` (zod 4); failure becomes a `ParseError` through `decode`
- Combining: intersection of brand types

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const UserId = z.uuid().brand<"UserId">();
type UserId = z.output<typeof UserId>;
const id = await use(decode(UserId)(input));   // Op<UserId, ParseError>
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Brand.Brand<K>` | standard | `string & z.$brand<"UserId">` (valibot) / `string & z.$brand<"UserId">` |  |
| `Brand.nominal` | platform | `const asUserId = (s: string) => s as UserId` | no runtime check, by design |
| `Brand.refined` | standard | `z.int().brand<"Int">()` | failure is a `ParseError` via `decode` |
| `Brand.all (combine brands)` | platform | intersection type `Int & Positive`; or chain two `.brand<…>()` calls |  |
| `Brand.error` | standard | validator issue message |  |
| `Number.isInteger` | platform | `Number.isInteger(n)` |  |

## Use these instead

A brand is a phantom intersection; `Brand.Brand<"X">` was a name for `& { __brand }`.

- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): tiny validator with `brand`. Standard Schema; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): validator with `.brand()`. Standard Schema; MIT
- [`ts-brand`](https://www.npmjs.com/package/ts-brand) (0.2.0): minimal brand type helper. types only; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/code-style/control-flow.mdx.md -->

# Control Flow Operators → better-effect

Upstream page: content/docs/v3/code-style/control-flow.mdx

v4 equivalent: content/docs/v4/code-style/control-flow.mdx

What it teaches:
- if expressions and conditional operators (if, when, whenEffect, unless)
- zip and zipWith; loops (loop, iterate); forEach with discard; all with tuples, records and the mode option

Page disposition: merge: better-effect page "Writing ops" (`@better-effect/core`), section "Control flow is JavaScript"

Target: better-effect page "Writing ops" (`@better-effect/core`), section "Control flow is JavaScript". Reason: Same section as v4; v3 adds `Effect.if`, `loop`, `iterate`, `unless`, `whenEffect`, all of which are native statements

## better-effect page outline

- `if`/`else`, early `return fail`
- `for…of`, `while`
- `all`, `allSettled` for the `mode` option
- Randomness: Q-C10-05

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.if` | platform | `cond ? await use(a) : await use(b)` |  |
| `Effect.unless / unlessEffect` | platform | `if (!cond) await use(op)` |  |
| `Effect.whenEffect` | platform | `if (await use(check)) await use(op)` |  |
| `Effect.loop` | platform | `for (let s = init; cont(s); s = step(s)) out.push(await use(body(s)))` |  |
| `Effect.iterate` | platform | `while (cont(s)) s = await use(body(s))` | check `signal.aborted` in long loops |
| `Effect.all (mode)` | new-in-be | `allSettled(ops)` for result mode | accepted proposal |
| `Effect.when` | platform | `if (cond) await use(sub)` |  |
| `Effect.zip` | core | `const [a, b] = await use(all([x, y], { concurrency: 1 }))` (migration writes `concurrency: 1`, DL-59; drop it to run both at once) |  |
| `Effect.zipWith` | core | `const [a, b] = await use(all([x, y], { concurrency: 1 })); return f(a, b)` (migration writes `concurrency: 1`, DL-59) |  |
| `Effect.forEach` | core | `await use(all(xs.map(f), { concurrency: 1 }))` (migration writes `concurrency: 1` where Effect had no option, DL-59); parallel: `await use(all(xs.map(f)))`; same as `for (const x of xs) await use(f(x))` when sequential | R3 mapping |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.tap` | core | `tap(sub, (a) => audit(a))`; in a body: `const a = await use(sub); await use(audit(a))` | G2 5.2 combinators |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Option.some` | platform | `value` | The value is the "some" |
| `Option.none` | platform | `undefined` | Literal |
| `Option.Option` | platform | `T \| undefined` | Union with `undefined` |
| `Random.nextBoolean` | platform | `Math.random() < 0.5` | Q-C10-05 only concerns ambient/seeded random |
| `Random.nextInt` | platform | `crypto.getRandomValues(new Uint32Array(1))[0]` | Q-C10-05 only concerns ambient/seeded random |

## Notes and gaps



---
<!-- file: web/content/docs/v3/code-style/do.mdx.md -->

# Do Notation → better-effect

Upstream page: content/docs/v3/code-style/do.mdx

v4 equivalent: content/docs/v4/code-style/do.mdx

What it teaches:
- Nested pipe gets unreadable when later steps need earlier values
- The "do simulation" with Do, bind, let accumulates named values; Effect.gen is the simpler alternative

Page disposition: platform-note: one paragraph in the better-effect page "Migrating from Effect", section "Migration table" (row "Do / bind / let")

Target: one paragraph in the better-effect page "Migrating from Effect", section "Migration table" (row "Do / bind / let"). Reason: Same as v4. Named intermediate values are `const` declarations

## better-effect page outline

- Side by side: `Effect.Do.pipe(bind("a", …), bind("b", …))` vs `const a = …; const b = …`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.Do` | not-needed | `const a = await use(x); const b = f(a);` | Do-notation is what `const` already does |
| `Effect.bind` | not-needed | `const a = await use(x); const b = f(a);` | Do-notation is what `const` already does |
| `Effect.let` | not-needed | `const a = await use(x); const b = f(a);` | Do-notation is what `const` already does |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.map` | core | `map(sub, f)`; in a body: `f(await use(sub))` | G2 5.2 combinators |
| `Effect.flatMap` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.tap` | core | `tap(sub, (a) => audit(a))`; in a body: `const a = await use(sub); await use(audit(a))` | G2 5.2 combinators |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.sync` | platform | the statement itself, inside the body |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps

- Jab: do-notation is what you write when `const` feels too direct.

---
<!-- file: web/content/docs/v3/code-style/dual.mdx.md -->

# Dual APIs → better-effect

Upstream page: content/docs/v3/code-style/dual.mdx

v4 equivalent: content/docs/v4/code-style/dual.mdx

What it teaches:
- Many APIs have data-last (pipe) and data-first overloads, called dual
- Effect.map shown both ways

Page disposition: platform-note: one line in the better-effect page "Migrating from Effect", section "Migration table" (row "dual APIs: data-first / data-last")

Target: one line in the better-effect page "Migrating from Effect", section "Migration table" (row "dual APIs: data-first / data-last"). Reason: Same as v4. CC-08 bans data-first/data-last pairs; one calling convention

## better-effect page outline

- `Effect.map(self, f)` and `pipe(self, Effect.map(f))` both become `f(await use(self))`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `data-first / data-last overloads` | not-needed | one signature, data first: `retry(op, options)` | CC-08 |
| `Effect.map` | core | `map(sub, f)`; in a body: `f(await use(sub))` | G2 5.2 combinators |

## Notes and gaps

- R2 F-03.

---
<!-- file: web/content/docs/v3/code-style/guidelines.mdx.md -->

# Guidelines → better-effect

Upstream page: content/docs/v3/code-style/guidelines.mdx

v4 equivalent: content/docs/v4/code-style/guidelines.mdx

What it teaches:
- Use runMain as the Node entry point: handles SIGINT, interrupts fibers, releases resources; variants for other platforms
- Avoid tacit usage (passing a function point-free), which loses type information and stack clarity

Page disposition: keep: better-effect page "Guidelines"

Target: better-effect page "Guidelines". Reason: Same page as v4. `runMain` is the process-main recipe (`airlocks/main.ts`); the tacit-use rule carries over as a lint-friendly guideline

## better-effect page outline

- `runMain(op, deps)` from the process-main recipe (`airlocks/main.ts`): SIGINT/SIGTERM abort the signal, scope disposes
- Browser and Bun: Q-C10 runMain is Node-only vs neutral (open in v4 notes)
- Avoid tacit calls: `xs.map((x) => f(x))` not `xs.map(f)` when `f` has optional params

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `BrowserRuntime.runMain / BunRuntime.runMain` | new-in-be | `runMain(op, deps)`; Bun and Deno expose the same `process` signals | open question reused from v4 |
| `Effect.addFinalizer` | platform | `await using` / `defer` |  |
| `Effect.scoped` | core | `scope(async s => …, { onExit: 'abort' })` |  |
| `NodeRuntime.runMain` | new-in-be | `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. `disableErrorReporting` → the `report` option; `teardown` → `exitCode` / `onShutdown` (names are the open item recorded in P02 `platform/runtime.mdx`). Setting `process.exitCode` instead of calling `process.exit()` lets pending output flush, which is the behaviour upstream approximates by exiting only when it must. Whether this one function is the tested entry point for Bun and Deno too is Q-C33-01; what failure metadata reaches it is Q-C11-04; who flushes telemetry is Q-C24-01 |
| `Effect.map` | core | `map(sub, f)`; in a body: `f(await use(sub))` | G2 5.2 combinators |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.repeat` | package | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `Schedule.spaced` | package | `retry(op, { times: 3, delay: 250 })` / `repeat(op, { delay: 5_000 })` | Fixed delay is opt-in (R3) |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/code-style/pattern-matching.mdx.md -->

# Pattern Matching → better-effect

Upstream page: content/docs/v3/code-style/pattern-matching.mdx

v4 equivalent: content/docs/v4/code-style/pattern-matching.mdx

What it teaches:
- Match builds typed matchers: by type, by value, with when, not, tag, predicates
- Complete with exhaustive, orElse, option, either; enforce a return type

Page disposition: merge: better-effect page "Errors" (`recover`) plus better-effect page "Plain data: use the platform" (`switch` on `kind` / `name`)

Target: better-effect page "Errors" (`recover`) plus better-effect page "Plain data: use the platform" (`switch` on `kind` / `name`). Reason: Same as v4: `switch` with `satisfies never` gives exhaustiveness; ts-pattern if you want the fluent form

## better-effect page outline

- NamedError unions: `switch (x.kind)` / `switch (e.name)`
- Exhaustiveness: `default: x satisfies never`
- Predicates: `typeof`, `Array.isArray`, `instanceof`
- Fluent alternative: ts-pattern

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
switch (shape.kind) {
  case "circle": return Math.PI * shape.radius ** 2;
  case "square": return shape.side ** 2;
  default: shape satisfies never;
}
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Match.either` | platform | `r.kind === 'ok' ? … : …` |  |
| `Match.type / value / when / not / tag / is` | platform | `switch`, `if`, or ts-pattern `match(x).with(...)` |  |
| `Match.string` | platform | `typeof x === 'string'` | `typeof` |
| `Match.number` | platform | `typeof x === 'number'` | `typeof` |
| `Match.boolean` | platform | `typeof x === 'boolean'` | `typeof` |
| `Match.bigint` | platform | `typeof x === 'bigint'` | `typeof` |
| `Match.symbol` | platform | `typeof x === 'symbol'` | `typeof` |
| `Match.date` | platform | `x instanceof Date` | `instanceof` |
| `Match.record` | platform | `typeof x === 'object' && x !== null && !Array.isArray(x)` | Expression |
| `Match.null` | platform | `x === null` | Operator |
| `Match.undefined` | platform | `x === undefined` | Operator |
| `Match.defined` | platform | `x != null` | Loose inequality covers `null` and `undefined` |
| `Match.nonEmptyString` | platform | `typeof x === 'string' && x.length > 0` | Expression |
| `Match.instanceOf` | platform | `x instanceof HttpError` | `instanceof` narrows |
| `Match.any` | platform | `default:` or `true` | Catch-all branch |
| `Match.option` | platform | `default: return undefined` | No Option type |
| `Match.exhaustive` | platform | `default: return x satisfies never` | The compile error points at this line when a case is missing |
| `Match.orElse` | platform | `default: return fallback(x)` | Default branch |
| `Match.withReturnType` | platform | Annotate the function: `(s: Shape): number => …` | Return type annotation |
| `Match.tag` | platform | `switch (x.kind) { case 'Circle': … }` | Same with the `kind` field |

## Use these instead

`Match.type<A>().pipe(Match.when(...), Match.exhaustive)` is a `switch` that read a book.

- [`ts-pattern`](https://www.npmjs.com/package/ts-pattern) (5.9.2): exhaustive pattern matching. types narrow like `Match`; MIT
- [`@sindresorhus/is`](https://www.npmjs.com/package/@sindresorhus/is) (8.1.0): runtime type guards. small predicates; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/concurrency/basic-concurrency.mdx.md -->

# Basic Concurrency → better-effect

Upstream page: content/docs/v3/concurrency/basic-concurrency.mdx

v4 equivalent: content/docs/v4/concurrency/basic-concurrency.mdx

What it teaches:
- The concurrency option: sequential default, numbered, unbounded, inherit
- Interruption (interrupt, onInterrupt) and interruption of concurrent effects
- Racing: race, raceAll, raceFirst, disconnecting, raceWith

Page disposition: keep: better-effect page "Concurrency and cancellation" (`@better-effect/core`)

Target: better-effect page "Concurrency and cancellation" (`@better-effect/core`). Reason: Same page as v4. v3 adds `withConcurrency` (inherit), `raceWith`, and `disconnect`; all are covered by `all` options, `race` (Q-C08-03) and `shield`

## better-effect page outline

- `all(ops, { concurrency: 1 | n | Infinity })`
- Abort: one `AbortSignal` per op; losers of a race are aborted
- `race` / first success / first settled (Q-C08-03)
- `shield(op)` replaces disconnect

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.withConcurrency (inherit)` | not-needed | pass `concurrency` explicitly to each `all` | no ambient concurrency setting |
| `Effect.raceWith` | core | `race([a, b])` then inspect the winner; loser result is not exposed | Q-C08-03 |
| `Effect.disconnect` | not-needed | `shield(op)` (N-C08-02) |  |
| `Effect.either` | core | `const r = await run(op, deps, { signal })` gives `Result<A, E>`; `settle(op)` when defects matter | v3 Either is Result |
| `Duration.DurationInput` | platform | `number` milliseconds |  |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.forEach` | core | `await use(all(xs.map(f), { concurrency: 1 }))` (migration writes `concurrency: 1` where Effect had no option, DL-59); parallel: `await use(all(xs.map(f)))`; same as `for (const x of xs) await use(f(x))` when sequential | R3 mapping |
| `Effect.race` | core | `await use(any([a, b, c]))` | Migration maps Effect's race (first success wins) to `any`; `race` is first to settle, like `Promise.race` (DL-59, DV-11). Losers are aborted through their signals |
| `Effect.raceAll` | core | `await use(any([a, b, c]))` | Migration maps Effect's race (first success wins) to `any`; `race` is first to settle, like `Promise.race` (DL-59, DV-11). Losers are aborted through their signals |
| `Effect.raceFirst` | core | `const first = await use(race([a, b, c]))`: first to settle, like `Promise.race` (decided DL-59, closes Q-C08-03); Effect's `race` (first success) is `any` | See notes |
| `Effect.interrupt` | platform | `controller.abort(reason)` from outside; inside a body `signal.throwIfAborted()` | CC-02 |
| `Effect.onInterrupt` | platform | `signal.addEventListener('abort', () => cleanup(signal.reason), { once: true })`; after the fact: `settle` kind `'aborted'` |  |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.tap` | core | `tap(sub, (a) => audit(a))`; in a body: `const a = await use(sub); await use(audit(a))` | G2 5.2 combinators |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Duration.toMillis` | platform | `ms` |  |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Open questions

- Q-C08-03 (reused): race semantics (first success vs first settled).

## Notes and gaps



---
<!-- file: web/content/docs/v3/concurrency/deferred.mdx.md -->

# Deferred → better-effect

Upstream page: content/docs/v3/concurrency/deferred.mdx

v4 equivalent: content/docs/v4/concurrency/deferred.mdx

What it teaches:
- A Deferred is a one-shot variable completed once, awaited by many
- Creating, awaiting, completing, checking status, common uses (handoff, gates)

Page disposition: platform-note: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Promise.withResolvers (platform note)"

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Promise.withResolvers (platform note)". Reason: `deferred` was dropped from `@better-effect/sync` (DL-34, native first); the section shows the old shape beside `Promise.withResolvers()`.

## better-effect page outline

- Old shape beside new: `const d = deferred<string, Failure>()` (dropped, DL-34) → `const d = Promise.withResolvers<Result<string, Failure>>()`
- `await d.promise` / `d.resolve` / `d.reject`
- Status: a local flag (a promise has no status accessor)
- Use cases: handoff between two tasks

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.fork + Fiber.zip` | core | `group.spawn(a)`, `group.spawn(b)`, `await Promise.all([a, b])` | v4 name: forkChild; children abort with the scope |
| `Deferred.make` | platform | `const d = Promise.withResolvers<Result<A, E>>()` |  |
| `Deferred.await` | platform | `const result = await d.promise` | resolves to a `Result<A, E>`; check `result.kind` |
| `Deferred.succeed` | platform | `d.resolve(ok(value))` |  |
| `Deferred.fail` | platform | `d.resolve(err(error))` |  |
| `Deferred.die` | platform | `d.reject(defect)`: waiters get a native rejection | A defect rejects the promise; `run` reports it as `defect` (DL-27) |
| `Deferred.failCause` | platform | `d.reject(defect)`: waiters get a native rejection | no Cause; a defect rejects the promise (DL-27) |
| `Deferred.complete` | platform | `d.resolve(await run(op, deps, { signal }))` | Run the op, hand its `Result` to the handle |
| `Deferred.completeWith` | platform | `d.resolve(result)` with a `Result<A, E>` | `Exit` becomes `Result` |
| `Deferred.done` | platform | `d.resolve(result)` with a `Result<A, E>` |  |
| `Deferred.isDone` | platform | a local flag set next to `d.resolve` | A promise has no status accessor |
| `Deferred.poll` | platform | `done ? result : undefined` with a local flag and the settled `Result` | No Option |
| `Deferred.interrupt` | platform | abort the waiter's own signal: `controller.abort(reason)` | A promise is not cancelled; its waiters are |
| `Fiber.join` | core | `await use(handle)` / `await handle` inside the scope | Failure propagates to the scope |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |

## Notes and gaps



---
<!-- file: web/content/docs/v3/concurrency/fibers.mdx.md -->

# Fibers → better-effect

Upstream page: content/docs/v3/concurrency/fibers.mdx

v4 equivalent: content/docs/v4/concurrency/fibers.mdx

What it teaches:
- Fibers as virtual threads with resource-safe cancellation, how they work and run
- Fork, join, await, interruption model (polling vs async), composing fibers
- Child lifetime: automatic supervision, daemon (global scope), local scope, specific scope

Page disposition: merge: better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "scope and spawn"

Target: better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "scope and spawn". Reason: Same section as v4; no fibers (DL-01). Forking is `group.spawn`, joining is `await`, daemon is Q-C08-04, scope-specific forks pass the scope handle

## better-effect page outline

- Table: fork, forkDaemon, forkScoped, forkIn mapped to scope methods
- Interruption: cooperative via `signal`; `signal.throwIfAborted()`
- Composition: `Promise.all`, `all`
- When work runs: immediately, on the microtask queue (no scheduler)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.fork` | core | `const child = group.spawn(op)` inside `scope(async s => …, { onExit: 'abort' })` | v4 name: forkChild; children abort with the scope |
| `Effect.forkDaemon` | open | Q-C08-04: sanctioned detached work (application scope?) | Q-C08-04 |
| `Fiber.interruptFork` | core | `controller.abort()` without awaiting the child |  |
| `Fiber.orElse / zip / zipWith` | platform | `Promise.race` / `Promise.all` on handles |  |
| `Effect.forkIn` | core | pass the scope handle: `(s) => group.spawn(sub)` |  |
| `Effect.forkScoped` | core | `scope(async (group) => { const task = group.spawn(sub); … }, { onExit: 'abort' })` | Children are joined or aborted by the scope (RT-02) |
| `Effect.scope` | core | `scope(async (group) => { … }, { onExit: 'abort' })`: `s` is the scope handle | No ambient current scope to fetch |
| `Effect.scoped` | core | `await use(scope(async (group) => { await using conn = await open(); … }, { onExit: 'abort' }))` | LIFO disposal on success, failure and abort (CC-05) |
| `Effect.addFinalizer` | platform | `await using stack = new AsyncDisposableStack(); stack.defer(() => cleanup())` |  |
| `Effect.onInterrupt` | platform | `signal.addEventListener('abort', () => cleanup(signal.reason), { once: true })`; after the fact: `settle` kind `'aborted'` |  |
| `Effect.interrupt` | platform | `controller.abort(reason)` from outside; inside a body `signal.throwIfAborted()` | CC-02 |
| `Effect.yieldNow` | platform | `await scheduler.yield()` where available, else `await new Promise((r) => setTimeout(r, 0))` | No fiber scheduler to yield to; this yields to the event loop |
| `Effect.forever` | platform | `while (!signal.aborted) { await use(sub) }` |  |
| `Effect.repeat` | package | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `Effect.zipWith` | core | `const [a, b] = await use(all([x, y], { concurrency: 1 })); return f(a, b)` (migration writes `concurrency: 1`, DL-59) |  |
| `Fiber.await` | core | `await use(settle(…))` on the spawned child, or `await handle` | Waiting never throws for typed failures |
| `Fiber.join` | core | `await use(handle)` / `await handle` inside the scope | Failure propagates to the scope |
| `Fiber.interrupt` | open | Today: `const c = new AbortController(); group.spawn(provideSignal(op, c.signal)); c.abort(reason)` (pattern not yet in G2). Q-C09-01 | Does a spawn handle have `abort(reason)`, or is a caller-owned `AbortController` passed to `spawn` the pattern?; Q-C09-01 (abort handle on spawn) |
| `Stream.runDrain` | package | `await use(drain(src))` | `@better-effect/stream` terminal (N-C08-05) |
| `Stream.tap` | package | `tap(src, (x) => metrics.seen(x))` | `@better-effect/stream` (N-C08-05) |
| `SubscriptionRef.make` | open | Today: `const state = { current: initial }; const changes = topic<T>({ capacity: Infinity, replay: 1 }); changes.tryPublish(initial)`. Q-C12-01 | Would be `observable(initial)` |
| `SubscriptionRef.set` | new-in-be | `state.current = next; changes.tryPublish(next)` | N-C10-02; two statements, or one `set` helper you write once; Q-C12-01 |
| `Schedule.fixed` | platform | `policy: (i) => interval - (i.elapsed % interval)` | Fixed-rate ticks aligned to the start; an `every: ms` option is Q-U-P02-40 |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | G1 parity table, row 1 |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |

## Open questions

- Q-C08-04 (reused): detached work.

## Notes and gaps



---
<!-- file: web/content/docs/v3/concurrency/latch.mdx.md -->

# Latch → better-effect

Upstream page: content/docs/v3/concurrency/latch.mdx

v4 equivalent: content/docs/v4/concurrency/latch.mdx

What it teaches:
- A Latch is a gate fibers wait on until opened; open/close/release/await
- Latch versus Semaphore

Page disposition: merge: better-effect page "Coordination primitives" (`@better-effect/sync`), section `gate` (N-C09-03)

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section `gate` (N-C09-03). Reason: Same as v4: `gate()` accepted proposal

## better-effect page outline

- `const g = gate()`; `await g.wait()`; `g.open()`; `g.close()`
- Gate vs semaphore: many waiters released together vs counted permits

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.makeLatch` | new-in-be | `gate()` from `@better-effect/sync` (N-C09-03) |  |
| `Effect.fork` | core | `const child = group.spawn(op)` inside `scope(async s => …, { onExit: 'abort' })` | v4 name: forkChild; children abort with the scope |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/concurrency/pubsub.mdx.md -->

# PubSub → better-effect

Upstream page: content/docs/v3/concurrency/pubsub.mdx

v4 equivalent: content/docs/v4/concurrency/pubsub.mdx

What it teaches:
- PubSub broadcasts to all subscribers (queue delivers to one)
- Bounded, dropping, sliding, unbounded; publish, publishAll, capacity/size, shutdown

Page disposition: merge: better-effect page "Coordination primitives" (`@better-effect/sync`), section `topic` (N-C10-02)

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section `topic` (N-C10-02). Reason: Same as v4 (v4 mapped to `channel`; C10 later accepted `topic` for broadcast)

## better-effect page outline

- `topic<Event>({ capacity, overflow })`
- `using sub = topic.subscribe()`; `for await (const e of sub)`
- Overflow: wait, drop, slide
- Shutdown: `topic.close()`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `PubSub.bounded` | new-in-be | `topic<Event>({ capacity: 256 })` (`overflow: 'wait'` default) | N-C10-02; publisher waits for the slowest subscriber |
| `PubSub.dropping` | new-in-be | `topic<Event>({ capacity: 256, overflow: 'drop' })` | N-C10-02; a full subscriber misses the new message |
| `PubSub.sliding` | new-in-be | `topic<Event>({ capacity: 256, overflow: 'slide' })` | N-C10-02; a full subscriber loses its oldest message |
| `PubSub.unbounded` | open | `topic<Event>({ capacity: Infinity })` | N-C10-02; explicit |
| `PubSub.publish` | new-in-be | `const delivered = await t.publish(event, signal)` | N-C10-02; `false` if closed or dropped for some subscriber |
| `PubSub.publishAll` | new-in-be | `for (const e of events) await t.publish(e, signal)` | N-C10-02; a loop |
| `PubSub.subscribe` | new-in-be | `using sub = t.subscribe()` then `for await (const e of sub) …` | N-C10-02; unsubscribes on disposal |
| `PubSub.capacity` | new-in-be | `t.capacity` | N-C10-02; getter |
| `PubSub.size` | new-in-be | `sub.size` per subscription; `t.subscribers` for the count of subscribers | N-C10-02; there is no single shared buffer to measure |
| `PubSub.shutdown` | new-in-be | `t.close({ discard: true })` | N-C10-02; drops buffered messages and wakes waiters, as for `channel` |
| `PubSub.isShutdown` | new-in-be | `t.closed` | N-C10-02; getter |
| `PubSub.awaitShutdown` | new-in-be | `await t.done` | N-C10-02; promise settled on close |
| `Queue.Enqueue` | package | `Sender<T>`: a `Pick` of `Channel<T>` from `@better-effect/sync` (or exported by it) | Write side |
| `Queue.offer` | package | `const accepted = await ch.send(job, signal)` | Waits when full (`'wait'`); `false` if closed or dropped |
| `Queue.take` | package | `const job = await ch.receive(signal)` | `undefined` once closed and drained |
| `Queue.takeAll` | package | `const first = await ch.receive(signal); const items = first === undefined ? [] : [first, ...ch.drain()]` | Wait for one, then take the rest |
| `Effect.scoped` | core | `await use(scope(async (group) => { await using conn = await open(); … }, { onExit: 'abort' }))` | LIFO disposal on success, failure and abort (CC-05) |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |

## Notes and gaps



---
<!-- file: web/content/docs/v3/concurrency/queue.mdx.md -->

# Queue → better-effect

Upstream page: content/docs/v3/concurrency/queue.mdx

v4 equivalent: content/docs/v4/concurrency/queue.mdx

What it teaches:
- Bounded back-pressured in-memory queue
- Bounded, dropping, sliding, unbounded; offer, offerAll, take, poll, takeUpTo, takeN, takeAll; shutdown; Enqueue/Dequeue views

Page disposition: keep: better-effect page "Coordination primitives" (`@better-effect/sync`), section `channel`

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section `channel`. Reason: Same as v4; `channel` assumed shape in CONVENTIONS

## better-effect page outline

- `channel<Job>({ capacity })`
- `send`, `trySend`, `receive`, `tryReceive`, `drain`
- Overflow modes
- `close()` / `done`
- Read-only views: pass `receive` function only

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Queue.takeUpTo / takeN` | package | `for` loop of `receive()` up to n, or `drain()` then slice | Q-C10-03 typed failure |
| `Queue.awaitShutdown` | package | `await ch.done` |  |
| `Queue.bounded` | package | `channel<Job>({ capacity: 100 })` (`overflow: 'wait'` is the default) | Backpressure |
| `Queue.dropping` | package | `channel<Job>({ capacity: 100, overflow: 'drop' })` | Drops the newest |
| `Queue.sliding` | package | `channel<Job>({ capacity: 100, overflow: 'slide' })` | Drops the oldest |
| `Queue.unbounded` | open | `channel<Job>({ capacity: Infinity })` | Explicit, because unbounded buffers are where memory goes to hide |
| `Queue.offer` | package | `const accepted = await ch.send(job, signal)` | Waits when full (`'wait'`); `false` if closed or dropped |
| `Queue.offerAll` | package | `for (const job of jobs) await ch.send(job, signal)` | A loop; stop on `false` to know what was left |
| `Queue.take` | package | `const job = await ch.receive(signal)` | `undefined` once closed and drained |
| `Queue.takeAll` | package | `const first = await ch.receive(signal); const items = first === undefined ? [] : [first, ...ch.drain()]` | Wait for one, then take the rest |
| `Queue.poll` | package | `const job = ch.tryReceive()` | `undefined` instead of Option |
| `Queue.size` | package | `ch.size` | Getter |
| `Queue.shutdown` | package | `ch.close({ discard: true })` | Drops the buffer and wakes waiting senders and receivers |
| `Queue.Enqueue` | package | `Sender<T>`: a `Pick` of `Channel<T>` from `@better-effect/sync` (or exported by it) | Write side |
| `Queue.Dequeue` | package | `Receiver<T>`: a `Pick` of `Channel<T>`; also `AsyncIterable<T>` | Read side |
| `Array.range` | platform | `Array.from({ length: end - start + 1 }, (_, i) => start + i)` |  |
| `Fiber.join` | core | `await use(handle)` / `await handle` inside the scope | Failure propagates to the scope |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/concurrency/semaphore.mdx.md -->

# Semaphore → better-effect

Upstream page: content/docs/v3/concurrency/semaphore.mdx

v4 equivalent: content/docs/v4/concurrency/semaphore.mdx

What it teaches:
- A semaphore limits concurrent access to a resource; makeSemaphore, withPermits

Page disposition: keep: better-effect page "Coordination primitives" (`@better-effect/sync`), section `semaphore`

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section `semaphore`. Reason: Same as v4

## better-effect page outline

- `const sem = semaphore(3)`
- `await using permit = await sem.acquire()`
- `tryAcquire`, `available`, `capacity`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.makeSemaphore` | package | `semaphore(n)` from `@better-effect/sync` |  |
| `semaphore.withPermits(n)` | package | `await using p = await sem.acquire({ permits: n })` (weighted: assumption) | Q-C11-06 resize |
| `Effect.withLogSpan` | package | `traced('step', sub)` from `@better-effect/opentelemetry` | Durations belong on spans |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |

## Notes and gaps



---
<!-- file: web/content/docs/v3/configuration.mdx.md -->

# Configuration → better-effect

Upstream page: content/docs/v3/configuration.mdx

v4 equivalent: content/docs/v4/configuration.mdx

What it teaches:
- Config front-end with providers; basic types, schema, defaults, secrets
- Combining, operators (map, validate, fallbacks), custom types, nested configs, mocking in tests
- ConfigProvider: env, JSON, namespaces, constant case; Secret deprecated in favour of Redacted

Page disposition: keep: better-effect page "Configuration" (`@better-effect/config`)

Target: better-effect page "Configuration" (`@better-effect/config`). Reason: Same page as v4. `config(schema, sources)` over any Standard Schema; sources `envSource`, `dirSource` (N-C08-04); secrets `redacted`

## better-effect page outline

- One validator for the whole configuration
- Defaults and coercion in the schema
- Secrets: `redacted`
- Nested: nested object schema and `envSource({ prefix, delimiter })`
- Tests: pass a plain object source
- Providers: env, JSON, dir; constant case via `rename`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Config = z.object({
  port: z.prefault(z.pipe(z.string(), z.transform(Number)), "3000"),
  dbUrl: z.string(),
});
const cfg = await use(config(Config, [envSource({ rename: "constant" })]));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Config.string / number / array / hashMap / hashSet` | standard | `z.string()`, `z.number()`, `z.array(...)`, `z.record(...)`, `z.set(...)` |  |
| `Config.redacted / Config.secret` | package | `redactedString()` field → `redacted` | Secret deprecated upstream too |
| `Config.validate` | standard | `z.number().check(z.gte(1))` |  |
| `ConfigProvider.fromMap` | package | plain object passed as source in tests |  |
| `ConfigProvider.fromJson` | package | `jsonSource(object)` or `dirSource` (N-C08-04) |  |
| `Effect.withConfigProvider` | core | pass different sources to `config(...)` or fake deps |  |
| `Schema.Config / Schema.minLength` | standard | validator composition |  |
| `Secret.value` | package | `reveal(secret)` |  |
| `Config.all` | standard | `z.object({ port: …, dbUrl: … })`: one schema for the whole configuration |  |
| `Config.map` | standard | `z.pipe(z.string(), z.transform(f))` in the schema |  |
| `Config.nested` | platform | `z.object({ db: z.object({ … }) })`; prefix handling in the source (see ConfigProvider) |  |
| `Config.withDefault` | standard | `z.prefault(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), 3000)` |  |
| `ConfigProvider.constantCase` | package | env-source option of `@better-effect/config` (`envSource(env, { prefix, separator })`) that maps schema keys to `CONSTANT_CASE` names | See notes |
| `ConfigProvider.fromEnv` | package | `envSource(process.env)` (Workers: the `env` bindings object) |  |
| `ConfigProvider.nested` | package | `prefix` option of the env source; for objects `src[name]` |  |
| `ConfigProvider.orElse` | platform | object spread: `{ ...fallback, ...primary }` |  |
| `Redacted.value` | new-in-be | `reveal(secret)` from `@better-effect/config` | Existing proposal; the one greppable place where a secret leaves its wrapper |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): config schema. Standard Schema; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): config schema. Standard Schema; MIT
- [`env-paths`](https://www.npmjs.com/package/env-paths) (4.0.0): platform config/data directories. paths only; MIT

## Open questions

- How is a field marked secret with an arbitrary Standard Schema (reused from v4 notes)?

## Notes and gaps



---
<!-- file: web/content/docs/v3/data-types/bigdecimal.mdx.md -->

# BigDecimal → better-effect

Upstream page: content/docs/v3/data-types/bigdecimal.mdx

v4 equivalent: content/docs/v4/data-types/bigdecimal.mdx

What it teaches:
- Floating-point rounding errors; BigDecimal stores a bigint value with a scale
- Creating (make, fromBigInt, fromString, unsafe variants), arithmetic, comparison, normalization and equality

Page disposition: platform-note: one line in better-effect page "Plain data: use the platform" (decimals: use a decimal library or integer minor units)

Target: one line in better-effect page "Plain data: use the platform" (decimals: use a decimal library or integer minor units). Reason: Same as v4 (out-of-scope in the API conversion). Money is integer cents in `bigint`; a decimal library when scale matters

## better-effect page outline

- Integer minor units: `1999n`
- Decimal library snippet `new Decimal("0.1").plus("0.2")`
- Comparison and format via the library

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `BigDecimal.greaterThan / greaterThanOrEqualTo / lessThan / lessThanOrEqualTo` | out-of-scope | `a.gt(b)`, `a.gte(b)`, `a.lt(b)`, `a.lte(b)` (decimal.js) |  |
| `BigDecimal.unsafeFromString / unsafeFromNumber` | out-of-scope | `new Decimal(s)` | throws on bad input |
| `BigDecimal.unsafeDivide / unsafeRemainder` | out-of-scope | `a.div(b)`, `a.mod(b)` |  |
| `BigDecimal.make` | out-of-scope | `1999n` (cents) or `new D('19.99')` |  |
| `BigDecimal.fromBigInt` | out-of-scope | the bigint itself, or `new D(n.toString())` |  |
| `BigDecimal.fromString` | out-of-scope | validate at the boundary with the Standard Schema validator, then `new D(text)` |  |
| `BigDecimal.sum` | out-of-scope | `a + b` (bigint) or `a.plus(b)` |  |
| `BigDecimal.subtract` | out-of-scope | `a - b` (bigint) or `a.minus(b)` |  |
| `BigDecimal.multiply` | out-of-scope | `a * b` (bigint) or `a.times(b)` |  |
| `BigDecimal.divide` | out-of-scope | `b === 0n ? undefined : a / b` (bigint, truncating) or `a.div(b)` | Guard replaces the Option result |
| `BigDecimal.negate` | out-of-scope | `-a` |  |
| `BigDecimal.max` | out-of-scope | `a > b ? a : b` |  |
| `BigDecimal.min` | out-of-scope | `a < b ? a : b` |  |
| `BigDecimal.between` | out-of-scope | `min <= a && a <= max` |  |
| `BigDecimal.equals` | out-of-scope | `a === b` (bigint) or `a.eq(b)` | No `Equivalence` type here |
| `BigDecimal.normalize` | out-of-scope | nothing to write with minor units (the scale is fixed by the currency); `d.decimalPlaces()` in a decimal library | Representation detail of the upstream type |
| `BigDecimal.isInteger` | out-of-scope | `cents % 100n === 0n` or `d.isInteger()` |  |
| `BigDecimal.isNegative` | out-of-scope | `a < 0n` |  |
| `BigDecimal.isPositive` | out-of-scope | `a > 0n` |  |
| `BigDecimal.isZero` | out-of-scope | `a === 0n` |  |
| `BigDecimal.format` | out-of-scope | `new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(cents) / 100)` or `d.toString()` | `Intl.NumberFormat.format` also accepts decimal strings without precision loss |
| `BigDecimal.toExponential` | out-of-scope | `d.toExponential()` or `new Intl.NumberFormat(locale, { notation: 'scientific' }).format(text)` |  |

## Use these instead

A wrapper around `bigint` and a scale. Libraries have done this for ten years.

- [`decimal.js`](https://www.npmjs.com/package/decimal.js) (10.6.0): arbitrary precision decimals. plain methods; MIT
- [`big.js`](https://www.npmjs.com/package/big.js) (7.0.1): small decimal arithmetic. lighter alternative; MIT
- [`bignumber.js`](https://www.npmjs.com/package/bignumber.js) (11.1.5): decimal and non-decimal arithmetic. configurable rounding; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/data-types/cause.mdx.md -->

# Cause → better-effect

Upstream page: content/docs/v3/data-types/cause.mdx

v4 equivalent: content/docs/v4/data-types/cause.mdx

What it teaches:
- Cause stores failures, defects, stack and execution traces and interruption reasons
- Variants: Empty, Fail, Die, Interrupt, Sequential, Parallel; retrieving a cause; guards, matching, pretty printing, retrieving failures and defects

Page disposition: merge: better-effect page "Errors" (`@better-effect/core`), section "Failures, defects, aborts"

Target: better-effect page "Errors" (`@better-effect/core`), section "Failures, defects, aborts". Reason: Same as v4: no cause tree (CC-01, DL-27). Typed failure, thrown defect, `AggregateError`, abort reason cover each variant

## better-effect page outline

- Table: Cause variant to JS equivalent
- Reading the cause of an op: `settle`
- Printing: `error.stack`, `Error.cause` chain

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Cause.empty` | not-needed | nothing; no value to carry |  |
| `Cause.sequential / parallel` | platform | `SuppressedError` / `AggregateError` | CC-01 |
| `Cause.isFailType / isDieType / isInterruptType / isEmpty` | core | `o.kind === "failure" \| "defect" \| "aborted"` | on a `settle` outcome |
| `Cause.match / defects / failures` | platform | `switch (o.kind)`; AggregateError `.errors` |  |
| `Effect.cause` | core | `const o = await use(settle(op))`; read `o.error` / `o.defect` | the `Cause` value is replaced by the outcome |
| `Cause.fail` | core | `fail(error)` in a body; `err(error)` for a bare `Result` |  |
| `Cause.die` | platform | `throw new Error(message, { cause })` | Defects stay native throws (DL-27) |
| `Cause.interrupt` | platform | `controller.abort(reason)` | Cancellation is a signal, not a value |
| `Cause.pretty` | platform | native `error.stack` and `Error.cause`; `console.error(error)` / `node:util` `inspect` | Native stacks are a goal (QG-02) |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.die` | platform | `throw new Error('unreachable', { cause })` | Defects are native throws |
| `Effect.ensuring` | platform | `try { return await use(sub) } finally { await cleanup() }` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Effect.failCause` | not-needed | `return fail(error)` for a failure, `throw defect` for a defect | No Cause (DL-27) |

## Notes and gaps



---
<!-- file: web/content/docs/v3/data-types/chunk.mdx.md -->

# Chunk → better-effect

Upstream page: content/docs/v3/data-types/chunk.mdx

v4 equivalent: content/docs/v4/data-types/chunk.mdx

What it teaches:
- Chunk is an immutable ordered collection optimized for repeated concatenation
- Creating, concatenating, dropping, comparing, converting

Page disposition: platform-note: one line in better-effect page "Plain data: use the platform"

Target: one line in better-effect page "Plain data: use the platform". Reason: Same as v4: `ReadonlyArray`; `[...a, ...b]` or `a.concat(b)`. Repeated concatenation in a loop: collect with `push`

## better-effect page outline

- Table of Chunk operations and array spellings

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Chunk.unsafeFromArray` | platform | the array itself |  |
| `Chunk.appendAll / concat` | platform | `a.concat(b)` |  |
| `Chunk.drop` | platform | `xs.slice(n)` |  |
| `Chunk.Chunk` | not-needed | `readonly T[]` | No persistent sequence type |
| `Chunk.empty` | platform | plain array; `[]` |  |
| `Chunk.make` | platform | plain array; array literal `[a, b, c]` |  |
| `Chunk.fromIterable` | platform | plain array; `Array.from(iterable)` or `[...iterable]` |  |
| `Chunk.toReadonlyArray` | not-needed | nothing to write: it is already an array (`a` → `a`) | Conversions between Chunk and Array vanish; it is already an array |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | Pick the comparison that the domain means |

## Notes and gaps



---
<!-- file: web/content/docs/v3/data-types/data.mdx.md -->

# Data → better-effect

Upstream page: content/docs/v3/data-types/data.mdx

v4 equivalent: content/docs/v4/data-types/data.mdx

What it teaches:
- Data gives value-equality constructors: struct, tuple, array, case, tagged, Class, TaggedClass, TaggedEnum
- Errors: Data.Error and Data.TaggedError, native Cause support

Page disposition: merge: better-effect page "Errors" (for `NamedError`) and better-effect page "Plain data: use the platform" (for the rest)

Target: better-effect page "Errors" (for `NamedError`) and better-effect page "Plain data: use the platform" (for the rest). Reason: Same as v4. Value equality is a comparison function (`structuredClone`-safe plain objects, `node:util` `isDeepStrictEqual`); tagged unions use `kind`; `NamedError` is for errors only

## better-effect page outline

- Equality: `isDeepStrictEqual(a, b)`
- NamedError unions: object literals with `kind`, constructor functions
- `NamedError` for failures
- Errors with `cause`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Data.struct / tuple / array / case` | platform | plain object / array literal, compare with `isDeepStrictEqual` |  |
| `Data.tagged / TaggedEnum / taggedEnum` | platform | `type Shape = { kind: "circle"; radius: number } \| …` plus constructor functions | `kind` discriminant, `kind` reserved for failures |
| `Data.Class / TaggedClass` | platform | `class Point { constructor(readonly x: number) {} }` is not erasable; use `type` plus a factory | parameter properties banned in our sources (C-09) |
| `Data.Error` | platform | `class ConfigMissing extends Error { override name = 'ConfigMissing' }` for defects; use `NamedError` when it is an expected failure | Thrown errors are defects (CC-01) |
| `Data.TaggedError` | core | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |
| `Effect.catchTag` | core | `recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })` | Handled tags leave `E` (G1 parity table) |
| `Effect.catchTags` | core | `recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })` | Handled tags leave `E` (G1 parity table) |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | Pick the comparison that the domain means |
| `Console.error` | platform | `console.error(…)` | Called directly in the body |

## Notes and gaps

- NamedError question for non-error values is open in P03 notes.

---
<!-- file: web/content/docs/v3/data-types/datetime.mdx.md -->

# DateTime → better-effect

Upstream page: content/docs/v3/data-types/datetime.mdx

v4 equivalent: content/docs/v4/data-types/datetime.mdx

What it teaches:
- Date mutates and time zones are confusing; DateTime has Utc and Zoned variants with parts, math, comparison, formatting
- Current time via an effect, time zone layers

Page disposition: platform-note: section "Time" in better-effect page "Writing ops" (ambient `now`) plus one line in better-effect page "Plain data: use the platform"

Target: section "Time" in better-effect page "Writing ops" (ambient `now`) plus one line in better-effect page "Plain data: use the platform". Reason: Same as v4: `now()` ambient (CC-04); `Date` for timestamps; `Temporal` or `Intl.DateTimeFormat` for zones (never a runtime dependency of `@better-effect/*`, C-03)

## better-effect page outline

- `const t = new Date(now())`
- Zones: `Temporal.ZonedDateTime` (or `temporal-polyfill`), `Intl.DateTimeFormat` with `timeZone`
- Math: `Temporal.Duration` or date-fns
- Current zone: pass as a dep value

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `DateTime.unsafeMake / unsafeFromDate / unsafeNow` | platform | `new Date(input)` / `new Date(now())` |  |
| `DateTime.unsafeMakeZoned / zoneUnsafeMakeNamed` | platform | `Temporal.ZonedDateTime.from({ ... timeZone })` | |
| `DateTime.distanceDuration / distanceDurationEither` | platform | `b.getTime() - a.getTime()` or `Temporal.Instant.until` | |
| `DateTime.Parts / DateTime.Input` | platform | `Temporal.PlainDateTime` fields / `Date \| string \| number` | |
| `DateTime.now` | core | `Temporal.Instant.fromEpochMilliseconds(now())` with the ambient `now()` | CC-04 |
| `DateTime.nowInCurrentZone` | core | `Temporal.Instant.fromEpochMilliseconds(now()).toZonedDateTimeISO(deps.timeZone)` |  |
| `DateTime.withCurrentZoneNamed` | core | `provide(op, { timeZone: 'Europe/Prague' })` |  |
| `DateTime.make` | platform | `Temporal.Instant.from(iso)` / `Temporal.Instant.fromEpochMilliseconds(ms)` (throws `RangeError`; validate at the boundary) | Safe/unsafe pair collapses into boundary validation |
| `DateTime.makeZoned` | platform | `Temporal.ZonedDateTime.from({ year, month, day, hour, timeZone: tz }, { disambiguation })` or `t.toZonedDateTimeISO(tz)` | |
| `DateTime.makeZonedFromString` | platform | `Temporal.ZonedDateTime.from('2026-11-28T10:00+01:00[Europe/Prague]')` | |
| `DateTime.zoneFromString` | platform | the string itself after the `supportedValuesOf` check |  |
| `DateTime.setZone` | platform | `t.toZonedDateTimeISO(tz)` / `z.withTimeZone(tz)` (throws `RangeError` on an unknown zone) |  |
| `DateTime.add` | platform | `z.add({ days: 1, hours: 2 })` / `t.add({ milliseconds: ms })` | Instants take only time units; calendar units need a zoned value |
| `DateTime.distance` | platform | `a.until(b)` (a `Temporal.Duration`); in ms: `b.epochMilliseconds - a.epochMilliseconds` |  |
| `DateTime.getPart` | platform | `z.year`, `z.month`, `z.day`, `z.hour`, `z.dayOfWeek`, … (zoned fields) |  |
| `DateTime.isDateTime` | platform | `x instanceof Temporal.Instant \|\| x instanceof Temporal.ZonedDateTime` | |
| `DateTime.TimeZone` | platform | `string` (IANA id such as `'Europe/Prague'`, or an offset such as `'+02:00'`) | Temporal takes zone ids as strings |
| `DateTime.Utc` | platform | `Temporal.Instant` | |
| `DateTime.Zoned` | platform | `Temporal.ZonedDateTime` | |
| `Option.isSome` | platform | `x !== undefined` | Operator; narrows |

## Use these instead

Two variants of a timestamp, plus a layer for the zone.

- [`temporal-polyfill`](https://www.npmjs.com/package/temporal-polyfill) (1.0.8): Temporal API polyfill. tracks the standard; MIT
- [`date-fns`](https://www.npmjs.com/package/date-fns) (4.4.0): date arithmetic on `Date`. plain functions; MIT
- [`luxon`](https://www.npmjs.com/package/luxon) (3.7.2): zones and formatting. mature; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/data-types/duration.mdx.md -->

# Duration → better-effect

Upstream page: content/docs/v3/data-types/duration.mdx

v4 equivalent: content/docs/v4/data-types/duration.mdx

What it teaches:
- Duration is a non-negative span of time with constructors by unit, getters, comparison, arithmetic and conversion

Page disposition: platform-note: paragraph in "Writing ops" → "Time"

Target: paragraph in "Writing ops" → "Time". Reason: Same as v4: durations are milliseconds as numbers (`5_000`); `Temporal.Duration` where units matter

## better-effect page outline

- `const seconds = (n: number) => n * 1000`
- Infinity: `Infinity`
- Compare and add: plain arithmetic

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Duration.decode` | platform | `ms: number` input; strings via `ms("5s")` |  |
| `Duration.greaterThan / lessThan / …` | platform | `a > b`, `a <= b` |  |
| `Duration.unsafeToNanos` | platform | `BigInt(ms) * 1_000_000n` |  |
| `Duration.millis` | platform | `n` | The identity function, upstream edition |
| `Duration.seconds` | platform | `n * 1_000` |  |
| `Duration.minutes` | platform | `n * 60_000` |  |
| `Duration.hours` | platform | `n * 3_600_000` |  |
| `Duration.weeks` | platform | `n * 604_800_000` |  |
| `Duration.micros` | platform | `Number(us) / 1e3` |  |
| `Duration.nanos` | platform | `Number(ns) / 1e6` | Sub-millisecond precision is not used by any better-effect API |
| `Duration.infinity` | platform | `Infinity` |  |
| `Duration.sum` | platform | `a + b` |  |
| `Duration.times` | platform | `ms * k` |  |
| `Duration.toMillis` | platform | `ms` |  |
| `Duration.toNanos` | platform | `BigInt(Math.round(ms * 1e6))` (guard `Number.isFinite(ms)` first) |  |
| `Duration.format` | platform | `new Intl.DurationFormat(locale, { style: 'short' }).format(Temporal.Duration.from({ milliseconds: ms }).round({ largestUnit: 'hours' }))` |  |

## Use these instead

A class for `5 * 1000`.

- [`ms`](https://www.npmjs.com/package/ms) (2.1.3): string to milliseconds. `ms("2 days")`; MIT
- [`temporal-polyfill`](https://www.npmjs.com/package/temporal-polyfill) (1.0.8): Temporal.Duration. standard shape; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/data-types/either.mdx.md -->

# Either → better-effect

Upstream page: content/docs/v3/data-types/either.mdx

v4 equivalent: content/docs/v4/data-types/result.mdx (Either was renamed Result in v4)

What it teaches:
- Either<R, L> is a Right or Left discriminated union; Exit is the preferred result type for effect outcomes
- Creating, guards, matching, mapping (right, left, both), interop with Effect, combining (zipWith, all, gen)

Page disposition: merge: better-effect page "Result" (`@better-effect/core`), section "Either (upstream: Either, now Result in v4)"

Target: better-effect page "Result" (`@better-effect/core`), section "Either (upstream: Either, now Result in v4)". Reason: v4 renamed Either to Result and the P03 mapping already covers it; v3 page needs one section naming Either with `right`/`left` mapped to `ok`/`err`

## better-effect page outline

- Either to Result name mapping
- Guards: `r.kind === 'ok'`
- Mapping: narrow then expression
- Combining: `results.every((r) => r.kind === 'ok')` or `all` for ops

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Either.right / Either.left` | core | `ok(x)` / `err(e)` |  |
| `Either.isRight / isLeft` | core | `r.kind === 'ok'` / `r.kind !== 'ok'` |  |
| `Either.map / mapLeft / mapBoth` | platform | `r.kind === 'ok' ? ok(f(r.value)) : r`; `r.kind === 'ok' ? r : err(g(r.error))` |  |
| `Either.match` | platform | `r.kind === 'ok' ? onOk(r.value) : onErr(r.error)` |  |
| `Either.zipWith / all / gen` | platform | narrow each; `results.find((r) => r.kind !== 'ok') ?? ok(values)`; early `return` for gen |  |
| `Either.Either` | core | `Result<A, E>` | note the reversed type parameter order: Either<R, L> vs Result<A, E> |
| `Effect.fromEither (interop)` | core | `if (r.kind !== 'ok') return fail(r.error); r.value` |  |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Notes and gaps

- Either parameter order is Right then Left; Result is value then error, same order as Op.

---
<!-- file: web/content/docs/v3/data-types/exit.mdx.md -->

# Exit → better-effect

Upstream page: content/docs/v3/data-types/exit.mdx

v4 equivalent: content/docs/v4/data-types/exit.mdx

What it teaches:
- Exit<A, E> is the result of running an effect: Success or Failure with a Cause
- Creating (succeed, failCause), pattern matching, Exit versus Either and versus Effect

Page disposition: merge: better-effect page "Result" (`@better-effect/core`)

Target: better-effect page "Result" (`@better-effect/core`). Reason: Same as v4: `Result<A, E>` replaces Exit for typed outcomes; defects and aborts need `settle`

## better-effect page outline

- `Result` is the outcome type; `settle` adds defect and aborted
- Exit vs Either vs Effect becomes Result vs Op
- Matching: `if (r.kind === 'ok')`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Exit.failCause` | not-needed | `err(e)` (typed) or throw (defect) |  |
| `Exit.match` | platform | `if (r.kind === 'ok') … else …` |  |
| `Exit vs Either` | core | one type: `Result` |  |
| `Effect.either` | core | `const r = await run(op, deps, { signal })` gives `Result<A, E>`; `settle(op)` when defects matter | v3 Either is Result |
| `Exit.succeed` | core | `ok(value)` | Result constructor (G2 5.2 result block) |
| `Exit.Success` | core | `{ ok: true, value }` branch of `Result` | Plain object |
| `Exit.Failure` | core | `{ ok: false, error }` branch of `Result`; `failure`/`defect`/`aborted` kinds of `settle` | No Cause inside (DL-27) |
| `Cause.fail` | core | `fail(error)` in a body; `err(error)` for a bare `Result` |  |
| `Cause.pretty` | platform | native `error.stack` and `Error.cause`; `console.error(error)` / `node:util` `inspect` | Native stacks are a goal (QG-02) |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.runSyncExit` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Effect.failCause` | not-needed | `return fail(error)` for a failure, `throw defect` for a defect | No Cause (DL-27) |

## Notes and gaps



---
<!-- file: web/content/docs/v3/data-types/hash-set.mdx.md -->

# HashSet → better-effect

Upstream page: content/docs/v3/data-types/hash-set.mdx

v4 equivalent: content/docs/v4/data-types/hash-set.mdx

What it teaches:
- HashSet is an unordered unique collection with immutable and mutable variants
- Equality by value via Equal/Hash, Data and Schema; operations; interop with JS

Page disposition: platform-note: one line in better-effect page "Plain data: use the platform"

Target: one line in better-effect page "Plain data: use the platform". Reason: Same as v4: `Set` and set methods (`union`, `intersection`, `difference`) on Node 24+; value keys via a string key

## better-effect page outline

- `new Set(xs)`; ES2025 set methods
- Value-equal members: key by `JSON.stringify` or a key function
- Immutable: `ReadonlySet`, or `immutable` if needed

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `HashSet.mutate` | platform | copy into a new `Set`, mutate, return |  |
| `HashSet.toValues / values` | platform | `[...set]` / `set.values()` |  |
| `Schema.Data` | standard | validator output compared with `isDeepStrictEqual` |  |
| `Array.from` | platform | `Array.from(set)` |  |
| `HashSet.add` | platform | `new Set(s).add(v)` (or `s.add` on a set you own) | Copy on write |
| `HashSet.remove` | platform | `const next = new Set(s); next.delete(v)` | Copy on write |
| `HashSet.size` | platform | `s.size` | Built-in |
| `HashSet.empty` | platform | `new Set()` | Built-in |
| `HashSet.make` | platform | `new Set([a, b, c])` | Built-in |
| `HashSet.map` | platform | `new Set(s.values().map(f))` | Iterator helper |
| `HashSet.filter` | platform | `new Set(s.values().filter(pred))` | Iterator helper |
| `HashSet.union` | platform | `a.union(b)` | ES2025 set method |
| `HashSet.intersection` | platform | `a.intersection(b)` | ES2025 set method |
| `HashSet.difference` | platform | `a.difference(b)` | ES2025 set method |
| `MutableHashSet.add` | platform | `s.add(x)` | Built-in |
| `MutableHashSet.remove` | platform | `s.delete(x)` | Built-in |
| `MutableHashSet.size` | platform | `s.size` | Built-in |
| `MutableHashSet.clear` | platform | `s.clear()` | Built-in |
| `MutableHashSet.empty` | platform | `new Set<T>()` | Built-in |
| `MutableHashSet.make` | platform | `new Set([a, b, c])` | Built-in |
| `Equal.Equal` | not-needed | `type Keyed = { readonly key: string }` where identity-by-value is a domain concept |  |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | Pick the comparison that the domain means |
| `Equal.symbol` | not-needed | nothing to write: delete the `[Equal.symbol]` method; give the type a `key` if it must be compared: `get key() { return `symbol{this.tenant}:symbol{this.id}` }` | No equality protocol |
| `Hash.hash` | not-needed | A key function you write (`(x) => x.id`), as in `memo(op, { key })` | Explicit keys replace generic hashing |
| `Hash.symbol` | not-needed | `class User { readonly id: string }` and key by `user.id` | No protocol symbol |

## Use these instead

A set that insists on structural equality.

- [`immutable`](https://www.npmjs.com/package/immutable) (5.2.1): persistent collections. value equality built in; MIT
- [`mnemonist`](https://www.npmjs.com/package/mnemonist) (0.40.8): data structures. sets and maps variants; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/data-types/option.mdx.md -->

# Option → better-effect

Upstream page: content/docs/v3/data-types/option.mdx

v4 equivalent: content/docs/v4/data-types/option.mdx

What it teaches:
- Option is Some or None for optional values
- Creating, guards, matching, map, flatMap, filter, getOrElse family, fallbacks, nullable interop, interop with Effect, combining, equivalence and sorting

Page disposition: platform-note: section "Optional values" in better-effect page "Plain data: use the platform"

Target: section "Optional values" in better-effect page "Plain data: use the platform". Reason: Same as v4: `T | undefined` with `??`, `?.`, narrowing

## better-effect page outline

- Table of every Option function and its `undefined` spelling

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Option.fromNullable` | platform | `x ?? undefined` |  |
| `Option.getEquivalence / getOrder` | platform | `(a, b) => a === b`; comparator `(a, b) => (a ?? 0) - (b ?? 0)` |  |
| `Equivalence.number / Order.number / Order.reverse` | platform | `===`; `(a, b) => a - b`; `(a, b) => b - a` |  |
| `Option.Option` | platform | `T \| undefined` | Union with `undefined` |
| `Option.some` | platform | `value` | The value is the "some" |
| `Option.none` | platform | `undefined` | Literal |
| `Option.isSome` | platform | `x !== undefined` | Operator; narrows |
| `Option.isNone` | platform | `x === undefined` | Operator; narrows |
| `Option.liftPredicate` | platform | `pred(x) ? x : undefined` | Conditional |
| `Option.match` | platform | `x === undefined ? onNone() : onSome(x)` | Conditional expression |
| `Option.map` | platform | `x === undefined ? undefined : f(x)` (property access: `x?.name`) | Conditional or `?.` |
| `Option.flatMap` | platform | `x === undefined ? undefined : f(x)` | Same as `map`: `T \| undefined` does not nest |
| `Option.filter` | platform | `x !== undefined && pred(x) ? x : undefined` | Conditional |
| `Option.getOrElse` | platform | `x ?? fallback` | Nullish coalescing; lazy on the right-hand side already |
| `Option.getOrNull` | platform | `x ?? null` | For JSON and SQL boundaries |
| `Option.getOrUndefined` | platform | `x` | Already the representation |
| `Option.getOrThrow` | platform | `x!` when provably present, else `if (x === undefined) throw new Error(…)` | Non-null assertion is a compile-time claim only |
| `Option.orElse` | platform | `x ?? other()` | Same operator |
| `Option.firstSomeOf` | platform | `xs.find((x) => x !== undefined)`, or `a ?? b ?? c` | `find` |
| `Option.zipWith` | platform | `a !== undefined && b !== undefined ? f(a, b) : undefined` | Conditional |
| `Option.all` | platform | `xs.includes(undefined) ? undefined : (xs as T[])`; for a struct: check each field, then build the object | All or nothing |
| `Option.gen` | platform | `const f = () => { const a = getA(); if (a === undefined) return undefined; const b = getB(a); if (b === undefined) return undefined; return a + b; }` | Early returns replace `yield*` |
| `Array.sort` | platform | `a.toSorted(compare)` |  |
| `Array.sortWith` | platform | `a.toSorted((x, y) => compare(f(x), f(y)))` |  |
| `Order.Date` | platform | `(a: Date, b: Date) => a.getTime() - b.getTime()` | `Temporal.Instant.compare` for Temporal values Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |

## Notes and gaps



---
<!-- file: web/content/docs/v3/data-types/redacted.mdx.md -->

# Redacted → better-effect

Upstream page: content/docs/v3/data-types/redacted.mdx

v4 equivalent: content/docs/v4/data-types/redacted.mdx

What it teaches:
- Redacted wraps sensitive values so logging and errors do not print them
- make, value, unsafeWipe, getEquivalence

Page disposition: merge: better-effect page "Configuration" (`@better-effect/config`), section "Secrets"

Target: better-effect page "Configuration" (`@better-effect/config`), section "Secrets". Reason: Same as v4: `redacted` / `reveal` (accepted from pages); wipe is Q-C11-01

## better-effect page outline

- `const key = redacted(process.env.KEY)`; `String(key)` prints `<redacted>`
- `reveal(key)` at the one use site
- Wipe: Q-C11-01

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Redacted.unsafeWipe` | open | no-op or drop reference; JS cannot erase strings | Q-C11-01 |
| `Redacted.getEquivalence` | platform | `reveal(a) === reveal(b)` |  |
| `Equivalence.string` | platform | `===` |  |
| `Redacted.make` | new-in-be | `redacted(value)` from `@better-effect/config` | Existing proposal; an optional label could follow: `redacted(value, { label: "API_KEY" })` |
| `Redacted.value` | new-in-be | `reveal(secret)` from `@better-effect/config` | Existing proposal; the one greppable place where a secret leaves its wrapper |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |

## Open questions

- Q-C11-01 (reused): wipe and guard semantics for `redacted`.

## Notes and gaps



---
<!-- file: web/content/docs/v3/error-management/error-accumulation.mdx.md -->

# Error Accumulation → better-effect

Upstream page: content/docs/v3/error-management/error-accumulation.mdx

v4 equivalent: content/docs/v4/error-management/error-accumulation.mdx

What it teaches:
- zip, all and forEach fail fast
- validate, validateAll, validateFirst and partition collect all successes and errors

Page disposition: merge: better-effect page "Errors" (`@better-effect/core`), section "Collecting every failure (upstream: Effect.validate, validateAll, validateFirst, partition)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Collecting every failure (upstream: Effect.validate, validateAll, validateFirst, partition)". Reason: Same section as v4: `allSettled` (accepted from pages) returns one `Result` per input; Q-C08-02 is the open question on observe-without-short-circuit

## better-effect page outline

- Fail-fast `all`
- Collect all: `allSettled`, then partition on `r.kind === 'ok'`
- validateFirst: first success wins
- Return a single `Invalid({ errors })` failure

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const rs = await use(allSettled(items.map(check)));
const errors = rs.filter((r) => r.kind !== 'ok').map((r) => r.error);
if (errors.length) return fail(new Invalid({ errors }));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.validateAll` | new-in-be | `allSettled(items.map(f))` then split on `r.kind === 'ok'`; fail with the collected errors | `allSettled` core; Q-C08-02 |
| `Effect.validateFirst` | core | `race`-like first success: loop candidates, keep last error; or `firstSuccessOf` equivalent `orElse` chain |  |
| `Effect.validate` | core | `const rs = await use(allSettled(items.map(check), { concurrency: 1 })); const errors = rs.flatMap((r) => (r.kind === 'ok' ? [] : [r.error])); if (errors.length) return fail(new Invalid({ errors }))` | `allSettled` accepted (CONVENTIONS) |
| `Effect.partition` | core | `const rs = await use(allSettled(xs.map(f)))`, then split on `r.kind === 'ok'` | `allSettled` accepted (CONVENTIONS) |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.forEach` | core | `await use(all(xs.map(f), { concurrency: 1 }))` (migration writes `concurrency: 1` where Effect had no option, DL-59); parallel: `await use(all(xs.map(f)))`; same as `for (const x of xs) await use(f(x))` when sequential | R3 mapping |
| `Effect.zip` | core | `const [a, b] = await use(all([x, y], { concurrency: 1 }))` (migration writes `concurrency: 1`, DL-59; drop it to run both at once) |  |
| `Effect.as` | platform | `await use(sub); return value` |  |

## Notes and gaps

- Q-C08-02 reused.

---
<!-- file: web/content/docs/v3/error-management/error-channel-operations.mdx.md -->

# Error Channel Operations → better-effect

Upstream page: content/docs/v3/error-management/error-channel-operations.mdx

v4 equivalent: content/docs/v4/error-management/error-channel-operations.mdx

What it teaches:
- mapError, mapBoth, filtering success (filterOrFail, filterOrElse, filterOrDie)
- Inspecting errors: tapError, tapErrorTag, tapErrorCause, tapDefect, tapBoth
- Exposing errors in the success channel (either, cause, merge, flip)

Page disposition: merge: better-effect page "Errors" (`@better-effect/core`), section "Transforming and observing failures (upstream: mapError, tapError, either, merge, flip)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Transforming and observing failures (upstream: mapError, tapError, either, merge, flip)". Reason: Same section as v4; v3 names tapErrorCause, tapBoth, cause, merge, filterOrDie, dieMessage

## better-effect page outline

- `mapError(op, f)`
- Observe a failure without changing it: Q-C08-02
- `run`/`settle` to expose outcomes
- `filterOrFail`: an `if` and `fail`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.tapErrorCause` | core | `const o = await use(settle(op)); if (o.kind !== "ok") log(o); …` then rethrow or `return fail(o.error)` | Q-C08-02 observe failure |
| `Effect.tapBoth` | core | `const r = await run(op, deps); report(r); if (r.kind !== 'ok') return fail(r.error); return r.value` | Q-C08-02 |
| `Effect.cause` | core | `const o = await use(settle(op))`; read `o.error` / `o.defect` | the `Cause` value is replaced by the outcome |
| `Effect.merge` | platform | `const r = await run(op, deps); const v = r.kind === 'ok' ? r.value : r.error` |  |
| `Effect.either` | core | `const r = await run(op, deps, { signal })` gives `Result<A, E>`; `settle(op)` when defects matter | v3 Either is Result |
| `Effect.filterOrDie / filterOrDieMessage` | platform | `if (!pred(v)) throw new Error("invariant")` |  |
| `Effect.dieMessage` | platform | `throw new Error("message")` |  |
| `Cause.IllegalArgumentException` | platform | `RangeError` / `TypeError` / plain `Error` |  |
| `Either.isLeft` | platform | `r.kind !== 'ok'` |  |
| `Random.nextRange` | open | `Math.random()` today; ambient random is Q-C10-05 |  |
| `Effect.mapError` | core | `mapError(sub, (e) => new Wrapped({ cause: e }))` | G2 5.2 combinators |
| `Effect.mapBoth` | core | `map(mapError(sub, onError), onValue)` |  |
| `Effect.tapError` | core | `mapError(sub, (e) => { deps.log.warn(e.name); return e })` | Observe and pass through; a dedicated tap is Q-C08-02 |
| `Effect.tapErrorTag` | core | `mapError(sub, (e) => { if (e.name === 'NotFound') deps.log.warn(e.name); return e })` | Observe and pass through; Q-C08-02 |
| `Effect.tapDefect` | core | `const o = await use(settle(sub)); if (o.kind === 'defect') deps.log.error(o.defect)` then continue with `o` |  |
| `Effect.flip` | not-needed | `const o = await use(settle(sub)); if (o.kind === 'ok') return fail(new Unexpected({ value: o.value })); if (o.kind === 'failure') return o.error` | Rare; spelled out when needed |
| `Effect.filterOrFail` | platform | `const a = await use(sub); if (!valid(a)) return fail(new Invalid({ a }))` | R3: "most combinators disappear" |
| `Effect.filterOrElse` | platform | `const a = await use(sub); return ok(a) ? a : use(other(a))` |  |
| `Data.TaggedError` | core | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |
| `Predicate.isNotNull` | platform | `x !== null` | Operator |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/error-management/expected-errors.mdx.md -->

# Expected Errors → better-effect

Upstream page: content/docs/v3/error-management/expected-errors.mdx

v4 equivalent: content/docs/v4/error-management/expected-errors.mdx

What it teaches:
- The error channel tracks failures; Data.TaggedError adds a `_tag` discriminant
- Short-circuiting on the first failure; catching all (either, option, catchAll, catchAllCause) or some (catchSome, catchIf, catchTag, catchTags)
- Effect.fn: named, traced functions that export spans; usable as a pipe function

Page disposition: keep: better-effect page "Errors" (`@better-effect/core`)

Target: better-effect page "Errors" (`@better-effect/core`). Reason: Same page as v4 "Expected Errors". v3-only names: `catchAll` (v4 catch), `catchSome` (v4 catchFilter), `catchAllCause`, and the TypeScript < 5.5 workaround for catchIf

## better-effect page outline

- Declaring and returning failures
- Short-circuit rule: first `fail` ends the body
- Catch all: `orElse(op, handler)`; both outcomes: `settle`
- Catch some: `recover(op, { Tag: handler })`; by predicate: `orElse(op, (e) => isX(e) ? … : fail(e))`
- Named, traced ops: `traced("loadUser", op)` replaces `Effect.fn` span export

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const withFallback = recover(fetchUser, {
  NotFound: () => guestUser,   // other tags stay in the error type
});
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.catchSome` | core | `recover(op, { NotFound: () => guest })` handles only the tags you list; others stay in `E` | v4 name: catchFilter; see "Errors" |
| `Effect.catchAll` | core | `recover(op, (e) => …)`; both outcomes at once: `settle(op)` | v4 name: catch; see "Errors" |
| `Effect.catchAllCause` | core | `const o = await use(settle(op)); if (o.kind === "defect") …` | no cause tree (DL-27) |
| `Effect.either` | core | `const r = await run(op, deps, { signal })` gives `Result<A, E>`; `settle(op)` when defects matter | v3 Either is Result |
| `Cause.isFailType` | core | `o.kind === "failure"` on a settle outcome |  |
| `Either.isLeft / Either.match` | platform | `r.kind !== 'ok'`; `r.kind === 'ok' ? … : …` |  |
| `Data.TaggedError` | core | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |
| `Effect.catchTag` | core | `recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })` | Handled tags leave `E` (G1 parity table) |
| `Effect.catchTags` | core | `recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })` | Handled tags leave `E` (G1 parity table) |
| `Effect.catchIf` | core | `orElse(sub, (e) => (isTransient(e) ? fallback : fail(e)))` | Assumes the `orElse` handler may re-fail |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.die` | platform | `throw new Error('unreachable', { cause })` | Defects are native throws |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.option` | core | `await use(recover(sub, { NotFound: () => undefined }))` | No Option; handle the tags you mean |
| `Effect.fn` | not-needed | `ReturnType<typeof loadUser>` | Type helpers |
| `Effect.annotateCurrentSpan` | standard | `trace.getActiveSpan()?.setAttributes({ userId })` |  |
| `NodeSdk.layer` | standard | `const sdk = new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }); sdk.start(); process.once('SIGTERM', () => void sdk.shutdown())` | One call wires traces, metrics and logs and registers cleanup. Cleanup is an explicit `await sdk.shutdown()` at the end of `main` (or `runMain`'s exit hook); the old `shutdownTimeout` is `await Promise.race([sdk.shutdown(), new Promise((r) => setTimeout(r, 3_000))])`. Who flushes at exit: Q-C24-01. `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` are read by the SDK's default detectors |
| `Effect.logError` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Random.next` | platform | `Math.random()` | Float in [0, 1) |

## Notes and gaps

- The "Workaround for TypeScript < 5.5" section disappears: TS 5.9 floor.

---
<!-- file: web/content/docs/v3/error-management/fallback.mdx.md -->

# Fallback → better-effect

Upstream page: content/docs/v3/error-management/fallback.mdx

v4 equivalent: content/docs/v4/error-management/fallback.mdx

What it teaches:
- orElse runs an alternative effect on failure; orElseFail swaps the failure; orElseSucceed replaces it with a value
- firstSuccessOf tries effects in order

Page disposition: merge: better-effect page "Errors" (`@better-effect/core`), section "Fallbacks (upstream: orElse, orElseFail, orElseSucceed, firstSuccessOf)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Fallbacks (upstream: orElse, orElseFail, orElseSucceed, firstSuccessOf)". Reason: Same section as v4; all four have direct core spellings

## better-effect page outline

- `orElse(op, (e) => other)`
- `mapError` for orElseFail
- `orElse(op, () => value)` for orElseSucceed
- Ordered candidates: loop or `orElse` chain

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.orElse` | core | `orElse(op, (e) => fallbackOp)` | see "Errors" |
| `Effect.orElseFail` | core | `orElse(op, () => fail(new Other()))` or `mapError(op, () => new Other())` |  |
| `Effect.orElseSucceed` | core | `orElse(sub, () => defaultValue)` |  |
| `Effect.firstSuccessOf` | core | `orElse(a, () => orElse(b, () => c))`; or a `for` loop over candidates keeping the last error |  |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Effect.runSyncExit` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/error-management/matching.mdx.md -->

# Matching → better-effect

Upstream page: content/docs/v3/error-management/matching.mdx

v4 equivalent: content/docs/v4/error-management/matching.mdx

What it teaches:
- match handles success and failure at once; ignore discards both
- matchEffect with effectful handlers; matchCause and matchCauseEffect also see defects and interruption

Page disposition: merge: better-effect page "Errors" (`@better-effect/core`), section "Both outcomes at once (upstream: Effect.match, matchEffect, matchCause, ignore)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Both outcomes at once (upstream: Effect.match, matchEffect, matchCause, ignore)". Reason: Same section as v4. Q-C08-02 and `settle` cover all five

## better-effect page outline

- `r.kind === 'ok' ? onOk(r.value) : onErr(r.error)`
- Effectful handlers: `await use(...)` inside the branches
- All four outcomes: `settle`
- Ignore: `orElse(op, () => undefined)`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.match` | core | `map(orElse(sub, (e) => onFailure(e)), onSuccess)`; in a body: branch on the `Result` (Q-C08-02) |  |
| `Effect.matchEffect` | core | `map(orElse(sub, (e) => onFailure(e)), onSuccess)`; in a body: branch on the `Result` (Q-C08-02) |  |
| `Effect.matchCause` | core | `const o = await use(settle(sub))`, then `switch (o.kind)` over the four kinds ending in `satisfies never` (full form on the concept page "Matching", DL-97) |  |
| `Effect.matchCauseEffect` | core | `const o = await use(settle(sub))`, then `switch (o.kind)` over the four kinds ending in `satisfies never` (full form on the concept page "Matching", DL-97) |  |
| `Effect.ignore` | core | `await use(orElse(sub, () => undefined))` |  |
| `Effect.die` | platform | `throw new Error('unreachable', { cause })` | Defects are native throws |
| `Effect.tap` | core | `tap(sub, (a) => audit(a))`; in a body: `const a = await use(sub); await use(audit(a))` | G2 5.2 combinators |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/error-management/parallel-and-sequential-errors.mdx.md -->

# Parallel and Sequential Errors → better-effect

Upstream page: content/docs/v3/error-management/parallel-and-sequential-errors.mdx

v4 equivalent: content/docs/v4/error-management/parallel-and-sequential-errors.mdx

What it teaches:
- The default is the first failure
- Concurrent tasks can fail together; parallelErrors collects the failures
- Sequential errors arise when a finalizer fails after a failure

Page disposition: merge: better-effect page "Errors" (`@better-effect/core`), section "More than one failure (upstream: Effect.parallelErrors, parallel and sequential causes)"

Target: better-effect page "Errors" (`@better-effect/core`), section "More than one failure (upstream: Effect.parallelErrors, parallel and sequential causes)". Reason: Same section as v4: concurrent failures surface as `AggregateError` (CC-01); finalizer errors follow `AsyncDisposableStack` `SuppressedError` semantics

## better-effect page outline

- First failure wins in `all`
- Concurrent failures: `AggregateError.errors`
- A failing `dispose` after a failure: `SuppressedError` with `error` and `suppressed`
- Cleanup that must not hide the original: see "Resources and cleanup"

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.parallelErrors` | platform | `catch (e) { if (e instanceof AggregateError) e.errors }` or `allSettled` | CC-01 |
| `Effect.dieMessage` | platform | `throw new Error("…")` |  |
| `Effect.ensuring / asVoid` | platform | `try { … } finally { await cleanup() }` / drop the value |  |
| `Sequential cause (failure then finalizer failure)` | platform | `SuppressedError` from `using` disposal |  |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |

## Notes and gaps



---
<!-- file: web/content/docs/v3/error-management/retrying.mdx.md -->

# Retrying → better-effect

Upstream page: content/docs/v3/error-management/retrying.mdx

v4 equivalent: content/docs/v4/error-management/retrying.mdx

What it teaches:
- Effect.retry with a Schedule (n times immediately, delay between attempts)
- Retry on a condition (while / until) and retryOrElse with a fallback

Page disposition: keep: better-effect page "Retry and repeat" (`@better-effect/schedule`)

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`). Reason: Same page as v4 "Retrying"; v3 builds policies from Schedule values, ours are plain functions or options

## better-effect page outline

- `retry(op, { times: 3 })`
- Delay: `delay: 100` or a policy function
- Condition: `retryIf`, `retryOnError: ["Transient"]`
- Fallback after the last attempt: `orElse(retry(...), fallbackFn)`
- Always bounded (CC-06)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.retryOrElse` | package | `orElse(retry(op, { times: 3 }), (e) => fallbackOp)` |  |
| `Schedule.recurs(n)` | package | `{ times: n }` |  |
| `Schedule.fixed / addDelay` | package | `{ delay: ms }` or `policy: () => ms` |  |
| `Effect.async` | core | `airlock({ classify: mapError })((signal) => new Promise((res, rej) => { cb(res, rej); signal.addEventListener("abort", cleanup, { once: true }); }))` | callback registration plus abort cleanup |
| `Effect.retry` | package | `retry(sub, { times: 3, policy: exponential({ base: 100 }), retryOnError: 'Transient' })` from `@better-effect/schedule` | Default policy PT-20; `retryIf(value)` for value-driven retry (B-01) |
| `Effect.repeat` | package | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `Effect.failSync` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps

- Jitter default question is already open (v4 notes).

---
<!-- file: web/content/docs/v3/error-management/sandboxing.mdx.md -->

# Sandboxing → better-effect

Upstream page: content/docs/v3/error-management/sandboxing.mdx

v4 equivalent: content/docs/v4/error-management/sandboxing.mdx

What it teaches:
- Effect.sandbox exposes the whole Cause of an effect (failure, defect, interruption) in the error channel; unsandbox reverses it
- Once exposed, ordinary catchAll and catchTags handle the causes

Page disposition: platform-note: covered by the `settle` section of better-effect page "Errors" (`@better-effect/core`) (section "Sandboxing (upstream: Effect.sandbox, unsandbox)": `settle` with side-by-side snippet)

Target: covered by the `settle` section of better-effect page "Errors" (`@better-effect/core`) (section "Sandboxing (upstream: Effect.sandbox, unsandbox)": `settle` with side-by-side snippet). Reason: `settle(op)` returns the outcome kind (ok, failure, defect, aborted); that is the sandbox. Un-sandboxing is returning `fail`/throwing again

## better-effect page outline

- Side by side: `Effect.sandbox` and `await use(settle(op))`
- Handling: `switch (o.kind)`
- Unsandbox: `if (o.kind === "failure") return fail(o.error); if (o.kind === "defect") throw o.defect`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.sandbox` | core | `const o = await use(settle(op))` |  |
| `Effect.unsandbox` | core | re-raise by kind: `return fail(o.error)` or `throw o.defect` |  |
| `Effect.catchAll` | core | `recover(op, (e) => …)`; both outcomes at once: `settle(op)` | v4 name: catch; see "Errors" |
| `Effect.catchTags` | core | `recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })` | Handled tags leave `E` (G1 parity table) |
| `Effect.as` | platform | `await use(sub); return value` |  |

## Notes and gaps



---
<!-- file: web/content/docs/v3/error-management/timing-out.mdx.md -->

# Timing Out → better-effect

Upstream page: content/docs/v3/error-management/timing-out.mdx

v4 equivalent: content/docs/v4/error-management/timing-out.mdx

What it teaches:
- timeout limits an effect with a Duration and fails with a TimeoutException; timeoutOption yields None
- Disconnection on timeout (the effect keeps running unless interrupted)
- timeoutFail, timeoutFailCause, timeoutTo customise the outcome

Page disposition: merge: better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "Timeouts (upstream: Effect.timeout, timeoutOption, timeoutOrElse)"

Target: better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "Timeouts (upstream: Effect.timeout, timeoutOption, timeoutOrElse)". Reason: Same section as v4; v3 additionally covers `disconnect`, `timeoutFail`, `timeoutFailCause`, `timeoutTo`. `disconnect` is moot because abort is cooperative: the work is aborted via `AbortSignal.timeout`, and `shield(op)` (N-C08-02) shields the part that must finish

## better-effect page outline

- `timeout(op, ms)` with a typed `TimedOut` (Q-C08-01)
- Option-like: `{ orElse: () => undefined }`
- Customised outcomes
- Disconnect versus abort, and what `shield` means
- fakeClock caveat: Q-P03-04

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.timeoutFail` | core | `timeout(op, ms, { orFail: () => new TimedOut({ ms }) })` | Q-C08-01 bare timeout error |
| `Effect.timeoutTo` | core | `timeout(op, ms, { orElse: () => fallbackValue })` | Q-C08-01 |
| `Effect.timeoutFailCause` | core | `timeout(op, ms, { orFail: () => new TimedOut({ ms }) })` | no cause object |
| `Effect.disconnect` | not-needed | `shield(op)` for the part that must not abort; otherwise abort is the default | cooperative cancellation |
| `TimeoutException` | core | `TimedOut` tagged failure (Q-C08-01) |  |
| `Effect.timeout` | core | `timeout(sub, 5_000)` | Failure shape without `orElse`: Q-C08-01 |
| `Effect.timeoutOption` | core | `timeout(sub, 5_000, { orElse: () => undefined })` | No Option |
| `Effect.uninterruptible` | new-in-be | N-C08-02: `await use(shield(commit))` in `@better-effect/core` | Runs with a signal not linked to the caller's |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Cause.die` | platform | `throw new Error(message, { cause })` | Defects stay native throws (DL-27) |
| `Data.TaggedError` | core | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |

## Notes and gaps



---
<!-- file: web/content/docs/v3/error-management/two-error-types.mdx.md -->

# Two Types of Errors → better-effect

Upstream page: content/docs/v3/error-management/two-error-types.mdx

v4 equivalent: content/docs/v4/error-management/two-error-types.mdx

What it teaches:
- Programs fail for expected or unexpected reasons
- Expected errors (failures) are tracked in the error channel and behave like checked exceptions
- Unexpected errors (defects) are not tracked in the type

Page disposition: merge: better-effect page "Errors" (`@better-effect/core`), opening section "Failures and defects (upstream: expected errors vs defects)"

Target: better-effect page "Errors" (`@better-effect/core`), opening section "Failures and defects (upstream: expected errors vs defects)". Reason: Same opening section as v4; this is CC-01: failures are tagged values in `E`, defects are thrown Errors with native stacks. R2 F-16 (checked-exception fatigue) is the caveat to state here

## better-effect page outline

- Failures: `NamedError` classes in the declared `errors`
- Defects: thrown `Error`, with `cause`
- Why two kinds (DL-27) and how `settle` tells them apart
- Caveat: typed errors can be skipped when burdensome (F-16)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Expected errors (error channel E)` | core | `op<{ errors: HttpError }>()` and `return fail(new HttpError())` |  |
| `Unexpected errors (defects)` | platform | `throw new Error("boom", { cause })` | DL-27 |

## Notes and gaps

- Nothing in v3 that v4 dropped.

---
<!-- file: web/content/docs/v3/error-management/unexpected-errors.mdx.md -->

# Unexpected Errors → better-effect

Upstream page: content/docs/v3/error-management/unexpected-errors.mdx

v4 equivalent: content/docs/v4/error-management/unexpected-errors.mdx

What it teaches:
- Defects are created with die and dieMessage
- Converting failures to defects: orDie, orDieWith
- Catching defects: exit, catchAllDefect, catchSomeDefect, plus Cause guards for runtime exceptions

Page disposition: merge: better-effect page "Errors" (`@better-effect/core`), section "Failures, defects, aborts (upstream: Effect.die, orDie, catchDefect, catchCause)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Failures, defects, aborts (upstream: Effect.die, orDie, catchDefect, catchCause)". Reason: Same section as v4. Defects are thrown values; `run` reports them as `kind: 'defect'` and `settle` is the one place inside an op that separates them (DL-27)

## better-effect page outline

- Throw for defects
- Failure to defect: `orElse(op, (e) => { throw new Error("unexpected", { cause: e }) })`
- Catching defects: `settle(op)` and branch on `defect`
- Guards for specific exception classes: `instanceof` on `o.defect`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.catchAllCause` | core | `const o = await use(settle(op)); if (o.kind === "defect") …` | no cause tree (DL-27) |
| `Effect.dieMessage` | platform | `throw new Error("message")` |  |
| `Effect.orDieWith` | core | `orElse(op, (e) => { throw new Error(describe(e), { cause: e }) })` |  |
| `Effect.catchAllDefect / catchSomeDefect` | core | `const s = await use(settle(op)); if (s.kind === "defect" && s.defect instanceof TypeError) …` |  |
| `Cause.isDieType / isRuntimeException / isIllegalArgumentException` | platform | `o.kind === "defect"`, `o.defect instanceof RangeError` | no exception hierarchy to model |
| `Effect.die` | platform | `throw new Error('unreachable', { cause })` | Defects are native throws |
| `Effect.orDie` | core | `orElse(sub, (e) => { throw new Error('unexpected', { cause: e }) })` | Turns a failure into a defect on purpose |
| `Effect.exit` | core | `const outcome = await use(settle(sub))` → `kind: 'ok' \| 'failure' \| 'defect' \| 'aborted'` | B-04 |
| `Effect.interrupt` | platform | `controller.abort(reason)` from outside; inside a body `signal.throwIfAborted()` | CC-02 |
| `Exit.isFailure` | core | `result.kind !== 'ok'` | Same |
| `Exit.Failure` | core | `{ ok: false, error }` branch of `Result`; `failure`/`defect`/`aborted` kinds of `settle` | No Cause inside (DL-27) |
| `Exit.Success` | core | `{ ok: true, value }` branch of `Result` | Plain object |

## Notes and gaps



---
<!-- file: web/content/docs/v3/error-management/yieldable-errors.mdx.md -->

# Yieldable Errors → better-effect

Upstream page: content/docs/v3/error-management/yieldable-errors.mdx

v4 equivalent: content/docs/v4/error-management/yieldable-errors.mdx

What it teaches:
- Errors that can be yielded in a generator without calling fail
- Data.Error as a base; Data.TaggedError with unique tags usable with catchTag(s)
- Duplicate tag strings cannot be detected by the compiler

Page disposition: merge: better-effect page "Errors" (`@better-effect/core`), section "Defining errors with NamedError (upstream: yieldable errors, Data.Error, Data.TaggedError)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Defining errors with NamedError (upstream: yieldable errors, Data.Error, Data.TaggedError)". Reason: Same section as v4. Nothing is yielded in better-effect, so the "yieldable" trait disappears; the `NamedError` base remains. The duplicate-tag caveat is already open in the v4 notes (a `@better-effect/lint` `no-duplicate-error-name` rule)

## better-effect page outline

- `class NotFound extends NamedError("NotFound")<{ id: string }> {}`
- Use: `return fail(new NotFound({ id }))`
- Match: `recover(op, { NotFound: … })`
- Duplicate tag strings: lint rule candidate

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Yieldable (yield* new MyError())` | not-needed | `return fail(new MyError())` | no yield |
| `Data.Error` | platform | `class MyError extends Error {}` for defects |  |
| `Data.TaggedError` | core | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |
| `Effect.catchTag` | core | `recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })` | Handled tags leave `E` (G1 parity table) |
| `Effect.catchTags` | core | `recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })` | Handled tags leave `E` (G1 parity table) |

## Open questions

- no-duplicate-error-name lint rule (reused from P03 notes): accept for `@better-effect/lint`, or keep a naming convention only?

## Notes and gaps



---
<!-- file: web/content/docs/v3/getting-started.mdx.md -->

# Getting Started (docs index) → better-effect

Upstream page: content/docs/v3/getting-started.mdx

v4 equivalent: content/docs/v4/getting-started.mdx

What it teaches:
- How the guides are ordered and navigated; the version switcher
- Guide sections by area: error management, concurrency, resources, schema, observability and others
- Coding with LLMs (llms.txt style context files) and the community links

Page disposition: merge: better-effect page "Getting started" (docs index), merged with the v4 index conversion

Target: better-effect page "Getting started" (docs index), merged with the v4 index conversion. Reason: Same role as the v4 index; the v3 variant adds a "Coding with LLMs" paragraph, which maps to CC-12 (llms.txt and API manifest per version)

## better-effect page outline

- How to use the docs (sequential or by topic)
- Guide sections table: page names from this conversion (Errors, Concurrency and cancellation, Resources and cleanup, ...)
- Coding with LLMs: `llms.txt`, API manifest, anti-hallucination table (CC-12, R2 F-10)
- Community and issue links (placeholder until the name is chosen)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Version selector (v3 / v4)` | not-needed | one docs set per better-effect version; frozen core (CC-11) | no v3/v4 split to explain |
| `Coding with LLMs context files` | new-in-be | `llms.txt` and `api-manifest.json` published per release (CC-12) | already in G3 |

## Notes and gaps

- No API content; kept so the page does not vanish.

---
<!-- file: web/content/docs/v3/getting-started/building-pipelines.mdx.md -->

# Building Pipelines → better-effect

Upstream page: content/docs/v3/getting-started/building-pipelines.mdx

v4 equivalent: content/docs/v4/getting-started/building-pipelines.mdx

What it teaches:
- Why pipelines structure code: readability, organization, reusability, type safety
- Functions over methods for tree-shaking and extensibility
- pipe, map, as, flatMap, andThen, tap, all, the `.pipe` method, a cheatsheet; option and either with andThen

Page disposition: platform-note: section "Pipelines (upstream: pipe, map, flatMap, andThen, tap): statements in an async body" in better-effect page "Writing ops" (`@better-effect/core`), upstream and JS shown side by side

Target: section "Pipelines (upstream: pipe, map, flatMap, andThen, tap): statements in an async body" in better-effect page "Writing ops" (`@better-effect/core`), upstream and JS shown side by side. Reason: Same section as v4. R2 F-02: pipe chains read backwards and need a call per step; statements in an async body replace them

## better-effect page outline

- Side by side: `pipe(x, Effect.map(f), Effect.andThen(g), Effect.tap(h))` vs `const a = f(x); const b = await g(a); h(b)`
- `map`, `as`, `flatMap`, `andThen`, `tap`, `all`
- "Ensure all effects are considered": no floating promises (`@better-effect/lint` no-floating-op)
- Cheatsheet

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `pipe(a, f, g)` | platform | `g(f(a))` or two statements | no pipe operator until TC39 pipeline lands |
| `.pipe() method` | not-needed | plain calls |  |
| `Effect.as` | platform | `await use(op); return value` |  |
| `Either<R, L>` | core | `Result<A, E>`; `Either.right(x)` is `ok(x)`, `Either.left(e)` is `err(e)` | discriminant `ok` |
| `Option<A>` | platform | `A \| undefined`; `Option.some(x)` is `x`, `Option.none()` is `undefined` | see "Plain data: use the platform" |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |
| `Effect.map` | core | `map(sub, f)`; in a body: `f(await use(sub))` | G2 5.2 combinators |
| `Effect.flatMap` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.tap` | core | `tap(sub, (a) => audit(a))`; in a body: `const a = await use(sub); await use(audit(a))` | G2 5.2 combinators |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.sync` | platform | the statement itself, inside the body |  |
| `Effect.tryPromise` | core | `airlock({ classify: (cause) => new AwsCallFailed({ cause }), retry: false })((signal) => client.send(cmd, { abortSignal: signal }))` (`retry: false` keeps Effect's no-retry behaviour; new code gets the airlock default retry only for errors flagged `transient`, DL-54) | R3 mapping |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Option.some` | platform | `value` | The value is the "some" |
| `Option.none` | platform | `undefined` | Literal |

## Notes and gaps

- The Option/Either with andThen subsection becomes narrowing: `if (x === undefined) return fail(...)` and `if (r.kind !== 'ok') return fail(r.error)`.

---
<!-- file: web/content/docs/v3/getting-started/creating-effects.mdx.md -->

# Creating Effects → better-effect

Upstream page: content/docs/v3/getting-started/creating-effects.mdx

v4 equivalent: content/docs/v4/getting-started/creating-effects.mdx

What it teaches:
- Why not throw: put errors in the type with succeed and fail
- Synchronous effects: sync, try (with custom error mapping)
- Asynchronous: promise, tryPromise, async from callbacks, with interruption cleanup
- Suspended effects for lazy evaluation, circular definitions, unified return types; a cheatsheet

Page disposition: merge: better-effect page "Writing ops" (`@better-effect/core`), sections "Your first op (upstream: Effect.succeed, fail, sync, try)" and "Lifting existing code (upstream: Effect.promise, tryPromise, callback, suspend)"

Target: better-effect page "Writing ops" (`@better-effect/core`), sections "Your first op (upstream: Effect.succeed, fail, sync, try)" and "Lifting existing code (upstream: Effect.promise, tryPromise, callback, suspend)". Reason: Same sections as v4. v3-only names: `Effect.async` (v4: callback), `Effect.catchAll`, `catchAllDefect`, `Effect.fork`

## better-effect page outline

- Return value / `fail(...)`
- Sync code is just code; `try/catch` into `fail` in the body
- `airlock({ classify: mapError })((signal) => …)`
- Callback APIs: `airlock` with a manual Promise and abort cleanup
- Lazy evaluation: functions are lazy; no `suspend`
- Cheatsheet table below

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.async` | core | `airlock({ classify: mapError })((signal) => new Promise((res, rej) => { cb(res, rej); signal.addEventListener("abort", cleanup, { once: true }); }))` | callback registration plus abort cleanup |
| `Effect.catchAll` | core | `recover(op, (e) => …)`; both outcomes at once: `settle(op)` | v4 name: catch; see "Errors" |
| `Effect.catchAllDefect` | core | `const s = await use(settle(op)); if (s.kind === "defect") …` | defects are thrown Errors (DL-27) |
| `Effect.fork` | core | `const child = group.spawn(op)` inside `scope(async s => …, { onExit: 'abort' })` | v4 name: forkChild; children abort with the scope |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.sync` | platform | the statement itself, inside the body |  |
| `Effect.try` | platform | `try { return JSON.parse(text) } catch (cause) { return fail(new BadJson({ cause })) }` |  |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Effect.tryPromise` | core | `airlock({ classify: (cause) => new AwsCallFailed({ cause }), retry: false })((signal) => client.send(cmd, { abortSignal: signal }))` (`retry: false` keeps Effect's no-retry behaviour; new code gets the airlock default retry only for errors flagged `transient`, DL-54) | R3 mapping |
| `Effect.suspend` | not-needed | nothing to write: an op does not run until called | Already lazy |
| `Effect.void` | platform | `return` |  |
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.catchTag` | core | `recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })` | Handled tags leave `E` (G1 parity table) |
| `Effect.zipWith` | core | `const [a, b] = await use(all([x, y], { concurrency: 1 })); return f(a, b)` (migration writes `concurrency: 1`, DL-59) |  |
| `Data.TaggedError` | core | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |
| `Fiber.interrupt` | open | Today: `const c = new AbortController(); group.spawn(provideSignal(op, c.signal)); c.abort(reason)` (pattern not yet in G2). Q-C09-01 | Does a spawn handle have `abort(reason)`, or is a caller-owned `AbortController` passed to `spawn` the pattern?; Q-C09-01 (abort handle on spawn) |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |

## Notes and gaps

- Suspend rows (circular definitions, unified return type) disappear because an Op body is already deferred.

---
<!-- file: web/content/docs/v3/getting-started/devtools.mdx.md -->

# Devtools → better-effect

Upstream page: content/docs/v3/getting-started/devtools.mdx

v4 equivalent: content/docs/v4/getting-started/devtools.mdx

What it teaches:
- Effect LSP: install as a dev dependency and add to tsconfig plugins; quick info, diagnostics, completions, refactors, build-time diagnostics
- VS Code / Cursor extension: debugger panel with tracer and metrics view

Page disposition: keep: better-effect page "Tooling" (`@better-effect/lint`, `@better-effect/cli`)

Target: better-effect page "Tooling" (`@better-effect/lint`, `@better-effect/cli`). Reason: Same page as v4. better-effect needs no language service plugin (CC-10, F-14); `@better-effect/lint` rules and the OTel tooling replace the debugger panel

## better-effect page outline

- No required editor plugin: stock `tsc`/`tsgo` (C-01)
- `@better-effect/lint` rules (no-floating-op and the others from G2)
- Debugging: native breakpoints and async stacks (F-05); traces in any OTel viewer
- Optional: OTel desktop viewers (Jaeger, Tempo) instead of a bespoke devtools server

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `@effect/language-service (tsconfig plugin)` | tooling | not needed; `@better-effect/lint` for the few semantic checks | CC-10 |
| `DevTools.layer / VS Code extension tracer` | standard | `@opentelemetry/sdk-node` with a local OTLP viewer | see Observability page |
| `Effect.withSpan` | package | `traced("loadUser", op)` |  |
| `Effect.Service / Context.Tag` | not-needed | a plain deps type: `deps: { db: Db }`; implementation is any object | no tag class, CC-03 / C-07 |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.forever` | platform | `while (!signal.aborted) { await use(sub) }` |  |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `NodeRuntime.runMain` | new-in-be | `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. `disableErrorReporting` → the `report` option; `teardown` → `exitCode` / `onShutdown` (names are the open item recorded in P02 `platform/runtime.mdx`). Setting `process.exitCode` instead of calling `process.exit()` lets pending output flush, which is the behaviour upstream approximates by exiting only when it must. Whether this one function is the tested entry point for Bun and Deno too is Q-C33-01; what failure metadata reaches it is Q-C11-04; who flushes telemetry is Q-C24-01 |
| `Data.TaggedError` | core | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |

## Use these instead

`@effect/language-service`: 52-ish diagnostics for mistakes the type system could not see. Our version is a handful of lint rules.

- [`@opentelemetry/sdk-node`](https://www.npmjs.com/package/@opentelemetry/sdk-node) (0.301.2): OTel SDK for Node. replaces the devtools tracer: any OTLP viewer works; Apache-2.0
- [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api) (1.10.0): tracing and metrics API. what `traced` emits to; Apache-2.0
- [`pino`](https://www.npmjs.com/package/pino) (10.4.0): fast JSON logger. logs stay plain; MIT

## Notes and gaps

- Open: whether to ship a thin viewer is not proposed; viewers exist.

---
<!-- file: web/content/docs/v3/getting-started/importing-effect.mdx.md -->

# Importing Effect → better-effect

Upstream page: content/docs/v3/getting-started/importing-effect.mdx

v4 equivalent: content/docs/v4/getting-started/importing-effect.mdx

What it teaches:
- Installing `effect` is enough to start
- Named versus namespace imports, with tree-shaking caveats
- Rationale for functions over methods: tree-shakeability and extensibility; a short list of commonly used functions

Page disposition: merge: better-effect page "Installation and imports", section "Imports (upstream: importing the Effect module, named vs namespace)"

Target: better-effect page "Installation and imports", section "Imports (upstream: importing the Effect module, named vs namespace)". Reason: Same section as v4. better-effect avoids the whole question: per-function subpath entry points (C-06) and a 60-export core mean named imports are safe

## better-effect page outline

- Named imports from `@better-effect/core`
- Per-function subpath entry points (`@better-effect/core/recover`; naming open: v4 question on subpath naming)
- Functions versus methods: functions, one calling convention (CC-08, no dual APIs)
- The ten names to learn first

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `import { Effect } from "effect"` | not-needed | `import { op, run, fail } from "@better-effect/core"` | no namespace object |
| `import * as Effect from "effect/Effect"` | not-needed | `import { recover } from "@better-effect/core/recover"` (subpath) | C-06 |
| `functions vs methods (pipe-ability)` | not-needed | plain functions; no `.pipe` method (CC-08) | F-02, F-03 |

## Notes and gaps

- Deep scope analysis list of bundlers is irrelevant when entry points are per function.

---
<!-- file: web/content/docs/v3/getting-started/installation.mdx.md -->

# Installation → better-effect

Upstream page: content/docs/v3/getting-started/installation.mdx

v4 equivalent: content/docs/v4/getting-started/installation.mdx

What it teaches:
- Requirements: TypeScript 5.4+, Node 18+, Deno or Bun; Node 22.18+ can run TS directly
- Manual setup for Node, Bun, Deno: init project, ES modules, tsconfig, install, hello world with runSync
- Vite plus React setup path

Page disposition: merge: better-effect page "Installation and imports", section "Install and hello world (upstream: Installation)"

Target: better-effect page "Installation and imports", section "Install and hello world (upstream: Installation)". Reason: Same section as v4. Differences: v3 needs a strict tsconfig and extra flags; better-effect needs erasable syntax only (C-09), Node type stripping, and no extra config (CC-10)

## better-effect page outline

- Requirements: TS 5.9 and Node 24+ (C-02; Node 24 for native `using`, open question in v4 notes)
- `npm i @better-effect/core`; `package.json` with `"type": "module"`
- Hello world as `.ts` run with `node hello.ts`
- Deno and Bun: same package, subpath imports
- Vite and React: works unchanged; `@better-effect/core` has no runtime, so no provider component to add

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { op, run } from "@better-effect/core";
const hello = op<{}>('hello')(async () => "hello");
console.log(unwrap(await run(hello, {})));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.runSync(Effect.sync(() => console.log(...)))` | not-needed | `console.log("hello")` or `unwrap(await run(hello, {}))` | no sync runner |
| `Console.log` | platform | `console.log` |  |
| `TypeScript 5.4+ requirement` | tooling | TS 5.9, `erasableSyntaxOnly` (C-09) |  |

## Notes and gaps

- The `showLineNumbers` and tabbed package-manager install blocks collapse to one `npm i` line plus a tab group for pnpm, yarn, bun, deno.
- C-02 vs Node 24 and `using`: already open in the v4 conversion.

---
<!-- file: web/content/docs/v3/getting-started/running-effects.mdx.md -->

# Running Effects → better-effect

Upstream page: content/docs/v3/getting-started/running-effects.mdx

v4 equivalent: content/docs/v4/getting-started/running-effects.mdx

What it teaches:
- Run functions at the program edge: runSync, runSyncExit, runPromise, runPromiseExit, runFork
- Sync versus async effects and AsyncFiberException when runSync meets async work
- Best practices and cheatsheet

Page disposition: keep: better-effect page "Running ops" (`@better-effect/core`)

Target: better-effect page "Running ops" (`@better-effect/core`). Reason: Same page as v4; v3 names `runSyncExit` and `runFork`, with the same replacements: no sync runner, `run` returns `Result`, forking is `scope` plus `spawn`

## better-effect page outline

- `run` at the edge
- Why there is no sync run (R2 F-15: `AsyncFiberException` surprise)
- Abort: pass a `signal`; `runMain` for processes
- Best practices: run at the edge only

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Effect.runSyncExit` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Fiber.interrupt` | open | Today: `const c = new AbortController(); group.spawn(provideSignal(op, c.signal)); c.abort(reason)` (pattern not yet in G2). Q-C09-01 | Does a spawn handle have `abort(reason)`, or is a caller-owned `AbortController` passed to `spawn` the pattern?; Q-C09-01 (abort handle on spawn) |
| `Effect.repeat` | package | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `Schedule.spaced` | package | `retry(op, { times: 3, delay: 250 })` / `repeat(op, { delay: 5_000 })` | Fixed delay is opt-in (R3) |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.sync` | platform | the statement itself, inside the body |  |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps

- Every Op is async, so the runSync family has no counterpart and the AsyncFiberException problem cannot occur.

---
<!-- file: web/content/docs/v3/getting-started/the-effect-type.mdx.md -->

# The Effect Type → better-effect

Upstream page: content/docs/v3/getting-started/the-effect-type.mdx

v4 equivalent: content/docs/v4/getting-started/the-effect-type.mdx

What it teaches:
- Effect is a lazy immutable description of a workflow with Success, Error, Requirements parameters
- Conceptually like a function from context to a result, but not a function
- Executed by the runtime at a single entry point; extract inferred types with helper types

Page disposition: merge: better-effect page "Writing ops" (`@better-effect/core`), section "The Op type (upstream: the Effect type, Effect<Success, Error, Requirements>)"

Target: better-effect page "Writing ops" (`@better-effect/core`), section "The Op type (upstream: the Effect type, Effect<Success, Error, Requirements>)". Reason: Same section as v4. Here the conceptual function type is literally the implementation: `(options?: { deps, signal, … }) => Promise<Result<A, E>>` (one options object, DL-136) (DL-01)

## better-effect page outline

- `Op<A, E, R>` and what the three parameters mean
- An Op is a function; calling it is running it, `run` adds signal and clock
- Extracting types: `ValueOf<typeof op>`, `ErrorOf<typeof op>`, `Deps<typeof op>` (N-C08-03)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect<Success, Error, Requirements>` | core | `Op<A, E, R>` |  |
| `Effect.Success / Effect.Error / Effect.Context` | core | `ValueOf<O>` / `ErrorOf<O>` / `Deps<O>` | N-C08-03; Success<O> and Failure<O> question is open in v4 notes |
| `Context.Tag` | not-needed | property name in the deps object (ST-09 by name only) |  |

## Notes and gaps

- The "effects are not functions" explanation disappears: they are.

---
<!-- file: web/content/docs/v3/getting-started/using-generators.mdx.md -->

# Using Generators → better-effect

Upstream page: content/docs/v3/getting-started/using-generators.mdx

v4 equivalent: content/docs/v4/getting-started/using-generators.mdx

What it teaches:
- Effect.gen gives an async/await-like syntax using generators
- yield* handles effects; failure short-circuits; control flow works; returning errors and `this` passing
- The `adapter` argument of the v3 generator form is deprecated

Page disposition: merge: better-effect page "Writing ops" (`@better-effect/core`), section "The op body (upstream: Effect.gen and yield*)"

Target: better-effect page "Writing ops" (`@better-effect/core`), section "The op body (upstream: Effect.gen and yield*)". Reason: Same section as v4; this is the center of R2 F-02 and RC-2: generators exist because async/await cannot carry typed errors; declared errors (DL-02) let us keep native await

## better-effect page outline

- `op<{ errors; deps }>('loadUser')(async ({ use, fail }) => …)`
- `await use(sub)` instead of `yield*`
- Control flow: `if`, `for`, `try/catch` inside the body
- Raising errors: `return fail(...)`; thrown Errors are defects
- Passing `this`: not needed, no generator functions
- tsconfig target / downlevelIteration: not needed

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const program = op<{ errors: NotFound; deps: { db: Db } }>('program')(async ({ use, fail, deps }) => {
  const user = await use(loadUser("1"));
  if (!user.active) return fail(new NotFound({ id: "1" }));
  return user.name;
});
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Adapter (Effect.gen(function* ($) {…}), deprecated)` | not-needed | nothing; there is no recipe |  |
| `Passing this to Effect.gen(this, …)` | not-needed | arrow function closes over deps |  |
| `Effect.either` | core | `const r = await run(op, deps, { signal })` gives `Result<A, E>`; `settle(op)` when defects matter | v3 Either is Result |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps

- `yield*` early exit semantics equal an early `return fail(...)`.

---
<!-- file: web/content/docs/v3/getting-started/why-effect.mdx.md -->

# Why Effect? → better-effect

Upstream page: content/docs/v3/getting-started/why-effect.mdx

v4 equivalent: content/docs/v4/getting-started/why-effect.mdx

What it teaches:
- Plain TypeScript hides thrown errors from signatures
- The Effect pattern: make failure and success part of the type
- Do not reinvent solutions to common problems (retries, concurrency, resources)

Page disposition: merge: better-effect page "Why better-effect"

Target: better-effect page "Why better-effect". Reason: Same argument and the same page as the v4 version; R2 section 4 supplies the "what we do differently" half

## better-effect page outline

- The problem: `throw` is invisible in the type (F-16 notes that typed errors can become fatigue, so keep it short)
- The pattern: declared errors and deps in an `Op`
- Do not reinvent: retry, scope, cache, batch exist
- Why not Effect: link to the "Migrating from Effect" page (section "Migration table") and R2 themes

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.succeed` | platform | `return value` | aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect<A, E, R>` | core | `Op<A, E, R>` |  |

## Notes and gaps

- v3 text is shorter than v4 and has no new claims; nothing dropped.

---
<!-- file: web/content/docs/v3/micro/effect-users.mdx.md -->

# Micro for Effect Users → better-effect

Upstream page: content/docs/v3/micro/effect-users.mdx

v4 equivalent: none

What it teaches:
- Same lightweight module, from the viewpoint of someone who knows Effect: main types (Micro, MicroExit, MicroCause, MicroSchedule)
- Which Effect features have Micro counterparts and which are absent (no Layer, Ref, Queue, Deferred)
- Interoperability: Micro can interleave with the full Effect runtime and run in the same program

Page disposition: platform-note: section "Micro (upstream: Micro for Effect users): there is only one size" in better-effect page "Writing ops" (`@better-effect/core`)

Target: section "Micro (upstream: Micro for Effect users): there is only one size" in better-effect page "Writing ops" (`@better-effect/core`). Reason: Same reasoning as micro/new-users: no second runtime, so nothing to migrate between; the Effect-user page adds the interop story, which is also not needed (an Op is already a function returning a Promise, R2 F-04)

## better-effect page outline

- Table: Micro type to Op equivalent
- Interop between Micro and Effect: not needed, and why that is a feature
- Package-size claims: see CC-14 proofs

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Micro / MicroExit / MicroCause / MicroSchedule` | not-needed | `Op`, `Result`, `settle` kinds, retry policy function | see micro/new-users |
| `Effect.fromMicro / Micro.runFork interop` | not-needed | nothing to bridge: both sides are async functions |  |
| `Layer, Ref, Queue, Deferred (absent in Micro)` | package | `wire`, variable, `channel`, `Promise.withResolvers()` | present in better-effect; see "Coordination primitives" |

## Use these instead



- [`p-queue`](https://www.npmjs.com/package/p-queue) (10.0.0): promise queue with concurrency and priority. covers the Queue use case without a runtime; MIT

## Notes and gaps

- The page mostly repeats new-users; one disposition covers both.

---
<!-- file: web/content/docs/v3/micro/new-users.mdx.md -->

# Micro for Effect Newcomers → better-effect

Upstream page: content/docs/v3/micro/new-users.mdx

v4 equivalent: none

What it teaches:
- Micro is a small standalone alternative to the Effect module (about 5 kB gzipped), without Layer, Ref, Queue or Deferred
- Importing Micro: named versus namespace imports and tree-shaking caveats
- The Micro type has Success, Error, Requirements parameters; creating, running, error handling, retries, timeouts, concurrency, generators, interruption, resources, and the Micro-specific Exit, Cause and Schedule

Page disposition: platform-note: section "Micro (upstream: Micro, `Effect` lite for small bundles): there is only one size" in better-effect page "Writing ops" (`@better-effect/core`)

Target: section "Micro (upstream: Micro, `Effect` lite for small bundles): there is only one size" in better-effect page "Writing ops" (`@better-effect/core`). Reason: Micro exists because Effect pulls in a fiber runtime (R2 F-07). better-effect has no runtime to avoid, so the whole module is not needed: a small Op is the same size as a big one and the core is tree-shakable per function (C-06)

## better-effect page outline

- Why Micro exists upstream (F-07); why better-effect has no lite edition
- Side-by-side: `Micro.succeed`, `fail`, `sync`, `promise`, `tryPromise`, `gen`, `run*`, `catchAll`, `retry`, `timeout`, `all`, `race`, `forkDaemon` with Op and plain JS spellings
- Imports: per-function subpath entry points, no namespace-import dilemma
- Bundle numbers: published per CC-14 rather than quoted

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Micro.Micro<A, E, R>` | core | `Op<A, E, R>` |  |
| `Micro.succeed / fail / sync / suspend` | core | `return value` / `return fail(e)` / plain call / plain function | no lifting |
| `Micro.promise / tryPromise` | core | `airlock({ classify: mapError })((signal) => p(signal))` |  |
| `Micro.gen` | core | `op<…>('loadUser')(async ({ use }) => …)` |  |
| `Micro.runPromise / runPromiseExit / runSync` | core | `unwrap(await run(op, deps))` / `run(op, deps)`; no sync run | every Op is async |
| `Micro.catchAll / catchTag / orElse` | core | `recover(op, …)` |  |
| `Micro.retry / repeat / Micro schedule` | package | `retry(op, { times, delay })`, `repeat` (Q-P03-07) |  |
| `Micro.timeout` | core | `timeout(op, ms)` via `AbortSignal.timeout` (Q-P03-04) |  |
| `Micro.all / forEach / race` | core | `all`, `race` |  |
| `MicroExit / MicroCause (Die, Fail, Interrupt)` | not-needed | `Result`, `settle(op)` kinds `failure`, `defect`, `aborted` | no cause tree (DL-27) |
| `Micro.forkDaemon / fork / Handle` | not-needed | `group.spawn(op)` inside a scope |  |
| `Micro.acquireRelease / scoped` | core | `await using` and `resource` |  |
| `Micro.provideService / Context` | core | `provide(op, { db })` |  |
| `Micro.sleep / delay` | core | `await sleep(ms)` |  |
| `Micro.interrupt / uninterruptible` | not-needed | `controller.abort()`; `shield(op)` (N-C08-02) for the uninterruptible part |  |

## Use these instead

Nothing to install for the lite edition: it is the default edition. Sarcasm quota: the upstream bundle warning is the only doc page that tells you which imports undo the page.

- [`p-limit`](https://www.npmjs.com/package/p-limit) (7.3.3): bounded concurrency for promise functions. what `all(..., { concurrency })` does if you only want that; MIT
- [`p-retry`](https://www.npmjs.com/package/p-retry) (9.0.0): retry with backoff. one function instead of a policy module; MIT

## Notes and gaps

- Both Micro pages are experimental upstream and mirror Effect, so every row has an existing mapping elsewhere; this page only needs to show them in Micro spelling for migrants.

---
<!-- file: web/content/docs/v3/observability/logging.mdx.md -->

# Logging → better-effect

Upstream page: content/docs/v3/observability/logging.mdx

v4 equivalent: content/docs/v4/observability/logging.mdx

What it teaches:
- Effect logging: log levels, annotations, log spans, minimum level from config, custom loggers, built-in loggers (string, logfmt, pretty, structured, json), combining loggers

Page disposition: platform-note: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Logging (upstream: Effect.log*, Logger, References.MinimumLogLevel): bring your own logger", upstream and platform shown side by side

Target: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Logging (upstream: Effect.log*, Logger, References.MinimumLogLevel): bring your own logger", upstream and platform shown side by side. Reason: Same as v4: no bespoke logger (CC-07); the application logger is a dep or OTel Logs (Q-C09-06 ambient logger)

## better-effect page outline

- Level calls: `logger.info(...)`
- Annotations: child logger `logger.child({ requestId })`
- Log spans: OTel span attributes
- Min level: logger option from `@better-effect/config`
- Custom and combined loggers: pino transports

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Logger.json / structured / logFmt / pretty / replace / zip` | standard | pino with `pino-pretty` or transports; JSON by default |  |
| `Logger.minimumLogLevel / withMinimumLogLevel / Config.logLevel` | standard | `pino({ level: cfg.logLevel })` |  |
| `LogLevel.Debug / Warning / None` | standard | `"debug" \| "warn" \| "silent"` |  |
| `Layer.setConfigProvider / unwrapEffect` | not-needed | construct the logger from config in `wire` |  |
| `ConfigProvider.fromMap` | package | plain object source |  |
| `Effect.either` | core | `const r = await run(op, deps, { signal })` gives `Result<A, E>`; `settle(op)` when defects matter | v3 Either is Result |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.logDebug` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.logInfo` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.logWarning` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.logError` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.logFatal` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.annotateLogs` | platform | `const log = deps.log.child({ requestId }); provide(sub, { log })` | Child-logger bindings of the logging library |
| `Effect.annotateLogsScoped` | platform | `const log = deps.log.child({ requestId }); provide(sub, { log })` | Child-logger bindings of the logging library |
| `Effect.withLogSpan` | package | `traced('step', sub)` from `@better-effect/opentelemetry` | Durations belong on spans |
| `Logger.make` | not-needed | `const log: Log = { info: (m, f) => console.log(JSON.stringify({ level: 'info', m, ...f })) }` | Nothing to construct |
| `Logger.defaultLogger` | not-needed | `console` (nothing logs unless your code does) | No default logger; nothing logs unless the app does |
| `ManagedRuntime.make` | package | `const app = wire({ config: () => config(AppConfig, envSource(process.env)), db: ({ config }: { config: Config }) => openDb(config.url) }, { onBuildFailure: 'keep' })` | Built on first call, kept while warm, not retried after a failed build because the migrated `wire` sets `{ onBuildFailure: 'keep' }` (RT-04) |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.scoped` | core | `await use(scope(async (group) => { await using conn = await open(); … }, { onExit: 'abort' }))` | LIFO disposal on success, failure and abort (CC-05) |
| `Cause.die` | platform | `throw new Error(message, { cause })` | Defects stay native throws (DL-27) |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |

## Use these instead

Upstream ships six loggers; your logger of choice already has more.

- [`pino`](https://www.npmjs.com/package/pino) (10.4.0): JSON logger. fast; takes a plain object; MIT
- [`consola`](https://www.npmjs.com/package/consola) (3.4.2): pretty console logger. level control; MIT
- [`@opentelemetry/api-logs`](https://www.npmjs.com/package/@opentelemetry/api-logs) (0.223.0): OTel Logs API. vendor-neutral emission; Apache-2.0

## Open questions

- Q-C09-06 and the `Log` interface question (reused from v4 notes).

## Notes and gaps



---
<!-- file: web/content/docs/v3/observability/metrics.mdx.md -->

# Metrics → better-effect

Upstream page: content/docs/v3/observability/metrics.mdx

v4 equivalent: content/docs/v4/observability/metrics.mdx

What it teaches:
- Counter, gauge, histogram, timer, summary, frequency; tagging metrics

Page disposition: platform-note: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Metrics (upstream: Metric.counter, gauge, histogram, summary, frequency): use the OpenTelemetry Metrics API", upstream and OTel shown side by side

Target: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Metrics (upstream: Metric.counter, gauge, histogram, summary, frequency): use the OpenTelemetry Metrics API", upstream and OTel shown side by side. Reason: Same as v4: OTel Metrics API (`meter.createCounter`, `createHistogram`, `createGauge`); optional `timed`/`counted` helpers question open in v4 notes

## better-effect page outline

- Counter: `meter.createCounter("requests").add(1, { route })`
- Gauge: `createObservableGauge` / `createGauge`
- Histogram and timer: `createHistogram` with explicit bucket advice
- Summary and frequency: histogram / counter with attribute
- Tags: attributes

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Metric.tagged / Effect.tagMetrics / tagMetricsScoped` | standard | attributes object on each `add` / `record` |  |
| `Metric.timerWithBoundaries / trackDuration` | standard | `histogram.record(performance.now() - t0, attrs)` or a `timed` helper (open) |  |
| `Effect.repeatN` | package | `repeat(op, { times: n })` |  |
| `Metric.counter` | standard | `const requests = metrics.getMeter('billing').createCounter('http.requests', { description, unit })` | Use `createUpDownCounter` where upstream's counter is not marked incremental |
| `Metric.gauge` | standard | `const size = meter.createGauge('pool.size')`; `size.record(n)` | Sync gauge |
| `Metric.histogram` | standard | `const latency = meter.createHistogram('http.duration', { unit: 'ms', advice: { explicitBucketBoundaries: [5, 10, 25, 50, 100] } })` | Boundaries via `advice` or an SDK view |
| `Metric.summary` | standard | `meter.createHistogram('http.duration', { unit: 'ms' })` and quantiles in the backend | See note on summaries |
| `Metric.frequency` | standard | `const seen = meter.createCounter('events.seen')`; `seen.add(1, { kind: event.kind })` | Counter with an attribute per value |
| `Metric.value` | standard | In tests: `exporter.getMetrics()` on the SDK's `InMemoryMetricExporter` | Application code does not read instruments back |
| `Metric.withConstantInput` | platform | `const hit = () => requests.add(1)` | A wrapper function |
| `Array.range` | platform | `Array.from({ length: end - start + 1 }, (_, i) => start + i)` |  |
| `Random.nextIntBetween` | platform | `Math.floor(Math.random() * (max - min + 1)) + min` (inclusive), or `crypto.randomInt(min, max + 1)` on Node | State whether `max` is inclusive at the call site |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Use these instead

Six metric kinds; OTel has the same ones with a standard exporter.

- [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api) (1.10.0): tracing, metrics and context API. what `traced` calls; zero lock-in; Apache-2.0
- [`@opentelemetry/sdk-node`](https://www.npmjs.com/package/@opentelemetry/sdk-node) (0.301.2): Node SDK with exporters. one setup at the composition root; Apache-2.0
- [`@prometheus-io/client`](https://www.npmjs.com/package/@prometheus-io/client) (15.1.3): Prometheus client. plain registry if not using OTel; Apache-2.0

## Open questions

- `timed(op, histogram)` / `counted(op, counter)` wrappers in `@better-effect/opentelemetry`? (reused from v4 notes).

## Notes and gaps



---
<!-- file: web/content/docs/v3/observability/supervisor.mdx.md -->

# Supervisor → better-effect

Upstream page: content/docs/v3/observability/supervisor.mdx

v4 equivalent: none (nearest: content/docs/v4/observability/tracking-fibers.mdx)

What it teaches:
- A Supervisor<A> observes the lifecycle of child fibers and yields a value summarising them
- Supervisor.track keeps a set of live child fibers; Effect.supervised applies a supervisor to a program
- Example: poll the number of running fibers on a schedule while a recursive fibonacci forks children

Page disposition: merge: better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "Watching running ops (upstream: Supervisor, Supervisor.track, Effect.supervised)"

Target: better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "Watching running ops (upstream: Supervisor, Supervisor.track, Effect.supervised)". Reason: No fibers (DL-01). What the example monitors, how many children are running, is `s.size` on a scope, plus OTel spans for lifecycle; a custom hook is not needed

## better-effect page outline

- Why supervision exists in a fiber runtime and what replaces it
- Counting live children: `scope(async s => { … s.size … }, { onExit: 'abort' })`
- Lifecycle events: `traced` spans per child (`better_effect.child.start`/`end` span events)
- Poll loop with `repeat` and `sleep`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
await scope(async (group) => {
  for (let i = 0; i < 20; i++) group.spawn(work(i));
  const timer = setInterval(() => console.log("children:", s.size), 100);
  try { /* onExit: 'join' waits for children on exit */ } finally { clearInterval(timer); }
});
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Supervisor.Supervisor` | not-needed | `s.size` on a scope | no lifecycle hook object |
| `Supervisor.track` | not-needed | `s.size` (count) or keep your own `Set` of `group.spawn(...)` handles | handles are promises |
| `Effect.supervised` | not-needed | run the work in `scope(async s => …, { onExit: 'abort' })` | supervision is the scope |
| `Fiber.status / Fiber.RuntimeFiber` | not-needed | a promise has no status; track completion with `.finally()` on the handle | no observable fiber state |
| `Effect.fork` | core | `group.spawn(op)` |  |
| `Fiber.join` | core | `await handle` |  |
| `Schedule.spaced + Effect.repeat (monitor loop)` | package | `setInterval`, or `repeat(op, { every: 100 })` with `signal` | Q-P03-07 repeat |
| `Schedule.whileInputEffect` | package | `repeat(op, { until })` (Q-P03-07) |  |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Open questions

- Is a per-child lifecycle event (start, end, failed) on `scope` wanted, e.g. `scope(fn, { onChild, onExit: 'abort' })`, or is `s.size` plus OTel spans enough? (Q-C12-02 asks a related question about span options.)

## Notes and gaps

- Supervisors are a debugging aid in a runtime that hides its fibers; R2 F-05 is the underlying complaint, and native async stacks are the answer.

---
<!-- file: web/content/docs/v3/observability/tracing.mdx.md -->

# Tracing → better-effect

Upstream page: content/docs/v3/observability/tracing.mdx

v4 equivalent: content/docs/v4/observability/tracing.mdx

What it teaches:
- Spans and traces; creating, printing and annotating spans; nesting; error capture
- Tutorial: Jaeger/Tempo, Sentry integration

Page disposition: keep: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`)

Target: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`). Reason: Same page as v4. `traced("loadUser", op)`; SDK at the composition root (C24)

## better-effect page outline

- `traced("charge", op)`
- Annotations: `span.setAttribute` through `ctx` (Q-C12-02)
- Errors: status and exception event
- Nesting: nested ops are child spans
- Console exporter, Jaeger/Tempo, Sentry OTel integration

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Tracer.layerGlobal` | not-needed | register the SDK; `@opentelemetry/api` global tracer is picked up |  |
| `Resource.layer` | standard | `resourceFromAttributes({ "service.name": … })` in the SDK |  |
| `Effect.catchAllCause` | core | `const o = await use(settle(op)); if (o.kind === "defect") …` | no cause tree (DL-27) |
| `Effect.withSpan` | package | `traced('charge', sub)` from `@better-effect/opentelemetry` | Records failure tag and status (RT-03) |
| `Effect.annotateCurrentSpan` | standard | `trace.getActiveSpan()?.setAttributes({ userId })` |  |
| `NodeSdk.layer` | standard | `const sdk = new NodeSDK({ resource, spanProcessors, metricReaders, logRecordProcessors }); sdk.start(); process.once('SIGTERM', () => void sdk.shutdown())` | One call wires traces, metrics and logs and registers cleanup. Cleanup is an explicit `await sdk.shutdown()` at the end of `main` (or `runMain`'s exit hook); the old `shutdownTimeout` is `await Promise.race([sdk.shutdown(), new Promise((r) => setTimeout(r, 3_000))])`. Who flushes at exit: Q-C24-01. `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` are read by the SDK's default detectors |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.logError` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.tap` | core | `tap(sub, (a) => audit(a))`; in a body: `const a = await use(sub); await use(audit(a))` | G2 5.2 combinators |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Layer.provide` | not-needed | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (the parameter is the wiring) | `wire` resolves by name; there is no feeding step |
| `Effect.void` | platform | `return` |  |
| `Effect.Effect` | core | `Op<A, E, R>` | G1 parity table, row 1 |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |

## Use these instead



- [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api) (1.10.0): tracing, metrics and context API. what `traced` calls; zero lock-in; Apache-2.0
- [`@opentelemetry/sdk-node`](https://www.npmjs.com/package/@opentelemetry/sdk-node) (0.301.2): Node SDK with exporters. one setup at the composition root; Apache-2.0
- [`@sentry/node`](https://www.npmjs.com/package/@sentry/node) (11.20.0): Sentry with OpenTelemetry. receives OTel spans; MIT

## Open questions

- Q-C24-01..03 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/onboarding.mdx.md -->

# Onboarding → better-effect

Upstream page: content/docs/v3/onboarding.mdx

v4 equivalent: content/docs/v4/onboarding.mdx

What it teaches:
- Pitch: typed data but untyped programs, and the Effect type as the single building block
- An out-of-the-box capability grid (typed errors, concurrency, resources, observability, schema and more)
- A learning path through the docs in order, and a note on use with AI tooling

Page disposition: merge: better-effect page "Welcome" (docs landing), merged with the v4 conversion

Target: better-effect page "Welcome" (docs landing), merged with the v4 conversion. Reason: Landing and learning-path page: carries the pitch. The honest version cites R2: what is kept (typed errors, deps, structured concurrency) and what is dropped (second runtime, generators, Scala vocabulary)

## better-effect page outline

- Why better-effect: programs whose signatures say what can fail and what they need (QG-01)
- One building block: the `Op`, an async function
- Out of the box: map capability to package (core, schedule, cache, otel, schema, stream)
- Learning path: Writing ops, Errors, Dependencies and wiring, Concurrency and cancellation, Resources and cleanup, Retry and repeat, Testing
- Built for the AI era: CC-12

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.gen` | core | `op<…>('loadUser')(async ({ use }) => …)` | landing-page snippet |
| `Effect.succeed` | platform | `return value` | aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` |  |

## Notes and gaps

- Programs-as-values pitch is dropped on purpose: an Op is a function, so lazy by construction, with no interpreter to explain.

---
<!-- file: web/content/docs/v3/platform/command.mdx.md -->

# Command → better-effect

Upstream page: content/docs/v3/platform/command.mdx

v4 equivalent: none (v4 platform pages: file-system, path, terminal, introduction; no command page)

What it teaches:
- @effect/platform Command builds a description of a process (name, args, env) that does nothing until an executor runs it
- Run and collect output as string, lines, stream, or stream of lines; exit code only
- Custom environment, feeding stdin, getting a running process with exit code and streams, piping stdout to the parent process

Page disposition: platform-note: better-effect page "Files, paths and terminals: use the runtime", section "Commands (upstream: Command, CommandExecutor)", upstream operation and `node:child_process` side by side

Target: better-effect page "Files, paths and terminals: use the runtime", section "Commands (upstream: Command, CommandExecutor)", upstream operation and `node:child_process` side by side. Reason: C30 decided process is platform: `spawn` / `promisify(execFile)` with the op`s `signal` and argument arrays, failure tag `CommandFailed`, port `Exec` in deps; Q-C30-01 (node helper or recipe) stays open

## better-effect page outline

- Describing a command: an object `{ file, args, env, cwd }` or just the call
- Run and collect: `execFile` promisified, `stdout` as string; lines via `.split("\n")`; stream via `spawn(...).stdout` (Web stream with `Readable.toWeb`)
- Exit code: the `code` on error or `"close"` event
- Env: `{ env: { ...process.env, X: "1" } }`
- stdin: `child.stdin.end(input)`
- Pipe to parent: `child.stdout.pipe(process.stdout)` or `stdio: "inherit"`
- Typed failure `CommandFailed { file, code, signal, stderr }`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);
const ls = (dir: string) => airlock({ classify: (cause) => new CommandFailed({ file: "ls", cause }) })(async (signal) => (await run("ls", ["-al", dir], { signal })).stdout);
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Command.make("ls", "-al")` | platform | `execFile("ls", ["-al"])` or `spawn("ls", ["-al"])` | argument arrays, never shell strings |
| `CommandExecutor / Command.string` | platform | `(await promisify(execFile)(file, args, { signal })).stdout` | `signal` from the op context |
| `Command.lines` | platform | `stdout.split("\n")` |  |
| `Command.stream / streamLines` | platform | `Readable.toWeb(child.stdout)`; for lines `splitLines` from `@better-effect/stream` (N-C18-01) |  |
| `Command.exitCode` | platform | `child.on("close", (code) => …)` or the `code` of the rejection |  |
| `Command.env` | platform | `{ env: { ...process.env, FOO: "bar" } }` option |  |
| `Command.runInShell` | platform | `{ shell: true }` option; only when a shell string is unavoidable (then quote with `shell-quote`) | dangerous by default |
| `Command.feed` | platform | `child.stdin.end(text)` |  |
| `Command.start (Process: exitCode, stdout, stderr)` | platform | `const child = spawn(file, args, { signal })` with `child.stdout` / `child.stderr` |  |
| `Command.stdout("inherit")` | platform | `{ stdio: "inherit" }` |  |
| `NodeContext.layer` | not-needed | nothing to provide; Node built-ins are imported |  |
| `Effect.scoped (kill process on scope exit)` | platform | `signal` aborts the child (`spawn` option); tie it to the scope signal |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.flatMap` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |

## Use these instead

Upstream wraps a process in a lazy description, an executor and a layer. `child_process` was already a function.

- [`execa`](https://www.npmjs.com/package/execa) (10.2.1): nicer child process API with promises and streams. honours `cancelSignal`; MIT
- [`tinyexec`](https://www.npmjs.com/package/tinyexec) (1.4.0): minimal process spawner. small, abortable; MIT
- [`nano-spawn`](https://www.npmjs.com/package/nano-spawn) (3.0.0): tiny spawn wrapper. zero dependency alternative; MIT

## Open questions

- Q-C30-01 (reused): the process-main recipe (`airlocks/main.ts`) process helper (`exec` returning an Op with `CommandFailed`) or only this recipe?

## Notes and gaps

- `NodeRuntime.runMain` appears in the examples; see "Running ops" (runMain, adapter-node).

---
<!-- file: web/content/docs/v3/platform/file-system.mdx.md -->

# FileSystem → better-effect

Upstream page: content/docs/v3/platform/file-system.mdx

v4 equivalent: content/docs/v4/platform/file-system.mdx

What it teaches:
- FileSystem service: read, write, stat, directories; mocking with layerNoop

Page disposition: platform-note: better-effect page "Files, paths and terminals: use the runtime", section "Files (upstream: FileSystem service)", upstream operation and `node:fs/promises` call side by side

Target: better-effect page "Files, paths and terminals: use the runtime", section "Files (upstream: FileSystem service)", upstream operation and `node:fs/promises` call side by side. Reason: Same as v4; `FsError` helper open (Q-C09-03)

## better-effect page outline

- `readFile`, `writeFile`, `readdir`, `stat`, `mkdir`, `rm`
- Mocking: a `Fs` port in deps with a fake
- Typed failure via `airlock` mapping `ENOENT`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const read = (path: string) => airlock({ classify: (cause) => new FsError({ path, cause }) })((signal) => readFile(path, { encoding: "utf8", signal }));
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `NodeContext.layer` | not-needed | nothing to provide |  |
| `FileSystem.FileSystem` | platform | `node:fs/promises` module, or a narrow port interface you declare in deps | No library-owned interface (CC-03) |
| `FileSystem.layerNoop` | package | `@better-effect/test` `fakeDeps({ files: fake })` passed to `run` | No layers |
| `NodeRuntime.runMain` | new-in-be | `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. `disableErrorReporting` → the `report` option; `teardown` → `exitCode` / `onShutdown` (names are the open item recorded in P02 `platform/runtime.mdx`). Setting `process.exitCode` instead of calling `process.exit()` lets pending output flush, which is the behaviour upstream approximates by exiting only when it must. Whether this one function is the tested entry point for Bun and Deno too is Q-C33-01; what failure metadata reaches it is Q-C11-04; who flushes telemetry is Q-C24-01 |
| `Effect.die` | platform | `throw new Error('unreachable', { cause })` | Defects are native throws |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Use these instead



- [`env-paths`](https://www.npmjs.com/package/env-paths) (4.0.0): config/cache dirs. MIT

## Open questions

- Q-C09-03 (reused): ship `FsError` and `fsOp`?

## Notes and gaps



---
<!-- file: web/content/docs/v3/platform/introduction.mdx.md -->

# Platform Introduction → better-effect

Upstream page: content/docs/v3/platform/introduction.mdx

v4 equivalent: content/docs/v4/platform/introduction.mdx

What it teaches:
- @effect/platform: cross-platform abstractions for files, paths, terminals, commands, key-value, runtime
- Stable and unstable modules; installation; Node, Deno, Bun entry points

Page disposition: platform-note: better-effect page "Files, paths and terminals: use the runtime" (upstream: Effect Platform, @effect/platform-node, -bun, -browser), runtime built-ins shown side by side

Target: better-effect page "Files, paths and terminals: use the runtime" (upstream: Effect Platform, @effect/platform-node, -bun, -browser), runtime built-ins shown side by side. Reason: Same as v4: use `node:fs/promises`, `node:path`, `readline`, `child_process`; Bun and Deno are node-compatible

## better-effect page outline

- Module-by-module table
- Entry points: `runMain`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `NodeContext.layer` | not-needed | nothing to provide |  |
| `@effect/platform-node / -bun / -browser` | not-needed | import `node:*` built-ins; Bun/Deno node-compat |  |
| `Stable vs unstable modules` | not-needed | built-ins carry platform stability |  |
| `Path.Path` | platform | `typeof import('node:path')` if a type is ever needed | The module is the interface |
| `NodeRuntime.runMain` | new-in-be | `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. `disableErrorReporting` → the `report` option; `teardown` → `exitCode` / `onShutdown` (names are the open item recorded in P02 `platform/runtime.mdx`). Setting `process.exitCode` instead of calling `process.exit()` lets pending output flush, which is the behaviour upstream approximates by exiting only when it must. Whether this one function is the tested entry point for Bun and Deno too is Q-C33-01; what failure metadata reaches it is Q-C11-04; who flushes telemetry is Q-C24-01 |
| `BunRuntime.runMain` | new-in-be | `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); process.once('SIGTERM', () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. `disableErrorReporting` → the `report` option; `teardown` → `exitCode`/`onShutdown` (names are the open item recorded in P02 `platform/runtime.mdx`). Whether `runMain` is tested and documented for Bun and Deno is Q-C33-01 |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |

## Use these instead



- [`env-paths`](https://www.npmjs.com/package/env-paths) (4.0.0): OS dirs. tiny; MIT
- [`execa`](https://www.npmjs.com/package/execa) (10.2.1): processes. promise API; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/platform/key-value-store.mdx.md -->

# KeyValueStore → better-effect

Upstream page: content/docs/v3/platform/key-value-store.mdx

v4 equivalent: none (v4 persistence KeyValueStore mapped in API batch C25)

What it teaches:
- A KeyValueStore service with get, getUint8Array, set, remove, clear, size, modify, has, isEmpty and forSchema
- Two built-in layers: in-memory and file-system
- SchemaStore stores typed values by encoding to JSON and decoding with a schema

Page disposition: platform-note: better-effect page "Files, paths and terminals: use the runtime", section "Key-value storage (upstream: KeyValueStore, KeyValueStore.layerMemory, layerFileSystem, forSchema)": a `KeyValueStore` port in deps, with Keyv as the library

Target: better-effect page "Files, paths and terminals: use the runtime", section "Key-value storage (upstream: KeyValueStore, KeyValueStore.layerMemory, layerFileSystem, forSchema)": a `KeyValueStore` port in deps, with Keyv as the library. Reason: C25 convention: KV is an app-owned port in deps (`KeyValueStore { get, set(key, value, ttlMs?), delete }`) or a Keyv instance; Q-C25-01 asks whether the port type is exported

## better-effect page outline

- Port: `type KeyValueStore = { get(key): Promise<string | undefined>; set(key, value, ttlMs?): Promise<void>; delete(key): Promise<void> }`
- In-memory store for tests: a `Map` wrapper
- File store: Keyv with a file recipe, or `node:fs/promises` JSON
- Typed values: `decode(schema)(JSON.parse(raw))` wrapper, Q-C25-01
- `modify`: read, compute, write inside one `semaphore(1)`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const memoryKeyValueStore = (): KeyValueStore => {
  const m = new Map<string, string>();
  return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } };
};
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `KeyValueStore.KeyValueStore (service)` | platform | `deps: { store: KeyValueStore }` |  |
| `get / getUint8Array` | platform | `await store.get(key)`; bytes via base64 or a binary store | Uint8Array: Buffer spelling per C17 note |
| `set` | platform | `await store.set(key, value)` |  |
| `remove` | platform | `await store.delete(key)` |  |
| `clear / size / isEmpty` | platform | Keyv `clear()`; size by key listing in the backing store | not in the minimal port |
| `has` | platform | `(await store.get(key)) !== undefined` |  |
| `modify / modifyUint8Array` | platform | `const g = semaphore(1); await using _ = await g.acquire(); await store.set(k, f(await store.get(k)))` | `semaphore` from `@better-effect/sync` |
| `forSchema / SchemaStore` | standard | `const raw = await store.get(k); raw === undefined ? undefined : await use(decode(UserSchema)(JSON.parse(raw)))` | Q-C11-09 for typed store failures |
| `layerMemory` | platform | `memoryKeyValueStore()` in `wire` and `fakeDeps` |  |
| `layerFileSystem` | out-of-scope | Keyv with `keyv-file`-style recipe or a JSON file store | pick after checking licences; recipe: airlocks/ (recipe name open; no row in recipes-plan §2) (Q-P3-18 open: disposition word) |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |

## Use these instead



- [`keyv`](https://www.npmjs.com/package/keyv) (6.1.0): uniform key-value interface with many stores. tiny API matches the `KeyValueStore` port; MIT
- [`ioredis`](https://www.npmjs.com/package/ioredis) (6.1.0): Redis client when the store is Redis. plain promises; MIT
- [`immer`](https://www.npmjs.com/package/immer) (11.2.13): not for KV, for modify-style updates on plain objects. `produce` replaces update callbacks; MIT

## Open questions

- Q-C25-01 (reused): export a general `KeyValueStore` port type (the same shape as the memo store port, Q-C11-03)?

## Notes and gaps

- The Uint8Array variants of the upstream interface exist because a service cannot be generic over storage; with a port you decide per project.

---
<!-- file: web/content/docs/v3/platform/path.mdx.md -->

# Path → better-effect

Upstream page: content/docs/v3/platform/path.mdx

v4 equivalent: content/docs/v4/platform/path.mdx

What it teaches:
- Path service: join, resolve, basename and the like

Page disposition: platform-note: better-effect page "Files, paths and terminals: use the runtime", section "Paths (upstream: Path service)", upstream operation and `node:path` call side by side

Target: better-effect page "Files, paths and terminals: use the runtime", section "Paths (upstream: Path service)", upstream operation and `node:path` call side by side. Reason: Same as v4

## better-effect page outline

- `path.join`, `resolve`, `basename`, `extname`, `fromFileUrl` via `fileURLToPath`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `NodeContext.layer` | not-needed | nothing to provide |  |
| `Path.Path` | platform | `typeof import('node:path')` if a type is ever needed | The module is the interface |
| `NodeRuntime.runMain` | new-in-be | `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. `disableErrorReporting` → the `report` option; `teardown` → `exitCode` / `onShutdown` (names are the open item recorded in P02 `platform/runtime.mdx`). Setting `process.exitCode` instead of calling `process.exit()` lets pending output flush, which is the behaviour upstream approximates by exiting only when it must. Whether this one function is the tested entry point for Bun and Deno too is Q-C33-01; what failure metadata reaches it is Q-C11-04; who flushes telemetry is Q-C24-01 |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |

## Notes and gaps



---
<!-- file: web/content/docs/v3/platform/platformlogger.mdx.md -->

# PlatformLogger → better-effect

Upstream page: content/docs/v3/platform/platformlogger.mdx

v4 equivalent: content/docs/v4/platform/platformlogger.mdx

What it teaches:
- PlatformLogger.toFile writes a logger output to a file

Page disposition: platform-note: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Logging to a file (upstream: PlatformLogger, Logger.toFile)", upstream and logger-library way side by side

Target: better-effect page "Observability with OpenTelemetry" (`@better-effect/opentelemetry`), section "Logging to a file (upstream: PlatformLogger, Logger.toFile)", upstream and logger-library way side by side. Reason: Same as v4: `pino.destination("app.log")` or a transport

## better-effect page outline

- `pino(pino.destination({ dest: "app.log", sync: false }))`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Logger.logfmtLogger / prettyLoggerDefault / replaceScoped / zip` | standard | pino transports |  |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.map` | core | `map(sub, f)`; in a body: `f(await use(sub))` | G2 5.2 combinators |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Layer.provide` | not-needed | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (the parameter is the wiring) | `wire` resolves by name; there is no feeding step |
| `Logger.defaultLogger` | not-needed | `console` (nothing logs unless your code does) | No default logger; nothing logs unless the app does |
| `NodeFileSystem.layer` | platform | `const text = await readFile(path, { encoding: 'utf8', signal })` from `node:fs/promises`; temp dir with cleanup: `const dir = await mkdtemp(join(tmpdir(), 'job-')); try { … } finally { await rm(dir, { recursive: true, force: true }) }`; watch: `for await (const ev of watch(dir, { signal })) { … }` | In an op: `airlock({ classify: toFsError })((signal) => readFile(p, { signal }))` with `e.code === 'ENOENT'` mapped to a `NamedError` `FileNotFound`. Whether the process-main recipe (`airlocks/main.ts`) ships pre-lifted fs ops and an `FsError` is the already-open Q-C09-03. A test fake: `fakeDeps<{ fs: Pick<typeof import('node:fs/promises'), 'readFile'> }>(…)`. `await using dir = await mkdtempDisposable(…)` on Node 24+ (runtime floor is Node ≥ 24, DL-36) |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |

## Use these instead



- [`pino`](https://www.npmjs.com/package/pino) (10.4.0): file destination and transports. built in; MIT
- [`winston`](https://www.npmjs.com/package/winston) (3.19.0): file transport. alternative; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/platform/runtime.mdx.md -->

# Runtime (platform) → better-effect

Upstream page: content/docs/v3/platform/runtime.mdx

v4 equivalent: content/docs/v4/platform/runtime.mdx

What it teaches:
- runMain: entry point that handles signals and exit codes; options

Page disposition: merge: better-effect page "Running ops" (`@better-effect/core`), section "runMain for processes (upstream: NodeRuntime.runMain, BunRuntime.runMain)"

Target: better-effect page "Running ops" (`@better-effect/core`), section "runMain for processes (upstream: NodeRuntime.runMain, BunRuntime.runMain)". Reason: Same as v4: `runMain` in the process-main recipe (`airlocks/main.ts`) (accepted from pages)

## better-effect page outline

- `runMain(op, deps, { teardown })`
- Exit code on failure/defect
- SIGINT/SIGTERM abort

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `NodeRuntime.runMain` | new-in-be | `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. `disableErrorReporting` → the `report` option; `teardown` → `exitCode` / `onShutdown` (names are the open item recorded in P02 `platform/runtime.mdx`). Setting `process.exitCode` instead of calling `process.exit()` lets pending output flush, which is the behaviour upstream approximates by exiting only when it must. Whether this one function is the tested entry point for Bun and Deno too is Q-C33-01; what failure metadata reaches it is Q-C11-04; who flushes telemetry is Q-C24-01 |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |

## Notes and gaps



---
<!-- file: web/content/docs/v3/platform/terminal.mdx.md -->

# Terminal → better-effect

Upstream page: content/docs/v3/platform/terminal.mdx

v4 equivalent: content/docs/v4/platform/terminal.mdx

What it teaches:
- Terminal service: display, readLine, columns; number guessing example

Page disposition: platform-note: better-effect page "Files, paths and terminals: use the runtime", section "Terminal I/O (upstream: Terminal service)", upstream and `node:readline/promises` side by side

Target: better-effect page "Files, paths and terminals: use the runtime", section "Terminal I/O (upstream: Terminal service)", upstream and `node:readline/promises` side by side. Reason: Same as v4

## better-effect page outline

- `readline/promises` `question`, `process.stdout.write`, `process.stdout.columns`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Terminal.QuitException` | platform | `rl.on("close")` or `AbortError` from `question({ signal })` |  |
| `NodeTerminal.layer` | not-needed | nothing to provide |  |
| `Terminal.Terminal` | platform | `interface Term { readLine(prompt: string, signal: AbortSignal): Promise<string>; write(text: string): void }` declared in `deps` | A port you own, backed by `node:readline/promises` |
| `NodeRuntime.runMain` | new-in-be | `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. `disableErrorReporting` → the `report` option; `teardown` → `exitCode` / `onShutdown` (names are the open item recorded in P02 `platform/runtime.mdx`). Setting `process.exitCode` instead of calling `process.exit()` lets pending output flush, which is the behaviour upstream approximates by exiting only when it must. Whether this one function is the tested entry point for Bun and Deno too is Q-C33-01; what failure metadata reaches it is Q-C11-04; who flushes telemetry is Q-C24-01 |
| `Random.nextIntBetween` | platform | `Math.floor(Math.random() * (max - min + 1)) + min` (inclusive), or `crypto.randomInt(min, max + 1)` on Node | State whether `max` is inclusive at the call site |
| `Option.isNone` | platform | `x === undefined` | Operator; narrows |
| `Option.some` | platform | `value` | The value is the "some" |
| `Option.none` | platform | `undefined` | Literal |
| `Effect.suspend` | not-needed | nothing to write: an op does not run until called | Already lazy |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.Effect` | core | `Op<A, E, R>` | G1 parity table, row 1 |

## Use these instead



- [`@clack/prompts`](https://www.npmjs.com/package/@clack/prompts) (1.9.0): pretty prompts. MIT
- [`@inquirer/prompts`](https://www.npmjs.com/package/@inquirer/prompts) (8.8.1): interactive prompts. MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/requirements-management/default-services.mdx.md -->

# Default Services → better-effect

Upstream page: content/docs/v3/requirements-management/default-services.mdx

v4 equivalent: content/docs/v4/requirements-management/default-services.mdx

What it teaches:
- Built-in services Clock, Console, Random, ConfigProvider, Tracer; overriding with withClock etc.

Page disposition: merge: better-effect page "Writing ops" (`@better-effect/core`), section "Ambient context: now, sleep, signal (upstream: default services Clock, Console, Random, ConfigProvider, Tracer)"

Target: better-effect page "Writing ops" (`@better-effect/core`), section "Ambient context: now, sleep, signal (upstream: default services Clock, Console, Random, ConfigProvider, Tracer)". Reason: Same as v4: `now`/`sleep` ambient (CC-04); console and config are plain deps; random is Q-C10-05

## better-effect page outline

- Override per run: `run(op, deps, { clock })`
- Console: `console.log` or logger dep
- Tracer: OTel provider

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.withClock / withClockScoped` | core | `run(op, deps, { clock: fakeClock })` |  |
| `Effect.withConsole / withConsoleScoped` | platform | pass a logger/console in deps |  |
| `Effect.withRandom / withRandomScoped / Random.make` | open | Q-C10-05 ambient random |  |
| `Effect.withConfigProvider / Scoped` | core | different config source |  |
| `Effect.withTracerScoped` | standard | register a tracer provider |  |
| `Effect.with*Scoped` | not-needed | no scoped overrides; per-run options |  |
| `Clock.currentTimeMillis` | core | `now()` | R3 mapping |
| `Random.next` | platform | `Math.random()` | Float in [0, 1) |
| `Effect.withTracer` | standard | `trace.getTracer('my-service')` (OpenTelemetry API); swap providers with `trace.setGlobalTracerProvider` in tests | CC-07 |
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Open questions

- Q-C10-05 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/requirements-management/layer-memoization.mdx.md -->

# Layer Memoization → better-effect

Upstream page: content/docs/v3/requirements-management/layer-memoization.mdx

v4 equivalent: content/docs/v4/requirements-management/layer-memoization.mdx

What it teaches:
- Layers are memoized when provided globally; fresh versions; no memoization when provided locally; manual memoize

Page disposition: merge: better-effect page "Dependencies and wiring" (`@better-effect/core`, `@better-effect/wire`), section "Each factory runs once (upstream: layer memoization, Layer.fresh, MemoMap)"

Target: better-effect page "Dependencies and wiring" (`@better-effect/core`, `@better-effect/wire`), section "Each factory runs once (upstream: layer memoization, Layer.fresh, MemoMap)". Reason: Same as v4: `wire` builds each factory once per container; a second container is the fresh version

## better-effect page outline

- One `wire` call = one instance per entry
- Need another instance: call `wire` again or make a factory function
- No local-vs-global distinction

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Layer.memoize` | not-needed | `wire` already does it; or `lazy(() => build())` |  |
| `Context.Tag` | not-needed | property name in the deps object (ST-09 by name only) |  |
| `Layer.fresh` | not-needed | `wire({ dbA: () => openDb(), dbB: () => openDb() })`, or call `wire` twice | Sharing is per call, so "fresh" is explicit |
| `Layer.merge` | platform | `wire({ ...infra, ...repos })` | Same |
| `Layer.provide` | not-needed | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (the parameter is the wiring) | `wire` resolves by name; there is no feeding step |
| `Layer.effect` | package | `wire({ name: async (deps) => … })`; return a disposable for cleanup | Typed failure depends on Q-C09-04 |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.scoped` | core | `await use(scope(async (group) => { await using conn = await open(); … }, { onExit: 'abort' }))` | LIFO disposal on success, failure and abort (CC-05) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.tap` | core | `tap(sub, (a) => audit(a))`; in a body: `const a = await use(sub); await use(audit(a))` | G2 5.2 combinators |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Notes and gaps



---
<!-- file: web/content/docs/v3/requirements-management/layers.mdx.md -->

# Managing Layers → better-effect

Upstream page: content/docs/v3/requirements-management/layers.mdx

v4 equivalent: content/docs/v4/requirements-management/layers.mdx

What it teaches:
- Dependency graph design, avoiding requirement leakage
- Creating layers (config, logger, database), merging, composing, providing to effects
- Layer to effect, tapping, error handling, Effect.Service generated layers, test mocking, Effect.Service vs Context.Tag

Page disposition: keep: better-effect page "Dependencies and wiring" (`@better-effect/core`, `@better-effect/wire`), part two "The composition root: wire and lazy"

Target: better-effect page "Dependencies and wiring" (`@better-effect/core`, `@better-effect/wire`), part two "The composition root: wire and lazy". Reason: Same as v4 layers page; v3 adds Effect.Service and generated layers (`Default`, `DefaultWithoutDependencies`), which are not needed

## better-effect page outline

- Entries as factories
- Order by dependency; `wire` resolves
- Errors during construction: reject at startup (open in v4 notes)
- Test: `fakeDeps`
- No requirement leakage: deps typed per op

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.Service / Context.Tag` | not-needed | a plain deps type: `deps: { db: Db }`; implementation is any object | no tag class, CC-03 / C-07 |
| `Cache.Default / DefaultWithoutDependencies` | not-needed | a factory in `wire` |  |
| `Layer.catchAll / Layer.orElse` | not-needed | try/catch inside the factory |  |
| `Config.of / Config.string` | standard | validator field |  |
| `Effect.catchAll` | core | `recover(op, (e) => …)`; both outcomes at once: `settle(op)` | v4 name: catch; see "Errors" |
| `Effect.catchAllCause` | core | `const o = await use(settle(op)); if (o.kind === "defect") …` | no cause tree (DL-27) |
| `Layer.Layer` | package | `@better-effect/wire` factory entry `(deps) => service \\| Promise<service>` inside `wire({…})` | No layer type; the factory map is the composition root (CC-03) |
| `Layer.effect` | package | `wire({ name: async (deps) => … })`; return a disposable for cleanup | Typed failure depends on Q-C09-04 |
| `Layer.succeed` | package | `wire({ name: () => value })` | Constant factory |
| `Layer.merge` | platform | `wire({ ...infra, ...repos })` | Same |
| `Layer.provide` | not-needed | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (the parameter is the wiring) | `wire` resolves by name; there is no feeding step |
| `Layer.provideMerge` | not-needed | `wire({ db: () => openDb(), users: ({ db }: { db: Db }) => makeUsers(db) })` (both stay in the result) | Every built dep stays in the result unless the type you export omits it |
| `Layer.launch` | package | `await using deps = await wire({…}); await aborted(signal)` in the entry point | Keep-alive is waiting on the process signal; a tiny `aborted(signal)` promise helper is one line |
| `Layer.tap` | platform | `wire({ db: async () => { const db = await openDb(); console.log('db ready'); return db; } })` | Ordinary code |
| `Layer.tapError` | platform | `wire({ db: async () => { try { return await openDb(); } catch (e) { console.error(e); throw e; } } })` | Shape depends on Q-C09-04 |
| `FileSystem.FileSystem` | platform | `node:fs/promises` module, or a narrow port interface you declare in deps | No library-owned interface (CC-03) |
| `FileSystem.layerNoop` | package | `@better-effect/test` `fakeDeps({ files: fake })` passed to `run` | No layers |
| `NodeFileSystem.layer` | platform | `const text = await readFile(path, { encoding: 'utf8', signal })` from `node:fs/promises`; temp dir with cleanup: `const dir = await mkdtemp(join(tmpdir(), 'job-')); try { … } finally { await rm(dir, { recursive: true, force: true }) }`; watch: `for await (const ev of watch(dir, { signal })) { … }` | In an op: `airlock({ classify: toFsError })((signal) => readFile(p, { signal }))` with `e.code === 'ENOENT'` mapped to a `NamedError` `FileNotFound`. Whether the process-main recipe (`airlocks/main.ts`) ships pre-lifted fs ops and an `FsError` is the already-open Q-C09-03. A test fake: `fakeDeps<{ fs: Pick<typeof import('node:fs/promises'), 'readFile'> }>(…)`. `await using dir = await mkdtempDisposable(…)` on Node 24+ (runtime floor is Node ≥ 24, DL-36) |
| `Effect.acquireRelease` | core | `await using conn = await use(resource(connect, (c) => c.close()))` | G1 parity table |
| `Effect.addFinalizer` | platform | `await using stack = new AsyncDisposableStack(); stack.defer(() => cleanup())` |  |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.provideService` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | G1 parity table, row 1 |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Random.nextInt` | platform | `crypto.getRandomValues(new Uint32Array(1))[0]` | Q-C10-05 only concerns ambient/seeded random |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/requirements-management/services.mdx.md -->

# Managing Services → better-effect

Upstream page: content/docs/v3/requirements-management/services.mdx

v4 equivalent: content/docs/v4/requirements-management/services.mdx

What it teaches:
- Services via Context.Tag: creating, using, providing implementations, extracting types, multiple, optional, with dependencies

Page disposition: keep: better-effect page "Dependencies and wiring" (`@better-effect/core`, `@better-effect/wire`)

Target: better-effect page "Dependencies and wiring" (`@better-effect/core`, `@better-effect/wire`). Reason: Same page as v4; v3 spells services with Context.Tag classes; ours is a deps type

## better-effect page outline

- Declare `deps: { db: Db }`
- Use `deps.db`
- Provide: `run(op, { db })`
- Multiple services: object properties
- Optional: optional property `deps.cache?`
- Services with dependencies: factories in `wire`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Context.Tag` | not-needed | property name in the deps object (ST-09 by name only) |  |
| `Effect.serviceOption` | core | `deps.cache` typed optional |  |
| `Random.pipe` | not-needed | plain call |  |
| `Context.add` | platform | spread `{ ...deps, cache }` |  |
| `Context.empty` | platform | `{}` |  |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.provideService` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.sync` | platform | the statement itself, inside the body |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Option.isNone` | platform | `x === undefined` | Operator; narrows |
| `Effect.Effect` | core | `Op<A, E, R>` | G1 parity table, row 1 |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/resource-management/introduction.mdx.md -->

# Resource Management Introduction → better-effect

Upstream page: content/docs/v3/resource-management/introduction.mdx

v4 equivalent: content/docs/v4/resource-management/introduction.mdx

What it teaches:
- ensuring, onExit, onError, acquireUseRelease for finalization

Page disposition: merge: better-effect page "Resources and cleanup" (`@better-effect/core` + `using`), section "Cleanup that always runs (upstream: Effect.ensuring, onExit, onError, acquireUseRelease)"

Target: better-effect page "Resources and cleanup" (`@better-effect/core` + `using`), section "Cleanup that always runs (upstream: Effect.ensuring, onExit, onError, acquireUseRelease)". Reason: Same as v4: `try/finally`, `await using`, `settle`

## better-effect page outline

- finally
- `await using`
- On failure only: `settle` kind check; Q on `release(value, outcome)`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Exit.getOrElse` | platform | `r.kind === 'ok' ? r.value : fallback` |  |
| `Effect.ensuring` | platform | `try { return await use(sub) } finally { await cleanup() }` |  |
| `Effect.onExit` | core | `const o = await use(settle(sub)); await report(o)` then continue with `o` | `onExitPrimitive` is the interpreter-level form of the same thing |
| `Effect.onError` | core | `const o = await use(settle(sub)); if (o.kind === 'failure' \|\| o.kind === 'defect') await cleanup(o)` |  |
| `Effect.acquireUseRelease` | platform | `await using dir = await tempDir(); return work(dir.path)` | R3 mapping |
| `Effect.die` | platform | `throw new Error('unreachable', { cause })` | Defects are native throws |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.interrupt` | platform | `controller.abort(reason)` from outside; inside a body `signal.throwIfAborted()` | CC-02 |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Effect.tryPromise` | core | `airlock({ classify: (cause) => new AwsCallFailed({ cause }), retry: false })((signal) => client.send(cmd, { abortSignal: signal }))` (`retry: false` keeps Effect's no-retry behaviour; new code gets the airlock default retry only for errors flagged `transient`, DL-54) | R3 mapping |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/resource-management/scope.mdx.md -->

# Scope → better-effect

Upstream page: content/docs/v3/resource-management/scope.mdx

v4 equivalent: content/docs/v4/resource-management/scope.mdx

What it teaches:
- Scope: addFinalizer, manual create/close, acquireRelease, sequencing

Page disposition: keep: better-effect page "Resources and cleanup" (`@better-effect/core` + `using`)

Target: better-effect page "Resources and cleanup" (`@better-effect/core` + `using`). Reason: Same page as v4

## better-effect page outline

- `await using stack = new AsyncDisposableStack()`
- `stack.defer(fn)`
- `resource(acquire, release)`
- LIFO release; manual close = `await stack.disposeAsync()`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Scope.extend` | not-needed | pass the stack or scope handle to the function |  |
| `Effect.either` | core | `const r = await run(op, deps, { signal })` gives `Result<A, E>`; `settle(op)` when defects matter | v3 Either is Result |
| `Effect.acquireRelease` | core | `await using conn = await use(resource(connect, (c) => c.close()))` | G1 parity table |
| `Effect.addFinalizer` | platform | `await using stack = new AsyncDisposableStack(); stack.defer(() => cleanup())` |  |
| `Effect.scoped` | core | `await use(scope(async (group) => { await using conn = await open(); … }, { onExit: 'abort' }))` | LIFO disposal on success, failure and abort (CC-05) |
| `Scope.make` | platform | `await using stack = new AsyncDisposableStack()` | Or `scope(async (group) => …, { onExit: 'abort' })` when children are spawned |
| `Scope.addFinalizer` | platform | `stack.defer(async () => { await conn.close(); })` | Or `await using conn = …` when the value is disposable |
| `Scope.close` | platform | Leave the `await using` block, or `await stack.disposeAsync()` |  |
| `Exit.isFailure` | core | `result.kind !== 'ok'` | Same |
| `Exit.succeed` | core | `ok(value)` | Result constructor (G2 5.2 result block) |
| `Exit.void` | core | `ok(undefined)` | No dedicated constant |
| `Layer.effect` | package | `wire({ name: async (deps) => … })`; return a disposable for cleanup | Typed failure depends on Q-C09-04 |
| `Layer.mergeAll` | platform | Object spread of factory maps: `wire({ ...infra, ...repos })` | Building runs independent factories concurrently |
| `Data.TaggedError` | core | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |
| `Effect.interrupt` | platform | `controller.abort(reason)` from outside; inside a body `signal.throwIfAborted()` | CC-02 |
| `Effect.tryPromise` | core | `airlock({ classify: (cause) => new AwsCallFailed({ cause }), retry: false })((signal) => client.send(cmd, { abortSignal: signal }))` (`retry: false` keeps Effect's no-retry behaviour; new code gets the airlock default retry only for errors flagged `transient`, DL-54) | R3 mapping |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.provideService` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.tap` | core | `tap(sub, (a) => audit(a))`; in a body: `const a = await use(sub); await use(audit(a))` | G2 5.2 combinators |
| `Effect.void` | platform | `return` |  |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | G1 parity table, row 1 |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Open questions

- C-02 vs native `using` on Node 24 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/runtime.mdx.md -->

# Runtime → better-effect

Upstream page: content/docs/v3/runtime.mdx

v4 equivalent: content/docs/v4/runtime.mdx

What it teaches:
- The runtime system, default runtime, locally scoped configuration, ManagedRuntime, Effect.Tag, framework integrations

Page disposition: merge: better-effect page "Running ops" (`@better-effect/core`), section "There is no runtime (upstream: runtime system, run*With, ManagedRuntime)"

Target: better-effect page "Running ops" (`@better-effect/core`), section "There is no runtime (upstream: runtime system, run*With, ManagedRuntime)". Reason: Same as v4. No runtime (DL-01); ManagedRuntime becomes a long-lived deps container from `wire`

## better-effect page outline

- Why you need no runtime
- `run(op, deps, opts)` options
- Long-lived container: `const deps = await wire(...)` reused per request
- Framework glue: ordinary function calls

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Runtime.defaultRuntime / Runtime.run / runFork / runPromise` | not-needed | `run(op, deps)` |  |
| `Effect.run` | core | `run(op, deps)` |  |
| `Layer.retry` | package | retry inside the factory |  |
| `Logger.replace / remove` | standard | different logger in deps |  |
| `Effect.Tag` | not-needed | `deps.x` |  |
| `Effect.fork` | core | `const child = group.spawn(op)` inside `scope(async s => …, { onExit: 'abort' })` | v4 name: forkChild; children abort with the scope |
| `ManagedRuntime.make` | package | `const app = wire({ config: () => config(AppConfig, envSource(process.env)), db: ({ config }: { config: Config }) => openDb(config.url) }, { onBuildFailure: 'keep' })` | Built on first call, kept while warm, not retried after a failed build because the migrated `wire` sets `{ onBuildFailure: 'keep' }` (RT-04) |
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Effect.retry` | package | `retry(sub, { times: 3, policy: exponential({ base: 100 }), retryOnError: 'Transient' })` from `@better-effect/schedule` | Default policy PT-20; `retryIf(value)` for value-driven retry (B-01) |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.Effect` | core | `Op<A, E, R>` | G1 parity table, row 1 |
| `Layer.succeed` | package | `wire({ name: () => value })` | Constant factory |
| `Logger.make` | not-needed | `const log: Log = { info: (m, f) => console.log(JSON.stringify({ level: 'info', m, ...f })) }` | Nothing to construct |
| `Logger.defaultLogger` | not-needed | `console` (nothing logs unless your code does) | No default logger; nothing logs unless the app does |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/scheduling/built-in-schedules.mdx.md -->

# Built-in Schedules → better-effect

Upstream page: content/docs/v3/scheduling/built-in-schedules.mdx

v4 equivalent: content/docs/v4/scheduling/choosing-and-combining-schedules.mdx (nearest)

What it teaches:
- forever, once, recurs; spaced, fixed; exponential, fibonacci; inspecting delays with run

Page disposition: merge: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Policies (upstream: choosing and combining Schedules)"

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Policies (upstream: choosing and combining Schedules)". Reason: Each built-in is a one-line policy function or an option

## better-effect page outline

- Table of built-ins as functions
- `exponential({ base, factor, max })`, `fibonacci`

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const spaced = (ms: number) => () => ms;
const exponential = (base: number) => ({ attempt }: { attempt: number }) => base * 2 ** (attempt - 1);
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schedule.delays / Schedule.run` | package | call the policy in a loop: `Array.from({ length: 5 }, (_, i) => policy({ attempt: i + 1, elapsed: 0 }))` | test helper idea |
| `Duration.DurationInput` | platform | milliseconds |  |
| `Schedule.Schedule` | package | `Policy` from `@better-effect/schedule`: `(info: { attempt; elapsed; error?; value? }) => number \| undefined` | Policy-as-function proposal (page batch) |
| `Schedule.forever` | package | `repeat(poll, { delay: 5_000 })` (ends when the signal aborts) | `retry` has no unbounded form (CC-06) |
| `Schedule.once` | package | `retry(op, { times: 1 })` |  |
| `Schedule.recurs` | package | `retry(op, { times: 3 })` |  |
| `Schedule.spaced` | package | `retry(op, { times: 3, delay: 250 })` / `repeat(op, { delay: 5_000 })` | Fixed delay is opt-in (R3) |
| `Schedule.fixed` | platform | `policy: (i) => interval - (i.elapsed % interval)` | Fixed-rate ticks aligned to the start; an `every: ms` option is Q-U-P02-40 |
| `Schedule.exponential` | package | `exponential({ base: 100, factor: 2, max: 5 })` | G2 RT-03 |
| `Schedule.fibonacci` | platform | `const fib: Policy = ({ attempt }) => { let a = 1, b = 1; for (let n = 1; n < attempt; n++) [a, b] = [b, a + b]; return a * 100; }` combined with `times` | No built-in; five lines if you want it |
| `Schedule.addDelay` | platform | `(i) => { const d = base(i); return d === undefined ? d : d + extra(i); }` |  |
| `Array.range` | platform | `Array.from({ length: end - start + 1 }, (_, i) => start + i)` |  |
| `Duration.toMillis` | platform | `ms` |  |
| `Chunk.toArray` | not-needed | nothing to write: it is already an array (`a` → `a`) | Conversions between Chunk and Array vanish; it is already an array |
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |

## Open questions

- Q-P03-06 (reused): generic `Policy<E, A>`.

## Notes and gaps



---
<!-- file: web/content/docs/v3/scheduling/cron.mdx.md -->

# Cron → better-effect

Upstream page: content/docs/v3/scheduling/cron.mdx

v4 equivalent: content/docs/v4/scheduling/cron.mdx

What it teaches:
- Cron: make, parse, match, next, sequence, and conversion to Schedule

Page disposition: platform-note: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Calendar schedules (upstream: Cron, Schedule.cron): a cron library or the platform scheduler"

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Calendar schedules (upstream: Cron, Schedule.cron): a cron library or the platform scheduler". Reason: Same as v4; Q-C08-08 (cron policy in `@better-effect/schedule` or library only) stays open

## better-effect page outline

- Parse with croner; `next()`; loop with `sleep` until next run
- Platform scheduler (cron, systemd timers, EventBridge)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Cron.unsafeParse` | out-of-scope | `new Cron("0 0 * * *")` (croner; throws) |  |
| `Schedule.intersect / tapOutput` | package | policy helpers |  |
| `DateTime.zoneUnsafeMakeNamed` | platform | `{ timezone: "Europe/Prague" }` option |  |
| `Either.isRight` | platform | `r.kind === 'ok'` |  |
| `Effect.fork` | core | `const child = group.spawn(op)` inside `scope(async s => …, { onExit: 'abort' })` | v4 name: forkChild; children abort with the scope |
| `Cron.make` | out-of-scope | `new Cron('0 3 * * 1-5', { timezone })` (write the expression; no field-set constructor) |  |
| `Cron.parse` | out-of-scope | `try { return ok(new Cron(text)) } catch (e) { return err(e) }` | `ok` / `err` from `@better-effect/core` |
| `Cron.match` | out-of-scope | `cron.match(date)` |  |
| `Cron.next` | out-of-scope | `cron.nextRun(new Date(now()))` | Pass the ambient `now()` so tests stay deterministic |
| `Cron.sequence` | out-of-scope | `cron.nextRuns(n, from)`; or `function* () { let d = from; while ((d = cron.nextRun(d))) yield d }` |  |
| `Schedule.cron` | open | Q-C08-08: cron policy in `@better-effect/schedule`, or library + platform scheduler? Today: `new Cron("0 3 * * *", () => run(job, deps))` with a cron library | Existing question; Q-C08-08 (cron policy vs library + platform scheduler) |
| `Schedule.recurs` | package | `retry(op, { times: 3 })` |  |
| `Effect.repeat` | package | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `TestClock.adjust` | package | `await clock.advance(60_000)` | Milliseconds (convention). Wakes sleepers in deadline order. Q-P03-05 for the exact name |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |

## Use these instead

Cron: five fields and a lifetime of timezone bugs.

- [`croner`](https://www.npmjs.com/package/croner) (11.0.1): cron parsing and next-run calculation. plain functions, timezone aware; MIT
- [`cron-parser`](https://www.npmjs.com/package/cron-parser) (5.10.7): cron expression iterator. small; MIT
- [`node-cron`](https://www.npmjs.com/package/node-cron) (4.6.0): in-process cron scheduler. runs callbacks; ISC

## Open questions

- Q-C08-08 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/scheduling/examples.mdx.md -->

# Schedule Examples → better-effect

Upstream page: content/docs/v3/scheduling/examples.mdx

v4 equivalent: content/docs/v4/scheduling/cookbook.mdx

What it teaches:
- Timeouts and retries on API calls; retry on specific errors; dynamic delays from error info; periodic task until another completes

Page disposition: merge: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Recipes (upstream: Schedule cookbook: Retry-After, server-directed polling, deadlines, phases, retry telemetry)"

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Recipes (upstream: Schedule cookbook: Retry-After, server-directed polling, deadlines, phases, retry telemetry)". Reason: Same section as v4 cookbook

## better-effect page outline

- Timeout plus retry with `retry(timeout(op, 2000), { times: 3 })`
- `retryOnError`
- Delay from `info.error.retryAfterMs`
- Periodic until: `race([repeat(...), other])`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schedule.intersect` | package | `both` |  |
| `Schedule.identity` | not-needed | read `info.value` / `info.error` in the policy |  |
| `Effect.catchAll` | core | `recover(op, (e) => …)`; both outcomes at once: `settle(op)` | v4 name: catch; see "Errors" |
| `Effect.retry` | package | `retry(sub, { times: 3, policy: exponential({ base: 100 }), retryOnError: 'Transient' })` from `@better-effect/schedule` | Default policy PT-20; `retryIf(value)` for value-driven retry (B-01) |
| `Effect.repeat` | package | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `Effect.timeout` | core | `timeout(sub, 5_000)` | Failure shape without `orElse`: Q-C08-01 |
| `Effect.race` | core | `await use(any([a, b, c]))` | Migration maps Effect's race (first success wins) to `any`; `race` is first to settle, like `Promise.race` (DL-59, DV-11). Losers are aborted through their signals |
| `Effect.tryPromise` | core | `airlock({ classify: (cause) => new AwsCallFailed({ cause }), retry: false })((signal) => client.send(cmd, { abortSignal: signal }))` (`retry: false` keeps Effect's no-retry behaviour; new code gets the airlock default retry only for errors flagged `transient`, DL-54) | R3 mapping |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Duration.millis` | platform | `n` | The identity function, upstream edition |
| `Duration.zero` | platform | `0` |  |
| `Schedule.fixed` | platform | `policy: (i) => interval - (i.elapsed % interval)` | Fixed-rate ticks aligned to the start; an `every: ms` option is Q-U-P02-40 |
| `Schedule.recurs` | package | `retry(op, { times: 3 })` |  |
| `Schedule.addDelay` | platform | `(i) => { const d = base(i); return d === undefined ? d : d + extra(i); }` |  |
| `Data.TaggedError` | core | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.error` | platform | `console.error(…)` | Called directly in the body |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/scheduling/introduction.mdx.md -->

# Scheduling Introduction → better-effect

Upstream page: content/docs/v3/scheduling/introduction.mdx

v4 equivalent: content/docs/v4/scheduling/using-schedules.mdx (nearest)

What it teaches:
- A Schedule describes when to run and how long to wait; used for retry and repeat
- Schedules compose

Page disposition: merge: better-effect page "Retry and repeat" (`@better-effect/schedule`), opening section "Policies (upstream: Schedule, retry and repeat)"

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`), opening section "Policies (upstream: Schedule, retry and repeat)". Reason: Nearest v4 page is using-schedules. A policy is a plain function `(info) => delayMs | undefined` (CONVENTIONS), composition is function composition

## better-effect page outline

- Retry vs repeat
- Policy function shape
- Composition: wrap functions

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schedule.intersect` | package | `both(p1, p2)`: `(i) => { const a = p1(i), b = p2(i); return a === undefined \|\| b === undefined ? undefined : Math.max(a, b) }` | assumed helpers; Q-P03-06 |
| `Schedule.union` | package | `either(p1, p2)`: smaller delay, stops when both stop | Q-P03-06 |

## Notes and gaps

- Short page; no code upstream.

---
<!-- file: web/content/docs/v3/scheduling/repetition.mdx.md -->

# Repetition → better-effect

Upstream page: content/docs/v3/scheduling/repetition.mdx

v4 equivalent: content/docs/v4/scheduling/using-schedules.mdx

What it teaches:
- repeat; skipping the first execution (schedule); repeatN; repeatOrElse; repeat based on a condition

Page disposition: merge: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "repeat, delayed first run, retry (upstream: Using schedules, Effect.repeat / Effect.schedule / Effect.retry)"

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "repeat, delayed first run, retry (upstream: Using schedules, Effect.repeat / Effect.schedule / Effect.retry)". Reason: Same section as v4; `repeat` with `until` is Q-P03-07

## better-effect page outline

- `repeat(op, { times, every })`
- Delayed first run: `await sleep(ms)` first
- Condition: `until`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.repeatN` | package | `repeat(op, { times: n })` |  |
| `Effect.async` | core | `airlock({ classify: mapError })((signal) => new Promise((res, rej) => { cb(res, rej); signal.addEventListener("abort", cleanup, { once: true }); }))` | callback registration plus abort cleanup |
| `Effect.repeat` | package | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `Effect.repeatOrElse` | package | `orElse(repeat(sub, { times: 10 }), (e) => fallback(e))` |  |
| `Effect.retry` | package | `retry(sub, { times: 3, policy: exponential({ base: 100 }), retryOnError: 'Transient' })` from `@better-effect/schedule` | Default policy PT-20; `retryIf(value)` for value-driven retry (B-01) |
| `Effect.schedule` | package | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `Schedule.once` | package | `retry(op, { times: 1 })` |  |
| `Schedule.recurs` | package | `retry(op, { times: 3 })` |  |
| `Schedule.addDelay` | platform | `(i) => { const d = base(i); return d === undefined ? d : d + extra(i); }` |  |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.sync` | platform | the statement itself, inside the body |  |
| `Effect.runFork` | core | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Open questions

- Q-P03-07 (reused): `repeat(op, { until })`.

## Notes and gaps



---
<!-- file: web/content/docs/v3/scheduling/schedule-combinators.mdx.md -->

# Schedule Combinators → better-effect

Upstream page: content/docs/v3/scheduling/schedule-combinators.mdx

v4 equivalent: content/docs/v4/scheduling/choosing-and-combining-schedules.mdx

What it teaches:
- Composition: union, intersection, sequencing (andThen)
- Jitter, filters (whileInput/whileOutput), adjusting delays by output, tapping

Page disposition: merge: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Policies (upstream: choosing and combining Schedules)"

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`), section "Policies (upstream: choosing and combining Schedules)". Reason: Same section as v4: policy composition by functions

## better-effect page outline

- `both`, `either`, `then(p1, p2)` as small helpers
- Jitter default (PT-20)
- Filters: `retryIf`
- Tap: log in the policy

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schedule.union / intersect / andThen` | package | `either(p1, p2)`, `both(p1, p2)`, `sequence(p1, p2)` | assumed helpers; Q-P03-06 |
| `Schedule.whileInput / whileOutput` | package | `retryIf` / `until` (Q-P03-07) |  |
| `Schedule.tapInput / tapOutput` | package | log inside the policy function |  |
| `Schedule.delays / run` | package | call the policy in a loop in tests |  |
| `Schedule.Schedule` | package | `Policy` from `@better-effect/schedule`: `(info: { attempt; elapsed; error?; value? }) => number \| undefined` | Policy-as-function proposal (page batch) |
| `Schedule.exponential` | package | `exponential({ base: 100, factor: 2, max: 5 })` | G2 RT-03 |
| `Schedule.jittered` | package | `jitter(exponential({ base: 100 }))`; jitter is on by default (PT-20) |  |
| `Schedule.modifyDelay` | platform | `(i) => { const d = base(i); return d === undefined ? d : Math.min(d, 10_000); }` |  |
| `Schedule.addDelay` | platform | `(i) => { const d = base(i); return d === undefined ? d : d + extra(i); }` |  |
| `Schedule.recurs` | package | `retry(op, { times: 3 })` |  |
| `Schedule.spaced` | package | `retry(op, { times: 3, delay: 250 })` / `repeat(op, { delay: 5_000 })` | Fixed delay is opt-in (R3) |
| `Array.range` | platform | `Array.from({ length: end - start + 1 }, (_, i) => start + i)` |  |
| `Duration.toMillis` | platform | `ms` |  |
| `Chunk.toArray` | not-needed | nothing to write: it is already an array (`a` → `a`) | Conversions between Chunk and Array vanish; it is already an array |
| `Effect.runSync` | not-needed | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Open questions

- Q-P03-06 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/advanced-usage.mdx.md -->

# Schema Advanced Usage → better-effect

Upstream page: content/docs/v3/schema/advanced-usage.mdx

v4 equivalent: content/docs/v4/schema/advanced-usage.mdx

What it teaches:
- declare (new data types), brands, property signatures, optional fields in many variants (nullability, exactness, Option), defaults, optionalToOptional family, extending, renaming, recursive and mutually recursive schemas

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Fields, defaults, brands, recursion (upstream: Schema advanced usage)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Fields, defaults, brands, recursion (upstream: Schema advanced usage)". Reason: Same as v4: all validator-native

## better-effect page outline

- Optional vs nullable vs exact: `z.optional`, `z.nullable`, `z.exactOptional`, `z.nullish`
- Defaults: second argument
- Brands: `.brand<"Name">()` (type-only)
- Extend: spread `.entries`: `z.object({ ...A.entries, b: z.string() })`
- Rename: `z.pipe(z.object(...), z.transform(...))`
- Recursion: `z.lazy(() => Category)` with an explicit type

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.declare` | standard | `z.custom<T>(isT)` |  |
| `Schema.brand / fromBrand` | standard | `z.number().brand<"Int">()` |  |
| `Schema.optional / optionalWith { exact, nullable, default }` | standard | `z.exactOptional(a)`, `z.nullish(a)`, `z.optional(a)` |  |
| `optionalWith { as: "Option" }` | standard | `z.optional(a)` giving `T \| undefined` | no Option type |
| `Schema.optionalToOptional / optionalToRequired / requiredToOptional / propertySignature` | standard | `z.pipe(schema, z.transform(f))` on the object |  |
| `Schema.extend / Struct.fields` | standard | `z.object({ ...A.entries, …extra })` |  |
| `Schema.rename / fromKey` | standard | `z.pipe(z.object({ a: z.string() }), z.transform(({ a }) => ({ b: a })))` |  |
| `Schema.suspend` | standard | `z.lazy(() => X)` |  |
| `Schema.format / Positive / Int / Never / Record / Array / NullOr` | standard | `z.number().check(z.gte(1))` etc. |  |
| `Arbitrary.make / ParseResult.Type / decodeUnknown / encodeUnknown / map / fail` | standard | `z.parse(S, x)` / `await use(decode(S)(x))`; encode side: Q-C08-11; generators: `fc.record({ id: fc.uuid(), age: fc.nat() })` (fast-check) |  |
| `Array.from` | platform | `Array.from(xs)` |  |

## Coverage check (R-B full read of the upstream page)

Upstream identifiers the table above did not name, with the same answers as the API ledger.

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.String / Number / Boolean / Literal / Union` | standard | `z.string()`, `z.number()`, `z.boolean()`, `z.literal("a")`, `z.union([a, b])` |  |
| `Schema.NumberFromString` | standard | `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` |  |
| `Schema.asSchema` | not-needed | `S` (every schema already is the plain schema value) |  |
| `Schema.decodeUnknownSync` | standard | `z.parse(S, input)` |  |
| `Schema.encodeSync` | open | `Codec.encode(value)` | Q-C08-11 |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Notes and gaps

- Option-typed fields disappear with Option.

---
<!-- file: web/content/docs/v3/schema/annotations.mdx.md -->

# Schema Annotations → better-effect

Upstream page: content/docs/v3/schema/annotations.mdx

v4 equivalent: content/docs/v4/schema/annotations.mdx

What it teaches:
- Built-in annotations (identifier, title, description, message...), concurrency annotation, decoding fallbacks, custom annotations

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Metadata on schemas (upstream: Schema annotations, catchDecoding, concurrency parse option)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Metadata on schemas (upstream: Schema annotations, catchDecoding, concurrency parse option)". Reason: Same as v4: `z.meta`, `z.describe`, `z.meta`; fallback with `z.catch`

## better-effect page outline

- `z.string().check(z.meta("Name"), z.describe("..."))`
- Fallback: `z.catch(schema, "default")`
- Custom metadata: `z.meta({ key })`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.annotations` | standard | `z.meta`, `z.describe`, `z.meta` |  |
| `catchDecoding` | standard | `z.catch(schema, value)` |  |
| `concurrency annotation` | not-needed | validators are synchronous (async via `checkAsync`) |  |
| `Schema.decode / decodeUnknown / filterEffect` | standard | `decode(schema)(input)` |  |
| `Either.right` | core | `ok(x)` |  |
| `Duration.DurationInput` | platform | ms |  |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/arbitrary.mdx.md -->

# Schema Arbitrary → better-effect

Upstream page: content/docs/v3/schema/arbitrary.mdx

v4 equivalent: content/docs/v4/schema/arbitrary.mdx

What it teaches:
- Arbitrary.make derives a fast-check arbitrary from a schema; filters, patterns, transformations, best practices, customization, fake data

Page disposition: platform-note: better-effect page "Testing" (`@better-effect/test`), section "Property-based tests (upstream: Arbitrary, Schema to Arbitrary)"

Target: better-effect page "Testing" (`@better-effect/test`), section "Property-based tests (upstream: Arbitrary, Schema to Arbitrary)". Reason: Same as v4: write fast-check arbitraries (`fc.record`, `fc.string`) next to the validator, or use a validator-specific generator package

## better-effect page outline

- `fc.record({ name: fc.string({ minLength: 1 }), age: fc.integer({ min: 0 }) })`
- Verify with `z.safeParse(schema, sample).success` in the property
- Patterns: `fc.stringMatching`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Arbitrary.make` | platform | `fc.record({...})` handwritten; assert generated values with `z.safeParse` | validators do not expose structure through Standard Schema |
| `FastCheck.stringMatching` | platform | `fc.stringMatching(/re/)` |  |
| `Schema.filter / transform / compose / pattern / minLength / maxLength / trimmed / lowercased` | standard | validator actions; use `fc.pre` / `.filter` in the arbitrary |  |

## Use these instead



- [`fast-check`](https://www.npmjs.com/package/fast-check) (4.11.0): property-based testing. TypeScript native; MIT
- [`@fast-check/vitest`](https://www.npmjs.com/package/@fast-check/vitest) (0.6.0): fast-check with vitest. `it.prop`; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/basic-usage.mdx.md -->

# Schema Basic Usage → better-effect

Upstream page: content/docs/v3/schema/basic-usage.mdx

v4 equivalent: content/docs/v4/schema/basic-usage.mdx

What it teaches:
- Primitives, unique symbols, literals, template literals, enums, unions, nullables, discriminated unions, tuples, arrays, records, structs, tagged structs, instanceOf, pick, omit, partial, required, keyof

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Defining shapes is the validator job (upstream: Schema basic usage)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Defining shapes is the validator job (upstream: Schema basic usage)". Reason: Same as v4: every constructor has a direct validator spelling (valibot shown; zod and arktype equivalents exist)

## better-effect page outline

- Table: constructor → valibot

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.Never / Any / Unknown / Object / Void / Null / Undefined / Boolean / Number / String` | standard | `z.never()`, `z.any()`, `z.unknown()`, `z.object({})`, `z.void()`, `z.null()`, `z.undefined()`, `z.boolean()`, `z.number()`, `z.string()` |  |
| `Schema.BigIntFromSelf / SymbolFromSelf / UniqueSymbolFromSelf` | standard | `z.bigint()`, `z.symbol()`, `z.literal(sym)` |  |
| `Schema.Literal / pickLiteral` | standard | `z.literal("a")`, `z.enum(["a","b"])`; subset: `z.enum(["a"])` |  |
| `Schema.TemplateLiteral / TemplateLiteralParser` | standard | `z.string().check(z.regex(/^id--?\d+(?:\.\d+)?$/))`; parts via `z.pipe(z.string().check(z.regex(...)), z.transform(...))` |  |
| `Schema.Enums` | standard | `z.enum(Direction)` with a const object (`enum_` was the pre-1.0 valibot spelling) |  |
| `Schema.Union / NullOr / UndefinedOr / NullishOr` | standard | `z.union([a, b])`, `z.nullable`, `z.optional`, `z.nullish` |  |
| `discriminated unions / tag / TaggedStruct` | standard | `z.discriminatedUnion("kind", [a, b])` with `z.literal` fields |  |
| `attachPropertySignature` | standard | `z.pipe(schema, z.transform((x) => ({ ...x, kind: "a" as const })))` |  |
| `Schema.Tuple / Element / optionalElement` | standard | `z.tuple([a, b])`, `z.tuple`, `z.optional(a)` inside |  |
| `Schema.Array / NonEmptyArray / mutable` | standard | `z.array(a)`, `z.array(a).check(z.minLength(1))`; mutability is a TS concern |  |
| `Schema.Record` | standard | `z.record(z.string(), a)` |  |
| `Schema.Struct / property signatures / index signatures` | standard | `z.object`, `z.catchall`, `z.looseObject`, `z.strictObject` |  |
| `Schema.pick / omit / partial / partialWith / required / keyof` | standard | `z.pick(S, { "a": true })`, `z.omit`, `z.partial`, `z.required`, `z.keyof` |  |
| `Schema.instanceOf` | standard | `z.instanceof(Class)` |  |
| `Schema.minLength / pattern / Trim / Trimmed` | standard | `z.minLength(1)`, `z.regex(re)`, `z.trim()` |  |
| `Schema.filter / transform / compose / brand / declare` | standard | `z.refine`, `z.transform`, `z.pipe(z.pipe(a, z.transform(f)), b)`, `z.$brand`, `z.custom(isX)` |  |
| `Schema.withDefaults / optionalWith` | standard | `z.optional(schema)` |  |
| `Schema.asSchema / validateSync / ParseResult.validateEither / JSONSchema.make` | standard | `schema`; `z.parse`; `z.safeParse`; `@valibot/to-json-schema` |  |
| `Either.flip / getOrUndefined` | platform | narrowing |  |

## Coverage check (R-B full read of the upstream page)

Upstream identifiers the table above did not name, with the same answers as the API ledger.

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.NonEmptyString` | standard | `z.string().check(z.minLength(1))` |  |
| `Schema.NumberFromString` | standard | `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())` |  |
| `Schema.element` | standard | `z.tuple([a, b])` (elements are positional) |  |
| `Schema.decodeSync / decodeUnknownSync` | standard | `z.parse(S, input)`; inside an op `await use(decode(S)(input))` |  |
| `Schema.encodeSync` | open | `Codec.encode(value)` with a `{ schema, encode }` pair | Q-C08-11 |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Notes and gaps

- Union member order matters in valibot too; `z.discriminatedUnion` is the discriminated form.

---
<!-- file: web/content/docs/v3/schema/classes.mdx.md -->

# Schema Classes → better-effect

Upstream page: content/docs/v3/schema/classes.mdx

v4 equivalent: content/docs/v4/schema/classes.mdx

What it teaches:
- Class schemas are transformations from a struct into class instances
- Fields, filters, constructor validation, automatic hashing and equality, custom getters and methods, annotations, recursive classes, tagged classes, extending, transformations

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Schema-backed classes (upstream: Schema.Class, TaggedClass, TaggedError, extend)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Schema-backed classes (upstream: Schema.Class, TaggedClass, TaggedError, extend)". Reason: Same as v4: a schema plus a plain type and factory function; classes with parameter properties are banned in our sources (C-09)

## better-effect page outline

- `const User = z.object({...}); type User = z.output<typeof User>`
- Methods: free functions `fullName(user)`
- Equality: `isDeepStrictEqual`
- NamedError: `kind` literal; errors via `NamedError` (Q-C11-09)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.Class / TaggedClass` | standard | `z.object` plus functions over the type |  |
| `Schema.TaggedError` | open | `NamedError` failure class; schema-backed variant is Q-C11-09 | Q-C11-09 |
| `Class getters / methods` | platform | free functions |  |
| `Class constructor validation / bypass` | standard | `z.parse(User, x)` / a cast |  |
| `Automatic hashing and equality` | platform | `isDeepStrictEqual` |  |
| `Schema.Data / decodeUnknownPromise / optionalWith / declare / suspend / filter` | standard | `z.parse`, `z.optional`, `z.custom`, `z.lazy`, `z.refine` |  |
| `ParseResult.Type / succeed` | standard | `z.transform` |  |
| `Data.array` | platform | array literal |  |
| `Context.Tag` | not-needed | property name in the deps object (ST-09 by name only) |  |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Open questions

- Q-C11-09 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/default-constructors.mdx.md -->

# Schema Default Constructors → better-effect

Upstream page: content/docs/v3/schema/default-constructors.mdx

v4 equivalent: content/docs/v4/schema/default-constructors.mdx

What it teaches:
- make on structs, records, filters, brands with validation, error handling
- Constructor defaults: setting, nested, lazy, reuse, in classes

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Constructing validated values (upstream: default constructors)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Constructing validated values (upstream: default constructors)". Reason: Same as v4: `z.parse(Schema, value)` is the validated constructor; defaults via `z.optional(x)` or in the op (`input.x ?? new Date(now())`)

## better-effect page outline

- `const make = (input: z.input<typeof S>) => z.parse(S, input)`
- Lazy defaults: function in `z.prefault(a, () => new Date())`
- Brands: `z.parse(Email, s)`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.withConstructorDefault / propertySignature` | standard | `z.prefault(a, () =>)` |  |
| `Struct.make / Record.make / Config.make` | standard | `z.parse(S, input)` |  |
| `Schema.validateEither` | standard | `z.safeParse` |  |
| `Schema.between / brand / Class` | standard | `z.gte` / `z.lte`, `.brand<"Name">()`, plain function |  |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/effect-data-types.mdx.md -->

# Schema Effect Data Types → better-effect

Upstream page: content/docs/v3/schema/effect-data-types.mdx

v4 equivalent: content/docs/v4/schema/effect-data-types.mdx

What it teaches:
- Schemas for Effect data types: Option, Either, Exit, ReadonlySet/Map, HashSet/Map, SortedSet, Duration, Redacted, Config, Data

Page disposition: platform-note: better-effect page "Plain data: use the platform", section "Wire formats for plain types (upstream: Schema.Option, Either, Exit, HashSet, HashMap, Duration, Redacted, Config.schema)"

Target: better-effect page "Plain data: use the platform", section "Wire formats for plain types (upstream: Schema.Option, Either, Exit, HashSet, HashMap, Duration, Redacted, Config.schema)". Reason: Same as v4: the types are plain (undefined, Result, Set, Map, ms); wire formats are ordinary validators

## better-effect page outline

- Option: `z.optional(a)` / `z.nullable(a)`
- Either/Exit: `z.discriminatedUnion("ok", ...)` of the Result shape
- Sets and maps: `z.set`, `z.map`, `z.record` with transform
- Duration: number ms
- Redacted: `redacted` from `@better-effect/config`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.Option / OptionFromSelf / OptionFromUndefinedOr / OptionFromNullOr / OptionFromNullishOr / OptionFromNonEmptyTrimmedString` | standard | `z.optional(a)`, `z.nullable(a)`, `z.nullish(a)`, `z.optional(z.string().check(z.trim(), z.minLength(1)))` |  |
| `Schema.Either / EitherFromSelf / EitherFromUnion` | standard | `z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), value: a }), z.object({ ok: z.literal(false), error: e })])` |  |
| `Schema.Exit / ExitFromSelf / Defect` | standard | Result schema; defects serialise as `{ message, stack }` |  |
| `Schema.ReadonlySet / ReadonlyMap / FromSelf / ReadonlyMapFromRecord` | standard | `z.set(a)`, `z.map(k, v)`; wire: `z.pipe(z.array(a), z.transform((xs) => new Set(xs)))` |  |
| `Schema.HashSet / HashMap / SortedSet (+ FromSelf)` | platform | same as Set and Map; sorted: `[...set].sort(cmp)` |  |
| `Schema.Duration / DurationFromSelf / DurationFromMillis / DurationFromNanos / clampDuration` | platform | `z.number()` ms; nanos: `z.transform((n) => Number(n) / 1e6)` |  |
| `Schema.Redacted / RedactedFromSelf` | package | `z.pipe(z.string(), z.transform((s) => redacted(s)))` with `redacted` from `@better-effect/config` | aligned to API ledger `Schema#Redacted` (R-B) |
| `Schema.Config / Schema.Data` | standard | `config(schema, envSource(process.env))`; plain objects |  |
| `Schema.Boolean / Number / NumberFromString / Literal / Struct / Trim / Trimmed / compose / decode / decodeSync` | standard | `z.boolean()`, `z.number()`, `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())`, `z.literal("a")`, `z.object({…})`, `z.string().check(z.trim())`, `z.pipe(a, b)`, `await use(decode(S)(input))`, `z.parse(S, input)` |  |

## Coverage check (R-B full read of the upstream page)

Upstream identifiers the table above did not name, with the same answers as the API ledger.

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.HashMapFromSelf / ReadonlyMapFromSelf` | standard | `z.map(z.string(), z.number())` |  |
| `Schema.HashSetFromSelf / ReadonlySetFromSelf` | standard | `z.set(z.string())` |  |
| `Schema.SortedSetFromSelf` | platform | `z.pipe(z.set(z.number()), z.transform((s) => [...s].toSorted((a, b) => a - b)))` |  |
| `Schema.String / minLength` | standard | `z.string().check(z.minLength(1))` |  |
| `Schema.decodeUnknownSync / decodeUnknownEither` | standard | `z.parse(S, x)` / `z.safeParse(S, x)` (`{ success, output, issues }`) |  |
| `Schema.encodeSync / encodeEither` | open | `Codec.encode(value)` | Q-C08-11 |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/equivalence.mdx.md -->

# Schema Equivalence → better-effect

Upstream page: content/docs/v3/schema/equivalence.mdx

v4 equivalent: content/docs/v4/schema/equivalence.mdx

What it teaches:
- Equivalence.make derives an equality function from a schema; customizing

Page disposition: platform-note: better-effect page "Plain data: use the platform", section "Equality from a schema (upstream: Schema.equivalence)"

Target: better-effect page "Plain data: use the platform", section "Equality from a schema (upstream: Schema.equivalence)". Reason: Same as v4: `isDeepStrictEqual`, or a key function

## better-effect page outline

- `isDeepStrictEqual(a, b)`
- Custom: compare selected fields

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.equivalence` | platform | `isDeepStrictEqual` from `node:util` |  |
| `Schema.Any / Unknown / Object` | platform | same |  |

## Use these instead



- [`fast-equals`](https://www.npmjs.com/package/fast-equals) (6.4.1): deep equality. MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/error-formatters.mdx.md -->

# Schema Error Formatters → better-effect

Upstream page: content/docs/v3/schema/error-formatters.mdx

v4 equivalent: content/docs/v4/schema/error-formatters.mdx

What it teaches:
- TreeFormatter (default), customizing, multiple errors, ParseIssueTitle annotation, ArrayFormatter, React Hook Form integration

Page disposition: merge: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "ParseError and issues (upstream: SchemaIssue formatters)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "ParseError and issues (upstream: SchemaIssue formatters)". Reason: Same as v4: `ParseError.issues` are Standard Schema issues; formatting is `z.flattenError(issues)`/`z.prettifyError` or a short function; form libraries consume issues directly

## better-effect page outline

- Issues array
- Flat map by path
- Form integration: `@hookform/resolvers/standard-schema`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `ParseResult.TreeFormatter` | standard | `z.prettifyError(issues)` or `issues.map((i) => i.message).join("; ")` |  |
| `ParseResult.ArrayFormatter` | standard | `issues.map(({ path, message }) => ({ path: path?.map((p) => (typeof p === "object" ? p.key : p)), message }))` |  |
| `ParseResult.ParseIssue` | standard | `StandardSchemaV1.Issue` |  |
| `ParseIssueTitle annotation` | standard | a title in the message prefix |  |
| `Schema.is / decodeUnknownEither / decodeUnknownSync` | standard | `z.safeParse(S, x).success`, `z.safeParse`, `z.parse` |  |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/error-messages.mdx.md -->

# Schema Error Messages → better-effect

Upstream page: content/docs/v3/schema/error-messages.mdx

v4 equivalent: content/docs/v4/schema/error-messages.mdx

What it teaches:
- Default messages, identifiers, custom messages on refinements and transformations, guidelines, effectful and missing messages

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Messages (upstream: message, messageMissingKey annotations)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Messages (upstream: message, messageMissingKey annotations)". Reason: Same as v4: second argument of validator actions; `message` option on `z.object` for missing keys

## better-effect page outline

- `z.string().check(z.minLength(3, "Too short"))`
- Missing key: `z.object({...}, "bad object")` and `z.required` messages
- Effectful messages: compute in a custom `z.refine` message function

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `message annotation` | standard | action second argument or message function `(issue) => string` |  |
| `messageMissingKey` | standard | `z.object(entries, message)` |  |
| `Schema.minLength / maxLength / int / positive / minItems / element` | standard | `z.minLength(n, msg)` … |  |
| `ParseResult.TreeFormatter / Type / fail / succeed` | standard | issues array; `z.transform` `addIssue` |  |
| `Schema.propertySignature / transformOrFail` | standard | `z.pipe(..., z.transform)` |  |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/filters.mdx.md -->

# Schema Filters → better-effect

Upstream page: content/docs/v3/schema/filters.mdx

v4 equivalent: content/docs/v4/schema/filters.mdx

What it teaches:
- Declaring filters, predicate function, annotations, error paths, multiple errors
- Built-in string, number, array, date, bigint, bigdecimal and duration filters

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Checks and refinements (upstream: Schema filters)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Checks and refinements (upstream: Schema filters)". Reason: Same as v4: validator pipeline actions

## better-effect page outline

- `z.string().check(z.refine(pred, "message"))`
- Paths: `z.superRefine((value, ctx) => { … ctx.issues.push({ code: "custom", message: "…", input: value, path: ["field"] }) })` on the object
- Built-ins table

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.filter / filterEffect / FilterIssue` | standard | `z.refine`, `z.superRefine` (multiple issues); async: `z.string().check(z.refine(async (s) =>))`; `decode` awaits an async Standard Schema `validate` | no separate async decode |
| `string: minLength / maxLength / length / pattern / includes / startsWith / endsWith / nonEmptyString / lowercased / capitalized / trimmed` | standard | `z.minLength`, `z.maxLength`, `z.length`, `z.regex`, `z.includes`, `z.startsWith`, `z.endsWith`, `z.minLength`, `z.refine((s) => s === s.toLowerCase())`, `z.trim` |  |
| `number: greaterThan / lessThan / between / int / finite / nonNaN / positive / negative / multipleOf / Uint8` | standard | `z.gt`, `z.lt`, `z.gte`/`z.lte`, `z.int`, `z.number`, `z.int`, `z.multipleOf` |  |
| `array: minItems / maxItems / itemsCount` | standard | `z.minLength` / `z.maxLength` / `z.length` on arrays |  |
| `date: betweenDate / greaterThanDate / ValidDateFromSelf` | standard | `z.gte(new Date(…))`, `z.date()` rejects invalid dates |  |
| `bigint: greaterThanBigInt / between / positive / nonNegative` | standard | `z.gte(0n)` |  |
| `BigDecimal / Duration filters` | standard | decimal library check / number compare |  |
| `Schema.NonNegativeInt / NonPositive / Negative / PositiveBigIntFromSelf …` | standard | `z.int().check(z.gte(0))` … |  |
| `ParseResult.ArrayFormatter / ParseIssue / Either.mapLeft / JSONSchema.make / decodeUnknownEither` | standard | `z.flattenError(issues)`; `z.safeParse` |  |
| `Schema.DateFromSelf / BigDecimal.unsafeFromNumber` | platform | `new Date`; decimal library |  |

## Coverage check (R-B full read of the upstream page)

Upstream identifiers the table above did not name, with the same answers as the API ledger.

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.String / Number / BigInt / Array / Struct / optional` | standard | `z.string()`, `z.number()`, `z.bigint()`, `z.array(a)`, `z.object({…})`, `z.optional(a)` |  |
| `Schema.NonEmptyString / Trim / Finite / Int / NonNaN / Positive / NonNegative / Uint8` | standard | `z.minLength(1)`, `z.trim()`, `z.refine((n: number) => Number.isFinite(n))`, `z.int()`, `z.number()` (rejects NaN), `z.gt(0)`, `z.gte(0)`, `z.int().check(z.gte(0), z.lte(255))` |  |
| `greaterThanOrEqualTo / lessThanOrEqualTo / nonPositive` (+ `…Date`, `…BigInt` variants) | standard | `z.gte(x)`, `z.lte(x)`, `z.lte(0)`; dates: `z.gte(new Date(…))`; bigint: `z.gte(0n)` |  |
| `positiveBigInt / negativeBigInt / nonNegativeBigInt / nonPositiveBigInt / betweenBigInt / lessThanBigInt` (+ `…BigIntFromSelf` schemas) | standard | `z.gt(0n)`, `z.lt(0n)`, `z.gte(0n)`, `z.lte(0n)`, `z.gte(a), z.lte(b)`, `z.lt(b)` |  |
| `…BigDecimal` filters | out-of-scope | `z.refine((d) => d.gte(lo) && d.lte(hi))` over a decimal library value (e.g. `big.js`) |  |
| `…Duration` filters | platform | `z.number().check(z.gte(1_000), z.lte(60_000))` on milliseconds (Q-C08-06 for other inputs) |  |
| `validDate` | standard | `z.date()` (rejects `Invalid Date`) |  |
| `Schema.uppercased / uncapitalized` | standard | `z.refine((s) => s === s.toUpperCase())`, `z.refine((s) => s === s.charAt(0).toLowerCase() + s.slice(1))` |  |
| `Schema.decodeUnknownSync` | standard | `z.parse(S, input)` |  |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/getting-started.mdx.md -->

# Schema Getting Started → better-effect

Upstream page: content/docs/v3/schema/getting-started.mdx

v4 equivalent: content/docs/v4/schema/getting-started.mdx

What it teaches:
- Defining schemas; Type, Encoded, Context extraction; opaque and readonly types
- Decoding (sync, either, effect), encoding, ParseError, parse options (excess properties, all errors, property order), type guards, assertions, missing properties, naming conventions

Page disposition: merge: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Decoding input (upstream: Schema getting started)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Decoding input (upstream: Schema getting started)". Reason: Same section as v4. Parse options become validator options: strip/strict/loose objects, `abortEarly: false`

## better-effect page outline

- `z.output`, `z.input`
- `decode(schema)(input)`
- Excess properties: `z.object` strips, `z.strictObject` rejects
- All errors: `z.safeParse(schema, x, { abortEarly: false })`
- Guards: `z.safeParse`; assertions: `z.parse`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.decodeUnknownSync` | standard | `z.parse(schema, input)` |  |
| `Schema.decodeUnknown / decodeUnknownEither` | standard | `decode(schema)(input)` Op; `z.safeParse(schema, input)` for a plain result |  |
| `Schema.decode (typed input)` | standard | `z.parse(schema, input)` with typed input |  |
| `Schema.encodeSync / encodeEither` | open | validator-native codecs (zod `z.encode`) – Q-C08-11 |  |
| `Schema.is` | standard | `z.safeParse(schema, x).success` |  |
| `Schema.asserts` | standard | `z.parse(schema, x)` |  |
| `Schema.Type / Encoded / Context` | standard | `z.output<typeof S>` / `z.input<typeof S>`; no Context |  |
| `Schema.typeSchema` | standard | output-side schema: see projections |  |
| `Schema.Number / NumberFromString / Literal / Date / Unknown` | standard | `z.number()`, `z.pipe(z.string(), z.transform(Number))`, `z.literal("a")`, `z.date()`, `z.unknown()` |  |
| `Schema.DateFromSelf / EitherFromSelf` | standard | `z.date()` / `z.object({ ok: z.boolean(), … })` (Result shape) |  |
| `ParseResult.fail / succeed / Forbidden` | standard | `z.transform` throws via `z.refine` or custom `z.transform` issues |  |
| `ParseError` | core | `ParseError` from `decode`, with Standard Schema issues |  |
| `Effect.either` | core | `const r = await run(op, deps, { signal })` gives `Result<A, E>`; `settle(op)` when defects matter | v3 Either is Result |
| `Either.isLeft / isRight / mapLeft / match` | platform | `r.kind !== 'ok'`, `r.kind === 'ok'`, narrowing |  |
| `Duration.DurationInput` | platform | ms number |  |

## Open questions

- Q-P03-03 (applied in R-B: curried; user to confirm, H1 §6) (reused).

## Notes and gaps

- Naming conventions section (decode/encode/validate suffixes) is irrelevant: one verb, `decode`.

---
<!-- file: web/content/docs/v3/schema/introduction.mdx.md -->

# Schema Introduction → better-effect

Upstream page: content/docs/v3/schema/introduction.mdx

v4 equivalent: content/docs/v4/schema/introduction.mdx

What it teaches:
- Requirements (strict mode, exactOptionalPropertyTypes), the Schema type with Type, Encoded and Context parameters
- Decoding versus encoding, from unknown, the rule of schemas

Page disposition: keep: better-effect page "Validation with Standard Schema" (`@better-effect/schema`)

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`). Reason: Same page as v4. better-effect owns no Schema type: any Standard Schema validator is the schema (DL-03); encode is Q-C08-11

## better-effect page outline

- Why Standard Schema
- `decode(schema)(input)` returns `Op<Output, ParseError>`
- Input and output types: `StandardSchemaV1.InferInput/InferOutput`
- Encode direction is validator-native (Q-C08-11)
- Strict TS flags

Sketch (better-effect TypeScript, written for this mapping; example only):

```ts reference
const Person = z.object({ name: z.string().check(z.minLength(1)), age: z.optional(z.number()) });
const person = await use(decode(Person)(input));   // Op<{ name: string; age?: number }, ParseError>
```

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.Schema<A, I, R>` | standard | `StandardSchemaV1<Input, Output>` (from `@standard-schema/spec`) | R (context) has no counterpart: validators do not need services |
| `Schema.Struct` | standard | `z.object({ … })` |  |
| `Schema.NonEmptyString` | standard | `z.string().check(z.minLength(1))` |  |
| `Schema.decodeSync` | standard | `z.parse(schema, input)` (throws) or `decode(schema)(input)` as an Op |  |
| `Schema.optionalWith` | standard | `z.optional(schema)` | see advanced usage page |

## Use these instead

A whole schema library in the box, with its own type, its own error and its own context channel. Standard Schema has one method.

- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Open questions

- Q-P03-03 (applied in R-B: curried; user to confirm, H1 §6) (reused): `decode(schema)(input)` vs curried; Q-C08-11 encode.

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/json-schema.mdx.md -->

# Schema JSON Schema → better-effect

Upstream page: content/docs/v3/schema/json-schema.mdx

v4 equivalent: content/docs/v4/schema/json-schema.mdx

What it teaches:
- Generating JSON Schema from schemas: version targeting, per-type output, identifiers, annotations, recursion, customization, parseJson

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "JSON Schema (upstream: JSONSchema.make)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "JSON Schema (upstream: JSONSchema.make)". Reason: Same as v4: converter packages per validator; `jsonSchema()` helper is Q-C11-08

## better-effect page outline

- `toJsonSchema(schema)` from `@valibot/to-json-schema`
- zod 4: `z.toJSONSchema`
- Annotations flow from `z.meta`/`z.describe`
- Recursive via definitions

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `JSONSchema.make` | standard | `toJsonSchema(schema)` (valibot), `z.toJSONSchema(schema)` (zod 4) | Q-C11-08 |
| `Schema.parseJson` | standard | schema of the parsed value; document the string wrapper manually |  |
| `Identifier / title / description annotations` | standard | `z.meta`, `z.describe`, `z.meta` |  |
| `per-type output (literals, tuples, records, enums, template literals, unions)` | standard | converter handles each; template literals become a `pattern` |  |

## Use these instead



- [`@valibot/to-json-schema`](https://www.npmjs.com/package/@valibot/to-json-schema) (1.8.0): valibot to JSON Schema. MIT
- [`zod-to-json-schema`](https://www.npmjs.com/package/zod-to-json-schema) (3.25.2): zod 3 to JSON Schema. ISC; zod 4 has it built in
- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT

## Open questions

- Q-C11-08 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/pretty.mdx.md -->

# Schema Pretty Printer → better-effect

Upstream page: content/docs/v3/schema/pretty.mdx

v4 equivalent: content/docs/v4/schema/formatter.mdx (nearest)

What it teaches:
- Pretty.make builds a printer from a schema; the pretty annotation customizes it

Page disposition: platform-note: better-effect page "Plain data: use the platform", section "Printing values (upstream: Pretty.make, pretty annotation)"

Target: better-effect page "Plain data: use the platform", section "Printing values (upstream: Pretty.make, pretty annotation)". Reason: Same as v4 formatter: `util.inspect(value, { depth })` or `JSON.stringify(value, null, 2)`; custom per-type printing is a small function

## better-effect page outline

- `import { inspect } from "node:util"`
- Redaction: `redacted`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Pretty.make` | platform | `inspect(value, { depth: null })` |  |
| `pretty annotation` | platform | function `format(value)` for your type |  |
| `Schema.Struct / Number / String` | standard | validator constructors |  |

## Use these instead



- [`safe-stable-stringify`](https://www.npmjs.com/package/safe-stable-stringify) (3.0.1): stable JSON output. handles cycles; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/projections.mdx.md -->

# Schema Projections → better-effect

Upstream page: content/docs/v3/schema/projections.mdx

v4 equivalent: content/docs/v4/schema/projections.mdx

What it teaches:
- typeSchema, encodedSchema and encodedBoundSchema extract the output, input or bounded input halves of a schema

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Input and output halves (upstream: Schema.toType, Schema.toEncoded)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Input and output halves (upstream: Schema.toType, Schema.toEncoded)". Reason: Same as v4: halves are not introspectable via Standard Schema; define the two shapes separately (Q-C08-11)

## better-effect page outline

- Define `InputShape` and `OutputShape` explicitly
- Use `z.input` / `z.output` for types

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.typeSchema` | open | a separate output-side schema (valibot `z.pipe` exposes `.pipe` pieces but not via Standard Schema) | Q-C08-11 |
| `Schema.encodedSchema / encodedBoundSchema` | open | separate input-side schema |  |
| `Schema.greaterThanOrEqualTo / minLength` | standard | `z.gte` / `z.minLength` |  |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Open questions

- Q-C08-11 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/standard-schema.mdx.md -->

# Schema Standard Schema → better-effect

Upstream page: content/docs/v3/schema/standard-schema.mdx

v4 equivalent: content/docs/v4/schema/standard-schema.mdx

What it teaches:
- Effect Schema implements Standard Schema V1 via standardSchemaV1; sync vs async validation; defects

Page disposition: keep: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "The Standard Schema contract"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "The Standard Schema contract". Reason: Same section as v4; this is the contract better-effect is built on. `decode` calls `~standard.validate`; a throwing validator is a defect or issue (open in v4 notes)

## better-effect page outline

- `~standard.validate(input)` returns result or Promise
- `decode` awaits either
- Issues shape: `{ message, path }`
- Throwing validator: defect vs issue (open)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.standardSchemaV1` | standard | the schema already is `StandardSchemaV1` |  |
| `Schema.Struct / NonEmptyString / String / transformOrFail` | standard | validator constructors |  |
| `sync vs async validation` | standard | `const r = schema["~standard"].validate(x); const res = r instanceof Promise ? await r : r` |  |

## Open questions

- Should `decode` catch a throwing validator (reused from v4 notes)?

## Notes and gaps



---
<!-- file: web/content/docs/v3/schema/transformations.mdx.md -->

# Schema Transformations → better-effect

`jsonText` on this page is the shared JSON-text codec: `z.codec(z.string(), z.json(), { decode: (s, ctx) => { try { return JSON.parse(s) } catch { ctx.issues.push({ code: "invalid_format", format: "json", input: s }); return z.NEVER } }, encode: (v) => JSON.stringify(v) })`, kept in `domain/schemas.ts`. Bad JSON becomes a `ParseError` issue, never a throw (S-schema-09, DL-104).

Upstream page: content/docs/v3/schema/transformations.mdx

v4 equivalent: content/docs/v4/schema/transformations.mdx

What it teaches:
- transform, transformOrFail, async transformations, declared dependencies, forbidden encoding, composition, effectful filters
- Built-in string, number, boolean, symbol, bigint, date and bigdecimal transformations

Page disposition: platform-note: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Transforming while decoding (upstream: Schema.transform, transformOrFail, built-in *From* codecs)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Transforming while decoding (upstream: Schema.transform, transformOrFail, built-in *From* codecs)". Reason: Same as v4: `z.transform` (failures through `ctx.issues`), pipelines; encode half is Q-C08-11

## better-effect page outline

- Transform: `z.pipe(a, z.transform(f))`
- Fallible: `z.transform` adding an issue
- Async: async validation path
- Composition: pipe two schemas
- Built-in codecs table

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.transform / transformOrFail` | standard | `z.pipe(a, z.transform(f))`; `z.transform((input, ctx) => …)` pushing to `ctx.issues` |  |
| `Schema.compose / typeSchema / asSchema` | standard | `z.pipe(a, b)` |  |
| `declared dependencies (Context)` | not-needed | close over deps when building the schema |  |
| `Forbidden encoding` | open | Q-C08-11: no encode in Standard Schema |  |
| `Schema.Trim / Lowercase / Uppercase / Capitalize / Uncapitalize (+ -d filters)` | standard | `z.string().check(z.trim())`, `z.toLowerCase()`, `z.toUpperCase()`, `z.transform((s) => s[0]?.toUpperCase() + s.slice(1))` |  |
| `Schema.split / parseJson` | standard | `z.pipe(z.string(), z.transform((s) => s.split(",")))`; `jsonText` |  |
| `StringFromBase64 / Base64Url / Hex / UriComponent` | platform | `Buffer.from(s, "base64").toString()`, `decodeURIComponent` (Node 24 floor; see C17 note) |  |
| `Schema.NumberFromString / parseNumber / clamp` | standard | `z.pipe(z.pipe(z.string(), z.transform(Number)), z.number())`; clamp: `Math.min(Math.max(n, lo), hi)` |  |
| `Schema.Not` | standard | `z.transform((b) => !b)` |  |
| `Schema.Symbol` | standard | `z.transform(Symbol.for)` |  |
| `Schema.BigInt / BigIntFromNumber / clampBigInt` | standard | `z.transform(BigInt)`; clamp by comparison |  |
| `Schema.Date` | standard | `z.pipe(z.string(), z.transform((s) => new Date(s)))` |  |
| `Schema.BigDecimal / BigDecimalFromNumber / clampBigDecimal` | out-of-scope | decimal library constructors |  |
| `Schema.ReadonlySetFromSelf / RedactedFromSelf` | standard | `z.set(a)`; `redacted` from `@better-effect/config` |  |
| `Schema.filterEffect` | standard | `z.string().check(z.refine(async (s) => await isFree(s), "taken"))` | a check that needs deps is an op after `decode`, not a schema |
| `Number.MAX_SAFE_INTEGER / MIN_SAFE_INTEGER / Array.from` | platform | same names |  |
| `Context.Tag` | not-needed | property name in the deps object (ST-09 by name only) |  |

## Coverage check (R-B full read of the upstream page)

Upstream identifiers the table above did not name, with the same answers as the API ledger.

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Schema.Uppercased / Lowercased / Capitalized / Uncapitalized` (filters) | standard | `z.refine((s) => s === s.toUpperCase())` (and the matching lower/first-letter checks) |  |
| `Schema.capitalized / uncapitalized / uppercased / lowercased / trimmed / minLength / filter / brand` | standard | `z.refine()`, `z.refine()`, `z.refine()`, `z.refine()`, `z.refine((s) => s === s.trim())`, `z.minLength(n)`, `z.refine(pred)`, `z.$brand` |  |
| `Schema.StringFromBase64 / StringFromHex / StringFromUriComponent` | platform | `z.transform((s) => Buffer.from(s, "base64").toString())`, `Buffer.from(s, "hex").toString()`, `decodeURIComponent(s)` (Node 24 spelling; `Uint8Array.fromBase64` on newer runtimes) |  |
| `Schema.BigIntFromSelf / Null / Struct / Union / Literal / Boolean / String / Type` | standard | `z.bigint()`, `z.null()`, `z.object`, `z.union`, `z.literal`, `z.boolean()`, `z.string()`, `z.output<typeof S>` |  |
| `ParseResult.succeed / fail` | standard | `return value` / `addIssue({ message }); return NEVER` inside `z.transform` |  |
| `Schema.decodeUnknown / decodeUnknownSync / validateSync` | standard | `await use(decode(S)(x))` / `z.parse(S, x)` / `z.parse(S, x)` |  |
| `Schema.encodeSync / encodeUnknownSync` | open | `Codec.encode(value)` | Q-C08-11 |

## Use these instead



- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): Standard Schema validator (functions, tree-shakable). snippets use its spelling; MIT
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): Standard Schema validator. widest ecosystem; MIT
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): Standard Schema validator with type-string syntax. fast, runtime types; MIT

## Open questions

- Q-C08-11 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/sink/concurrency.mdx.md -->

# Sink Concurrency → better-effect

Upstream page: content/docs/v3/sink/concurrency.mdx

v4 equivalent: none (v4 sink pages: introduction, creating, leftovers, operations)

What it teaches:
- Combine two sinks concurrently with zip
- Race sinks: first to complete wins

Page disposition: platform-note: better-effect page "Streams" (`@better-effect/stream`), section "Running two consumers at once (upstream: Sink.zip, Sink.race)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Running two consumers at once (upstream: Sink.zip, Sink.race)". Reason: No v4 equivalent: v4 dropped the page. `tee()` the stream and run two consumers with `all`, or `race` them

## better-effect page outline

- `const [a, b] = stream.tee(); const [x, y] = await use(all([consumeA(a), consumeB(b)]))`
- Race: `race([consumeA(a), consumeB(b)])`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Sink.zip` | platform | `all([consumeA(a), consumeB(b)])` on a teed stream |  |
| `Sink.race` | core | `race([...])`; Q-C08-03 |  |
| `Sink.as` | platform | `await use(drain(stream)); const out = value;` |  |
| `Sink.forEach` | package | `await use(forEach(stream, (x) => save(x)))` | N-C08-05; the callback may return an op |
| `Stream.make` | platform | `[a, b, c]` |  |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | A consumer is a function from an iterable to an op (see Sink, batch C11) |
| `Stream.schedule` | core | `async function* () { for await (const x of src) { yield x; await sleep(100); } }` | Fixed spacing; a policy function for variable delays; `throttle` to drop instead of delay |
| `Schedule.spaced` | package | `retry(op, { times: 3, delay: 250 })` / `repeat(op, { delay: 5_000 })` | Fixed delay is opt-in (R3) |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Open questions

- Q-C08-03 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/sink/creating.mdx.md -->

# Creating Sinks → better-effect

Upstream page: content/docs/v3/sink/creating.mdx

v4 equivalent: content/docs/v4/sink/creating.mdx

What it teaches:
- head, last, count, sum, take, drain, timed, forEach; succeed/fail; collecting (all, N, while, sets, maps); folding variants

Page disposition: platform-note: better-effect page "Streams" (`@better-effect/stream`), section "Common consumers (upstream: Sink constructors)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Common consumers (upstream: Sink constructors)". Reason: Same as v4: each sink is a few lines over `for await`; collectors go through `collect`

## better-effect page outline

- Table of constructors and loop spellings

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Sink.collectAll / collectAllN / collectAllWhile` | platform | `collect(stream)`; `take(stream, n)`; loop with `break` |  |
| `Sink.collectAllToSet / ToSetN / ToMap / ToMapN` | platform | `new Set(await collect(s))`; `new Map(...)` |  |
| `Sink.foldLeft / foldWeighted` | platform | loop with accumulator and weight counter |  |
| `Sink.count` | platform | `let count = 0; for await (const _ of stream) count++;` |  |
| `Sink.drain` | package | `await use(drain(stream))` | N-C08-05 |
| `Sink.fail` | core | `return fail(new Rejected())` in the op that consumes the stream |  |
| `Sink.fold` | platform | `let acc = init; for await (const x of stream) acc = step(acc, x);` | A `for await` loop with `break` is the consumer |
| `Sink.foldUntil` | platform | `let acc = init; for await (const x of stream) { acc = step(acc, x); if (done(acc)) break; }` |  |
| `Sink.forEach` | package | `await use(forEach(stream, (x) => save(x)))` | N-C08-05; the callback may return an op |
| `Sink.head` | platform | `let first: T \| undefined; for await (const x of stream) { first = x; break; }` | `undefined` replaces `None` |
| `Sink.last` | platform | `let last: T \| undefined; for await (const x of stream) last = x;` |  |
| `Sink.succeed` | not-needed | Nothing to write; a value you already have needs no consumer: `const result = 42` |  |
| `Sink.sum` | platform | `let sum = 0; for await (const x of stream) sum += x;` |  |
| `Sink.take` | platform | `const out: T[] = []; for await (const x of stream) { out.push(x); if (out.length === n) break; }` | See note on `take(n)`; aligned to API ledger (R-B) |
| `Sink.timed` | platform | `const t0 = now(); await use(drain(stream)); const ms = now() - t0;` |  |
| `Stream.empty` | platform | `[]` | Any iterable works with `for await` |
| `Stream.iterate` | platform | `function* () { for (let x = seed; ; x = f(x)) yield x; }` |  |
| `Stream.make` | platform | `[a, b, c]` |  |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | A consumer is a function from an iterable to an op (see Sink, batch C11) |
| `Stream.runCollect` | package | `const items = await use(collect(src))` | `@better-effect/stream` terminal (N-C08-05); or `await Array.fromAsync(src)` |
| `Stream.schedule` | core | `async function* () { for await (const x of src) { yield x; await sleep(100); } }` | Fixed spacing; a policy function for variable delays; `throttle` to drop instead of delay |
| `Stream.tap` | package | `tap(src, (x) => metrics.seen(x))` | `@better-effect/stream` (N-C08-05) |
| `Stream.transduce` | platform | `async function* () { let acc = initial; for await (const x of src) { acc = step(acc, x); if (isComplete(acc)) { yield acc; acc = initial; } } yield acc; }` | A fold that emits and restarts; no Sink type (batch C11) |
| `Chunk.append` | platform | plain array; `[...a, x]` |  |
| `Chunk.empty` | platform | plain array; `[]` |  |
| `Schedule.spaced` | package | `retry(op, { times: 3, delay: 250 })` / `repeat(op, { delay: 5_000 })` | Fixed delay is opt-in (R3) |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/sink/introduction.mdx.md -->

# Sink Introduction → better-effect

Upstream page: content/docs/v3/sink/introduction.mdx

v4 equivalent: content/docs/v4/sink/introduction.mdx

What it teaches:
- A Sink consumes stream elements and produces a result; Stream.run applies it

Page disposition: platform-note: better-effect page "Streams" (`@better-effect/stream`), section "Consumers are loops (upstream: Sink, Stream.run)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Consumers are loops (upstream: Sink, Stream.run)". Reason: Same as v4: a consumer is a `for await` loop or function over `AsyncIterable`

## better-effect page outline

- `const firstThree = await take(stream, 3)`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Sink.take` | platform | `const out: T[] = []; for await (const x of stream) { out.push(x); if (out.length === n) break; }` | See note on `take(n)`; aligned to API ledger (R-B) |
| `Stream.make` | platform | `[a, b, c]` |  |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | A consumer is a function from an iterable to an op (see Sink, batch C11) |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Notes and gaps



---
<!-- file: web/content/docs/v3/sink/leftovers.mdx.md -->

# Sink Leftovers → better-effect

Upstream page: content/docs/v3/sink/leftovers.mdx

v4 equivalent: content/docs/v4/sink/leftovers.mdx

What it teaches:
- Elements not consumed by a sink are leftovers; collect or ignore them

Page disposition: platform-note: better-effect page "Streams" (`@better-effect/stream`), section "Stopping early and what remains (upstream: Sink leftovers)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Stopping early and what remains (upstream: Sink leftovers)". Reason: Same as v4: with an iterator, `break` leaves the rest in the iterator; keep calling `it.next()` to take the remainder

## better-effect page outline

- `const it = stream[Symbol.asyncIterator]()` then take, then continue

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Sink.collectLeftover` | platform | continue iterating the same iterator and `collect` it |  |
| `Sink.head` | platform | `let first: T \| undefined; for await (const x of stream) { first = x; break; }` | `undefined` replaces `None` |
| `Sink.take` | platform | `const out: T[] = []; for await (const x of stream) { out.push(x); if (out.length === n) break; }` | See note on `take(n)`; aligned to API ledger (R-B) |
| `Sink.ignoreLeftover` | not-needed | Nothing to write; there are no leftovers. `break` stops the source |  |
| `Stream.make` | platform | `[a, b, c]` |  |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | A consumer is a function from an iterable to an op (see Sink, batch C11) |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Notes and gaps



---
<!-- file: web/content/docs/v3/sink/operations.mdx.md -->

# Sink Operations → better-effect

Upstream page: content/docs/v3/sink/operations.mdx

v4 equivalent: content/docs/v4/sink/operations.mdx

What it teaches:
- mapInput, dimap, map, filterInput; transduce

Page disposition: platform-note: better-effect page "Streams" (`@better-effect/stream`), section "Adapting a consumer (upstream: Sink.mapInput, Sink.map, Stream.transduce)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Adapting a consumer (upstream: Sink.mapInput, Sink.map, Stream.transduce)". Reason: Same as v4: map and filter the source with operators, then consume

## better-effect page outline

- `collect(filter(map(stream, f), p))`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Sink.dimap / filterInput / collectAllN` | platform | `map`/`filter` operators then a consumer |  |
| `Number.parseFloat` | platform | `Number.parseFloat(s)` |  |
| `Sink.map` | platform | `const out = f(await use(collect(stream)))` | Transform the result with an expression |
| `Sink.mapInput` | package | `collect(map(stream, f))` | Map the stream before the terminal (`map`, N-C08-05) |
| `Sink.sum` | platform | `let sum = 0; for await (const x of stream) sum += x;` |  |
| `Stream.fromIterable` | platform | The iterable itself: `for await (const x of new Set([1, 2]))` | `ReadableStream.from(iterable)` when a stream object is needed |
| `Stream.make` | platform | `[a, b, c]` |  |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | A consumer is a function from an iterable to an op (see Sink, batch C11) |
| `Stream.runCollect` | package | `const items = await use(collect(src))` | `@better-effect/stream` terminal (N-C08-05); or `await Array.fromAsync(src)` |
| `Stream.transduce` | platform | `async function* () { let acc = initial; for await (const x of src) { acc = step(acc, x); if (isComplete(acc)) { yield acc; acc = initial; } } yield acc; }` | A fold that emits and restarts; no Sink type (batch C11) |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Notes and gaps



---
<!-- file: web/content/docs/v3/state-management/ref.mdx.md -->

# Ref → better-effect

Upstream page: content/docs/v3/state-management/ref.mdx

v4 equivalent: content/docs/v4/state-management/ref.mdx

What it teaches:
- Ref is a mutable reference modified atomically in a concurrent program
- make, get, set, update, modify, getAndUpdate; sharing between fibers

Page disposition: platform-note: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Shared state is a variable (upstream: Ref)"

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Shared state is a variable (upstream: Ref)". Reason: Same as v4: JS is single-threaded between awaits, so `let` or `{ current }` updates are atomic

## better-effect page outline

- `let count = 0; count++`
- Atomic read-modify-write is safe if no `await` in between

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Ref.set / getAndSet / getAndUpdate / modifyAndGet` | platform | `ref.current = v`; `const old = ref.current; ref.current = v` |  |
| `Effect.fork (sharing)` | core | `group.spawn(op)` closing over the variable |  |
| `Ref.Ref` | platform | `let count = 0`, or `const ref = { current: 0 }` when the cell must be passed around |  |
| `Ref.make` | platform | `const ref = { current: initial }` |  |
| `Ref.get` | platform | `ref.current` |  |
| `Ref.update` | platform | `ref.current = f(ref.current)` |  |
| `Ref.modify` | platform | `const [out, next] = f(ref.current); ref.current = next` |  |
| `Chunk.append` | platform | plain array; `[...a, x]` |  |
| `Chunk.empty` | platform | plain array; `[]` |  |
| `Effect.provideService` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.provideServiceEffect` | core | `const db = await use(connect); return use(provide(sub, { db }))` | At the root this is `wire({ db: () => … })` |
| `Effect.zip` | core | `const [a, b] = await use(all([x, y], { concurrency: 1 }))` (migration writes `concurrency: 1`, DL-59; drop it to run both at once) |  |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Fiber.join` | core | `await use(handle)` / `await handle` inside the scope | Failure propagates to the scope |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Notes and gaps



---
<!-- file: web/content/docs/v3/state-management/subscriptionref.mdx.md -->

# SubscriptionRef → better-effect

Upstream page: content/docs/v3/state-management/subscriptionref.mdx

v4 equivalent: content/docs/v4/state-management/subscriptionref.mdx

What it teaches:
- A Ref whose changes stream to subscribers; changes stream, Stream.take, multiple subscribers

Page disposition: merge: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Observable values (upstream: SubscriptionRef, SubscriptionRef.changes)"

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Observable values (upstream: SubscriptionRef, SubscriptionRef.changes)". Reason: Same as v4; open Q-C12-01 observable value

## better-effect page outline

- Variable plus `topic` with replay 1
- `for await (const v of sub)`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `SubscriptionRef.make` | open | Today: `const state = { current: initial }; const changes = topic<T>({ capacity: Infinity, replay: 1 }); changes.tryPublish(initial)`. Q-C12-01 | Would be `observable(initial)` |
| `SubscriptionRef.changes` | open | Today: `using sub = changes.subscribe(); for await (const v of sub) render(v)`. Q-C12-01 | Current value first (replay), then every update |
| `Stream.Stream` | standard | `AsyncIterable<T>` (or `ReadableStream<T>` for byte and Web-API sources) | No own stream type (DL-03) |
| `Stream.take` | new-in-be | `take(src, 10)` | N-C12-01; today: `async function* () { let n = 0; if (limit > 0) for await (const x of src) { yield x; if (++n >= limit) return; } }`; N-C12-01 (settles Q-P03-01 for this operator) |
| `Stream.runCollect` | package | `const items = await use(collect(src))` | `@better-effect/stream` terminal (N-C08-05); or `await Array.fromAsync(src)` |
| `Ref.Ref` | platform | `let count = 0`, or `const ref = { current: 0 }` when the cell must be passed around |  |
| `Ref.update` | platform | `ref.current = f(ref.current)` |  |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.forever` | platform | `while (!signal.aborted) { await use(sub) }` |  |
| `Fiber.interrupt` | open | Today: `const c = new AbortController(); group.spawn(provideSignal(op, c.signal)); c.abort(reason)` (pattern not yet in G2). Q-C09-01 | Does a spawn handle have `abort(reason)`, or is a caller-owned `AbortController` passed to `spawn` the pattern?; Q-C09-01 (abort handle on spawn) |
| `Random.nextIntBetween` | platform | `Math.floor(Math.random() * (max - min + 1)) + min` (inclusive), or `crypto.randomInt(min, max + 1)` on Node | State whether `max` is inclusive at the call site |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |

## Open questions

- Q-C12-01 (reused): observable value helper.

## Notes and gaps



---
<!-- file: web/content/docs/v3/state-management/synchronizedref.mdx.md -->

# SynchronizedRef → better-effect

Upstream page: content/docs/v3/state-management/synchronizedref.mdx

v4 equivalent: content/docs/v4/state-management/synchronizedref.mdx

What it teaches:
- A Ref with effectful atomic updates (updateEffect)

Page disposition: merge: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Serialised async updates (upstream: SynchronizedRef.updateEffect)"

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Serialised async updates (upstream: SynchronizedRef.updateEffect)". Reason: Same as v4: `semaphore(1)` around a variable

## better-effect page outline

- `await using _ = await lock.acquire(); ref.current = await next(ref.current)`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `SynchronizedRef.make` | package | `const ref = { current: initial }; const lock = semaphore(1)` |  |
| `SynchronizedRef.get` | platform | `ref.current` |  |
| `SynchronizedRef.updateEffect` | package | `await using _lock = await lock.acquire({ signal }); ref.current = await use(g(ref.current));` | The one this module exists for |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.Effect` | core | `Op<A, E, R>` | G1 parity table, row 1 |

## Notes and gaps



---
<!-- file: web/content/docs/v3/stream/consuming-streams.mdx.md -->

# Consuming Streams → better-effect

Upstream page: content/docs/v3/stream/consuming-streams.mdx

v4 equivalent: content/docs/v4/stream/consuming-streams.mdx

What it teaches:
- runCollect, runForEach, fold, sinks

Page disposition: merge: better-effect page "Streams" (`@better-effect/stream`), section "Consuming (upstream: Stream.runCollect, runForEach, runFold)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Consuming (upstream: Stream.runCollect, runForEach, runFold)". Reason: Same section as v4: `collect`, `forEach`, `drain` (N-C08-05) and `for await`

## better-effect page outline

- `await collect(stream)`
- `await forEach(stream, f)`
- Fold: loop with accumulator

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.fold / runFoldWhile` | platform | `let acc = init; for await (const x of s) { acc = f(acc, x); if (done(acc)) break }` |  |
| `Stream.make` | platform | `[a, b, c]` |  |
| `Stream.run` | package | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | A consumer is a function from an iterable to an op (see Sink, batch C11) |
| `Stream.runCollect` | package | `const items = await use(collect(src))` | `@better-effect/stream` terminal (N-C08-05); or `await Array.fromAsync(src)` |
| `Stream.runForEach` | package | `await use(forEach(src, (x) => use(save(x))))` | `@better-effect/stream` terminal (N-C08-05); or a `for await` loop in the body |
| `Stream.runFold` | platform | `let acc = initial; for await (const x of src) acc = f(acc, x);` |  |
| `Sink.sum` | platform | `let sum = 0; for await (const x of stream) sum += x;` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/stream/creating.mdx.md -->

# Creating Streams → better-effect

Upstream page: content/docs/v3/stream/creating.mdx

v4 equivalent: content/docs/v4/stream/creating.mdx

What it teaches:
- Constructors: make, empty, void, range, iterate, scoped, from success/failure, chunks, effect, callbacks, iterables, async iterables, repetition, ticks, unfold, paginate, queue and PubSub, schedule

Page disposition: merge: better-effect page "Streams" (`@better-effect/stream`), section "Sources (upstream: Stream constructors)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Sources (upstream: Stream constructors)". Reason: Same section as v4; generator functions are the main constructor

## better-effect page outline

- `async function*` for custom sources
- `ReadableStream.from(iterable)`
- Callback: wrap in `channel`
- Repeat/unfold/paginate: loops in a generator

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.async` | platform | `channel` fed by a callback, iterated with `for await` |  |
| `Stream.fromChunk / fromChunks` | platform | `ReadableStream.from(chunks)` or async generator |  |
| `Stream.paginateChunk / paginateChunkEffect / unfoldChunk / unfoldChunkEffect / unfoldEffect` | platform | `async function*` with a loop |  |
| `Stream.repeatValue / repeatEffect / repeatEffectOption` | platform | `while (!signal.aborted) yield value` |  |
| `Stream.void` | platform | `ReadableStream.from([undefined])` |  |
| `Schedule.compose` | package | policy helpers |  |
| `Context.Tag` | not-needed | property name in the deps object (ST-09 by name only) |  |
| `Stream.make` | platform | `[a, b, c]` |  |
| `Stream.empty` | platform | `[]` | Any iterable works with `for await` |
| `Stream.range` | platform | `Array.from({ length: end - start + 1 }, (_, i) => start + i)` | A generator with a `for` loop when the range is large |
| `Stream.iterate` | platform | `function* () { for (let x = seed; ; x = f(x)) yield x; }` |  |
| `Stream.succeed` | platform | `[value]` |  |
| `Stream.fail` | open | Today: the consuming op does `return fail(new SourceDown())`; a source that fails per element yields `Result<T, E>` values. Q-C08-10 | Typed stream failures are undecided |
| `Stream.scoped` | platform | `async function* () { await using conn = await connect(); yield* conn.rows(); }` | Disposed on end, throw and early `return()` of the consumer (CC-05) |
| `Stream.fromEffect` | core | `async function* () { yield await use(loadUser(id)); }` | `use` keeps the typed-failure rules of the enclosing op |
| `Stream.fromIterable` | platform | The iterable itself: `for await (const x of new Set([1, 2]))` | `ReadableStream.from(iterable)` when a stream object is needed |
| `Stream.fromIterableEffect` | core | `async function* () { yield* await use(loadRows); }` |  |
| `Stream.fromAsyncIterable` | platform | The async iterable itself | No conversion step |
| `Stream.fromPubSub` | new-in-be | `using sub = t.subscribe(); for await (const e of sub) …` | `topic` is N-C10-02 |
| `Stream.fromQueue` | package | `for await (const job of ch) …` | A `@better-effect/sync` `channel` is an `AsyncIterable`; ends when closed and drained |
| `Stream.fromSchedule` | package | `async function* () { for (let i = 0; ; i++) { const d = policy(i); if (d === undefined) return; await sleep(d); yield i; } }` | `policy` from `@better-effect/schedule` |
| `Stream.paginate` | core | `async function* () { let cursor: string \| undefined; do { const page = await use(fetchPage(cursor)); yield* page.items; cursor = page.next; } while (cursor !== undefined); }` | The loop every API client writes |
| `Stream.provideService` | not-needed | Nothing to write; the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `Stream.repeat` | package | `async function* () { for (let i = 0; ; i++) { yield* open(); const d = policy(i); if (d === undefined) return; await sleep(d); } }` | `policy` from `@better-effect/schedule`; `open` re-creates the source |
| `Stream.runCollect` | package | `const items = await use(collect(src))` | `@better-effect/stream` terminal (N-C08-05); or `await Array.fromAsync(src)` |
| `Stream.take` | new-in-be | `take(src, 10)` | N-C12-01; today: `async function* () { let n = 0; if (limit > 0) for await (const x of src) { yield x; if (++n >= limit) return; } }`; N-C12-01 (settles Q-P03-01 for this operator) |
| `Stream.tick` | core | `async function* () { for (;;) { yield; await sleep(1000); } }` | Ambient `sleep`, so `fakeClock` controls it |
| `Stream.unfold` | platform | `async function* () { let state = seed; for (;;) { const r = step(state); if (r === undefined) return; yield r[0]; state = r[1]; } }` | `await use(step(state))` when the step is an op |
| `Chunk.make` | platform | plain array; array literal `[a, b, c]` |  |
| `Chunk.map` | platform | plain array; `a.map(f)` |  |
| `Chunk.of` | platform | plain array; `[x]` |  |
| `Chunk.range` | platform | plain array; `Array.from({ length: end - start + 1 }, (_, i) => start + i)` |  |
| `Option.match` | platform | `x === undefined ? onNone() : onSome(x)` | Conditional expression |
| `Option.some` | platform | `value` | The value is the "some" |
| `Option.none` | platform | `undefined` | Literal |
| `Effect.acquireUseRelease` | platform | `await using dir = await tempDir(); return work(dir.path)` | R3 mapping |
| `Effect.map` | core | `map(sub, f)`; in a body: `f(await use(sub))` | G2 5.2 combinators |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.sync` | platform | the statement itself, inside the body |  |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Random.nextBoolean` | platform | `Math.random() < 0.5` | Q-C10-05 only concerns ambient/seeded random |
| `Random.nextInt` | platform | `crypto.getRandomValues(new Uint32Array(1))[0]` | Q-C10-05 only concerns ambient/seeded random |
| `Schedule.forever` | package | `repeat(poll, { delay: 5_000 })` (ends when the signal aborts) | `retry` has no unbounded form (CC-06) |
| `Schedule.recurs` | package | `retry(op, { times: 3 })` |  |
| `Schedule.spaced` | package | `retry(op, { times: 3, delay: 250 })` / `repeat(op, { delay: 5_000 })` | Fixed delay is opt-in (R3) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Open questions

- Q-P03-01 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/stream/error-handling.mdx.md -->

# Stream Error Handling → better-effect

Upstream page: content/docs/v3/stream/error-handling.mdx

v4 equivalent: content/docs/v4/stream/error-handling.mdx

What it teaches:
- Recover from failure and defects; from some errors; to an effect; retry; refine; timeouts

Page disposition: merge: better-effect page "Streams" (`@better-effect/stream`), section "Failures (upstream: Stream.catch, catchCause, onError, retry, timeout)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Failures (upstream: Stream.catch, catchCause, onError, retry, timeout)". Reason: Same section as v4; depends on Q-C08-10 typed stream failures; idle timeout is Q-P03-02

## better-effect page outline

- `orElse(stream, fallbackStream)` (operator, N-C08-05 family)
- try/catch around the loop
- `retry` restarts the source
- Idle timeout `timeout(stream, { idle })` (Q-P03-02)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.catchAll / catchSome / catchSomeCause / catchAllCause / orElse / orElseEither` | open | Q-C08-10: depends on how a stream ends with a typed failure |  |
| `Stream.refineOrDie / dieMessage` | platform | rethrow the unexpected: `if (!(e instanceof Expected)) throw e` |  |
| `Stream.timeoutFail / timeoutFailCause / timeoutTo` | open | Q-P03-02 idle timeout with typed failure |  |
| `Number.isNaN` | platform | `Number.isNaN(n)` |  |
| `Cause.isDie` | core | `o.kind === "defect"` |  |
| `Stream.fail` | open | Today: the consuming op does `return fail(new SourceDown())`; a source that fails per element yields `Result<T, E>` values. Q-C08-10 | Typed stream failures are undecided |
| `Stream.fromEffect` | core | `async function* () { yield await use(loadUser(id)); }` | `use` keeps the typed-failure rules of the enclosing op |
| `Stream.make` | platform | `[a, b, c]` |  |
| `Stream.concat` | platform | `async function* () { yield* a; yield* b; }` |  |
| `Stream.onError` | platform | `async function* () { try { yield* src; } catch (e) { await cleanup(e); throw e; } }` |  |
| `Stream.retry` | package | `retry(consume, { times: 3, retryOnError: "SourceDown" })` | `@better-effect/schedule`, around the op that opens and consumes the stream; resume from a cursor in user code |
| `Stream.timeout` | package | `takeUntil(src, AbortSignal.timeout(30_000))` | Overall deadline; a per-element idle limit is `timeout(airlock({ classify })(() => it.next()), 5_000, { orElse })` in a manual `next()` loop |
| `Stream.runCollect` | package | `const items = await use(collect(src))` | `@better-effect/stream` terminal (N-C08-05); or `await Array.fromAsync(src)` |
| `Effect.orDie` | core | `orElse(sub, (e) => { throw new Error('unexpected', { cause: e }) })` | Turns a failure into a defect on purpose |
| `Effect.never` | platform | `await new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))` | Settles only on abort |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.runPromiseExit` | core | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `Schedule.exponential` | package | `exponential({ base: 100, factor: 2, max: 5 })` | G2 RT-03 |
| `Option.none` | platform | `undefined` | Literal |
| `Option.some` | platform | `value` | The value is the "some" |
| `Cause.die` | platform | `throw new Error(message, { cause })` | Defects stay native throws (DL-27) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Open questions

- Q-C08-10, Q-P03-02 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/stream/introduction.mdx.md -->

# Stream Introduction → better-effect

Upstream page: content/docs/v3/stream/introduction.mdx

v4 equivalent: content/docs/v4/stream/introduction.mdx

What it teaches:
- A Stream is a lazy sequence of values with effects, errors and resources; use cases

Page disposition: keep: better-effect page "Streams" (`@better-effect/stream`)

Target: better-effect page "Streams" (`@better-effect/stream`). Reason: Same page as v4; streams are async iterables / Web Streams plus `@better-effect/stream` operators

## better-effect page outline

- What a stream is: `AsyncIterable<T>`
- Why not arrays: unbounded or slow sources
- Operators from `@better-effect/stream`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.empty` | platform | `[]` | Any iterable works with `for await` |
| `Stream.succeed` | platform | `[value]` |  |
| `Stream.range` | platform | `Array.from({ length: end - start + 1 }, (_, i) => start + i)` | A generator with a `for` loop when the range is large |
| `Stream.iterate` | platform | `function* () { for (let x = seed; ; x = f(x)) yield x; }` |  |
| `Chunk.make` | platform | plain array; array literal `[a, b, c]` |  |
| `Option.some` | platform | `value` | The value is the "some" |
| `Effect.fail` | core | `return fail(new NotFound({ id }))` |  |
| `Effect.succeed` | platform | `return value` |  |

## Open questions

- Q-C08-10, Q-P03-01 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/stream/operations.mdx.md -->

# Stream Operations → better-effect

Upstream page: content/docs/v3/stream/operations.mdx

v4 equivalent: content/docs/v4/stream/operations.mdx

What it teaches:
- tap, take, map family, filter, scan, drain, changes, zip, partition, grouping, concat, merge, interleave, intersperse, broadcast, buffer, debounce, throttle, schedule

Page disposition: merge: better-effect page "Streams" (`@better-effect/stream`), section "Operators (upstream: Stream operations)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Operators (upstream: Stream operations)". Reason: Same section as v4; operator set per N-C08-05 and N-C12-01; the rest are generator loops or Array methods on batches (Q-P03-01)

## better-effect page outline

- Accepted operators table
- Everything else: a short `async function*`
- Zip, partition and group: Q-P03-01

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.concatAll / mapConcat` | platform | `for await` nested loops in a generator |  |
| `Stream.mergeWith` | package | `merge([a, b])` then `map` before merging |  |
| `Stream.partitionEither` | platform | two filters on a teed source (`tee()`) |  |
| `Stream.zipAll / zipAllWith` | platform | loop pulling both iterators |  |
| `Stream.repeatEffect / repeatValue` | platform | `while (!signal.aborted) yield …` |  |
| `Either.left / right` | core | `err` / `ok` |  |
| `Stream.as` | package | `map(src, () => value)` |  |
| `Stream.broadcast` | new-in-be | `const t = topic<T>({ capacity: 16 }); group.spawn(forEach(src, (x) => t.publish(x, signal)));` then one `using sub = t.subscribe()` per consumer | N-C10-02 |
| `Stream.buffer` | package | `buffer(src, { capacity: 16 })` | `@better-effect/stream` (N-C08-05); `overflow: "slide" \| "drop"` as for `channel` |
| `Stream.changes` | platform | `async function* () { let has = false, prev: T \| undefined; for await (const x of src) { if (!has \|\| x !== prev) yield x; has = true; prev = x; } }` | aligned to API ledger (R-B) |
| `Stream.concat` | platform | `async function* () { yield* a; yield* b; }` |  |
| `Stream.cross` | platform | `async function* () { const ys = await Array.fromAsync(b); for await (const x of a) for (const y of ys) yield [x, y] as const; }` | The right side is collected once |
| `Stream.debounce` | new-in-be | `debounce(src, 300)` | N-C12-01; emits an element once no newer one arrived for 300 ms |
| `Stream.drain` | package | `await use(drain(src))` | `@better-effect/stream` terminal (N-C08-05); or `for await (const _ of src) {}` |
| `Stream.filter` | package | `filter(src, (x) => x.active)` | `@better-effect/stream` (N-C08-05); type guards narrow |
| `Stream.flatMap` | platform | `async function* () { for await (const x of src) yield* inner(x); }` | Sequential; concurrent form is `merge`. Not a better-effect name (CC-08) |
| `Stream.forever` | platform | `async function* () { while (!signal.aborted) yield* open(); }` |  |
| `Stream.fromEffect` | core | `async function* () { yield await use(loadUser(id)); }` | `use` keeps the typed-failure rules of the enclosing op |
| `Stream.fromIterable` | platform | The iterable itself: `for await (const x of new Set([1, 2]))` | `ReadableStream.from(iterable)` when a stream object is needed |
| `Stream.fromSchedule` | package | `async function* () { for (let i = 0; ; i++) { const d = policy(i); if (d === undefined) return; await sleep(d); yield i; } }` | `policy` from `@better-effect/schedule` |
| `Stream.groupBy` | package | `const groups = new Map<string, Channel<T>>(); for await (const x of src) { const k = await use(classify(x)); let ch = groups.get(k); if (!ch) { groups.set(k, ch = channel<T>({ capacity: 16 })); group.spawn(handleGroup(k, ch)); } await ch.send(x, signal); } for (const ch of groups.values()) ch.close();` | One `@better-effect/sync` channel and one scoped child per key |
| `Stream.groupByKey` | package | The `groupBy` code with `const k = keyOf(x)` | For a finite source: `Map.groupBy(await Array.fromAsync(src), keyOf)` |
| `Stream.grouped` | package | `batch(src, { size: 100 })` | `@better-effect/stream` (N-C08-05) |
| `Stream.groupedWithin` | package | `batch(src, { size: 100, maxWait: 50 })` | Emits on size or after 50 ms, whichever comes first |
| `Stream.interleave` | platform | `async function* () { const its = [a, b].map((st) => st[Symbol.asyncIterator]()); while (its.length) for (const it of [...its]) { const r = await it.next(); if (r.done) its.splice(its.indexOf(it), 1); else yield r.value; } }` | Alternates; continues with whichever side is left |
| `Stream.interleaveWith` | platform | `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for await (const left of chooser) { const r = await (left ? ia : ib).next(); if (!r.done) yield r.value; } }` | A boolean stream picks the side |
| `Stream.intersperse` | platform | `async function* () { let first = true; for await (const x of src) { if (!first) yield separator; first = false; yield x; } }` |  |
| `Stream.intersperseAffixes` | platform | `async function* () { yield start; let first = true; for await (const x of src) { if (!first) yield middle; first = false; yield x; } yield end; }` |  |
| `Stream.iterate` | platform | `function* () { for (let x = seed; ; x = f(x)) yield x; }` |  |
| `Stream.make` | platform | `[a, b, c]` |  |
| `Stream.map` | package | `map(src, (x) => x.id)` | `@better-effect/stream` (N-C08-05) |
| `Stream.mapAccum` | platform | `async function* () { let state = initial; for await (const x of src) { const [next, out] = step(state, x); state = next; yield* out; } }` | Local state in a generator |
| `Stream.mapEffect` | package | `mapOp(src, (x) => enrich(x), { concurrency: 4 })` | `@better-effect/stream` (N-C08-05); runs an op per element |
| `Stream.merge` | package | `merge([a, b])` | `@better-effect/stream` (N-C08-05) |
| `Stream.partition` | package | The `partitionQueue` code; each channel is the `AsyncIterable` for its side | For a finite source: `Object.groupBy(await Array.fromAsync(src), (x) => (pred(x) ? "pass" : "rest"))` |
| `Stream.range` | platform | `Array.from({ length: end - start + 1 }, (_, i) => start + i)` | A generator with a `for` loop when the range is large |
| `Stream.rechunk` | package | `batch(src, { size: 100 })` |  |
| `Stream.repeat` | package | `async function* () { for (let i = 0; ; i++) { yield* open(); const d = policy(i); if (d === undefined) return; await sleep(d); } }` | `policy` from `@better-effect/schedule`; `open` re-creates the source |
| `Chunk.make` | platform | plain array; array literal `[a, b, c]` |  |
| `Chunk.size` | platform | plain array; `a.length` |  |
| `Chunk.toArray` | not-needed | nothing to write: it is already an array (`a` → `a`) | Conversions between Chunk and Array vanish; it is already an array |
| `Effect.zip` | core | `const [a, b] = await use(all([x, y], { concurrency: 1 }))` (migration writes `concurrency: 1`, DL-59; drop it to run both at once) |  |
| `Effect.onInterrupt` | platform | `signal.addEventListener('abort', () => cleanup(signal.reason), { once: true })`; after the fact: `settle` kind `'aborted'` |  |
| `Effect.scoped` | core | `await use(scope(async (group) => { await using conn = await open(); … }, { onExit: 'abort' }))` | LIFO disposal on success, failure and abort (CC-05) |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.sync` | platform | the statement itself, inside the body |  |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Fiber.join` | core | `await use(handle)` / `await handle` inside the scope | Failure propagates to the scope |
| `Random.nextInt` | platform | `crypto.getRandomValues(new Uint32Array(1))[0]` | Q-C10-05 only concerns ambient/seeded random |
| `Random.nextIntBetween` | platform | `Math.floor(Math.random() * (max - min + 1)) + min` (inclusive), or `crypto.randomInt(min, max + 1)` on Node | State whether `max` is inclusive at the call site |
| `Schedule.exponential` | package | `exponential({ base: 100, factor: 2, max: 5 })` | G2 RT-03 |
| `Schedule.spaced` | package | `retry(op, { times: 3, delay: 250 })` / `repeat(op, { delay: 5_000 })` | Fixed delay is opt-in (R3) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Open questions

- Q-P03-01 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/stream/resourceful-streams.mdx.md -->

# Resourceful Streams → better-effect

Upstream page: content/docs/v3/stream/resourceful-streams.mdx

v4 equivalent: content/docs/v4/stream/resourceful-streams.mdx

What it teaches:
- acquireRelease for streams, finalization order, ensuring

Page disposition: merge: better-effect page "Streams" (`@better-effect/stream`), section "Resources in a stream (upstream: Stream.scoped, Effect.acquireRelease, Stream.ensuring)"

Target: better-effect page "Streams" (`@better-effect/stream`), section "Resources in a stream (upstream: Stream.scoped, Effect.acquireRelease, Stream.ensuring)". Reason: Same section as v4: `try/finally` inside an async generator; `await using` in the generator body

## better-effect page outline

- `async function*` with `await using r = …`
- Finalizers run when the consumer stops (return of the iterator)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Stream.acquireRelease / finalizer` | platform | `await using` / `try/finally` in a generator |  |
| `Stream.ensuring` | platform | `async function* () { try { yield* src; } finally { await cleanup(); } }` | Runs on end, throw and early `return()` |
| `Stream.concat` | platform | `async function* () { yield* a; yield* b; }` |  |
| `Stream.flatMap` | platform | `async function* () { for await (const x of src) yield* inner(x); }` | Sequential; concurrent form is `merge`. Not a better-effect name (CC-08) |
| `Stream.fromEffect` | core | `async function* () { yield await use(loadUser(id)); }` | `use` keeps the typed-failure rules of the enclosing op |
| `Stream.runCollect` | package | `const items = await use(collect(src))` | `@better-effect/stream` terminal (N-C08-05); or `await Array.fromAsync(src)` |
| `Effect.acquireRelease` | core | `await using conn = await use(resource(connect, (c) => c.close()))` | G1 parity table |
| `Effect.addFinalizer` | platform | `await using stack = new AsyncDisposableStack(); stack.defer(() => cleanup())` |  |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.succeed` | platform | `return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log(…)` | Called directly in the body |

## Notes and gaps



---
<!-- file: web/content/docs/v3/testing/testclock.mdx.md -->

# TestClock → better-effect

Upstream page: content/docs/v3/testing/testclock.mdx

v4 equivalent: content/docs/v4/testing/testclock.mdx

What it teaches:
- TestClock controls time in tests: adjust, setTime; recurring effects, Clock, Deferred

Page disposition: keep: better-effect page "Testing" (`@better-effect/test`), section "Controlling time with fakeClock"

Target: better-effect page "Testing" (`@better-effect/test`), section "Controlling time with fakeClock". Reason: Same page as v4; `fakeClock` `advance`/`set` (Q-P03-05) and the timeout interaction (Q-P03-04)

## better-effect page outline

- `const clock = fakeClock()`; `await clock.advance(1000)`
- Recurring work
- Deferred and queue tests

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.fork` | core | `const child = group.spawn(op)` inside `scope(async s => …, { onExit: 'abort' })` | v4 name: forkChild; children abort with the scope |
| `Effect.timeoutTo` | core | `timeout(op, ms, { orElse })`; Q-P03-04 |  |
| `TestClock.adjust` | package | `await clock.advance(60_000)` | Milliseconds (convention). Wakes sleepers in deadline order. Q-P03-05 for the exact name |
| `TestClock.setTime` | package | `await clock.set(new Date('2026-01-01T09:00:00Z'))` | Timestamps are `Date` (convention). Q-P03-05 |
| `Clock.currentTimeMillis` | core | `now()` | R3 mapping |
| `Deferred.make` | platform | `const d = Promise.withResolvers<Result<A, E>>()` |  |
| `Deferred.await` | platform | `const result = await d.promise` | resolves to a `Result<A, E>`; check `result.kind` |
| `Deferred.succeed` | platform | `d.resolve(ok(value))` |  |
| `Queue.unbounded` | open | `channel<Job>({ capacity: Infinity })` | Explicit, because unbounded buffers are where memory goes to hide |
| `Queue.offer` | package | `const accepted = await ch.send(job, signal)` | Waits when full (`'wait'`); `false` if closed or dropped |
| `Queue.poll` | package | `const job = ch.tryReceive()` | `undefined` instead of Option |
| `Queue.take` | package | `const job = await ch.receive(signal)` | `undefined` once closed and drained |
| `Fiber.join` | core | `await use(handle)` / `await handle` inside the scope | Failure propagates to the scope |
| `Effect.sleep` | core | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `Effect.delay` | core | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `Effect.forever` | platform | `while (!signal.aborted) { await use(sub) }` |  |
| `Effect.all` | core | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `Effect.as` | platform | `await use(sub); return value` |  |
| `Effect.gen` | core | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `Effect.provide` | core | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `Effect.runPromise` | core | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Option.some` | platform | `value` | The value is the "some" |
| `Option.none` | platform | `undefined` | Literal |
| `Option.isNone` | platform | `x === undefined` | Operator; narrows |

## Use these instead



- [`vitest`](https://www.npmjs.com/package/vitest) (5.1.2): test runner with fake timers. `@better-effect/test` adds `fakeClock`; MIT
- [`@sinonjs/fake-timers`](https://www.npmjs.com/package/@sinonjs/fake-timers) (15.5.0): fake timers. used by vitest; BSD-3-Clause

## Open questions

- Q-P03-04, Q-P03-05 (reused).

## Notes and gaps



---
<!-- file: web/content/docs/v3/trait/equal.mdx.md -->

# Equal → better-effect

Upstream page: content/docs/v3/trait/equal.mdx

v4 equivalent: content/docs/v4/trait/equal.mdx

What it teaches:
- Equal compares by value instead of reference; implement the interface or use Data
- Collections HashSet and HashMap use Equal

Page disposition: platform-note: section "Equality" in better-effect page "Plain data: use the platform"

Target: section "Equality" in better-effect page "Plain data: use the platform". Reason: Same as v4: `isDeepStrictEqual` from `node:util`, or a key function for Map/Set keys

## better-effect page outline

- `isDeepStrictEqual(a, b)`
- Keys: `Map<string, V>` keyed by `${x}:${y}`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Data.struct` | platform | plain object |  |
| `Equal.Equal` | not-needed | `type Keyed = { readonly key: string }` where identity-by-value is a domain concept |  |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | Pick the comparison that the domain means |
| `Equal.symbol` | not-needed | nothing to write: delete the `[Equal.symbol]` method; give the type a `key` if it must be compared: `get key() { return `symbol{this.tenant}:symbol{this.id}` }` | No equality protocol |
| `Hash.hash` | not-needed | A key function you write (`(x) => x.id`), as in `memo(op, { key })` | Explicit keys replace generic hashing |
| `Hash.symbol` | not-needed | `class User { readonly id: string }` and key by `user.id` | No protocol symbol |
| `HashMap.empty` | platform | `new Map()` | Built-in |
| `HashMap.get` | platform | `m.get(k)` (returns `V \| undefined`) | No Option |
| `HashMap.set` | platform | `new Map(m).set(k, v)` (or `m.set` on a map you own) | Copy on write |
| `HashMap.size` | platform | `m.size` | Built-in |
| `HashSet.add` | platform | `new Set(s).add(v)` (or `s.add` on a set you own) | Copy on write |
| `HashSet.empty` | platform | `new Set()` | Built-in |
| `HashSet.size` | platform | `s.size` | Built-in |

## Use these instead

`isDeepStrictEqual` is already in Node.

- [`fast-equals`](https://www.npmjs.com/package/fast-equals) (6.4.1): deep equality. fast and typed; MIT
- [`dequal`](https://www.npmjs.com/package/dequal) (2.0.3): tiny deep equality. small; MIT

## Notes and gaps



---
<!-- file: web/content/docs/v3/trait/hash.mdx.md -->

# Hash → better-effect

Upstream page: content/docs/v3/trait/hash.mdx

v4 equivalent: content/docs/v4/trait/hash.mdx

What it teaches:
- Hash supports Equal in hash tables; implementing the interface

Page disposition: platform-note: section "Hashing" in better-effect page "Plain data: use the platform": keys, not hash codes

Target: section "Hashing" in better-effect page "Plain data: use the platform": keys, not hash codes. Reason: Same as v4: no hashing protocol; use a string key or `crypto.subtle.digest` for content hashes

## better-effect page outline

- Map key function
- `await crypto.subtle.digest("SHA-256", bytes)`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Equal.Equal` | not-needed | `type Keyed = { readonly key: string }` where identity-by-value is a domain concept |  |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | Pick the comparison that the domain means |
| `Equal.symbol` | not-needed | nothing to write: delete the `[Equal.symbol]` method; give the type a `key` if it must be compared: `get key() { return `symbol{this.tenant}:symbol{this.id}` }` | No equality protocol |
| `Hash.hash` | not-needed | A key function you write (`(x) => x.id`), as in `memo(op, { key })` | Explicit keys replace generic hashing |
| `Hash.symbol` | not-needed | `class User { readonly id: string }` and key by `user.id` | No protocol symbol |

## Notes and gaps


