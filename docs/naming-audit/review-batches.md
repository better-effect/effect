# Naming audit: review batches

Part of the [naming audit](README.md). All 1205 rows in review order (everyday core APIs first), in 25 batches of 50. The owner reviews them in chat, one batch at a time. "=" in "Our name" means better-effect keeps Effect's name. The note is a short form of the row's reason. The full row (reason, rule, decisions, proposal) is in the group file of its module; see the [README](README.md#files).

Verdicts: keep; revert-candidate (use the Effect name unless the owner keeps ours); unclear (owner decides); keep (Qnn) / revert (Qnn) / decided Qnn: … (decided by the owner, see the README "Owner decisions").

## Batch 1 (rows 1–50)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 1 | Brand | `BrandError` | `ParseError` from `@better-effect/schema` | keep | one error for every boundary decode |
| 2 | Brand | `make` | `decode(schema)` with the validator's brand feature | keep | brands come from the Standard Schema validator |
| 3 | Cause | `isFailReason` | `r.kind === 'failure'` on a `settle` Result | keep | Cause is banned |
| 4 | Cause | `isDieReason` | `r.kind === 'defect'` on a `settle` Result | keep | predicate becomes a kind check |
| 5 | Cause | `isInterruptReason` | `r.kind === 'aborted'` on a `settle` Result | keep | interrupt became a cooperative AbortSignal abort (different semantics) |
| 6 | Cause | `Fail` | `Err<E>` type (`kind: 'failure'`) | keep | Cause reasons are banned vocabulary |
| 7 | Cause | `fail` | `fail(error)` in an op body; `err(error)` for a bare Result | keep | the body verb keeps Effect's `fail` |
| 8 | Cause | `hasInterruptsOnly` | `r.kind === 'aborted'` | keep | one kind per result, nothing to search |
| 9 | Cause | `map` | `mapError(op, f)` | keep | maps the one typed error at op level |
| 10 | Cause | `squash` | fields of the `settle` Result (`error` / `defect` / `reason`) | keep | the result already holds one main ending chosen by precedence, so no … |
| 11 | Cause | `hasFails` | `r.kind === 'failure'` then `r.error` | keep | no cause tree to search and no Option (banned FP words) |
| 12 | Cause | `findFail` | `r.kind === 'failure'` then `r.error` | keep | no cause tree to search and no Option (banned FP words) |
| 13 | Cause | `findError` | `r.kind === 'failure'` then `r.error` | keep | no cause tree to search and no Option (banned FP words) |
| 14 | Cause | `findErrorOption` | `r.kind === 'failure'` then `r.error` | keep | no cause tree to search and no Option (banned FP words) |
| 15 | Cause | `hasDies` | `r.kind === 'defect'` then `r.defect` | keep | no tree to search |
| 16 | Cause | `findDie` | `r.kind === 'defect'` then `r.defect` | keep | no tree to search |
| 17 | Cause | `findDefect` | `r.kind === 'defect'` then `r.defect` | keep | no tree to search |
| 18 | Cause | `hasInterrupts` | `r.kind === 'aborted'` then `r.reason` | keep | interruption became an AbortSignal abort (cooperative) |
| 19 | Cause | `findInterrupt` | `r.kind === 'aborted'` then `r.reason` | keep | interruption became an AbortSignal abort (cooperative) |
| 20 | Cause | `YieldableError` | `NamedError('X')<{…}>` classes passed to `fail` | keep | errors are returned through `fail`, never yielded (no generators) |
| 21 | Cause | `isExceededCapacityError` | `channel` `send` / `trySend` give `false` (no error class) | keep | a refused send is a boolean return value, not an error |
| 22 | Cause | `ExceededCapacityErrorTypeId` | `channel` `send` / `trySend` give `false` (no error class) | keep | no error class, so no type id |
| 23 | Cause | `ExceededCapacityError` | `channel` `send` / `trySend` give `false` (no error class) | keep | a refused send is a boolean return value, not an error |
| 24 | Data | `TaggedError` | `NamedError('X')<{…}>` | keep | `Tag` is banned (CC-08) and the discriminant moved from `_tag` to the … |
| 25 | ErrorReporter | `report` | `traced(name, op)` span record, or a direct call to your tracker | keep | no reporter registry |
| 26 | Exit | `Exit` | `Result<A, E>` type (four kinds) | keep | `Exit` is banned (CC-08) |
| 27 | Exit | `Success` | `Ok<A>` type (`kind: 'ok'`) | keep | Exit family is banned |
| 28 | Exit | `Failure` | `Err<E>` plus the `defect` / `aborted` kinds of `Result` | keep | a Cause-carrying failure splits into typed failure, defect and abort kinds (no … |
| 29 | Exit | `succeed` | `ok(value)` | keep | `succeed` is FP vocabulary |
| 30 | Exit | `fail` | `err(error)`; `fail(error)` inside an op body | keep | body `fail` ends the run (never returns) |
| 31 | Exit | `void` | `ok(undefined)` | keep | no separate constant (one way per task) |
| 32 | Exit | `isSuccess` | `r.kind === 'ok'` | keep | predicate replaced by a discriminant check on plain data (one way per … |
| 33 | Exit | `isFailure` | `r.kind !== 'ok'` | keep | predicate replaced by a discriminant check on plain data (one way per … |
| 34 | Exit | `hasFails` | `r.kind === 'failure'` | keep | one kind per result, no tree to search |
| 35 | Exit | `hasDies` | `r.kind === 'defect'` | keep | one kind per result |
| 36 | Exit | `hasInterrupts` | `r.kind === 'aborted'` | keep | interruption became an AbortSignal abort |
| 37 | Exit | `findDefect` | `r.defect` when `r.kind === 'defect'` | keep | a field read replaces the finder |
| 38 | Filter | `FilterEffect` | plain `(x) => Op<B, E, R>` function type | keep | no separate effectful-filter type |
| 39 | Filter | `tagged` | `recover(op, { Name: handler })` or `x.name === 'Name'` | keep | `Tag` is banned |
| 40 | Filter | `toResult` | `ok(value)` / `err(input)` built by hand | keep | Result is the one two-way carrier, built with the Rust-named constructors |
| 41 | PlatformError | `PlatformError` | app-defined `NamedError` class (e.g. `FsError`) made in `airlock` classify | keep | no platform package |
| 42 | Redacted | `Redacted` | = | keep | same name and meaning |
| 43 | Redacted | `make` | `redacted(value, { label })` | keep | flat factory named after what it returns (C1) instead of a namespaced … |
| 44 | Redacted | `value` | `reveal(secret)` | keep | flat exports lose the `Redacted.` prefix and a bare `value()` says nothing |
| 45 | Result | `Result` | = | keep | same name (also Rust) |
| 46 | Result | `Failure` | `Err<E>` type (`kind: 'failure'`) | keep (Q58) | owner Q58: succeed is banned and fail already ends an op body, … |
| 47 | Result | `Success` | `Ok<A>` type (`kind: 'ok'`) | keep | pairs with `ok()` and the `ok` kind (Rust family) |
| 48 | Result | `succeed` | `ok(value)` | keep | `succeed` is FP vocabulary |
| 49 | Result | `fail` | `err(error)` | keep | `fail` already names the body verb that ends a run |
| 50 | Result | `void` | `ok(undefined)` | keep | no separate constant (one way per task) |

## Batch 2 (rows 51–100)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 51 | Result | `failVoid` | `err(undefined)` | keep | no separate constant (one way per task) |
| 52 | Result | `getOrThrow` | `unwrap(result)` | keep (Q52) | owner Q52: DL-62, the lint rule `unwrap-at-edges` and Rust familiarity |
| 53 | Result | `succeedNone` | `ok(undefined)` | keep | `Option` is banned |
| 54 | Result | `succeedSome` | `ok(value)` | keep | `Option` is banned |
| 55 | Types | `Concurrency` | option `concurrency` of `all` / `allSettled` | keep | type becomes an option keeping Effect's word and `'unbounded'` |
| 56 | Effect | `Effect` | `Op<A, E, R>` type | keep | different semantics: an op is a plain async function with declared errors … |
| 57 | Effect | `Error` | `ErrorOf<typeof op>` type | keep | platform clash: a bare `Error` export would shadow the global `Error` class |
| 58 | Effect | `all` | = | keep | same name |
| 59 | Effect | `forEach` | `all(xs.map(f))` | keep | collapses into `all` over a mapped array, like `Promise.all` |
| 60 | Effect | `gen` | `op<Spec>('name')(async (ctx) => …)` | keep | FP vocabulary (generators) |
| 61 | Effect | `fail` | = | keep | same name and meaning |
| 62 | Effect | `failSync` | `fail` (merged) | keep | no sync/async twins |
| 63 | Effect | `fromResult` | `if (r.kind !== 'ok') return fail(r.error)` | keep | no lifting helper needed with async/await |
| 64 | Effect | `flatMap` | `await use(sub)` sequencing | keep | banned FP word |
| 65 | Effect | `flatten` | `await use(await use(outer))` | keep | FP vocabulary |
| 66 | Effect | `andThen` | `await use(sub)` sequencing | keep | different semantics: native `await` replaces the chaining combinator |
| 67 | Effect | `exit` | `settle(sub)` | keep | `Exit` is banned (CC-08) |
| 68 | Effect | `catch` | `orElse(sub, handler)` | keep | `catch` is a reserved word and cannot be imported as a bare … |
| 69 | Effect | `catchTag` | `recover(sub, { Name: handler })` | keep | `Tag` is banned and the discriminant is the platform `name`, not `_tag` … |
| 70 | Effect | `catchTags` | `recover(sub, { Name: handler })` | keep | `Tag` is banned and the discriminant is `name` (C4) |
| 71 | Effect | `catchCause` | `settle(sub)` then branch on `kind` | keep | `Cause` is banned |
| 72 | Effect | `catchIf` | `orElse` with a conditional re-fail | keep | predicate variant folds into `orElse` (Rust `or_else`) |
| 73 | Effect | `catchFilter` | `orElse` with a conditional re-fail | keep | filter variant folds into `orElse` |
| 74 | Effect | `catchCauseIf` | `settle(sub)` then branch | keep | `Cause` is banned |
| 75 | Effect | `catchCauseFilter` | `settle(sub)` then branch | keep | `Cause` is banned |
| 76 | Effect | `ignore` | `orElse(sub, () => undefined)` | keep | no separate export: written with `orElse`, one way per task |
| 77 | Effect | `ignoreCause` | `settle(sub)` and drop the outcome | keep | `Cause` is banned |
| 78 | Effect | `firstSuccessOf` | nested `orElse` or a loop | keep | no export |
| 79 | Effect | `delay` | `await sleep(ms)` before `use(sub)` | keep | combinator becomes a plain statement with the ambient `sleep` (Effect's own word) |
| 80 | Effect | `filter` | `Array.prototype.filter` after `all` | keep | platform array method plus `all` |
| 81 | Effect | `filterMap` | `all(...)` then `.filter` | keep | platform array methods |
| 82 | Effect | `filterMapEffect` | `all(...)` then `.filter` | keep | platform array methods |
| 83 | Effect | `isFailure` | `result.kind !== 'ok'` | keep | shape change: one `Result` type told apart by `kind` |
| 84 | Effect | `isSuccess` | `result.kind === 'ok'` | keep | shape change: one `Result` type told apart by `kind` |
| 85 | Effect | `context` | `deps` on the op context | keep | FP/Effect service-context concept replaced by a declared plain deps object |
| 86 | Effect | `contextWith` | `deps` on the op context | keep | service-context accessor replaced by the declared deps object |
| 87 | Effect | `acquireRelease` | `resource(acquire, release)` + `await using` | keep | bare-noun factory (C1) feeding platform `using` |
| 88 | Effect | `cached` | `@better-effect/cache` `memo(() => sub)` | keep (Q54) | owner Q54: one function covers Effect's cached* and keyed Cache, and memoize … |
| 89 | Effect | `cachedWithTTL` | `memo(() => sub, { ttl })` | keep (Q54) | owner Q54: one function covers Effect's cached* and keyed Cache, and memoize … |
| 90 | Effect | `cachedInvalidateWithTTL` | `memo(...)` handle `.invalidate()` | keep (Q54) | owner Q54: one function covers Effect's cached* and keyed Cache, and memoize … |
| 91 | Effect | `abortSignal` | `signal` on the op context | keep | platform `AbortSignal`, under the platform option name `signal` |
| 92 | Effect | `forkChild` | `group.spawn(sub)` inside `scope` | keep | `fork` is FP/fiber vocabulary |
| 93 | Effect | `forkIn` | `group.spawn(sub)` on a passed scope handle | keep | `fork` replaced by Rust's `spawn` on an explicit scope handle |
| 94 | Effect | `forkScoped` | `group.spawn(sub)` inside `scope` | keep | `fork` replaced by `spawn` |
| 95 | Effect | `fnUntraced` | function returning `op('name')(…)` | keep | `fn` is an abbreviation (C2) |
| 96 | Effect | `fn` | function returning `op('name')(…)`, `traced` for groups | keep | `fn` is an abbreviation (C2) |
| 97 | Effect | `clockWith` | `now` / `sleep` on the op context | keep | clock is ambient on the context, overridable per `run` |
| 98 | Effect | `Success` | `ValueOf<typeof op>` type | keep | pairs with `ErrorOf` (bare `Error` clashes with the global) and the `value` … |
| 99 | Effect | `Services` | `Deps<typeof op>` type | keep | different semantics: requirements are a declared plain deps object, not service tags |
| 100 | Effect | `partition` | `allSettled` then split by `kind` | keep | platform `Promise.allSettled` vocabulary |

## Batch 3 (rows 101–150)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 101 | Effect | `validate` | `allSettled(…, { concurrency: 1 })` then collect errors | keep | platform `Promise.allSettled` is the non-short-circuiting form |
| 102 | Effect | `tryPromise` | `airlock({ classify, retry })(fn)` | keep | different semantics: the one way in, with error classification and transient retry |
| 103 | Effect | `tap` | = | keep | same name and meaning |
| 104 | Effect | `option` | `recover(sub, { Name: () => undefined })` | keep | `Option` is FP vocabulary |
| 105 | Effect | `map` | = | keep | same name and meaning (also the `Array.prototype.map` word) |
| 106 | Effect | `zip` | `all([x, y])` | keep | `zip` is FP vocabulary |
| 107 | Effect | `zipWith` | `all([x, y])` then combine | keep | `zip` is FP vocabulary |
| 108 | Effect | `mapError` | = | keep | same name and meaning |
| 109 | Effect | `mapBoth` | `map(mapError(sub, f), g)` | keep | composed from Effect's own `map` and `mapError` |
| 110 | Effect | `orDie` | `orElse` + `throw` (defect on purpose) | keep | `die` is Effect runtime vocabulary |
| 111 | Effect | `tapError` | `mapError(sub, (e) => { …; return e })` | keep | no separate export |
| 112 | Effect | `tapErrorTag` | `mapError` with a `name` check | keep | `Tag` is banned and the key is `name` |
| 113 | Effect | `tapCause` | `settle(sub)` then branch on `kind` | keep | outcome observed through `settle` (platform settled vocabulary) |
| 114 | Effect | `tapCauseIf` | `settle(sub)` then branch on `kind` | keep | outcome observed through `settle` (platform settled vocabulary) |
| 115 | Effect | `tapCauseFilter` | `settle(sub)` then branch on `kind` | keep | outcome observed through `settle` (platform settled vocabulary) |
| 116 | Effect | `tapDefect` | `settle(sub)` then branch on `kind` | keep | defects observed through `settle` (`kind: 'defect'`) |
| 117 | Effect | `Retry` | `RetryOptions` type of `@better-effect/schedule` | keep | namespace becomes an options type |
| 118 | Effect | `retry` | = | keep | same name and meaning |
| 119 | Effect | `retryOrElse` | `orElse(retry(sub, opts), fallback)` | keep | composed from `retry` and `orElse` |
| 120 | Effect | `sandbox` | `settle(sub)` | keep | `sandbox` misreads for a JS developer |
| 121 | Effect | `withExecutionPlan` | `fallback(op, steps)` (`@better-effect/schedule`) | keep | shape change: no plan object, steps are plain data |
| 122 | Effect | `orElseSucceed` | `orElse(sub, () => value)` | keep | `succeed` is FP vocabulary |
| 123 | Effect | `timeout` | = | keep | same name |
| 124 | Effect | `timeoutOption` | `timeout(sub, ms, { orElse: () => undefined })` | keep | `Option` is FP vocabulary |
| 125 | Effect | `timeoutOrElse` | `timeout(sub, ms, { orElse })` | keep | function becomes the `orElse` option, keeping Effect's word |
| 126 | Effect | `sleep` | = | keep | same name and meaning (also tokio's `sleep`) |
| 127 | Effect | `timed` | `now()` before and after | keep | no wrapper |
| 128 | Effect | `raceAll` | `any([...])` | keep | Effect's race is first success, which is `Promise.any` |
| 129 | Effect | `raceAllFirst` | `race([...])` | keep | first to settle is `Promise.race` |
| 130 | Effect | `race` | `any([...])` | keep | same name kept with the platform meaning (first to settle) |
| 131 | Effect | `raceFirst` | `race([...])` | keep | first to settle is `Promise.race` |
| 132 | Effect | `match` | `map(orElse(sub, onFailure), onSuccess)` | keep | no match combinator |
| 133 | Effect | `matchCause` | `settle(sub)` + `switch (o.kind)` | keep | `Cause` is banned |
| 134 | Effect | `matchCauseEffect` | `settle(sub)` + `switch (o.kind)` | keep | `Cause` is banned |
| 135 | Effect | `matchEffect` | `map(orElse(sub, onFailure), onSuccess)` | keep | composed from `map` and `orElse` |
| 136 | Effect | `provide` | = | keep | same name |
| 137 | Effect | `provideContext` | `provide(sub, deps)` | keep | variants collapse into Effect's `provide` |
| 138 | Effect | `setContext` | `run(op, deps)` | keep | passing all deps is running the op |
| 139 | Effect | `service` | `deps.x` on the op context | keep | service tags replaced by the declared deps object |
| 140 | Effect | `serviceOption` | optional dep `deps.x?.…` | keep | `Option` is FP vocabulary |
| 141 | Effect | `updateContext` | `provide(sub, { x: … })` | keep | collapses into Effect's `provide` |
| 142 | Effect | `updateService` | `provide(sub, { x: … })` | keep | collapses into Effect's `provide` |
| 143 | Effect | `updateServiceScoped` | `provide(inner, { x: … })` | keep | deps are immutable arguments |
| 144 | Effect | `provideService` | `provide(sub, deps)` | keep | collapses into Effect's `provide` |
| 145 | Effect | `provideServiceEffect` | `use(build)` then `provide`, or `wire` | keep | build with `use`, then Effect's `provide` |
| 146 | Effect | `scope` | `scope(body, { onExit })` | keep | keeps the word `scope`, but it creates a region instead of fetching … |
| 147 | Effect | `scoped` | `scope(async (group) => …)` + `await using` | keep | collapses into `scope` |
| 148 | Effect | `scopedWith` | `scope(async (group) => …)` | keep | collapses into `scope` |
| 149 | Effect | `onError` | `settle(sub)` then branch on `kind` | keep | observed through `settle` |
| 150 | Effect | `onErrorIf` | `settle(sub)` then branch on `kind` | keep | observed through `settle` |

## Batch 4 (rows 151–200)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 151 | Effect | `onErrorFilter` | `settle(sub)` then branch on `kind` | keep | observed through `settle` |
| 152 | Effect | `onExitPrimitive` | `settle(sub)` then branch on `kind` | keep | `Exit` is banned |
| 153 | Effect | `onExit` | `settle(sub)` then branch on `kind` | keep | `Exit` is banned |
| 154 | Effect | `onExitIf` | `settle(sub)` then branch on `kind` | keep | `Exit` is banned |
| 155 | Effect | `onExitFilter` | `settle(sub)` then branch on `kind` | keep | `Exit` is banned |
| 156 | Effect | `uninterruptible` | `shield(op)` | keep | different semantics: abort-signal isolation, not fiber interruption masking |
| 157 | Effect | `Repeat` | `RepeatOptions` type of `@better-effect/schedule` | keep | namespace becomes an options type |
| 158 | Effect | `repeat` | = | keep | same name and meaning |
| 159 | Effect | `repeatOrElse` | `orElse(repeat(sub, opts), fallback)` | keep | composed from `repeat` and `orElse` |
| 160 | Effect | `replicateEffect` | `all(Array.from({ length: n }, () => sub))` | keep | platform `Array.from` plus `all` |
| 161 | Effect | `schedule` | `repeat(sub, { times, delay })` | keep | collapses into Effect's `repeat` with options |
| 162 | Effect | `scheduleFrom` | `repeat(sub, { times, delay })` | keep | collapses into `repeat` |
| 163 | Effect | `withSpan` | `withSpan(name, op)` | revert (Q53) | owner Q53: Effect name kept, readable OpenTelemetry wording with the same meaning |
| 164 | Effect | `withSpanScoped` | `withSpan(name, op)` (merged) | revert (Q53) | owner Q53: Effect name kept, readable OpenTelemetry wording with the same meaning |
| 165 | Effect | `request` | `batch(loader)` (`@better-effect/cache`) | keep | platform clash (`Request` is a global) and a shape change: a loader … |
| 166 | Effect | `requestUnsafe` | `batch(loader)` (`@better-effect/cache`) | keep | no unsafe twin |
| 167 | Effect | `RunOptions` | `RunOptions` `{ signal, clock }` (third arg of `run`) | revert (Q59) | owner Q59: Effect's name, and the platform word for an options-last argument |
| 168 | Effect | `runFork` | `run(op, deps, { signal })` + `AbortController` | keep | `fork` is banned |
| 169 | Effect | `runForkWith` | `run(op, deps, { signal })` | keep | one runner |
| 170 | Effect | `runCallbackWith` | `run(op, deps).then(cb)` | keep | one runner |
| 171 | Effect | `runCallback` | `run(op, deps).then(cb)` | keep | one runner |
| 172 | Effect | `runPromise` | `run(op, deps)` | keep | different semantics: the one runner never rejects and resolves to four kinds |
| 173 | Effect | `runPromiseWith` | `run(op, deps)` | keep | one runner, never rejects |
| 174 | Effect | `runPromiseExit` | `run(op, deps, { signal })` | keep | `Exit` is banned |
| 175 | Effect | `runPromiseExitWith` | `run(op, deps, { signal })` | keep | `Exit` is banned |
| 176 | Effect | `withLogger` | `provide(sub, { log })` | keep | the logger is an ordinary dep |
| 177 | Effect | `withLogSpan` | `withSpan(name, op)` (merged) | revert (Q53) | owner Q53: Effect name kept, readable OpenTelemetry wording with the same meaning |
| 178 | index | `Cache` | `@better-effect/cache` `memo(op, { key, ttl, shareInFlight, capacity })` | keep | package keeps Effect's name |
| 179 | index | `ChannelSchema` | `@better-effect/schema` `decode(schema)` per stream item | keep | no channel type |
| 180 | index | `Clock` | ambient `now()` / `sleep()`; `Clock` type for overrides | keep | `Clock` name kept for the override type |
| 181 | index | `Config` | `@better-effect/config` `config(schema, source)` | keep | same word as a bare-noun factory (C1) |
| 182 | index | `ConfigProvider` | `ConfigSource`: plain record or source function (`envSource`, `dirSource`) | keep | shape change: a provider service becomes a plain object or function argument |
| 183 | index | `Data` | `NamedError('X')` for errors; plain classes for data | keep | `TaggedError` uses banned `Tag` |
| 184 | index | `Effect` | `Op<A, E, R>`, `op`, `use`, `fail`, `run`, … | keep | different semantics: ops are plain async functions with declared errors and deps … |
| 185 | index | `ExecutionPlan` | `@better-effect/schedule` `fallback(op, steps)` | keep | shape change: no plan object, steps are plain data |
| 186 | index | `FiberHandle` | `@better-effect/sync` `taskSlot(group)` | keep | `Fiber` is banned |
| 187 | index | `FiberMap` | `@better-effect/sync` `taskMap(group)` | keep | `Fiber` is banned |
| 188 | index | `FiberSet` | `scope` + `group.spawn` | keep | `Fiber` is banned |
| 189 | index | `Latch` | `@better-effect/sync` `gate({ open })` | keep (Q57) | owner Q57: it opens and closes repeatedly, and it avoids Java's one-shot … |
| 190 | index | `Layer` | `@better-effect/wire` `wire({ …factories })` | keep | `Layer` is banned |
| 191 | index | `LayerMap` | `@better-effect/wire` `leaseMap(factory, { idleTtl })` | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 192 | index | `LayerRef` | `@better-effect/wire` `lazy()` handle with `refresh()` / `invalidate()` | keep | `Layer` is banned |
| 193 | index | `ManagedRuntime` | `lazy(() => wire({…}))` + `run(op, await getDeps())` | keep | no runtime object: a lazily built deps object plus the one runner |
| 194 | index | `PartitionedSemaphore` | `semaphore(n)` + `acquire({ partition })` | keep | separate type becomes an `acquire` option |
| 195 | index | `PlatformError` | app `NamedError` classes made in `airlock({ classify })` | keep | no platform packages |
| 196 | index | `PubSub` | `@better-effect/sync` `topic({ replay })` | keep (Q55) | owner Q55: owner's choice, a short word from message-broker vocabulary |
| 197 | index | `Queue` | `@better-effect/sync` `channel` | keep (Q56) | owner Q56: waiting, closing and backpressure are channel semantics (Rust mpsc, Go), … |
| 198 | index | `RcMap` | `@better-effect/wire` `leaseMap` | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 199 | index | `RcRef` | `@better-effect/wire` `lazy()` handle | keep | `Rc` is an abbreviation (C2) |
| 200 | index | `Request` | `@better-effect/cache` `batch(loader)` | keep | platform clash (global `Request`) |

## Batch 5 (rows 201–250)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 201 | index | `RequestResolver` | `batch(loader)` loader function | keep | resolver object becomes a plain loader function |
| 202 | index | `Resource` | `@better-effect/wire` `lazy()` handle with `refresh()` | keep | name clash with core `resource(acquire, release)` |
| 203 | index | `Result` | = | keep | same name (also Rust's) |
| 204 | index | `Schedule` | `@better-effect/schedule` policies (`exponential`, `jitter`, `maxElapsed`) | keep | package keeps Effect's name |
| 205 | index | `SchemaParser` | `@better-effect/schema` `decode(schema)` | keep | parser module becomes Standard Schema `decode` (Effect Schema's own verb) |
| 206 | index | `Scope` | `scope`, `resource`, `using` / `await using` | keep | keeps `scope` |
| 207 | index | `ScopedCache` | `@better-effect/wire` `leaseMap` (leases, dispose on eviction) | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 208 | index | `ScopedRef` | `@better-effect/wire` `lazy()` handle with `refresh()` | keep | merged into the `lazy` handle |
| 209 | index | `Semaphore` | = | keep | same name (also Rust's) |
| 210 | index | `Sink` | `@better-effect/stream` terminal operators; `WritableStream` | keep | platform `WritableStream` and plain terminal operators |
| 211 | index | `Stream` | = | keep | same word |
| 212 | index | `SynchronizedRef` | variable guarded by `semaphore(1)` | keep | `Ref` cells dropped |
| 213 | index | `Version` | `traced` scope version + `api-manifest.json` | keep | no runtime version registry |
| 214 | PubSub | `PubSub` | `Topic<T>` from `topic<T>({ capacity, overflow, replay })` | keep (Q55) | owner Q55: owner's choice, a short word from message-broker vocabulary |
| 215 | PubSub | `Subscription` | = | keep | same name and meaning |
| 216 | PubSub | `bounded` | option `overflow: 'wait'` (default) on `topic({ capacity })` | keep | constructor variant became an option of the one constructor (one way per … |
| 217 | PubSub | `dropping` | option `overflow: 'drop'` on `topic()` | keep | variant became an option value |
| 218 | PubSub | `sliding` | option `overflow: 'slide'` on `topic()` | keep | variant became an option value |
| 219 | PubSub | `capacity` | = | keep | same name and meaning |
| 220 | PubSub | `size` | `sub.size` per subscription; `t.subscribers` count | keep | no single shared buffer: per-subscriber `size` keeps Effect's word, subscriber count is … |
| 221 | PubSub | `sizeUnsafe` | `sub.size` (merged) | keep | no safe/unsafe pair: reading state is not an effect |
| 222 | PubSub | `isFull` | `sub.size >= t.capacity` | keep | predicate dropped |
| 223 | PubSub | `isEmpty` | `sub.size === 0` | keep | predicate dropped |
| 224 | PubSub | `shutdown` | `close({ discard: true })` (merged) | keep | shutdown/end/interrupt merge into one `close`, the platform verb (WritableStream, WebSocket, MessagePort) |
| 225 | PubSub | `end` | `await t.publish(last)` then `t.close()` | keep | final-message-then-end is two calls |
| 226 | PubSub | `endUnsafe` | `t.tryPublish(last)` then `t.close()` | keep | non-waiting publish plus platform `close` |
| 227 | PubSub | `isShutdown` | `closed` getter | keep | follows the `close` method |
| 228 | PubSub | `isShutdownUnsafe` | `t.closed` (merged) | keep | no safe/unsafe pair |
| 229 | PubSub | `awaitShutdown` | `done` promise property | keep | method became a promise property |
| 230 | PubSub | `publish` | = | keep | same name and meaning |
| 231 | PubSub | `publishUnsafe` | `t.tryPublish(value)` | keep | non-waiting twin: `try` prefix (Rust try_send, PC-031) |
| 232 | PubSub | `publishAll` | loop of `await t.publish(e, signal)` | keep | no batch variant |
| 233 | PubSub | `subscribe` | = | keep | same name |
| 234 | PubSub | `take` | `sub.receive(signal)` | keep | Rust channel vocabulary (send/receive) |
| 235 | PubSub | `takeAll` | `sub.receive()` then `sub.drain()` | keep | wait-for-one and take-the-rest are two primitives (receive + drain), no combined call |
| 236 | PubSub | `takeUpTo` | `sub.drain(n)` | keep | returns the buffered items without waiting |
| 237 | PubSub | `takeBetween` | loop over `sub.receive` / `drain`, or stream `batch` | keep | combinator became a short loop over the two primitives, or the stream … |
| 238 | PubSub | `remaining` | `sub.size` (merged) | keep | no safe/unsafe pair: reading state is not an effect |
| 239 | PubSub | `remainingUnsafe` | `sub.size` (merged) | keep | no safe/unsafe pair: reading state is not an effect |
| 240 | Queue | `Enqueue` | `Sender<T>` | keep | Rust mpsc `Sender` |
| 241 | Queue | `Dequeue` | `Receiver<T>` (also AsyncIterable) | keep | Rust mpsc `Receiver` |
| 242 | Queue | `Queue` | `Channel<T>` | keep (Q56) | owner Q56: waiting, closing and backpressure are channel semantics (Rust mpsc, Go), … |
| 243 | Queue | `make` | `channel<T>({ capacity, overflow })` | keep (Q56) | owner Q56: waiting, closing and backpressure are channel semantics (Rust mpsc, Go), … |
| 244 | Queue | `bounded` | option `overflow: 'wait'` (default) on `channel({ capacity })` | keep | constructor variant became an option of the one constructor (one way per … |
| 245 | Queue | `sliding` | option `overflow: 'slide'` on `channel()` | keep | variant became an option value |
| 246 | Queue | `dropping` | option `overflow: 'drop'` on `channel()` | keep | variant became an option value |
| 247 | Queue | `offer` | `ch.send(value, signal)` | keep (Q56) | owner Q56: waiting, closing and backpressure are channel semantics (Rust mpsc, Go), … |
| 248 | Queue | `offerUnsafe` | `ch.trySend(value)` | keep | non-waiting twin: `try` prefix (Rust try_send, PC-031) |
| 249 | Queue | `offerAll` | loop of `await ch.send(x, signal)` | keep | no batch variant |
| 250 | Queue | `offerAllUnsafe` | loop/filter over `ch.trySend(x)` | keep | no batch variant |

## Batch 6 (rows 251–300)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 251 | Queue | `end` | `close()` (merged) | keep | graceful end merges into `close`, the platform verb |
| 252 | Queue | `endUnsafe` | `ch.close()` (merged) | keep | no safe/unsafe pair |
| 253 | Queue | `interrupt` | `ch.close()` (merged) | keep | interrupt is fiber vocabulary (no fibers |
| 254 | Queue | `shutdown` | `close({ discard: true })` (merged) | keep | shutdown/end/interrupt merge into one `close`, the platform verb (WritableStream, WebSocket, MessagePort) |
| 255 | Queue | `shutdownUnsafe` | `ch.close({ discard: true })` (merged) | keep | no safe/unsafe pair |
| 256 | Queue | `clear` | `ch.drain()` | keep | returns the buffered items without waiting |
| 257 | Queue | `takeAll` | `ch.receive()` then `ch.drain()` | keep | wait-for-one and take-the-rest are two primitives (receive + drain), no combined call |
| 258 | Queue | `takeN` | `ch.receive()` then `ch.drain(n - 1)` | keep | composed from receive + drain |
| 259 | Queue | `takeBetween` | loop over `ch.receive` / `drain`, or stream `batch` | keep | combinator became a short loop over the two primitives, or the stream … |
| 260 | Queue | `take` | `ch.receive(signal)` | keep | Rust channel vocabulary (send/receive) |
| 261 | Queue | `poll` | `ch.tryReceive()` | keep | non-waiting twin with `try` prefix (Rust try_recv, PC-031) |
| 262 | Queue | `takeUnsafe` | `ch.tryReceive()` | keep | non-waiting twin with `try` prefix (Rust try_recv, PC-031) |
| 263 | Queue | `await` | `done` promise property | keep | method became a promise property |
| 264 | Queue | `size` | = | keep | same name and meaning |
| 265 | Queue | `isFull` | `ch.size >= ch.capacity` | keep | predicate dropped |
| 266 | Queue | `sizeUnsafe` | `ch.size` (merged) | keep | no safe/unsafe pair: reading state is not an effect |
| 267 | Queue | `isFullUnsafe` | `ch.size >= ch.capacity` | keep | predicate dropped |
| 268 | Queue | `into` | `group.spawn(...)` producer + `finally ch.close()` | keep | combinator became a scope child plus `close` |
| 269 | TxPubSub | `TxPubSub` | `Topic<T>` from `topic<T>({ capacity, overflow, replay })` | keep (Q55) | owner Q55: owner's choice, a short word from message-broker vocabulary |
| 270 | TxPubSub | `bounded` | option `overflow: 'wait'` (default) on `topic({ capacity })` | keep | constructor variant became an option of the one constructor (one way per … |
| 271 | TxPubSub | `dropping` | option `overflow: 'drop'` on `topic()` | keep | variant became an option value |
| 272 | TxPubSub | `sliding` | option `overflow: 'slide'` on `topic()` | keep | variant became an option value |
| 273 | TxPubSub | `capacity` | = | keep | same name and meaning |
| 274 | TxPubSub | `size` | `sub.size` (per subscription) | keep | no shared buffer |
| 275 | TxPubSub | `isEmpty` | `sub.size === 0` | keep | predicate dropped |
| 276 | TxPubSub | `isNonEmpty` | `sub.size > 0` | keep | predicate dropped |
| 277 | TxPubSub | `isFull` | `sub.size >= t.capacity` | keep | predicate dropped |
| 278 | TxPubSub | `isShutdown` | `closed` getter | keep | follows the `close` method |
| 279 | TxPubSub | `publish` | = | keep | same name and meaning |
| 280 | TxPubSub | `publishAll` | loop of `await t.publish(e, signal)` | keep | no batch variant |
| 281 | TxPubSub | `subscribe` | = | keep | same name |
| 282 | TxPubSub | `acquireSubscriber` | `t.subscribe()` (merged) | keep | acquire/release pair becomes one Disposable subscription |
| 283 | TxPubSub | `releaseSubscriber` | `sub[Symbol.dispose]()` (implicit with `using`) | keep | release is platform disposal |
| 284 | TxPubSub | `shutdown` | `close({ discard: true })` (merged) | keep | shutdown/end/interrupt merge into one `close`, the platform verb (WritableStream, WebSocket, MessagePort) |
| 285 | TxPubSub | `awaitShutdown` | `done` promise property | keep | method became a promise property |
| 286 | TxQueue | `State` | `ch.closed` + `ch.size` getters | keep | three-state union derived from two getters |
| 287 | TxQueue | `TxEnqueue` | `Sender<T>` (merged with Queue.Enqueue) | keep | Rust mpsc `Sender` |
| 288 | TxQueue | `TxDequeue` | `Receiver<T>` (merged with Queue.Dequeue) | keep | Rust mpsc `Receiver` |
| 289 | TxQueue | `TxQueue` | `Channel<T>` (merged with Queue) | keep | Rust `channel` |
| 290 | TxQueue | `bounded` | option `overflow: 'wait'` (default) on `channel({ capacity })` | keep | constructor variant became an option of the one constructor (one way per … |
| 291 | TxQueue | `dropping` | option `overflow: 'drop'` on `channel()` | keep | variant became an option value |
| 292 | TxQueue | `sliding` | option `overflow: 'slide'` on `channel()` | keep | variant became an option value |
| 293 | TxQueue | `offer` | `ch.send(value, signal)` | keep (Q56) | owner Q56: waiting, closing and backpressure are channel semantics (Rust mpsc, Go), … |
| 294 | TxQueue | `offerAll` | loop of `await ch.send(x, signal)` | keep | no batch variant |
| 295 | TxQueue | `take` | `ch.receive(signal)` | keep | Rust channel vocabulary (send/receive) |
| 296 | TxQueue | `poll` | `ch.tryReceive()` | keep | non-waiting twin with `try` prefix (Rust try_recv, PC-031) |
| 297 | TxQueue | `takeAll` | `ch.receive()` then `ch.drain()` | keep | wait-for-one and take-the-rest are two primitives (receive + drain), no combined call |
| 298 | TxQueue | `takeN` | `ch.receive()` then `ch.drain(n - 1)` | keep | composed from receive + drain |
| 299 | TxQueue | `takeBetween` | loop over `ch.receive` / `drain`, or stream `batch` | keep | combinator became a short loop over the two primitives, or the stream … |
| 300 | TxQueue | `size` | = | keep | same name and meaning |

## Batch 7 (rows 301–350)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 301 | TxQueue | `isEmpty` | `ch.size === 0` | keep | predicate dropped |
| 302 | TxQueue | `isNonEmpty` | `ch.size > 0` | keep | predicate dropped |
| 303 | TxQueue | `isFull` | `ch.size >= ch.capacity` | keep | predicate dropped |
| 304 | TxQueue | `interrupt` | `ch.close()` (merged) | keep | interrupt is fiber vocabulary |
| 305 | TxQueue | `end` | `close()` (merged) | keep | graceful end merges into `close`, the platform verb |
| 306 | TxQueue | `clear` | `ch.drain()` | keep | returns the buffered items without waiting |
| 307 | TxQueue | `shutdown` | `close({ discard: true })` (merged) | keep | shutdown/end/interrupt merge into one `close`, the platform verb (WritableStream, WebSocket, MessagePort) |
| 308 | TxQueue | `isOpen` | `!ch.closed` | keep | predicate dropped |
| 309 | TxQueue | `isClosing` | `ch.closed && ch.size > 0` | keep | state predicate becomes an expression over `closed` and `size` |
| 310 | TxQueue | `isDone` | `ch.closed && ch.size === 0` | keep | state predicate becomes an expression |
| 311 | TxQueue | `isShutdown` | `closed` getter | keep | follows the `close` method |
| 312 | TxQueue | `awaitCompletion` | `done` promise property | keep | method became a promise property |
| 313 | ExecutionPlan | `ExecutionPlan` | `FallbackStep<A, E, R>[]` (plain array type) | keep | no plan object: the steps are a plain array that `fallback` takes |
| 314 | ExecutionPlan | `make` | `fallback(op, steps)` | keep | building and applying a plan become one call |
| 315 | ExecutionPlan | `Metadata` | `AttemptPosition { attempt, step, stepAttempt }` on each `AttemptEvent` | keep | metadata becomes fields of the `onAttempt` event |
| 316 | ExecutionPlan | `AttemptStart` | `AttemptEvent` with `kind: "start"` | keep | separate interfaces become members of one data union told apart by `kind` |
| 317 | ExecutionPlan | `AttemptSuccess` | `AttemptEvent` with `kind: "ok"` | keep | union member |
| 318 | ExecutionPlan | `AttemptFailure` | `AttemptEvent` with `kind: "failure"` | keep | union member |
| 319 | ExecutionPlan | `Event` | `AttemptEvent<A, E>` union | keep | bare `Event` (module prefix dropped) would shadow the DOM global `Event`: platform … |
| 320 | Schedule | `Schedule` | `Policy` type: `(info) => number \| undefined` | keep | combinator algebra with input/output channels becomes one plain delay function |
| 321 | Schedule | `InputMetadata` | `PolicyInfo` (the `info` argument of a policy) | keep | metadata becomes the single argument of the policy function |
| 322 | Schedule | `Metadata` | `PolicyInfo` (same argument) | keep | input and output metadata collapse into one `info` object |
| 323 | Schedule | `fromStep` | a plain `Policy` function (no factory) | keep | a policy already is the step function, so no constructor is needed |
| 324 | Schedule | `fromStepWithMetadata` | a plain `Policy` function (no factory) | keep | same as `fromStep` |
| 325 | Schedule | `duration` | options `times: 1, delay` on `retry` | keep | a one-off wait is an option of `retry`, not a schedule value |
| 326 | Schedule | `during` | `maxElapsed(policy, ms)` on `repeat` | keep | one wrapper caps total time for `during` and `upTo` |
| 327 | Schedule | `exponential` | = | keep | same name and meaning |
| 328 | Schedule | `jittered` | `jitter(policy)` | keep (Q62) | owner Q62: JS retry libraries (p-retry, exponential-backoff, AWS) and Rust (tokio-retry, backoff) … |
| 329 | Schedule | `recurs` | option `times` on `retry` | keep | count of extra tries is an option of retry, not a schedule … |
| 330 | Schedule | `spaced` | option `delay` on `retry` / `repeat` | keep | fixed spacing is an option, opt-in |
| 331 | Schedule | `tap` | option `onAttempt` (callback) | keep | a side-effect combinator becomes an `on`+noun callback option |
| 332 | Schedule | `upTo` | `maxElapsed(policy, ms)` | keep | `upTo` misreads as a cap on one delay (that is `maxDelay`) |
| 333 | Schedule | `while` | options `retryIf` (values) and `retryOnError` (errors) on `retry` | keep | one predicate split by what it filters: values vs typed failures (Q17) |
| 334 | Schedule | `forever` | `repeat(op, { delay })` with no `times` (ends on the signal) | keep | unbounded is the default of `repeat` |
| 335 | Schedule | `once` | option `times: 1` on `retry` | keep | count becomes an option |
| 336 | persistence/RateLimiter | `RateLimiter` | `rateLimiter(options)(op)` wrapper, type `RateLimiter` | revert (Q63) | owner Q63: Effect's name (also Rust's governor::RateLimiter) |
| 337 | persistence/RateLimiter | `make` | `rateLimiter({ limit, windowMs, key })` | revert (Q63) | owner Q63: Effect's name (also Rust's governor::RateLimiter) |
| 338 | persistence/RateLimiter | `makeWithRateLimiter` | option `wait: true` on `limiter` | keep | a second constructor becomes a boolean option |
| 339 | persistence/RateLimiter | `sleep` | option `wait: true` on `limiter` | keep | an explicit sleep call becomes opt-in waiting inside the wrapper, stopped by … |
| 340 | persistence/RateLimiter | `RateLimitExceeded` | = | keep | same name and meaning |
| 341 | persistence/RateLimiter | `RateLimitStoreError` | the store airlock's own failure (no class) | keep | store errors come from the store's airlock |
| 342 | persistence/RateLimiter | `ConsumeResult` | fields of `RateLimitExceeded` | keep | a success record is not needed |
| 343 | persistence/RateLimiter | `RateLimiterStore` | `StateStore` (`get` / `set`) | keep | one store interface shared by breaker, limiter and memo, so a limiter-only … |
| 344 | persistence/RateLimiter | `makeMemoryStore` | nothing: memory is the default store | keep | the default needs no export |
| 345 | persistence/RateLimiter | `makeStoreRedis` | `store` from `@better-effect/redis` recipe package | keep | Redis binding moves to a recipe package that keeps Effect's package name |
| 346 | Clock | `Clock` | = | keep | same name and meaning |
| 347 | Clock | `clockWith` | destructure `now` / `sleep` from the op body context | keep | no service accessor: the clock functions are on the body context |
| 348 | Clock | `currentTimeMillis` | `now()` from the op context | keep | `Date.now()` word, same epoch-ms meaning |
| 349 | Console | `consoleWith` | `deps.log` (declared dep) | keep | no console service: output is a declared dep only when it must … |
| 350 | DateTime | `now` | `Temporal.Instant.fromEpochMilliseconds(now())` | keep | date-time type is the platform `Temporal` |

## Batch 8 (rows 351–400)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 351 | DateTime | `nowAsDate` | `new Date(now())` | keep | platform `Date` |
| 352 | DateTime | `isFuture` | `t.epochMilliseconds > now()` | keep | a platform comparison, no helper |
| 353 | DateTime | `isPast` | `t.epochMilliseconds < now()` | keep | a platform comparison, no helper |
| 354 | DateTime | `setZoneCurrent` | `t.toZonedDateTimeISO(deps.timeZone)` | keep | platform `Temporal` method with a declared zone dep |
| 355 | DateTime | `withCurrentZone` | `provide(op, { timeZone })` (IANA zone id) | keep | all zone-setting variants collapse into one dep |
| 356 | DateTime | `withCurrentZoneLocal` | `provide(op, { timeZone })` (IANA zone id) | keep | all zone-setting variants collapse into one dep |
| 357 | DateTime | `withCurrentZoneOffset` | `provide(op, { timeZone })` (IANA zone id) | keep | all zone-setting variants collapse into one dep |
| 358 | DateTime | `withCurrentZoneNamed` | `provide(op, { timeZone })` (IANA zone id) | keep | all zone-setting variants collapse into one dep |
| 359 | DateTime | `nowInCurrentZone` | `Temporal.Instant…toZonedDateTimeISO(deps.timeZone)` | keep | platform `Temporal` chain |
| 360 | FileSystem | `makeNoop` | plain fake object via `fakeDeps({ files })` (`@better-effect/test`) | keep | fakes are plain objects, no service constructor |
| 361 | FileSystem | `layerNoop` | `fakeDeps({ files: fake })` passed to `run` | keep | no layers |
| 362 | Formatter | `formatPropertyKey` | internal to `ParseError` message building | keep | not public API |
| 363 | Formatter | `formatPath` | path rendered by `formatIssues` / `ParseError` message | keep | path formatting is part of issue formatting, not a separate export |
| 364 | Logger | `layer` | `wire({ log: () => makeLogger(…) })` entry | keep | no layers: the logger is a dep built by `wire` |
| 365 | Terminal | `QuitError` | your own `class Quit extends NamedError("Quit")` | keep | error becomes app-owned |
| 366 | Terminal | `isQuitError` | `recover(op, { Quit: … })` or `error.name === "Quit"` | keep | guards become a `name` key or check |
| 367 | TextDiff | `TextDiffError` | your own `class PatchRejected extends NamedError("PatchRejected")` | keep | error becomes app-owned with a domain name for the case |
| 368 | TextDiff | `isTextDiffError` | `recover(op, { PatchRejected: … })` or a `name` check | keep | guards become a `name` key or check |
| 369 | testing/TestClock | `TestClock` | `FakeClock` from `fakeClock()` (`@better-effect/test`) | keep | "fake timers" is the JS test-tool word (Vitest, Jest, Sinon) |
| 370 | testing/TestClock | `make` | `fakeClock()` | keep | bare factory, plain object, nothing to dispose |
| 371 | testing/TestClock | `adjust` | `clock.advance(ms)` | keep | Vitest/Jest `advanceTimersByTime` word |
| 372 | testing/TestClock | `setTime` | `clock.setTime(time)` | revert (Q65) | owner Q65: Effect's name, also the platform's Date.prototype.setTime |
| 373 | testing/index | `TestClock` | `fakeClock()` from `@better-effect/test` | keep | same as `TestClock.TestClock` |
| 374 | vitest/index | `effect` | plain `it` + `fakeClock()` + `run` | keep | no runner wrapper |
| 375 | vitest/index | `layer` | `beforeAll` / `afterAll` (or `await using`) + `fakeDeps` | keep | no layers |
| 376 | vitest/utils | `assertSuccess` | `assertOk(result)` → value | decided Q64: assertOk / assertFailure | owner Q64: assert says it throws (node:assert), and Ok follows the result … |
| 377 | vitest/utils | `assertFailure` | `assertFailure(result, name)` → error | decided Q64: assertOk / assertFailure | owner Q64: assert says it throws (node:assert), and Ok follows the result … |
| 378 | ai/anthropic/AnthropicWorkloadIdentity | `Options` | = | keep | namespace member `Options` folded into one identifier (no namespaces, erasable TS) |
| 379 | ai/openai/OpenAiWorkloadIdentity | `make` | `workloadToken(…)` on `lazy()` (AI recipe package) | keep | factory named for what it returns, a refreshed access token (PC-103, C1 … |
| 380 | ai/openrouter/OpenRouterClient | `layerConfig` | `config(schema, envSource())` (`@better-effect/config`) + SDK client | keep | `Layer` is banned FP vocabulary |
| 381 | ai/openrouter/OpenRouterWorkloadIdentity | `Options` | app-owned `WorkloadIdentityOptions` options type (field `identityToken`) | revert to WorkloadIdentityOptions (decided Q74) | owner Q74: the readable name of the Anthropic sibling page instead of … |
| 382 | ai/openrouter/index | `OpenRouterWorkloadIdentity` | `workloadToken(…)` on `lazy()` (AI recipe package) | keep | factory named for what it returns, a refreshed access token (PC-103, C1 … |
| 383 | ai/typesafe/TypeSafeClient | `layerConfig` | `config(schema, envSource())` (`@better-effect/config`) + SDK client | keep | `Layer` is banned FP vocabulary |
| 384 | ai/AiError | `NetworkError` | `AiUnavailable { status: undefined }` | keep | `NetworkError` is a DOMException name (DL-144) and the merged tag also covers … |
| 385 | ai/AiError | `RateLimitError` | `AiRateLimited` class | revert (Q51) | flattening into one class needs a unique `name` (Ai prefix, DL-58 C4) |
| 386 | ai/AiError | `QuotaExhaustedError` | `AiQuotaExceeded` class | revert (Q51) | flattening into one class needs a unique `name` (Ai prefix, DL-58 C4) |
| 387 | ai/AiError | `AuthenticationError` | `AiAuthFailed` class | revert (Q51) | flattening into one class needs a unique `name` (Ai prefix, DL-58 C4) |
| 388 | ai/AiError | `ContentPolicyError` | `AiContentFiltered` class | revert (Q51) | flattening into one class needs a unique `name` (Ai prefix, DL-58 C4) |
| 389 | ai/AiError | `InvalidRequestError` | `AiInvalidRequest` (merged with InvalidUserInputError) | revert (Q51) | merge is fine (same reaction) |
| 390 | ai/AiError | `InternalProviderError` | `AiUnavailable { status: 503 }` | keep | one tag for 5xx and no-response because the reaction is the same |
| 391 | ai/AiError | `InvalidResponseError` | `AiInvalidOutput { text: undefined }` | revert (Q51) | merge into the invalid-output tag is fine |
| 392 | ai/AiError | `InvalidOutputError` | `AiInvalidOutput` class | revert (Q51) | flattening into one class needs a unique `name` (Ai prefix, DL-58 C4) |
| 393 | ai/AiError | `StructuredOutputError` | `AiInvalidOutput { text }` | revert (Q51) | one reaction, one tag |
| 394 | ai/AiError | `UnknownError` | `AiError` (catch-all class) | revert (Q51) | follows the C29 catch-all pattern (`DbError`), but Effect's `AiError` means the whole … |
| 395 | ai/AiError | `InvalidUserInputError` | `AiInvalidRequest { status: 400 }` | revert (Q51) | merge is fine |
| 396 | ai/AiError | `AiErrorReason` | `AiFailure` union type | keep | no wrapper with a reason inside: the flat union of classes is … |
| 397 | ai/AiError | `isAiError` | no guard; `recover(op, { AiRateLimited: … })` | keep | closed declared union, no runtime guard needed |
| 398 | ai/AiError | `reasonFromHttpStatus` | `toAiFailure(cause)` classifier | keep | one classifier over any thrown SDK value (class, status, headers), not a … |
| 399 | ai/Chat | `fromExport` | `decode(z.array(modelMessageSchema))(data)` (`@better-effect/schema`) | keep | no chat-specific restore |
| 400 | ai/Chat | `fromJson` | `JSON.parse` + `decode(schema)(…)` | keep | platform `JSON.parse` plus Effect's `decode` |

## Batch 9 (rows 401–450)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 401 | ai/Chat | `ChatNotFoundError` | app-declared `ConversationNotFound` NamedError | revert (Q51) | app-owned class is fine, but the snippet renamed a readable Effect name … |
| 402 | ai/Chat | `makePersisted` | `wire({ kv: … })` + `KeyValueStore` dep type (`@better-effect/cache`) | revert to KeyValueStore (decided Q69) | persistence becomes a dep (no chat-store wrapper) |
| 403 | ai/EmbeddingModel | `EmbeddingModel` | `deps: { embedder: EmbeddingModel }` (AI SDK type) | keep | service tag becomes a deps field |
| 404 | ai/EmbeddingModel | `EmbeddingRequest` | `batch(loader, …)` (`@better-effect/cache`) | keep | request classes replaced by a DataLoader-style batched function for any op |
| 405 | ai/EmbeddingModel | `EmbeddingModel` | `embed(values)` op | keep | service methods `embed`/`embedMany` become one `embed` over an array (one way per … |
| 406 | ai/LanguageModel | `LanguageModel` | `deps: { model: LanguageModel }` (AI SDK type) | keep | service tag becomes a deps field |
| 407 | ai/LanguageModel | `generateText` | = | revert to generateText / generateObject / streamText (decided Q70) | owner Q70: Effect's names, also the common JS (AI SDK) names |
| 408 | ai/LanguageModel | `generateObject` | = | revert to generateText / generateObject / streamText (decided Q70) | owner Q70: Effect's names, also the common JS (AI SDK) names |
| 409 | ai/LanguageModel | `streamText` | = | revert to generateText / generateObject / streamText (decided Q70) | owner Q70: Effect's names, also the common JS (AI SDK) names |
| 410 | ai/McpClientError | `TransportError` | `McpUnavailable { code }` | keep | transport-level failures share one retry tag |
| 411 | ai/McpClientError | `ProtocolError` | `McpProtocolError` | keep | Effect word kept |
| 412 | ai/McpClientError | `HttpError` | `McpUnauthorized` (401/403) / `McpUnavailable` (other) | keep | split by reaction: auth failures are not retried, other HTTP failures are |
| 413 | ai/McpClientError | `UnsupportedError` | `McpUnsupportedError` (NamedError, own data) | separate class McpUnsupportedError (decided Q71) | owner Q71: its own NamedError class with typed data, told apart by … |
| 414 | ai/McpClientError | `ClosedError` | `McpUnavailable { code: 'CONNECTION_CLOSED' }` | keep | closed connection gets the same reaction as transport failure (re-acquire, retry) |
| 415 | ai/McpClientError | `TimeoutError` | `McpTimeout` | revert (Q51) | bare `TimeoutError` would clash with the DOMException name (DL-144), but `McpTimeoutError` would … |
| 416 | ai/McpClientError | `LimitError` | `McpLimitError` (NamedError, own data) | separate class McpLimitError (decided Q71) | owner Q71: its own NamedError class with typed data, told apart by … |
| 417 | ai/McpClientError | `ValidationError` | `McpValidationError` (invalid server reply) / `McpToolError` (invalid arguments) | separate class McpValidationError (decided Q71) | owner Q71: its own NamedError class with typed data, told apart by … |
| 418 | ai/McpClientError | `ToolError` | `McpToolError` | keep | Effect word kept |
| 419 | ai/McpClientError | `McpClientErrorReason` | `McpFailure` union type | keep | no wrapper with a reason: the flat union is the error type … |
| 420 | ai/McpSchema | `ElicitationDeclined` | = | keep | same name and meaning |
| 421 | ai/McpSchema | `McpReverseOperationUnsupported` | `elicit` fails with `McpUnsupportedError { capability: 'elicitation' }`; check first with `canElicit(ctx)` | decided Q77: McpUnsupportedError { capability } + canElicit(ctx) | owner Q77: one Q71 class for every unsupported client capability, told apart … |
| 422 | ai/McpSchema | `McpReverseOperationError` | `toMcpFailure(cause)` → `McpFailure` | keep | server-to-client requests fail the same ways as client calls, so one classifier … |
| 423 | ai/McpServer | `registerToolkit` | `toMcpTool(op, { deps, failures })` per tool, SDK `registerTool` | rename to toMcpTool (decided Q72) | registration stays the SDK's (DL-05) |
| 424 | ai/Tool | `Tool` | AI SDK `Tool`, built by `toTool(…)` | keep `Tool`, built by toTool (decided Q72) | own Tool interface replaced by the AI SDK's `Tool` type (same name) |
| 425 | ai/Tool | `Failure` | `ErrorOf<ReturnType<typeof op>>` | keep | a tool's failure type is its op's |
| 426 | ai/Tool | `Handler` | plain `(input) => Op<A, E, R>` | keep | no named handler type: a function returning an op |
| 427 | ai/Tool | `make` | `toTool(config, { deps, failures })` | rename to toTool (decided Q72) | owner Q72: the `to` prefix marks a conversion, as in `toAiFailure` / … |
| 428 | ai/WorkloadIdentity | `make` | `workloadToken(…)` on `lazy()` (AI recipe package) | keep | factory named for what it returns, a refreshed access token (PC-103, C1 … |
| 429 | ai/index | `McpClientError` | `McpFailure` + `toMcpFailure(cause)` | keep | wrapper module becomes the flat union plus one classifier |
| 430 | ai/index | `Tool` | `toTool(…)` | rename to toTool (decided Q72) | module becomes one converter |
| 431 | ai/index | `WorkloadIdentity` | `workloadToken(…)` on `lazy()` (AI recipe package) | keep | factory named for what it returns, a refreshed access token (PC-103, C1 … |
| 432 | chat/ChatAdapter | `retrySafe` | `retry(send, { times, policy })` (`@better-effect/schedule`) | keep | ready-made helper becomes `retry` with options |
| 433 | chat/ChatInteraction | `decodeValue` | `decode(Value)(input)` (`@better-effect/schema`) | keep | typed `ParseError` failure instead of an optional value |
| 434 | chat/ChatTest | `ChatTest` | app-owned `fakeChat()` + `fakeDeps` (`@better-effect/test`) | keep | test layer becomes an app-owned fake passed explicitly |
| 435 | encoding/Csv | `decodeSchemaString` | stream `mapOp` + `decode(schema)` on csv-parse rows | keep | format codec module replaced by a parser library plus Effect's readable `decode` |
| 436 | encoding/Csv | `decodeSchema` | stream `mapOp` + `decode(schema)` on csv-parse rows (bytes) | keep | format codec module replaced by a parser library plus Effect's readable `decode` |
| 437 | encoding/Csv | `encodeSchemaString` | `encode(schema)` (@better-effect/schema) + csv-stringify | keep | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation |
| 438 | encoding/Csv | `encodeSchema` | `encode(schema)` (@better-effect/schema) + csv-stringify pipeline | keep | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation |
| 439 | encoding/EncodingError | `EncodingError` | app `NamedError` `BadEncoding { format, message }` | keep | `EncodingError` is a DOMException name |
| 440 | encoding/JsonArray | `decodeSchemaString` | `JSON.parse` + `decode(z.array(Item))` | keep | platform `JSON.parse` plus Effect's readable `decode` |
| 441 | encoding/JsonArray | `decodeSchema` | stream `mapOp` + `decode(schema)` on streamed JSON array elements | keep | format codec module replaced by a parser library plus Effect's readable `decode` |
| 442 | encoding/JsonArray | `encodeSchemaString` | `encode(schema)` (@better-effect/schema) + a JSON-array writer | keep | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation |
| 443 | encoding/JsonArray | `encodeSchema` | `encode(schema)` (@better-effect/schema) + `TextEncoder` | keep | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation |
| 444 | encoding/Ndjson | `NdjsonError` | app `NamedError` `BadLine { line, message }` | revert (Q51) | app-declared flat class |
| 445 | encoding/Ndjson | `encodeString` | stream `map` + `JSON.stringify(v) + "\n"` | keep | platform `JSON.stringify` inside the stream `map` operator |
| 446 | encoding/Ndjson | `encode` | stream `map` + `TextEncoder` / `TextEncoderStream` | keep | platform encoders inside the stream `map` operator |
| 447 | encoding/Ndjson | `encodeSchema` | `encode(schema)` (@better-effect/schema) + `JSON.stringify` + `TextEncoder` | keep | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation |
| 448 | encoding/Ndjson | `encodeSchemaString` | `encode(schema)` (@better-effect/schema) + `JSON.stringify` | keep | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation |
| 449 | encoding/Ndjson | `decodeString` | `splitLines` + `filter` + `JSON.parse` | keep | `splitLines` keeps Effect's stream name |
| 450 | encoding/Ndjson | `decode` | `splitLines(src, { maxLength })` + `JSON.parse` | keep | Effect's `splitLines` with a bounded line length (`maxLength` counts UTF-16 units, not … |

## Batch 10 (rows 451–500)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 451 | encoding/Ndjson | `decodeSchema` | stream `mapOp` + `decode(schema)` on `splitLines` + `JSON.parse` | keep | format codec module replaced by a parser library plus Effect's readable `decode` |
| 452 | encoding/Ndjson | `decodeSchemaString` | stream `mapOp` + `decode(schema)` on `splitLines` of text | keep | format codec module replaced by a parser library plus Effect's readable `decode` |
| 453 | encoding/Sse | `EventTooLarge` | = | keep | same name and meaning (app-declared, enforced by the app) |
| 454 | encoding/Sse | `SseError` | concrete failures listed in the op's `errors` | keep | no wrapper error around one reason: flat tagged failures |
| 455 | encoding/Sse | `decodeSchema` | stream `mapOp` + `decode(schema)` on parsed SSE events | keep | format codec module replaced by a parser library plus Effect's readable `decode` |
| 456 | encoding/Sse | `decodeDataSchema` | `mapOp` + `decode(schema)(JSON.parse(e.data))` | keep | platform `JSON.parse` plus Effect's readable `decode` |
| 457 | encoding/Sse | `encodeSchema` | `encode(schema)` (@better-effect/schema) + an SSE frame writer | keep | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation |
| 458 | encoding/index | `EncodingError` | app `NamedError` `BadEncoding` | keep | `EncodingError` is a DOMException name (platform clash) |
| 459 | encoding/index | `Ndjson` | stream `splitLines` / `map` + `JSON` recipe | keep | no namespace |
| 460 | graphql/GraphQL | `Error` | `ErrorOf<T>` type | keep | a bare `Error` type export would shadow the global `Error` class |
| 461 | graphql/GraphQL | `Services` | `Deps<T>` type | keep | requirements are a plain structural deps object, not a context of tagged … |
| 462 | graphql/GraphQLClient | `defaultSubscriptionRetry` | a `Policy` function for `retry` (@better-effect/schedule) | keep | a default schedule value becomes a policy function the app writes |
| 463 | graphql/GraphQLClient | `makeTest` | `fakeDeps({ gql: … })` (@better-effect/test) | keep | no test layer: the transport port is faked in the deps object … |
| 464 | graphql/GraphQLClientError | `EncodeError` | `ParseError` from `decode(doc.variables)` | keep | bad variables are one validation failure |
| 465 | graphql/GraphQLClientError | `DecodeError` | `ParseError` from `decode(doc.result)` | keep | same class for both directions |
| 466 | graphql/GraphQLResolver | `request` | `batch(loader)` returns `(key) => Op` (@better-effect/cache) | keep | resolver value plus request collapse into one keyed function |
| 467 | graphql/GraphQLResolver | `ordered` | `batch(loader, { maxBatch })` returning one `Result` per key in order | keep | the ordering contract is the loader's return shape |
| 468 | graphql/GraphQLResolver | `findById` | `batch(…)` with a `Map` keyed by id in the loader | keep | id matching is app code in the loader body |
| 469 | graphql/index | `GraphQLResolver` | `batch(loader)` (@better-effect/cache) | keep | resolver module replaced by the keyed batching function |
| 470 | net/Dns | `DnsError` | app `NamedError` `DnsFailed { hostname, code }` | revert (Q51) | flat app class with the same meaning |
| 471 | net/NetAddress | `NetAddressError` | app `NamedError` `BadAddress { input }` | revert (Q51) | flat app class with the same meaning |
| 472 | rpc/Rpc | `ToHandlerFn` | ordinary op factory `op<…>(name)(fn)` | keep | handler type is the op factory itself |
| 473 | rpc/Rpc | `ResultFrom` | `Op<A, E, R>` type | keep | the handler result type is the op type |
| 474 | rpc/Rpc | `uninterruptible` | `shield(op)` (@better-effect/core) | keep | different semantics: cooperative abort instead of fiber interruption |
| 475 | rpc/RpcClient | `layerProtocolHttp` | `wire({ api: … })` building an oRPC client | keep | `Layer` is banned |
| 476 | rpc/RpcClient | `layerProtocolSocket` | `wire({ api: … })` with a WebSocket link | keep | `Layer` is banned |
| 477 | rpc/RpcClient | `layerProtocolWorker` | `wire({ thumbs: … })` worker pool + `airlock` | keep | `Layer` is banned |
| 478 | rpc/RpcClientError | `RpcClientDefect` | app `NamedError` `RpcProtocolError`, or a defect | keep | "defect" means an untyped bug here, so a typed class cannot carry … |
| 479 | rpc/RpcClientError | `RpcClientError` | `RpcUnavailable` (oRPC recipe) via `airlock({ classify })` | keep | narrower meaning: only transport failure |
| 480 | rpc/RpcMessage | `ClientProtocolError` | `RpcUnavailable` from the classify mapper | keep | transport/protocol failures of in-flight calls collapse into the recipe's unavailable failure |
| 481 | rpc/RpcMessage | `ResponseExit` | `Result` of the op (`run(…)`) | keep | `Exit` is banned FP vocabulary |
| 482 | rpc/RpcMiddleware | `layerClient` | `wire({ api: … })` with an async header source | keep | `Layer` is banned |
| 483 | rpc/RpcSerialization | `MaxBufferSizeExceeded` | `LineTooLong` from `splitLines(…, { maxLength })` (@better-effect/stream) | keep | different scope and unit: a generic stream failure per line in UTF-16 … |
| 484 | rpc/RpcSerialization | `NdjsonDecodeError` | app `NamedError` `BadFrame { line, cause }` | revert (Q51) | flat app class with the same meaning |
| 485 | rpc/RpcSerialization | `StreamOptions` | `{ maxLength }` option of `splitLines` | keep | the only option left is the line limit, an option of `splitLines` |
| 486 | rpc/RpcSerialization | `makeNdjson` | `splitLines` + `map(JSON.parse)`; writer `JSON.stringify + "\n"` | keep | serialisation object replaced by stream operators with Effect names plus platform JSON |
| 487 | rpc/RpcSerialization | `ndjson` | `splitLines(text)` + `JSON.parse` per line | keep | same as `makeNdjson` with the default limit |
| 488 | rpc/RpcWorker | `layerInitialMessage` | `wire({ worker: … })` with `workerData` | keep | `Layer` is banned |
| 489 | rpc/RpcWorker | `initialMessage` | `decode(Init)(workerData)` (@better-effect/schema) | keep | platform `workerData` validated with Effect's readable `decode` |
| 490 | rpc/index | `RpcClientError` | `RpcUnavailable` in the op's failure union | keep | same as `RpcClient.RpcClientError`: narrower transport-only meaning |
| 491 | socket/DatagramSocket | `ReceiveBufferOptions` | `channel<T>({ capacity })` + `trySend` (@better-effect/sync) | keep | buffer strategy becomes a bounded channel (Rust name) with a non-waiting `try` … |
| 492 | socket/DatagramSocket | `IoErrorKind` | = | decided Q73b: kind: IoErrorKind + raw code | owner Q73b: Effect's name for the portable category (`kind`, Q73a) |
| 493 | socket/DatagramSocket | `DatagramSocketOpenError` | app `NamedError` `UdpBindFailed { code, cause }` | revert (Q51) | flat app class with the same meaning |
| 494 | socket/DatagramSocket | `DatagramSocketReadError` | app `NamedError` `UdpReceiveFailed { kind, cause }` | revert (Q51) | flat app class with the same meaning |
| 495 | socket/DatagramSocket | `DatagramSocketWriteError` | app `NamedError` `UdpSendFailed { kind, host, port, cause }` | revert (Q51) | flat app class with the same meaning |
| 496 | socket/DatagramSocket | `DatagramSocketClosedError` | app `NamedError` `UdpClosed` (optional) | revert (Q51) | flat app class with the same meaning |
| 497 | socket/DatagramSocket | `DatagramSocketErrorReason` | app union type `DatagramSocketFailure = DatagramSocketReadError \| DatagramSocketWriteError` | decided Q73c: DatagramSocketFailure union | owner Q73c: the `reason` field becomes a flat union |
| 498 | socket/DatagramSocket | `isDatagramSocketError` | narrow by `r.error.name === '…'` (no guard function) | keep | failures are told apart by the platform `name` field |
| 499 | socket/Socket | `isSocketError` | narrow by `r.error.name === '…'` (no guard function) | keep | failures are told apart by the platform `name` field |
| 500 | socket/Socket | `SocketReadError` | app `NamedError` `SocketReadFailed { cause }` | revert (Q51) | flat app class with the same meaning |

## Batch 11 (rows 501–550)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 501 | socket/Socket | `SocketWriteError` | app `NamedError` `SocketWriteFailed { cause }` via `airlock` | revert (Q51) | flat app class with the same meaning |
| 502 | socket/Socket | `SocketOpenError` | app `NamedError` `SocketOpenFailed { kind, cause }` | revert (Q51) | flat app class with the same meaning |
| 503 | socket/Socket | `SocketUpgradeError` | app `NamedError` `TlsUpgradeFailed { cause }` | revert (Q51) | flat app class with the same meaning |
| 504 | socket/Socket | `SocketCloseError` | app `NamedError` `SocketCloseError { code, reason }` (close code from the wire, peer's close text) | revert (decided Q51); fields comply with Q73a | close code 1000 now ends the stream instead of failing, but abnormal … |
| 505 | socket/Socket | `SocketErrorReason` | app union type `SocketFailure` | keep | reason field becomes a flat union of classes |
| 506 | socket/Socket | `layerWebSocket` | `wire({ ws: … })` + `resource(open, close)` | keep | `Layer` is banned |
| 507 | socket/SocketServer | `SocketServerOpenError` | app `NamedError` `ListenFailed { code, cause }` | revert (Q51) | flat app class with the same meaning |
| 508 | socket/SocketServer | `SocketServerErrorReason` | the single class `ListenFailed` | keep | a union of one collapses into the class itself |
| 509 | workers/Worker | `layerSpawner` | `wire({ worker: … })` + `resource(…, terminate)` | keep | `Layer` is banned |
| 510 | workers/WorkerError | `isWorkerError` | narrow by `r.error.name === '…'` (no guard function) | keep | failures are told apart by the platform `name` field |
| 511 | workers/WorkerError | `WorkerSpawnError` | `WorkerFailed { phase: 'spawn' }` | revert (Q51) | three classes merge into one with a `phase` field (fine), but the … |
| 512 | workers/WorkerError | `WorkerSendError` | `WorkerFailed { phase: 'send' }` | revert (Q51) | merged into one class with `phase` |
| 513 | workers/WorkerError | `WorkerReceiveError` | `WorkerFailed { phase: 'receive' }` | revert (Q51) | merged into one class with `phase` |
| 514 | workers/WorkerError | `WorkerErrorReason` | field `WorkerFailed['phase']` | keep | reason classes become a `phase` field |
| 515 | workers/WorkerError | `WorkerError` | app `NamedError` `WorkerFailed { phase, cause }` | revert (Q51) | flat app class with the same meaning |
| 516 | workers/index | `WorkerError` | app `NamedError` `WorkerFailed` | revert (Q51) | flat app class with the same meaning |
| 517 | crypto/CryptoError | `InvalidKey` | = | keep | same name and meaning |
| 518 | crypto/CryptoError | `DecryptionFailed` | app-defined `DecryptFailed` (`NamedError`) | revert (Q51) | Effect's `DecryptionFailed` is readable and means the same |
| 519 | crypto/CryptoError | `CryptoErrorReason` | app-defined union type `CryptoFailure` | keep | reason-inside-wrapper becomes a flat union |
| 520 | crypto/index | `CryptoError` | no namespace; app-defined `NamedError` classes | keep | no error namespace to import |
| 521 | jose/JoseError | `InvalidToken` | app-defined `TokenRejected { code }` (`NamedError`) | keep | malformed, expired and badly signed tokens collapse into one class that keeps … |
| 522 | jose/JoseError | `AlgorithmNotAllowed` | app-defined `TokenRejected { code }` (`NamedError`) | keep | one rejection class carrying jose's `code` |
| 523 | jose/JoseError | `SignatureVerificationFailed` | app-defined `TokenRejected { code }` (`NamedError`) | keep | one rejection class carrying jose's `code` |
| 524 | jose/JoseError | `DecryptionFailed` | app-defined `TokenRejected { code }` (`NamedError`) | keep | one rejection class carrying jose's `code` |
| 525 | jose/JoseError | `KeyNotFound` | app-defined `TokenRejected { code }` (`NamedError`) | keep | one rejection class carrying jose's `code` |
| 526 | jose/JoseError | `AmbiguousKey` | app-defined `TokenRejected { code }` (`NamedError`) | keep | one rejection class carrying jose's `code` |
| 527 | jose/JoseError | `KeySetUnavailable` | app-defined `KeysUnavailable` (`NamedError`) | revert (Q51) | Effect's `KeySetUnavailable` is readable and means the same (JWKS fetch failed) |
| 528 | jose/JoseError | `ClaimValidationFailed` | app-defined `TokenRejected { code }` (`NamedError`) | keep | claim failures join the one rejection class |
| 529 | jose/JoseError | `JoseErrorReason` | app-defined union type `TokenFailure` | keep | reason-inside-wrapper becomes a flat union named `<Area>Failure` as in the specs |
| 530 | jose/JoseError | `JoseError` | app-defined classifier `toTokenFailure` for `airlock({ classify })` | keep | the base class becomes a classifier |
| 531 | jose/Jwk | `AsymmetricAlgorithm` | app-defined schema `AsymmetricAlgorithm` (`z.enum`) | revert to AsymmetricAlgorithm (decided Q74) | owner Q74: Effect's readable name instead of the abbreviation `SigAlg` |
| 532 | jose/Jwk | `Algorithm` | app-defined schema `JwsAlgorithm` (`z.enum`) | rename to JwsAlgorithm (decided Q74) | owner Q74: `Algorithm` would shadow the DOM / WebCrypto global type `Algorithm` |
| 533 | jose/Jwks | `Jwks` | `jwks` field in `deps` (jose `createRemoteJWKSet`) | keep | a dep is a typed field, not a tagged service |
| 534 | jose/Jwt | `RegisteredClaims` | app-defined schema `RegisteredClaims` (`z.object`) | revert to RegisteredClaims (decided Q74) | owner Q74: Effect's readable name instead of the truncated `Registered` |
| 535 | jose/Jwt | `JwtError` | union `TokenRejected \| KeysUnavailable \| ParseError` in op `errors` | keep | no named error type |
| 536 | jose/index | `JoseError` | app-defined union type `TokenFailure` + `toTokenFailure` | keep | no error namespace |
| 537 | platform/browser/BrowserRuntime | `runMain` | `run(main, deps, { signal })` + `AbortController` on `pagehide` | keep | a browser has no process main |
| 538 | platform/browser/Clipboard | `ClipboardError` | app-defined `ClipboardFailed` (`NamedError`) | revert (Q51) | Effect's `ClipboardError` is readable and means the same |
| 539 | platform/browser/Geolocation | `PositionUnavailable` | = | keep | same name |
| 540 | platform/browser/Geolocation | `PermissionDenied` | = | keep | same name |
| 541 | platform/browser/Geolocation | `TimeoutError` | app-defined `PositionTimeout` (`NamedError`) | keep | `TimeoutError` clashes with the DOMException name and the core timeout failure |
| 542 | platform/browser/Geolocation | `GeolocationErrorReason` | app-defined union type `GeolocationFailure` + classifier `toGeolocationFailure` | decided Q73d: GeolocationFailure / toGeolocationFailure | owner Q73d: flat union of the three classes (no `reason` wrapper) |
| 543 | platform/browser/IndexedDbDatabase | `IndexedDbDatabaseError` | app-defined `IdbFailed` (`NamedError`), shared with query errors | revert (Q51) | merge is fine |
| 544 | platform/browser/IndexedDbQueryBuilder | `IndexedDbQueryError` | app-defined `IdbFailed` (`NamedError`), shared with database errors | revert (Q51) | merge is fine |
| 545 | platform/browser/Permissions | `PermissionsInvalidStateError` | app-defined `PermissionQueryFailed` (`NamedError`) | revert (Q51) | same meaning (query rejected, document not active) |
| 546 | platform/browser/Permissions | `PermissionsTypeError` | app-defined `PermissionUnsupported` (`NamedError`) | keep | different semantics: an unknown permission name is an expected outcome, `TypeError` reads … |
| 547 | platform/browser/Permissions | `PermissionsErrorReason` | app-defined union type `PermissionFailure` | keep | reason-inside-wrapper becomes a flat union named `<Area>Failure` |
| 548 | platform/browser/index | `BrowserRuntime` | `run(main, deps, { signal })` aborted on `pagehide` | keep | no browser runtime module |
| 549 | platform/bun/BunDns | `layerConfig` | `config(schema, envSource())` read once, passed as plain arguments | keep | Layer is banned vocabulary |
| 550 | platform/bun/BunHttpServer | `layerConfig` | `config(schema, envSource())` read once, passed as plain arguments | keep | Layer is banned vocabulary |

## Batch 12 (rows 551–600)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 551 | platform/bun/BunRuntime | `runMain` | = | keep | same name and meaning |
| 552 | platform/bun/index | `BunRuntime` | `runMain(main, deps)` (process-main recipe) | keep | the runtime module becomes one function that keeps Effect's name `runMain` |
| 553 | platform/cloudflare/CloudflareDurableObjectPrograms | `SingletonWakeResult` | `settle(op)` outcome (`Result` kinds) | keep | no special result type |
| 554 | platform/cloudflare/CloudflareDurableObjects | `Initializer` | wire function type `(env: Env) => Promise<Deps>` | keep | no initializer type |
| 555 | platform/cloudflare/CloudflareDurableObjects | `setInitializer` | `lazy(() => wire(env))` + `ctx.blockConcurrencyWhile` | keep | a global setter becomes a build-once handle |
| 556 | platform/deno/DenoDns | `layerConfig` | `config(schema, envSource())` read once, passed as plain arguments | keep | Layer is banned vocabulary |
| 557 | platform/deno/DenoHttpServer | `layerConfig` | `config(schema, envSource())` read once, passed as plain arguments | keep | Layer is banned vocabulary |
| 558 | platform/deno/DenoRuntime | `runMain` | = | keep | same name and meaning |
| 559 | platform/deno/DenoSocket | `layerTcp` | `resource(open, close)` inside `wire({ … })` | keep | Layer is banned |
| 560 | platform/deno/DenoWorker | `layer` | `resource(open, close)` inside `wire({ … })` | keep | Layer is banned |
| 561 | platform/deno/index | `DenoRuntime` | `runMain(main, deps)` (process-main recipe) | keep | the runtime module becomes one function that keeps Effect's name `runMain` |
| 562 | platform/node-shared/NodeDatagramSocket | `layer` | `resource(open, close)` inside `wire({ … })` | keep | Layer is banned |
| 563 | platform/node-shared/NodeDns | `dnsErrorFromCause` | app-defined classifier `toDnsError` + class `DnsError { kind: DnsErrorKind, code?, hostname, cause }`; kinds `NotFound \| Timeout \| Refused \| Temporary \| Unknown` (Q78); `code` is the runtime's raw identifier (Node `err.code`, Deno error name, Q80), absent when none (Q79) | decided Q73e: DnsError / toDnsError with kind + raw code | owner Q73e: Effect's class name, `to` + class for the classifier (as … |
| 564 | platform/node-shared/NodeDns | `layerConfig` | `config(schema, envSource())` read once, passed as plain arguments | keep | Layer is banned vocabulary |
| 565 | platform/node-shared/NodeRuntime | `runMain` | = | keep | same name and meaning |
| 566 | platform/node-shared/index | `NodeRuntime` | `runMain(main, deps)` (process-main recipe) | keep | the runtime module becomes one function that keeps Effect's name `runMain` |
| 567 | platform/node-shared/NodeStream | `MaxBytesError` | app-defined `BodyTooLarge { maxBytes }` (`NamedError`) | revert (Q51) | Effect's `MaxBytesError` is readable, means the same and matches the `maxBytes` field |
| 568 | platform/node/NodeDns | `layerConfig` | `config(schema, envSource())` read once, passed as plain arguments | keep | Layer is banned vocabulary |
| 569 | platform/node/NodeRedis | `NodeRedis` | `redis` field in `deps` (node-redis client) | keep | the library is used directly as a dep |
| 570 | platform/node/NodeRedis | `layer` | `AsyncDisposableStack` + client in deps | keep | Layer is banned |
| 571 | platform/node/NodeRedis | `layerConfig` | `config(schema, envSource())` read once, passed as plain arguments | keep | Layer is banned vocabulary |
| 572 | platform/node/NodeRuntime | `runMain` | = | keep | same name and meaning |
| 573 | platform/node/index | `NodeRuntime` | `runMain(main, deps)` (process-main recipe) | keep | the runtime module becomes one function that keeps Effect's name `runMain` |
| 574 | tools/api-diff/Json | `decodeJson` | `decode(jsonText)(text)` (@better-effect/schema) | keep | keeps Effect Schema's verb `decode` |
| 575 | cluster/EntityResource | `EntityResource` | `Lazy` handle: `lazy(build, { idleTtl })` (@better-effect/wire) | keep | no entities or sharding |
| 576 | cluster/EntityResource | `make` | `lazy(() => use(resource(acquire, release)), { idleTtl })` | keep | `make` becomes a bare-noun handle factory (C1) |
| 577 | cluster/index | `EntityResource` | `Lazy` handle: `lazy(build, { idleTtl })` (@better-effect/wire) | keep | no entities or sharding |
| 578 | cluster/index | `TestRunner` | `fakeDeps({ … })` (@better-effect/test) | keep | no runner to swap |
| 579 | cluster/ShardingConfig | `config` | `config(schema, source)` (@better-effect/config) | keep | keeps Effect's word `config` |
| 580 | cluster/ShardingConfig | `configFromEnv` | `config(schema, envSource(env, { constantCase: true }))` | keep | reading the environment is a source argument (bare-noun `envSource`, C1) instead of … |
| 581 | cluster/TestRunner | `layer` | `fakeDeps({ … })` (@better-effect/test) | keep | Layer is banned vocabulary |
| 582 | eventlog/Event | `Error` | `ErrorOf<O>` type | keep | a flat `Error` type would shadow the global `Error` |
| 583 | eventlog/Event | `Success` | `ValueOf<O>` type | keep | flat export needs a qualified name |
| 584 | eventlog/Event | `SuccessWithTag` | `ValueOf<(typeof handlers)[K]>` | keep | no tag-indexed helper: index the handler map, then the generic `ValueOf` |
| 585 | eventlog/Event | `ErrorWithTag` | `ErrorOf<(typeof handlers)[K]>` | keep | no tag-indexed helper: index the handler map, then the generic `ErrorOf` |
| 586 | eventlog/EventJournal | `EventJournalError` | app-defined `JournalError` (`NamedError`) | revert (Q51) | example drops the `Event` prefix with no stated reason |
| 587 | eventlog/EventLogMessage | `EventLogProtocolError` | app-defined `ProtocolError` (`NamedError`) | revert (Q51) | prefix dropped with no reason |
| 588 | eventlog/EventLogRemote | `EventLogRemoteError` | app-defined `RemoteError` (`NamedError`) | revert (Q51) | prefix dropped with no reason |
| 589 | eventlog/EventLogServerEncrypted | `CompactionNotFound` | = | keep | same name and meaning |
| 590 | eventlog/EventLogServerEncrypted | `CompactionInvalidRequest` | = | keep | same name and meaning |
| 591 | eventlog/EventLogServerEncrypted | `CompactionRollbackError` | = | keep | same name and meaning |
| 592 | eventlog/EventLogServerUnencrypted | `EventLogServerStoreError` | app-defined `StoreError` (`NamedError`) | revert (Q51) | prefix dropped with no reason |
| 593 | eventlog/EventLogServerUnencrypted | `EventLogServerAuthError` | app-defined `AuthError` (`NamedError`) | revert (Q51) | prefix dropped with no reason |
| 594 | eventlog/EventLogSessionAuth | `EventLogSessionAuthError` | app-defined `SessionAuthError` (`NamedError`) | revert (Q51) | prefix dropped with no reason |
| 595 | persistence/KeyValueStore | `KeyValueStoreError` | app-defined `KvError` (`NamedError`) via `airlock({ classify })` | revert (Q51) | `Kv` is an abbreviation outside the C2 list (ms, op, deps, db) |
| 596 | persistence/KeyValueStore | `SchemaStore` | plain port + `decode(schema)` (@better-effect/schema) | keep | no store wrapper |
| 597 | persistence/KeyValueStore | `toSchemaStore` | `decode(schema)` with `JSON.parse` / `JSON.stringify` | keep | no conversion function |
| 598 | persistence/Persistable | `Error` | `ErrorOf<typeof op>` type | keep | a flat `Error` type would shadow the global `Error` |
| 599 | persistence/Persistable | `TimeToLiveFn` | option `ttl` on `memo` (@better-effect/cache) | keep | the function type becomes an option of `memo` |
| 600 | persistence/Persistable | `deserializeExit` | `decode(schema)` + `run`, failure treated as a miss | keep | Exit is banned vocabulary |

## Batch 13 (rows 601–650)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 601 | persistence/PersistedQueue | `layerStoreMemory` | `channel({ capacity })` (@better-effect/sync) or `fakeDeps` | keep | Layer is banned |
| 602 | persistence/Persistence | `PersistenceError` | app-defined `StoreError` (`NamedError`) via `airlock({ classify })` | revert (Q51) | Effect's name is readable and means the same |
| 603 | persistence/Persistence | `PersistenceStore` | plain `deps` port (`get` / `set` / `getMany`) + `decode` | keep | no store service |
| 604 | reactivity/AsyncResult | `fromExit` | `settle(op)` outcome spread into an app state | keep | Exit is banned |
| 605 | reactivity/AsyncResult | `fromExitWithPrevious` | `settle(op)` outcome spread into an app state, with `previous` | keep | Exit is banned |
| 606 | reactivity/AsyncResult | `toExit` | `ok` / `err` → `Result` | keep | Exit is banned vocabulary |
| 607 | reactivity/Reactivity | `mutation` | `use(op)` then `topic.tryPublish(key)` (@better-effect/sync) | keep | no reactivity registry |
| 608 | reactivity/Reactivity | `query` | async generator over `topic.subscribe()` | keep | a live query is an `AsyncIterable`, the platform shape |
| 609 | reactivity/Reactivity | `stream` | `AsyncIterable` (`for await`) | keep | the live query is already an `AsyncIterable` |
| 610 | reactivity/Reactivity | `invalidate` | `topic.tryPublish(key)` | keep | no invalidation API exists |
| 611 | sql/Migrator | `MigrationError` | app-defined `MigrationFailed` (`NamedError`) | revert (Q51) | Effect's name is readable and means the same |
| 612 | sql/SqlError | `ConnectionError` | `ConnectionFailed` (SQL recipe) | keep | avoids colliding with driver classes named `ConnectionError` imported in the same recipe … |
| 613 | sql/SqlError | `AuthenticationError` | catch-all `DbError` (SQL recipe) | keep | bad credentials are a deployment fault, not a separate tag |
| 614 | sql/SqlError | `AuthorizationError` | catch-all `DbError` (SQL recipe) | keep | no separate tag |
| 615 | sql/SqlError | `SqlSyntaxError` | catch-all `DbError` (SQL recipe) | keep | syntax errors are typed failures in the catch-all, no separate tag |
| 616 | sql/SqlError | `UniqueViolation` | = | keep | same name and meaning (also the Postgres condition name) |
| 617 | sql/SqlError | `ConstraintError` | `ConstraintViolation` (SQL recipe) | keep | `ConstraintError` is a DOMException name (IndexedDB) |
| 618 | sql/SqlError | `DeadlockError` | `Deadlock` (SQL recipe) | revert (Q51) | only the `Error` suffix dropped, no stated reason |
| 619 | sql/SqlError | `SerializationError` | = | revert to SerializationError (decided Q76) | owner Q76: Effect's class name (Q51 pattern) |
| 620 | sql/SqlError | `LockTimeoutError` | `DbTimeout` (SQL recipe) | keep | lock and statement timeouts share one tag |
| 621 | sql/SqlError | `StatementTimeoutError` | `DbTimeout` (SQL recipe) | keep | lock and statement timeouts share one tag |
| 622 | sql/SqlError | `UnknownError` | catch-all `DbError` (SQL recipe) | keep | `UnknownError` is a DOMException name |
| 623 | sql/SqlError | `isSqlError` | `instanceof` / `error.name` check | keep | platform `instanceof` and `name` instead of a guard function |
| 624 | sql/index | `SqlError` | flat tags + catch-all `DbError` (union `DbFailure`) | keep | the wrapper with a reason becomes flat tags |
| 625 | sql/index | `SqlResolver` | `batch(loader)` (@better-effect/cache) | keep | "resolver" is Effect's request-model word |
| 626 | sql/index | `SqlSchema` | `decode(schema)(rows)` (@better-effect/schema) | keep | keeps Effect Schema's verb `decode` |
| 627 | sql/clickhouse/ClickhouseClient | `layerConfig` | `config(schema, envSource())` read once, passed to `wire({ … })` | keep | Layer is banned vocabulary |
| 628 | sql/libsql/LibsqlClient | `layerConfig` | `config(schema, envSource())` read once, passed to `wire({ … })` | keep | Layer is banned vocabulary |
| 629 | sql/mssql/MssqlClient | `layerConfig` | `config(schema, envSource())` read once, passed to `wire({ … })` | keep | Layer is banned vocabulary |
| 630 | sql/mysql2/MysqlClient | `layerConfig` | `config(schema, envSource())` read once, passed to `wire({ … })` | keep | Layer is banned vocabulary |
| 631 | sql/pg/PgAuth | `AuthError` | catch-all `DbError` via `toDbFailure` | keep | a rejected login is not a separate tag |
| 632 | sql/pg/PgClient | `layerConfig` | `config(schema, envSource())` read once, passed to `wire({ … })` | keep | Layer is banned vocabulary |
| 633 | sql/pg/PgProtocol | `ParseError` | catch-all `DbError` via `toDbFailure` | keep | protocol faults land in the catch-all |
| 634 | sql/pg/PgProtocol | `EncodeError` | catch-all `DbError` via `toDbFailure` | keep | encoding faults land in the catch-all |
| 635 | sql/pg/PgTypes | `CodecError` | `DbError` (driver) or schema `ParseError` (row decode) | keep | driver rejections and row-shape checks are different failures |
| 636 | sql/pglite/PgliteClient | `layerConfig` | `config(schema, envSource())` read once, passed to `wire({ … })` | keep | Layer is banned vocabulary |
| 637 | sql/sqlite-bun/SqliteClient | `layerConfig` | `config(schema, envSource())` read once, passed to `wire({ … })` | keep | Layer is banned vocabulary |
| 638 | sql/sqlite-node/SqliteClient | `layerConfig` | `config(schema, envSource())` read once, passed to `wire({ … })` | keep | Layer is banned vocabulary |
| 639 | sql/sqlite-react-native/SqliteClient | `layerConfig` | `config(schema, envSource())` read once, passed to `wire({ … })` | keep | Layer is banned vocabulary |
| 640 | sql/sqlite-wasm/SqliteClient | `layerConfig` | `config(schema, envSource())` read once, passed to `wire({ … })` | keep | Layer is banned vocabulary |
| 641 | http-api/HttpApiClient | `decodeResponse` | `res.json()` + `decode(schema)` (@better-effect/schema) | keep | client helper replaced by platform `fetch`/`json()` plus Effect's `decode` name |
| 642 | http-api/HttpApiEndpoint | `Error` | `ErrorOf<T>` type | keep | a bare `Error` type export would shadow the global `Error` class (platform … |
| 643 | http-api/HttpApiEndpoint | `Errors` | `ErrorOf<T>` type | keep | one declared failure union read from the op |
| 644 | http-api/HttpApiEndpoint | `ErrorsWithIdentifier` | `ErrorOf<T>` type | keep | failures belong to the op, not the route |
| 645 | http-api/HttpApiError | `BadRequest` | app `NamedError` named after the domain + `failures: { X: 400 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |
| 646 | http-api/HttpApiError | `Unauthorized` | app `NamedError` named after the domain + `failures: { X: 401 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |
| 647 | http-api/HttpApiError | `Forbidden` | app `NamedError` named after the domain + `failures: { X: 403 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |
| 648 | http-api/HttpApiError | `NotFound` | app `NamedError` named after the domain + `failures: { X: 404 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |
| 649 | http-api/HttpApiError | `MethodNotAllowed` | app `NamedError` named after the domain + `failures: { X: 405 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |
| 650 | http-api/HttpApiError | `NotAcceptable` | app `NamedError` named after the domain + `failures: { X: 406 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |

## Batch 14 (rows 651–700)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 651 | http-api/HttpApiError | `RequestTimeout` | app `NamedError` + `failures: { X: 408 }`; own deadline: core `timeout` | keep | status class dropped |
| 652 | http-api/HttpApiError | `Conflict` | app `NamedError` named after the domain + `failures: { X: 409 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |
| 653 | http-api/HttpApiError | `Gone` | app `NamedError` named after the domain + `failures: { X: 410 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |
| 654 | http-api/HttpApiError | `UnprocessableEntity` | app `NamedError` named after the domain + `failures: { X: 422 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |
| 655 | http-api/HttpApiError | `InternalServerError` | declared domain `NamedError` + `failures: { X: 500 }`; unexpected throw = defect | keep | an unexpected throw is a defect turned into 500 by the framework |
| 656 | http-api/HttpApiError | `NotImplemented` | app `NamedError` named after the domain + `failures: { X: 501 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |
| 657 | http-api/HttpApiError | `ServiceUnavailable` | app `NamedError` named after the domain + `failures: { X: 503 }` on `opRoute` | keep | status-code classes dropped: the failure is named after the domain and the … |
| 658 | http-api/HttpApiError | `BadRequestProblem` | `ParseError` + one `failures` mapping entry | keep | validation failures collapse into the schema package's `ParseError` (Effect's readable name) |
| 659 | http-api/HttpApiError | `HttpApiSchemaError` | `ParseError` (@better-effect/schema) | keep | one validation failure for every slot |
| 660 | http-api/HttpApiMiddleware | `layerClient` | `wire({ api: … })` (@better-effect/wire) | keep | `Layer` is banned FP vocabulary |
| 661 | http-api/HttpApiSchema | `StreamNdjson` | stream `map` / `mapOp` / `splitLines` + platform streams | keep | schema marker replaced by stream operators |
| 662 | http-api/index | `HttpApiError` | domain `NamedError` classes + `failures` map | keep | status classes become domain failures mapped at the edge |
| 663 | http/Cookies | `CookiesError` | app `NamedError` `InvalidCookie { field }` | revert (Q51) | flat app class with a `field` |
| 664 | http/Cookies | `makeCookie` | object literal of type `SetCookie` (cookie library) | keep | constructor dropped: a literal plus validation only for untrusted parts |
| 665 | http/Headers | `redact` | `redacted(v)` per value (@better-effect/config) | keep | header-specific helper replaced by Effect's readable `Redacted` concept applied per value |
| 666 | http/Headers | `HeaderParseError` | app `NamedError` `BadHeader { name, value }` | revert (Q51) | usually no failure at all (absent header) |
| 667 | http/Headers | `retryAfterDelay` | recipe helper `parseRetryAfter(value, now())` | keep | merges into the other Effect name `parseRetryAfter` |
| 668 | http/HttpBody | `HttpBodyError` | `ParseError` for the schema case; bad own value = defect | keep | encoding your own value wrongly is a bug (defect), not a typed … |
| 669 | http/HttpClient | `catch` | `orElse` (@better-effect/core) | keep | `catch` is a JS reserved word |
| 670 | http/HttpClient | `catchTag` | `recover(op, { Name: handler })` | keep | failures are keyed by platform `name`, not `_tag` |
| 671 | http/HttpClient | `catchTags` | `recover(op, { A: …, B: … })` | keep | same as `catchTag`: keyed by `name` (no `_tag`), banned `Tag`, reserved `catch` |
| 672 | http/HttpClient | `filterOrElse` | plain `if` in the op body | keep | a language `if` replaces the combinator (one way per task) |
| 673 | http/HttpClient | `filterOrFail` | `if` + `fail(new X(…))` | keep | a language `if` plus Effect's readable `fail` |
| 674 | http/HttpClient | `filterStatus` | `if` on `res.status` + `fail` | keep | a language `if` on the platform `Response.status` |
| 675 | http/HttpClient | `Retry` | `RetryOptions` type of `retry` (@better-effect/schedule) | keep | namespace of helper types becomes one options type of `retry` |
| 676 | http/HttpClient | `retry` | = | keep | same name and meaning |
| 677 | http/HttpClient | `retryTransient` | `retry` with `retryOnError` / `policy` (transient classes) | keep | the transient variant folds into `retry` |
| 678 | http/HttpClient | `timeout` | = | keep | same name and meaning |
| 679 | http/HttpClient | `tap` | = | keep | same name and meaning |
| 680 | http/HttpClient | `withScope` | `scope(fn, { onExit })` (@better-effect/core) | keep | every op already has a signal linked to its scope |
| 681 | http/HttpClient | `SpanNameGenerator` | `traced(name, op)` (@better-effect/opentelemetry) | keep | a client-level name generator becomes the first argument of `traced` |
| 682 | http/HttpClientError | `TransportError` | app `NamedError` `NetworkError { url, cause }` | revert (Q51) | `NetworkError` is a DOMException name, so the rename creates the platform clash … |
| 683 | http/HttpClientError | `StatusCodeError` | app `NamedError` `HttpStatusError { status, url, retryAfterMs? }` | revert (Q51) | same concept, flat class |
| 684 | http/HttpClientError | `DecodeError` | app `BadBody` (not JSON) + `ParseError` (wrong shape) | keep | one Effect failure splits into two distinct failures: unparsable body vs wrong … |
| 685 | http/HttpClientError | `EmptyBodyError` | app `NamedError` `EmptyBodyError { url }` (own class; `cause` only for an underlying error) | revert (decided Q51); own class, no cause category (Q73a) | merged into the new `BadBody` |
| 686 | http/HttpClientResponse | `schemaBodyJson` | `decode(schema)` on `await res.json()` | keep | body/header reading is platform code |
| 687 | http/HttpClientResponse | `schemaBodyUrlParams` | `decode(schema)` on `URLSearchParams` of the body text | keep | body/header reading is platform code |
| 688 | http/HttpClientResponse | `schemaHeaders` | `decode(schema)` on `Object.fromEntries(res.headers)` | keep | body/header reading is platform code |
| 689 | http/HttpClientResponse | `schemaJson` | `decode(schema)` on a built `{ status, headers, body }` object | keep | body/header reading is platform code |
| 690 | http/HttpClientResponse | `schemaNoBody` | `decode(schema)` on `{ status, headers }` | keep | body/header reading is platform code |
| 691 | http/HttpClientResponse | `filterStatus` | `if` on `res.status` + `fail` | keep | a language `if` on the platform `Response.status` |
| 692 | http/HttpEffect | `toWebHandlerLayerWith` | `lazy(() => wire({ … }))` (@better-effect/wire) | keep | `Layer` is banned FP vocabulary |
| 693 | http/HttpEffect | `toWebHandlerLayer` | `lazy(() => wire({ … }))` + async dispose | keep | same as the `With` form |
| 694 | http/HttpIncomingMessage | `schemaBodyJson` | `decode(schema)` on `await req.json()` | keep | body/header reading is platform code |
| 695 | http/HttpIncomingMessage | `schemaBodyUrlParams` | `decode(schema)` on `URLSearchParams` of `req.text()` | keep | body/header reading is platform code |
| 696 | http/HttpIncomingMessage | `schemaHeaders` | `decode(schema)` on `Object.fromEntries(req.headers)` | keep | body/header reading is platform code |
| 697 | http/HttpRouter | `Route` | `ErrorOf<typeof op>` / `Deps<typeof op>` | keep | error and dependency types belong to the op |
| 698 | http/HttpRouter | `provideRequest` | `provide(op, partial)` (@better-effect/core) | keep | request-scoped provide folds into Effect's `provide` name with a partial deps object |
| 699 | http/HttpServer | `serveEffect` | `runMain` recipe + platform `serve` | keep | process lifecycle goes to `runMain` (Effect's readable name) |
| 700 | http/HttpServerError | `RequestParseError` | `ParseError` (+ app `BadRequest` for malformed JSON) | keep | request validation collapses into `ParseError`, a readable Effect name |

## Batch 15 (rows 701–750)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 701 | http/HttpServerError | `ClientAbort` | `settle(op)` result kind `aborted` | keep | client disconnect is the op's `AbortSignal` firing |
| 702 | http/HttpServerRequest | `schemaCookies` | `decode(schema)` on `parseCookie(…)` (cookie library) | keep | body/header reading is platform code |
| 703 | http/HttpServerRequest | `schemaHeaders` | `decode(schema)` on `Object.fromEntries(req.headers)` | keep | body/header reading is platform code |
| 704 | http/HttpServerRequest | `schemaSearchParams` | `decode(schema)` on `new URL(req.url).searchParams` | keep | body/header reading is platform code |
| 705 | http/HttpServerRequest | `schemaBodyJson` | `decode(schema)` on `await req.json()` | keep | body/header reading is platform code |
| 706 | http/HttpServerRequest | `schemaBodyForm` | `decode(schema)` on `await req.formData()` | keep | body/header reading is platform code |
| 707 | http/HttpServerRequest | `schemaBodyUrlParams` | `decode(schema)` on `URLSearchParams` of `req.text()` | keep | body/header reading is platform code |
| 708 | http/HttpServerRequest | `schemaBodyFormJson` | `decode(schema)` on `JSON.parse` of a form field | keep | body/header reading is platform code |
| 709 | http/Multipart | `MultipartError` | app `NamedError` `MultipartError { kind, cause? }` via `airlock` | revert (decided Q51); field kind, not reason (Q73a) | flat app class for untrusted uploads |
| 710 | http/Multipart | `schemaPersisted` | `decode(schema)` on `Object.fromEntries(form)` | keep | body/header reading is platform code |
| 711 | http/Multipart | `schemaJson` | `decode(schema)` on `JSON.parse` of a form field | keep | body/header reading is platform code |
| 712 | http/index | `HttpClientError` | flat union of app `NamedError` classes | keep | no namespace or `reason` wrapper |
| 713 | http/ProblemDetails | `optionalMember` | validator fallback (`z.catch(z.optional(…))`) | keep | no better-effect API: the validator expresses it (RFC 9457 recipe is app-owned) |
| 714 | http/ProblemDetails | `fixedMember` | validator literal with fallback | keep | no better-effect API: the validator expresses it |
| 715 | http/ProblemDetails | `Schema` | app validator schema + `decode(Problem)` | keep | no shipped problem schema |
| 716 | http/Url | `UrlError` | app `NamedError` `BadUrl { input }` | revert (Q51) | only needed for outside input |
| 717 | http/UrlParams | `redact` | `redacted(v)` per value (@better-effect/config) | keep | same as `Headers.redact`: Effect's `Redacted` concept applied per value |
| 718 | Fiber | `Fiber` | `Task<A, E>` handle returned by `group.spawn` (`done`, `abort`) | keep | `Fiber` is banned and there is no fiber runtime |
| 719 | Fiber | `await` | `await task.done` (resolves a `Result`, never rejects) | keep | the wait function became a promise property |
| 720 | Fiber | `awaitAll` | `Promise.all(tasks.map((t) => t.done))`, or a scope with `onExit: 'join'` | keep | platform Promise.all over the done promises |
| 721 | Fiber | `join` | child failure fails the owning `scope`; read it with `await task.done` | keep | structured concurrency: a child failure propagates to its scope, no join call … |
| 722 | Fiber | `joinAll` | `all(ops)` | keep | Promise.all meaning |
| 723 | Fiber | `runIn` | `group.spawn(op)` | keep | a child is born inside its scope, never attached later |
| 724 | FiberHandle | `FiberHandle` | `TaskSlot<E, R>` (`@better-effect/sync`) | keep | `Fiber` is banned |
| 725 | FiberHandle | `make` | `taskSlot(group)` | keep | bare-noun factory over a scope (C1) instead of `make` |
| 726 | FiberHandle | `getUnsafe` | `slot.current` property | keep | one synchronous accessor (no safe/unsafe pair) |
| 727 | FiberHandle | `get` | `slot.current` property | keep | one synchronous accessor (no safe/unsafe pair) |
| 728 | FiberHandle | `clear` | `slot.abort(reason)` | keep | interrupt became a cooperative AbortSignal abort (different semantics) |
| 729 | FiberHandle | `run` | = | keep | same name and meaning |
| 730 | FiberHandle | `join` | child failure fails the owning `scope` | keep | structured concurrency propagates the failure |
| 731 | FiberHandle | `awaitEmpty` | `slot.whenEmpty(signal)` | rename to whenEmpty (decided Q66) | owner Q66: live emptiness (resolves when zero tasks run, including ones spawned … |
| 732 | FiberMap | `FiberMap` | `TaskMap<E, R>` (`@better-effect/sync`) | keep | `Fiber` is banned |
| 733 | FiberMap | `make` | `taskMap(group)` | keep | bare-noun factory over a scope (C1) instead of `make` |
| 734 | FiberMap | `getUnsafe` | `tasks.get(key)` | keep | one synchronous accessor |
| 735 | FiberMap | `get` | = | keep | same name and meaning |
| 736 | FiberMap | `hasUnsafe` | `tasks.has(key)` | keep | one synchronous accessor |
| 737 | FiberMap | `has` | = | keep | same name and meaning |
| 738 | FiberMap | `remove` | `tasks.delete(key, reason?)` → `boolean`, synchronous | rename to delete(key, reason?) (decided Q67) | owner Q67: Map naming (`Map.prototype.delete`) |
| 739 | FiberMap | `clear` | `tasks.abort(reason)` (aborts every child) | keep | interrupt became a cooperative AbortSignal abort (different semantics) |
| 740 | FiberMap | `run` | = | keep | same name and meaning |
| 741 | FiberMap | `size` | = | keep | same name and meaning |
| 742 | FiberMap | `join` | child failure fails the owning `scope` | keep | structured concurrency propagates the first failure |
| 743 | FiberMap | `awaitEmpty` | `tasks.whenEmpty(signal)` | rename to whenEmpty (decided Q66) | owner Q66: live emptiness (resolves when zero tasks run, including ones spawned … |
| 744 | FiberSet | `FiberSet` | `Scope<E, R>` handle (`group`) of `scope(…)` | keep | a set of children is the scope itself |
| 745 | FiberSet | `make` | `scope(body, { onExit: 'abort' })` | keep | lifetime is the callback |
| 746 | FiberSet | `run` | `group.spawn(op)` | keep | `run` is the one runner (`run(op, deps)`) |
| 747 | FiberSet | `size` | = | keep | same name and meaning |
| 748 | FiberSet | `join` | `scope(body, { onExit: 'join' })` | keep | method became an option value keeping Effect's word 'join' |
| 749 | FiberSet | `awaitEmpty` | leaving a `scope` with `onExit: 'join'` | keep | the scope waits for its children on exit |
| 750 | ManagedRuntime | `ManagedRuntime` | `wire({…})` wiring (lazy) whose deps are passed to `run` | keep | no runtime object (no fibers) |

## Batch 16 (rows 751–800)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 751 | ManagedRuntime | `make` | `wire({…})` (lazy by default) | keep | built on first use, shared, rebuilt after a failed build |
| 752 | RcMap | `RcMap` | `LeaseMap<K, V, E>` from `leaseMap(…)` (`@better-effect/wire`) | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 753 | RcMap | `make` | `leaseMap(factory, { idleTtl, capacity })` | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 754 | RcMap | `get` | `conns.lease(key)` | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 755 | RcMap | `getOption` | `conns.peek(key)` | keep on leaseMap (decided Q68) | `Option` is banned FP vocabulary |
| 756 | RcMap | `keys` | = | keep on leaseMap (decided Q68) | same name and meaning |
| 757 | RcMap | `invalidate` | = | keep on leaseMap (decided Q68) | same name and meaning |
| 758 | RcMap | `has` | = | keep on leaseMap (decided Q68) | same name and meaning |
| 759 | RcMap | `touch` | = | keep on leaseMap (decided Q68) | same name and meaning |
| 760 | RcRef | `RcRef` | `Lazy<T, E>` handle from `lazy(…)` (`@better-effect/wire`) | keep | `Rc` is an abbreviation and `Ref` is FP cell vocabulary |
| 761 | RcRef | `make` | `lazy(build, { idleTtl })` | keep | bare factory (C1) instead of `make` |
| 762 | RcRef | `get` | `handle.lease` (op giving a lease to adopt) | keep | taking the counted reference is an explicit lease (shape change, DL-110) |
| 763 | RcRef | `invalidate` | = | keep | same name and meaning |
| 764 | Resource | `Resource` | `Lazy<T, E>` handle from `lazy(…)` | keep | core `Resource<T>` already means value plus release |
| 765 | Resource | `manual` | `lazy(build)` | keep | built on first use, refreshed by hand |
| 766 | Resource | `auto` | `lazy(build)` plus `repeat(handle.refresh, { delay })` spawned in a scope | keep | the schedule argument became a repeat loop owned by a scope |
| 767 | Resource | `get` | `await use(handle)` (the handle is an op) | keep | the handle is an op and runs like any op |
| 768 | Resource | `refresh` | = | keep | same name and meaning |
| 769 | Runtime | `Teardown` | `exitCode` option of `runMain` | keep | a service became an option named like process.exitCode |
| 770 | Runtime | `InterruptExitCode` | `exitCode` callback of `runMain` (aborted → 130) | keep | an option, not a service |
| 771 | Runtime | `defaultTeardown` | built-in default of `runMain` (`RUN_MAIN_DEFAULTS`) | keep | a named default constant (CC-15) instead of an exported function |
| 772 | Scope | `Scope` | `Scope<E, R>` (concurrency) and `Lease` from `scope()` (resources) | keep | Effect's word kept for the concurrency handle |
| 773 | Scope | `addFinalizerExit` | `await use(settle(body))`, then cleanup by kind; or `resource` release | keep | outcome-aware cleanup is ordinary code over `settle` |
| 774 | Scope | `fork` | nested `scope(…)` | keep | `fork` is FP vocabulary |
| 775 | Scope | `forkUnsafe` | nested `scope(…)` | keep | `fork` is FP vocabulary |
| 776 | Scope | `use` | `scope(body)`, or a block with `await using` | keep | platform `using` gives the block its scope |
| 777 | ScopedRef | `ScopedRef` | `Lazy<T, E>` handle from `lazy(…)` | keep | `Ref` is FP cell vocabulary |
| 778 | ScopedRef | `fromAcquire` | `lazy(build)` | keep | bare factory (C1) |
| 779 | ScopedRef | `get` | `await use(handle)` | keep | the handle is an op and runs like any op |
| 780 | ScopedRef | `make` | `lazy(() => value)` | keep | bare factory (C1) |
| 781 | ScopedRef | `set` | change what the factory reads, then `handle.refresh` | keep | no setter |
| 782 | Cache | `Cache` | `Memoised` function + handle from `@better-effect/cache` `memo` | keep | no cache object: the memoised function is the cache |
| 783 | Cache | `makeWith` | `memo(make, { key, ttl: (result) => ms, shareInFlight, capacity })` | keep | both constructors collapse into one wrapper |
| 784 | Cache | `make` | `memo(make, { key, ttl: () => ms, capacity })` | keep | fixed TTL is the constant-function case of the same wrapper |
| 785 | Cache | `get` | call the memoised function: `use(memoised(key))` | keep | calling the wrapped function is the lookup |
| 786 | Cache | `getOption` | `memoised.peek(key)` → `Result \| undefined` | keep | `Option` is banned FP vocabulary |
| 787 | Cache | `getSuccess` | `memoised.peek(key)` then check `kind === "ok"` | keep | success-only read is `peek` plus a kind check |
| 788 | Cache | `set` | = | keep | same name and meaning (also `Map.prototype.set`) |
| 789 | Cache | `invalidate` | = | keep | same name and meaning |
| 790 | Cache | `invalidateWhen` | `peek` + `invalidate` (spec `invalidateIf` is over all entries) | keep | per-key predicate is two handle calls |
| 791 | Cache | `refresh` | = | keep | same name and meaning |
| 792 | Cache | `invalidateAll` | = | keep | spec keeps Effect's name (DL-112) |
| 793 | Request | `Error` | `ErrorOf<ReturnType<typeof getUser>>` (core) | keep | one core helper for every op |
| 794 | Request | `Success` | `ValueOf<ReturnType<typeof getUser>>` (core) | keep | one core helper for every op |
| 795 | Request | `Services` | `Deps<…>` (core) | keep | no service tags: requirements are a plain deps object, different model |
| 796 | Request | `Result` | = | keep | same name and meaning (also Rust's `Result`) |
| 797 | Request | `complete` | loader returns one `Result` per key | keep | completing a request becomes the loader's return value |
| 798 | Request | `completeEffect` | loader returns `allSettled(...)` results | keep | effectful completion is the loader running ops and returning results |
| 799 | Request | `fail` | `err(e)` at the key's position | keep | pairs with `ok` |
| 800 | Request | `succeed` | `ok(value)` at the key's position | keep | `succeed` is banned FP vocabulary |

## Batch 17 (rows 801–850)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 801 | RequestResolver | `RequestResolver` | `BatchLoader` function type passed to `batch` | keep | no resolver object: a plain loader function `(keys, signal) => results` (DataLoader … |
| 802 | RequestResolver | `makeWith` | `batch(loader, { key, maxBatch, windowMs })` | keep | resolver construction becomes one wrapper that returns `(key) => Op` |
| 803 | RequestResolver | `make` | `batch(loader)` | keep | same wrapper with defaults |
| 804 | RequestResolver | `makeGrouped` | `batch` with `Object.groupBy` inside the loader | keep | grouping is the platform `Object.groupBy` |
| 805 | RequestResolver | `fromFunction` | `batch(async (ids) => …)` | keep | all constructor variants collapse into `batch` |
| 806 | RequestResolver | `fromFunctionBatched` | `batch(async (ids) => …)` | keep | all constructor variants collapse into `batch` |
| 807 | RequestResolver | `fromEffect` | `batch` + `run(allSettled(...))` in the loader | keep | all constructor variants collapse into `batch` |
| 808 | RequestResolver | `fromEffectTagged` | `batch` + `Object.groupBy` by `kind` + `switch` | keep | discriminated keys are grouped with the platform `Object.groupBy` |
| 809 | RequestResolver | `setDelay` | option `windowMs` of `batch` | keep | setter becomes an option |
| 810 | RequestResolver | `batchN` | option `maxBatch` of `batch` | keep | setter becomes an option |
| 811 | RequestResolver | `grouped` | `Object.groupBy` inside the loader | keep | platform grouping |
| 812 | RequestResolver | `race` | core `race([...])` inside the loader | keep | race applies to ops inside the loader |
| 813 | RequestResolver | `withSpan` | `withSpan(name, op)` inside the loader | revert (Q53) | owner Q53: Effect name kept, readable OpenTelemetry wording with the same meaning |
| 814 | RequestResolver | `asCache` | `memo(batch(loader), { key, ttl, capacity })` | keep | two wrappers compose |
| 815 | RequestResolver | `withCache` | `memo(batch(loader), { key, ttl: () => Infinity, capacity })` | keep | two wrappers compose |
| 816 | ScopedCache | `ScopedCache` | `LeaseMap<K, V, E>` from `leaseMap(…)` (`@better-effect/wire`) | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 817 | ScopedCache | `make` | `leaseMap(factory, { idleTtl, capacity })` | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 818 | ScopedCache | `get` | `pools.lease(key)` | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 819 | ScopedCache | `invalidate` | = | keep on leaseMap (decided Q68) | same name and meaning |
| 820 | ScopedCache | `invalidateWhen` | `peek` + `if` + `invalidate` | keep on leaseMap (decided Q68) | a predicate is an `if` around two handle calls |
| 821 | ScopedCache | `refresh` | = | keep on leaseMap (decided Q68) | spec has `refresh(key)` |
| 822 | ScopedCache | `invalidateAll` | `pools.clear()` | keep on leaseMap (decided Q68) | `Map.prototype.clear` meaning |
| 823 | sql/SqlResolver | `request` | call the batched loader: `use(loadUser(id))` | keep | calling the batched function is the request |
| 824 | sql/SqlResolver | `ordered` | `batch` with positional results | keep | all SQL resolver kinds collapse into `batch` |
| 825 | sql/SqlResolver | `grouped` | `batch` + `Map.groupBy` | keep | grouping is the platform `Map.groupBy` |
| 826 | sql/SqlResolver | `findById` | `batch` with keyed matching | keep | all SQL resolver kinds collapse into `batch` |
| 827 | sql/SqlResolver | `void` | `batch` returning `ok(undefined)` per key | keep | all SQL resolver kinds collapse into `batch` |
| 828 | Latch | `Latch` | `Gate` from `gate({ open })` | keep (Q57) | owner Q57: it opens and closes repeatedly, and it avoids Java's one-shot … |
| 829 | Latch | `makeUnsafe` | `gate({ open })` (merged) | keep | construction is synchronous, so one bare-noun factory (C1) |
| 830 | Latch | `make` | `gate({ open })` | keep | bare-noun factory (C1) instead of `make` |
| 831 | Latch | `open` | = | keep | same name and meaning |
| 832 | Latch | `openUnsafe` | `g.open()` (merged) | keep | no safe/unsafe pair |
| 833 | Latch | `release` | `g.pulse()` | keep | `release` already means returning semaphore permits in the same package |
| 834 | Latch | `await` | `g.wait(signal)` | keep | `await` is a JS keyword (`await g.await()` misreads) |
| 835 | Latch | `close` | = | keep | same name and meaning |
| 836 | Latch | `closeUnsafe` | `g.close()` (merged) | keep | no safe/unsafe pair |
| 837 | Latch | `whenOpen` | `await g.wait(signal)` then the code | keep | combinator became a statement before the guarded code (no wrapper form) |
| 838 | Latch | `isOpen` | = | keep | same name and meaning |
| 839 | PartitionedSemaphore | `PartitionedSemaphore` | `Semaphore` (partition is an `acquire` option) | keep | one semaphore type |
| 840 | PartitionedSemaphore | `Partitioned` | `Semaphore` (merged) | keep | upstream alias has no counterpart (no aliases) |
| 841 | PartitionedSemaphore | `makeUnsafe` | `semaphore(10)` (merged) | keep | synchronous construction: one bare-noun factory keeping the Effect noun |
| 842 | PartitionedSemaphore | `make` | `semaphore(10)` | keep | bare-noun factory (C1) keeping the Effect noun |
| 843 | PartitionedSemaphore | `available` | = | keep | same name and meaning |
| 844 | PartitionedSemaphore | `capacity` | = | keep | same name and meaning |
| 845 | PartitionedSemaphore | `take` | `sem.acquire({ partition, permits, signal })` returning a Permit | keep | `acquire` is the semaphore verb in Rust (tokio) and in Effect's own … |
| 846 | PartitionedSemaphore | `release` | `permit[Symbol.dispose]()` (implicit with `using`) | keep | release is platform disposal of the permit |
| 847 | PartitionedSemaphore | `withPermits` | `using permit = await sem.acquire({ partition, permits, signal })` | keep | combinator became a `using` block around `acquire`: platform disposal releases the permit |
| 848 | PartitionedSemaphore | `withPermit` | `using permit = await sem.acquire({ partition, signal })` | keep | combinator became a `using` block around `acquire`: platform disposal releases the permit |
| 849 | PartitionedSemaphore | `withPermitsIfAvailable` | `using permit = sem.tryAcquire({ partition, permits })` | keep | non-waiting `tryAcquire` (Rust try_acquire, PC-031) plus `using` |
| 850 | Semaphore | `Semaphore` | = | keep | same name and meaning (also the Rust name) |

## Batch 18 (rows 851–900)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 851 | Semaphore | `makeUnsafe` | `semaphore(5)` (merged) | keep | no safe/unsafe pair |
| 852 | Semaphore | `make` | `semaphore(5)` | keep | bare-noun factory (C1) keeping the Effect noun |
| 853 | Semaphore | `withPermits` | `using p = await sem.acquire({ permits, signal })` | keep | combinator became a `using` block around `acquire`: platform disposal releases the permit |
| 854 | Semaphore | `withPermitsTraced` | `traced(...)` around `acquire` only | keep | no traced twin: tracing is the separate `traced` wrapper (one way per … |
| 855 | Semaphore | `withPermit` | `using p = await sem.acquire({ signal })` | keep | combinator became a `using` block around `acquire`: platform disposal releases the permit |
| 856 | Semaphore | `withPermitsIfAvailable` | `using p = sem.tryAcquire({ permits })` | keep | non-waiting `tryAcquire` (Rust try_acquire, PC-031) plus `using` |
| 857 | Semaphore | `take` | `sem.acquire({ permits, signal })` | keep | `acquire` is the semaphore verb in Rust (tokio) and in Effect's own … |
| 858 | Semaphore | `takeScoped` | `using permit = await sem.acquire(...)` | keep | combinator became a `using` block around `acquire`: platform disposal releases the permit |
| 859 | Semaphore | `takeIfAvailable` | `sem.tryAcquire()` (`Permit \| undefined`) | keep | non-waiting twin: `try` prefix (Rust try_acquire, PC-031) |
| 860 | SubscriptionRef | `getAndSet` | variable + `changes.tryPublish(next)` on a `topic` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 861 | SubscriptionRef | `getAndUpdate` | variable + `changes.tryPublish(next)` on a `topic` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 862 | SubscriptionRef | `getAndUpdateEffect` | `semaphore(1)` + variable + `topic.tryPublish` | keep | no observable-value primitive: variable + `topic`, and a one-permit `semaphore` held with … |
| 863 | SubscriptionRef | `getAndUpdateSome` | variable + conditional `topic.tryPublish` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 864 | SubscriptionRef | `getAndUpdateSomeEffect` | `semaphore(1)` + variable + conditional `topic.tryPublish` | keep | no observable-value primitive: variable + `topic`, and a one-permit `semaphore` held with … |
| 865 | SubscriptionRef | `modify` | destructured update + `topic.tryPublish` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 866 | SubscriptionRef | `modifyEffect` | `semaphore(1)` + destructured update + `topic.tryPublish` | keep | no observable-value primitive: variable + `topic`, and a one-permit `semaphore` held with … |
| 867 | SubscriptionRef | `modifySome` | conditional update + `topic.tryPublish` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 868 | SubscriptionRef | `modifySomeEffect` | `semaphore(1)` + conditional update + `topic.tryPublish` | keep | no observable-value primitive: variable + `topic`, and a one-permit `semaphore` held with … |
| 869 | SubscriptionRef | `set` | assignment + `topic.tryPublish` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 870 | SubscriptionRef | `setAndGet` | assignment + `topic.tryPublish`, return value | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 871 | SubscriptionRef | `update` | assignment of `f(current)` + `topic.tryPublish` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 872 | SubscriptionRef | `updateEffect` | `semaphore(1)` + assignment + `topic.tryPublish` | keep | no observable-value primitive: variable + `topic`, and a one-permit `semaphore` held with … |
| 873 | SubscriptionRef | `updateAndGet` | assignment + `topic.tryPublish`, return value | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 874 | SubscriptionRef | `updateAndGetEffect` | `semaphore(1)` + assignment + `topic.tryPublish`, return | keep | no observable-value primitive: variable + `topic`, and a one-permit `semaphore` held with … |
| 875 | SubscriptionRef | `updateSome` | conditional assignment + `topic.tryPublish` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 876 | SubscriptionRef | `updateSomeEffect` | `semaphore(1)` + conditional assignment + `topic.tryPublish` | keep | no observable-value primitive: variable + `topic`, and a one-permit `semaphore` held with … |
| 877 | SubscriptionRef | `updateSomeAndGet` | `?? current` assignment + `topic.tryPublish`, return | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 878 | SubscriptionRef | `updateSomeAndGetEffect` | `semaphore(1)` + `?? current` assignment + `topic.tryPublish` | keep | no observable-value primitive: variable + `topic`, and a one-permit `semaphore` held with … |
| 879 | SynchronizedRef | `SynchronizedRef` | `{ current }` holder + `semaphore(1)` | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 880 | SynchronizedRef | `makeUnsafe` | `{ current }` holder + `semaphore(1)` (merged) | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 881 | SynchronizedRef | `make` | `{ current }` holder + `semaphore(1)` | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 882 | SynchronizedRef | `getAndUpdateEffect` | permit block + read old + assign awaited value | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 883 | SynchronizedRef | `getAndUpdateSomeEffect` | permit block + read old + `??` assign | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 884 | SynchronizedRef | `modifyEffect` | permit block + destructured `[out, next]` assign | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 885 | SynchronizedRef | `modifySomeEffect` | permit block + conditional assign | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 886 | SynchronizedRef | `updateEffect` | permit block + `ref.current = await use(g(...))` | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 887 | SynchronizedRef | `updateAndGetEffect` | permit block + assign and return | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 888 | SynchronizedRef | `updateSomeEffect` | permit block + `??` assign | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 889 | SynchronizedRef | `updateSomeAndGetEffect` | permit block + `??` assign and return | keep | no Ref type (G1: plain variables): `{ current }` holder and a … |
| 890 | TxReentrantLock | `TxReentrantLock` | `semaphore(READERS)` as a read/write lock | keep | no lock type: a weighted semaphore used as a read/write lock, held … |
| 891 | TxReentrantLock | `make` | `semaphore(READERS)` | keep | no lock type: a weighted semaphore used as a read/write lock, held … |
| 892 | TxReentrantLock | `acquireRead` | `rw.acquire({ signal })` (one permit) | keep | read lock = one permit of the shared semaphore |
| 893 | TxReentrantLock | `acquireWrite` | `rw.acquire({ permits: READERS, signal })` | keep | write lock = every permit |
| 894 | TxReentrantLock | `readLock` | `using read = await rw.acquire({ signal })` | keep | no lock type: a weighted semaphore used as a read/write lock, held … |
| 895 | TxReentrantLock | `writeLock` | `using write = await rw.acquire({ permits: READERS })` | keep | no lock type: a weighted semaphore used as a read/write lock, held … |
| 896 | TxReentrantLock | `withReadLock` | `using` read permit, then the body | keep | no lock type: a weighted semaphore used as a read/write lock, held … |
| 897 | TxReentrantLock | `withWriteLock` | `using` write permit, then the body | keep | no lock type: a weighted semaphore used as a read/write lock, held … |
| 898 | TxReentrantLock | `withLock` | `using` write permit (upstream alias of the write lock) | keep | alias of the write lock has no counterpart (no aliases) |
| 899 | TxReentrantLock | `readLocks` | `rw.capacity - rw.available` expression | keep | lock-state query becomes an expression over `available` / `capacity` getters |
| 900 | TxReentrantLock | `writeLocks` | `rw.available === 0 ? 1 : 0` | keep | lock-state query becomes an expression over `available` / `capacity` getters |

## Batch 19 (rows 901–950)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 901 | TxReentrantLock | `locked` | `rw.available < rw.capacity` | keep | lock-state query becomes an expression over `available` / `capacity` getters |
| 902 | TxReentrantLock | `readLocked` | `0 < rw.available < rw.capacity` expression | keep | lock-state query becomes an expression over `available` / `capacity` getters |
| 903 | TxReentrantLock | `writeLocked` | `rw.available === 0` | keep | lock-state query becomes an expression over `available` / `capacity` getters |
| 904 | TxSemaphore | `TxSemaphore` | `Semaphore` (merged with Semaphore) | keep | Tx prefix dropped (no STM) |
| 905 | TxSemaphore | `make` | `semaphore(5)` | keep | bare-noun factory (C1) keeping the Effect noun |
| 906 | TxSemaphore | `available` | = | keep | same name and meaning |
| 907 | TxSemaphore | `capacity` | = | keep | same name and meaning |
| 908 | TxSemaphore | `acquire` | = | keep | same name |
| 909 | TxSemaphore | `acquireN` | `sem.acquire({ permits, signal })` (merged) | keep | count became an option (PC-022), no N suffix twin |
| 910 | TxSemaphore | `tryAcquire` | = | keep | same name |
| 911 | TxSemaphore | `tryAcquireN` | `sem.tryAcquire({ permits })` (merged) | keep | count became an option, no N suffix twin |
| 912 | TxSemaphore | `withPermit` | `using _p = await sem.acquire({ signal })` | keep | combinator became a `using` block around `acquire`: platform disposal releases the permit |
| 913 | TxSemaphore | `withPermits` | `using _p = await sem.acquire({ permits, signal })` | keep | combinator became a `using` block around `acquire`: platform disposal releases the permit |
| 914 | TxSemaphore | `withPermitScoped` | `using permit = await sem.acquire({ signal })` | keep | combinator became a `using` block around `acquire`: platform disposal releases the permit |
| 915 | TxSubscriptionRef | `modify` | destructured update + `topic.tryPublish` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 916 | TxSubscriptionRef | `set` | assignment + `topic.tryPublish` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 917 | TxSubscriptionRef | `update` | assignment of `f(current)` + `topic.tryPublish` | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 918 | TxSubscriptionRef | `getAndSet` | variable + `topic.tryPublish`, return old | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 919 | TxSubscriptionRef | `getAndUpdate` | variable + `topic.tryPublish`, return old | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 920 | TxSubscriptionRef | `updateAndGet` | assignment + `topic.tryPublish`, return value | keep | no observable-value primitive (D-47): a plain variable plus a `topic` for changes |
| 921 | Stream | `HaltStrategy` | option `until: "all" \| "first"` on `merge` | keep | strategy type became a merge option named for the end condition |
| 922 | Stream | `fromEffect` | async generator: `yield await use(op)` | keep | native async generator replaces the constructor |
| 923 | Stream | `fromEffectDrain` | `await use(op)` before the loop | keep | an op that emits nothing is just an op |
| 924 | Stream | `fromEffectRepeat` | async generator `while (!signal.aborted) yield await use(op)` | keep | native async generator replaces the constructor |
| 925 | Stream | `fromEffectSchedule` | async generator + schedule `Policy` + ambient `sleep` | keep | native generator loop with a policy function instead of a Schedule value |
| 926 | Stream | `tick` | async generator with ambient `sleep` | keep | native generator loop |
| 927 | Stream | `fromIterableEffect` | async generator: `yield* await use(op)` | keep | native async generator replaces the constructor |
| 928 | Stream | `fromIterableEffectRepeat` | async generator loop with `yield*` | keep | native async generator replaces the constructor |
| 929 | Stream | `fromArrayEffect` | async generator: `yield* await use(op)` | keep | native async generator replaces the constructor |
| 930 | Stream | `fromQueue` | `for await` over a `@better-effect/sync` `channel` | keep | a channel receiver is an AsyncIterable |
| 931 | Stream | `fromPubSub` | `using sub = t.subscribe(); for await (…)` | keep | a topic subscription is AsyncIterable and Disposable |
| 932 | Stream | `fromSchedule` | async generator + schedule `Policy` + `sleep` | keep | native generator loop with a policy function |
| 933 | Stream | `fromSubscription` | `for await` over a topic `Subscription` | keep | subscription is AsyncIterable |
| 934 | Stream | `paginate` | async generator do/while loop | keep | plain cursor loop in a native generator |
| 935 | Stream | `unwrap` | async generator: `yield* await use(open)` | keep | native async generator replaces the constructor |
| 936 | Stream | `map` | = | keep | same name and meaning |
| 937 | Stream | `as` | `map(src, () => value)` | keep | one way per task: constant mapping is `map` |
| 938 | Stream | `mapEffect` | `map(fn, { concurrency })` | decided Q60: map(fn, { concurrency }) | owner Q60: one way per task (DL-21) |
| 939 | Stream | `flattenEffect` | `mapOp(ops, (o) => o, { concurrency, use })` | keep | a stream of ops is run by the per-element op operator |
| 940 | Stream | `tap` | = | keep | same name and meaning |
| 941 | Stream | `tapSink` | `tap(src, f)` | keep | no Sink type |
| 942 | Stream | `switchMap` | = | keep | same name and meaning (also RxJS) |
| 943 | Stream | `drain` | = | keep | same name and meaning |
| 944 | Stream | `drainFork` | `scope` + `group.spawn(drain(s))`, `onExit: 'abort'` | keep | `fork` is banned FP vocabulary |
| 945 | Stream | `repeat` | async generator re-opening the source + `Policy` + `sleep` | keep | native generator loop |
| 946 | Stream | `schedule` | async generator with `await sleep(ms)` per element | keep | native generator loop |
| 947 | Stream | `merge` | = | keep | same name and meaning |
| 948 | Stream | `mergeEffect` | `scope` + `group.spawn(op)` beside the loop | keep | side op lives in the consumer's scope |
| 949 | Stream | `mergeResult` | `merge` of `map`-tagged sources (discriminant field) | keep | no Result wrapper |
| 950 | Stream | `mergeLeft` | `scope` + `group.spawn(drain(b))` | keep | right side runs for effects in a spawned child |

## Batch 20 (rows 951–1000)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 951 | Stream | `mergeRight` | `scope` + `group.spawn(drain(a))` | keep | left side runs for effects in a spawned child |
| 952 | Stream | `mergeAll` | `merge(streams, { concurrency })` | keep | one `merge` takes a list or a stream of streams with a … |
| 953 | Stream | `zipLatestAll` | recipe: `merge` + `map` with latest-value state | keep | `zip` is FP vocabulary |
| 954 | Stream | `zipLatest` | recipe: `merge` + `map` with latest-value state | keep | `zip` is FP vocabulary |
| 955 | Stream | `zipLatestWith` | recipe: `merge` + `map`, combine with `f` | keep | `zip` is FP vocabulary |
| 956 | Stream | `filter` | = | keep | same name and meaning |
| 957 | Stream | `filterMap` | `filter(map(src, f), (x) => x !== undefined)` | keep | no Filter/Option type |
| 958 | Stream | `filterEffect` | `mapOp` then `filter` | keep | async check runs per element via `mapOp` |
| 959 | Stream | `filterMapEffect` | `filter(mapOp(src, f), …)` | keep | compose `mapOp` and `filter` |
| 960 | Stream | `partitionQueue` | two `channel`s + `forEach` pump in a scope | keep | no operator |
| 961 | Stream | `partitionEffect` | two `channel`s + pump with an op check | keep | no operator |
| 962 | Stream | `partition` | two `channel`s + pump; finite: `Object.groupBy` | keep | platform `Object.groupBy` for finite sources, channels for live ones |
| 963 | Stream | `buffer` | = | keep | same name and meaning |
| 964 | Stream | `retry` | schedule `retry(consume, { times, retryOnError })` around the op | keep | retry wraps the consuming op, not the stream |
| 965 | Stream | `withExecutionPlan` | schedule `fallback(op, steps)` | keep | no ExecutionPlan value: a list of steps passed to a function named … |
| 966 | Stream | `take` | = | keep | same name and meaning |
| 967 | Stream | `takeUntilEffect` | async generator loop with `await use(check)` | keep | native async generator replaces the constructor |
| 968 | Stream | `takeWhile` | = | keep | same name and meaning (also Rust `take_while`) |
| 969 | Stream | `takeWhileFilter` | `takeWhile` + `map` | keep | no Filter type |
| 970 | Stream | `takeWhileEffect` | async generator loop with `await use(check)` | keep | native async generator replaces the constructor |
| 971 | Stream | `dropUntilEffect` | async generator loop with `await use(check)` | keep | native async generator replaces the constructor |
| 972 | Stream | `dropWhileEffect` | async generator loop with `await use(check)` | keep | native async generator replaces the constructor |
| 973 | Stream | `chunks` | `chunk(src, { size })` (spec; page says `batch`) | keep | no hidden chunks to expose |
| 974 | Stream | `rechunk` | `chunk(src, { size })` (spec; page says `batch`) | keep | no hidden chunks to resize |
| 975 | Stream | `mapAccumEffect` | async generator with local state + `use` | keep | native async generator replaces the constructor |
| 976 | Stream | `scan` | = | keep | same name and meaning (also RxJS) |
| 977 | Stream | `scanEffect` | `scan` with an async reducer | keep | one `scan` accepts a promise-returning reducer |
| 978 | Stream | `debounce` | = | keep | same name and meaning (also lodash) |
| 979 | Stream | `throttleEffect` | `throttle(src, { limit, per, cost })` | keep | weighted form is the `cost` option of `throttle` |
| 980 | Stream | `throttle` | = | keep | same name and meaning |
| 981 | Stream | `grouped` | `chunk(src, { size })` (spec; page says `batch`) | keep | `grouped` reads like `groupBy` |
| 982 | Stream | `groupedWithin` | `chunk(src, { size, maxWait })` (spec; page says `batch`) | keep | size-or-time grouping is the `maxWait` option of `chunk` |
| 983 | Stream | `groupBy` | recipe: one `channel` + spawned child per key | keep | no operator |
| 984 | Stream | `groupByKey` | recipe: `channel` per key; finite: `Map.groupBy` | keep | platform `Map.groupBy` for finite sources |
| 985 | Stream | `aggregateWithin` | `map(chunk(src, { size, maxWait }), fold)` | keep | group with `chunk`, then fold each array with `map` |
| 986 | Stream | `broadcastN` | recipe: `topic` + pump, one `subscribe()` per consumer | keep | operator dropped |
| 987 | Stream | `broadcast` | recipe: `topic` + pump, one `subscribe()` per consumer | keep | operator dropped |
| 988 | Stream | `share` | recipe: `topic` (`replay`) + pump started by `lazy()` | keep | operator dropped |
| 989 | Stream | `accumulate` | `scan(src, (all, x) => [...all, x], [])` | keep | running list is a `scan` |
| 990 | Stream | `changesWithEffect` | async generator loop with `await use(same)` | keep | native async generator replaces the constructor |
| 991 | Stream | `splitLines` | = | keep | same name and meaning |
| 992 | Stream | `interruptWhen` | `takeUntil(src, signal)` + `AbortController` | keep | interruption is replaced by the platform `AbortSignal` |
| 993 | Stream | `haltWhen` | `takeUntil(src, signal)` or a loop that checks `signal.aborted` | keep | both halt variants are `takeUntil` on an `AbortSignal` |
| 994 | Stream | `withSpan` | `withSpan(name, consume)` around the consuming op | revert (Q53) | owner Q53: Effect name kept, readable OpenTelemetry wording with the same meaning |
| 995 | Stream | `run` | user consumer `(src) => Op` run with `use` | keep | no Sink type |
| 996 | Stream | `runCollect` | `collect(src)` (returns an `Op`) | keep | `run` prefix dropped: core `run` is the edge runner (DL-27) |
| 997 | Stream | `runFoldEffect` | `for await` loop with `acc = await use(step(acc, x))` | keep | a plain loop replaces the fold terminal |
| 998 | Stream | `runForEach` | `forEach(src, f)` (returns an `Op`) | keep | platform `forEach` name |
| 999 | Stream | `runForEachArray` | `forEach(chunk(src, { size }), f)` | keep | array variant is `forEach` over `chunk` |
| 1000 | Stream | `runDrain` | `drain(src)` (returns an `Op`) | keep | Effect's own `drain` name |

## Batch 21 (rows 1001–1050)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 1001 | Stream | `runIntoPubSub` | `forEach(src, (x) => t.publish(x, signal))` | keep | operator dropped |
| 1002 | Stream | `toPubSub` | recipe: `topic` + `forEach` pump in a scope | keep | operator dropped |
| 1003 | Stream | `toQueue` | recipe: `channel` + `forEach` pump, close in `finally` | keep | no operator |
| 1004 | Stream | `runIntoQueue` | `forEach(src, (x) => ch.send(x, signal))`, close in `finally` | keep | no operator |
| 1005 | Channel | `fromEffect` | async generator: `yield await use(op)` | keep | native async generator replaces the constructor |
| 1006 | Channel | `fromEffectDone` | `return await use(op)` in the generator | keep | generator return value replaces the done value |
| 1007 | Channel | `fromEffectDrain` | `await use(op)` in the generator, no `yield` | keep | native async generator replaces the constructor |
| 1008 | Channel | `fromQueue` | `for await` over a `@better-effect/sync` `channel` | keep | a channel receiver is an AsyncIterable |
| 1009 | Channel | `fromSubscription` | `for await` over a `topic` `Subscription` (page says `channel`) | keep | a subscription is AsyncIterable |
| 1010 | Channel | `fromPubSub` | `using sub = t.subscribe(); for await (…)` (page says `channel`) | keep | a subscription is AsyncIterable |
| 1011 | Channel | `fromSchedule` | async generator + schedule `Policy` + `sleep` | keep | native generator loop with a policy function |
| 1012 | Channel | `map` | = | keep | same name and meaning |
| 1013 | Channel | `mapEffect` | `map(fn, { concurrency })` | decided Q60: map(fn, { concurrency }) | owner Q60: one way per task (DL-21) |
| 1014 | Channel | `tap` | = | keep | same name and meaning |
| 1015 | Channel | `drain` | = | keep | same name and meaning |
| 1016 | Channel | `schedule` | async generator with `sleep` per element (page says `throttle` + policy) | keep | native generator loop |
| 1017 | Channel | `filter` | = | keep | same name and meaning |
| 1018 | Channel | `filterMap` | stream `filter` + `map` | keep | no Filter/Option type |
| 1019 | Channel | `filterEffect` | `mapOp` then `filter` | keep | async check per element via `mapOp` |
| 1020 | Channel | `filterMapEffect` | `mapOp` then `filter` | keep | compose `mapOp` and `filter` |
| 1021 | Channel | `mapAccum` | stream `scan` | keep | state-carrying map is `scan` (Effect's own name) |
| 1022 | Channel | `scan` | = | keep | same name and meaning (also RxJS) |
| 1023 | Channel | `scanEffect` | stream `scan` with an async reducer | keep | one `scan` accepts a promise-returning reducer |
| 1024 | Channel | `retry` | schedule `retry` around the consuming op | keep | retry wraps the op that opens and consumes |
| 1025 | Channel | `switchMap` | = | keep | same name and meaning (also RxJS) |
| 1026 | Channel | `mergeAll` | `merge(streams, { concurrency })` | keep | one `merge` takes a list or a stream of streams |
| 1027 | Channel | `HaltStrategy` | option `until: "all" \| "first"` on `merge` | keep | strategy type became a merge option named for the end condition |
| 1028 | Channel | `merge` | = | keep | same name and meaning |
| 1029 | Channel | `mergeEffect` | `scope` + `group.spawn(op)` beside the loop | keep | side op lives in the consumer's scope |
| 1030 | Channel | `splitLines` | = | keep | same name and meaning |
| 1031 | Channel | `buffer` | = | keep | same name and meaning |
| 1032 | Channel | `interruptWhen` | `takeUntil(src, signal)` | keep | interruption is replaced by the platform `AbortSignal` |
| 1033 | Channel | `haltWhen` | `takeUntil(src, signal)` | keep | both halt variants are `takeUntil` on an `AbortSignal` |
| 1034 | Channel | `withSpan` | `withSpan(name, op)` around the consuming op | revert (Q53) | owner Q53: Effect name kept, readable OpenTelemetry wording with the same meaning |
| 1035 | Channel | `runDrain` | stream `drain` (returns an `Op`) | keep | Effect's own `drain` name |
| 1036 | Channel | `runForEach` | stream `forEach(src, f)` (returns an `Op`) | keep | platform `forEach` name |
| 1037 | Channel | `runCollect` | stream `collect(src)` (returns `Op<T[]>`) | keep | Effect's Sink name and Rust's `collect` |
| 1038 | Channel | `runIntoQueue` | `for await` + `ch.send` into a `channel`, in a scope | keep | no operator |
| 1039 | Channel | `toQueue` | `for await` + `ch.send` into a `channel`, in a scope | keep | no operator |
| 1040 | Channel | `toPubSub` | pump into a `topic` with `publish` (page says `channel`) | keep | operator dropped |
| 1041 | Channel | `runIntoPubSub` | `forEach(src, (x) => t.publish(x))` (page says `channel`) | keep | operator dropped |
| 1042 | ChannelSchema | `decode` | `mapOp(src, decode(schema), { use })` | keep | schema `decode` keeps its name |
| 1043 | ChannelSchema | `decodeUnknown` | `mapOp(src, decode(schema), { use })` | keep | Standard Schema input is already `unknown` |
| 1044 | Sink | `Sink` | terminal function `(src: AsyncIterable<T>) => Op`; bytes: `WritableStream` | keep | no Sink type |
| 1045 | Sink | `fromEffectEnd` | `await use(op)` | keep | no Sink type: the consuming op is an ordinary op, run with … |
| 1046 | Sink | `fromEffect` | `await use(op)` | keep | no Sink type: the consuming op is an ordinary op, run with … |
| 1047 | Sink | `fromQueue` | `forEach(src, (x) => ch.send(x, signal))` into a `channel` | keep | no Sink type |
| 1048 | Sink | `fromPubSub` | `forEach(src, (x) => t.publish(x))` into a `topic` | keep | operator dropped |
| 1049 | Sink | `fail` | core `fail` in the consuming op | keep | no Sink type |
| 1050 | Sink | `failSync` | core `fail` | keep | no lazy twin |

## Batch 22 (rows 1051–1100)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 1051 | Sink | `drain` | = | keep | same name and meaning |
| 1052 | Sink | `mapInput` | `map` the stream before the terminal | keep | no Sink type |
| 1053 | Sink | `mapInputEffect` | `mapOp` the stream before the terminal | keep | no Sink type |
| 1054 | Sink | `mapInputArray` | `map` (over `chunk` for arrays) before the terminal | keep | no implicit chunks |
| 1055 | Sink | `mapInputArrayEffect` | `mapOp(chunk(src, { size }), g, { use })` | keep | no implicit chunks |
| 1056 | Sink | `mapEffectEnd` | chained `await use(…)` on the terminal's result | keep | no Sink type: the consuming op is an ordinary op, run with … |
| 1057 | Sink | `mapEffect` | chained `await use(…)` on the terminal's result | keep | no Sink type: the consuming op is an ordinary op, run with … |
| 1058 | Sink | `mapError` | = | keep | same name and meaning, applied to the op |
| 1059 | Sink | `collect` | = | keep | same name and meaning (also Rust) |
| 1060 | Sink | `forEach` | = | keep | same name and meaning |
| 1061 | Sink | `forEachArray` | `forEach(chunk(src, { size }), f)` (page says `batch(stream, 100)`) | keep | array variant is `forEach` over `chunk` |
| 1062 | Sink | `unwrap` | `const c = await use(choose); await use(c(src))` | keep | no Sink type: the consuming op is an ordinary op, run with … |
| 1063 | Sink | `provideContext` | core `provide(op, deps)` | keep | one `provide` takes a deps object |
| 1064 | Sink | `provideService` | core `provide(op, { dep })` | keep | one `provide` takes a deps object |
| 1065 | Sink | `orElse` | = | keep | same name and meaning, applied to the op |
| 1066 | Sink | `catchCause` | core `settle(op)` → four-kind result | keep | `Cause` is banned FP vocabulary |
| 1067 | Sink | `catch` | core `recover(op, { ErrorName: handler })` | keep | `catch` is a reserved word (unusable as a named import) |
| 1068 | Sink | `onExit` | core `settle(op)` then act on `kind` | keep | `Exit` is banned FP vocabulary |
| 1069 | cli/Argument | `Int` | `decode(schema)(arg)` with a zod number + `z.int()` schema | keep | argv is strings |
| 1070 | cli/Argument | `Finite` | `decode(schema)(arg)` with a zod number schema | keep | same as `Int` without the integer check |
| 1071 | cli/Argument | `Date` | `decode(schema)(arg)` with a zod `z.date()` schema | keep | schema converts the string to a `Date` (no native Temporal on the … |
| 1072 | cli/Argument | `Literals` | `decode(z.enum([...]))(arg)` | keep | a positional choice is a schema enum, read with `decode` |
| 1073 | cli/Argument | `Redacted` | `redacted(value)` (`@better-effect/config`) | keep | Effect's `Redacted` name kept as a bare-noun factory (C1) |
| 1074 | cli/Argument | `FileSchema` | `readFile` + `JSON.parse` + `decode(schema)(…)` | keep | platform file read and `JSON.parse`, then Effect's `decode` |
| 1075 | cli/Argument | `withFallbackConfig` | `args.x ?? (await use(loadConfig)).x` with `config(schema, source)` | keep | fallback is the platform `??` operator over a config op |
| 1076 | cli/Argument | `mapEffect` | `await use(op)` at the top of the handler op | keep | no `Effect` type to map over: plain `await use(...)` in the body … |
| 1077 | cli/Argument | `mapTryCatch` | native `try`/`catch` + `fail(new X(…))` | keep | platform `try`/`catch` |
| 1078 | cli/Argument | `atLeast` | `z.array(…).check(z.minLength(n))` in the schema | keep | repeat bounds become a schema rule |
| 1079 | cli/Argument | `atMost` | `z.array(…).check(z.maxLength(n))` in the schema | keep | repeat bounds become a schema rule |
| 1080 | cli/Argument | `between` | `z.array(…).check(z.minLength(a), z.maxLength(b))` | keep | repeat bounds become a schema rule |
| 1081 | cli/Argument | `withSchema` | `decode(schema)(input)` (`@better-effect/schema`) | keep | parameter-level schema becomes a `decode` call in the handler |
| 1082 | cli/Argument | `filter` | `if (…) return fail(new X(…))` or `z.refine()` | keep | a plain `if` in the handler |
| 1083 | cli/Argument | `filterMap` | function returning `undefined` + `if` + `fail` | keep | plain `if` on `undefined` |
| 1084 | cli/CliError | `InvalidValue` | `ParseError` (`@better-effect/schema`) | keep | every conversion failure is the schema's `ParseError`, Effect Schema's own name |
| 1085 | cli/CliError | `ValidationError` | app-declared `BadInput` NamedError | revert (Q51) | app-owned class is fine, but the snippet swapped a readable Effect name … |
| 1086 | cli/Command | `Error` | `ErrorOf<typeof op>` | keep | handler errors are the op's declared `E` |
| 1087 | cli/Command | `Services` | app-written deps type (`DeployDeps`) | keep | deps are a plain declared object passed to `run`, not services found … |
| 1088 | cli/Command | `validate` | `if (…) return fail(new X(…))` at the top of the op | keep | cross-field rule is a plain `if` (or one object schema refine) |
| 1089 | cli/Command | `provide` | `wire({...})` at the entry + `runMain(op, deps)` | keep | layers/provide (FP vocabulary) become one deps-building function |
| 1090 | cli/Command | `provideEffect` | acquire in the handler op, release with `await using` | keep | platform `await using` for args-dependent deps |
| 1091 | cli/Command | `provideEffectDiscard` | `await use(step)` before the main step | keep | two sequential awaits, no combinator |
| 1092 | cli/Flag | `Int` | `decode(schema)(arg)` with a zod number + `z.int()` schema | keep | argv is strings |
| 1093 | cli/Flag | `Finite` | `decode(schema)(arg)` with a zod number schema | keep | same as `Int` without the integer check |
| 1094 | cli/Flag | `Date` | `decode(schema)(arg)` with a zod `z.date()` schema | keep | schema converts the string to a `Date` (no native Temporal on the … |
| 1095 | cli/Flag | `Redacted` | `redacted(value)` (`@better-effect/config`) | keep | Effect's `Redacted` name kept as a bare-noun factory (C1) |
| 1096 | cli/Flag | `FileSchema` | `readFile` + `JSON.parse` + `decode(schema)(…)` | keep | platform file read and `JSON.parse`, then Effect's `decode` |
| 1097 | cli/Flag | `withFallbackConfig` | `args.x ?? (await use(loadConfig)).x` with `config(schema, source)` | keep | fallback is the platform `??` operator over a config op |
| 1098 | cli/Flag | `mapEffect` | `await use(op)` at the top of the handler op | keep | no `Effect` type to map over: plain `await use(...)` in the body … |
| 1099 | cli/Flag | `mapTryCatch` | native `try`/`catch` + `fail(new X(…))` | keep | platform `try`/`catch` |
| 1100 | cli/Flag | `atLeast` | `z.array(…).check(z.minLength(n))` in the schema | keep | repeat bounds become a schema rule |

## Batch 23 (rows 1101–1150)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 1101 | cli/Flag | `atMost` | `z.array(…).check(z.maxLength(n))` in the schema | keep | repeat bounds become a schema rule |
| 1102 | cli/Flag | `between` | `z.array(…).check(z.minLength(a), z.maxLength(b))` | keep | repeat bounds become a schema rule |
| 1103 | cli/Flag | `filterMap` | function returning `undefined` + `if` + `fail` | keep | plain `if` on `undefined` |
| 1104 | cli/Flag | `filter` | `if (…) return fail(new X(…))` or `z.refine()` | keep | a plain `if` in the handler |
| 1105 | cli/Flag | `withSchema` | `decode(schema)(input)` (`@better-effect/schema`) | keep | parameter-level schema becomes a `decode` call in the handler |
| 1106 | cli/GlobalFlag | `Setting` | a field of deps (`settings`) | keep | a setting flag is plain data passed in deps, no global-flag service |
| 1107 | cli/Param | `Int` | `decode(schema)(arg)` with a zod number + `z.int()` schema | keep | argv is strings |
| 1108 | cli/Param | `Finite` | `decode(schema)(arg)` with a zod number schema | keep | same as `Int` without the integer check |
| 1109 | cli/Param | `Date` | `decode(schema)(arg)` with a zod `z.date()` schema | keep | schema converts the string to a `Date` (no native Temporal on the … |
| 1110 | cli/Param | `Redacted` | `redacted(value)` (`@better-effect/config`) | keep | Effect's `Redacted` name kept as a bare-noun factory (C1) |
| 1111 | cli/Param | `FileSchema` | `readFile` + `JSON.parse` + `decode(schema)(…)` | keep | platform file read and `JSON.parse`, then Effect's `decode` |
| 1112 | cli/Param | `mapEffect` | `await use(op)` at the top of the handler op | keep | no `Effect` type to map over: plain `await use(...)` in the body … |
| 1113 | cli/Param | `mapTryCatch` | native `try`/`catch` + `fail(new X(…))` | keep | platform `try`/`catch` |
| 1114 | cli/Param | `withFallbackConfig` | `args.x ?? (await use(loadConfig)).x` with `config(schema, source)` | keep | fallback is the platform `??` operator over a config op |
| 1115 | cli/Param | `VariadicParamOptions` | no type; bounds in the schema | keep | variadic bounds are array-length schema rules |
| 1116 | cli/Param | `between` | `z.array(…).check(z.minLength(a), z.maxLength(b))` | keep | repeat bounds become a schema rule |
| 1117 | cli/Param | `atMost` | `z.array(…).check(z.maxLength(n))` in the schema | keep | repeat bounds become a schema rule |
| 1118 | cli/Param | `atLeast` | `z.array(…).check(z.minLength(n))` in the schema | keep | repeat bounds become a schema rule |
| 1119 | cli/Param | `filterMap` | function returning `undefined` + `if` + `fail` | keep | plain `if` on `undefined` |
| 1120 | cli/Param | `filter` | `if (…) return fail(new X(…))` or `z.refine()` | keep | a plain `if` in the handler |
| 1121 | cli/Param | `withSchema` | `decode(schema)(input)` (`@better-effect/schema`) | keep | parameter-level schema becomes a `decode` call in the handler |
| 1122 | cli/Primitive | `Redacted` | `redacted(value)` (`@better-effect/config`) | keep | Effect's `Redacted` name kept as a bare-noun factory (C1) |
| 1123 | cli/Primitive | `FileSchema` | `readFile` + `JSON.parse` + `decode(schema)(…)` | keep | platform file read and `JSON.parse`, then Effect's `decode` |
| 1124 | cli/Prompt | `run` | `airlock({ classify })((signal) => text({ … }))` over clack | keep | prompt library used directly |
| 1125 | Config | `ConfigError` | = | keep | same name and meaning (discriminated by `name`) |
| 1126 | Config | `Config` | `config(schema, source)` → `Op<T, ConfigError>` | keep | the op is the config |
| 1127 | Config | `mapEffect` | `use` the config op in a body, then plain code | keep | FP combinator with the Effect type in its name |
| 1128 | Config | `schema` | `config(schema, source)` | keep | the only constructor |
| 1129 | Config | `fail` | `fail(new ConfigError(…))` in an op body | keep | the body verb keeps Effect's `fail` |
| 1130 | ConfigProvider | `SourceError` | `ConfigError` with `cause` | keep | one error for read and parse failures |
| 1131 | ConfigProvider | `ConfigProvider` | `ConfigSource` type: a record or a `SourceFunction` | keep | a provider service with lookups became plain data or one function (shape … |
| 1132 | ConfigProvider | `make` | a `SourceFunction` `(signal) => record` | keep | a constructor became a plain function the user writes |
| 1133 | ConfigProvider | `constantCase` | `envSource(env, { constantCase: true })` | keep | combinator became an option keeping Effect's name |
| 1134 | ConfigProvider | `nested` | `prefix` option of `envSource` | keep | combinator became an option |
| 1135 | ConfigProvider | `fromEnvRecord` | `envSource(record)` | keep | bare-noun source factories (C1), `from` prefix dropped |
| 1136 | ConfigProvider | `fromEnv` | `envSource()` (default `process.env`) | keep | bare-noun source factories (C1), `from` prefix dropped |
| 1137 | ConfigProvider | `fromDir` | `dirSource(path)` | keep | bare-noun source factory (C1), `from` prefix dropped |
| 1138 | Context | `Context` | plain deps object `R` of `Op<A, E, R>`; `Deps<O>` type | keep | no service container (Context and Tag are FP machinery) |
| 1139 | Layer | `Layer` | `wire` factory entry `(deps, ctx) => service` | keep | `Layer` is banned |
| 1140 | Layer | `Services` | `Parameters<F>[0]` (or `InputOf<F>` in wire) | keep | TypeScript utility type |
| 1141 | Layer | `Success` | `Awaited<ReturnType<F>>` (or `Wired<F>` in wire) | keep | TypeScript utility type |
| 1142 | Layer | `build` | `wire({…})` wiring: an op plus `AsyncDisposable` | keep | building is running the wiring |
| 1143 | Layer | `buildWithScope` | `await using app = wire({…})` in a block or scope | keep | platform `using` ties disposal to the block (LIFO) |
| 1144 | Layer | `succeed` | `wire({ name: () => value })` | keep | `succeed` is FP vocabulary |
| 1145 | Layer | `succeedContext` | `wire({ a: () => a, b: () => b })` | keep | no context bundle |
| 1146 | Layer | `sync` | `wire({ name: () => make() })` | keep | no sync/async twins |
| 1147 | Layer | `syncContext` | `wire({ ...infra(), ...repos() })` | keep | no sync/async twins |
| 1148 | Layer | `effect` | async factory in `wire`; `fail(e)` from the factory context | keep | the Effect type word means nothing here |
| 1149 | Layer | `effectContext` | `wire({ ...factories, users: ({ db }) => … })` | keep | no context bundle |
| 1150 | Layer | `effectDiscard` | named `wire` entry whose factory returns nothing | keep | nothing is anonymous in the map |

## Batch 24 (rows 1151–1200)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 1151 | Layer | `unwrap` | plain code inside a factory | keep | no nested layer to flatten |
| 1152 | Layer | `flatMap` | plain code inside a factory | keep | `flatMap` is banned (CC-08) |
| 1153 | Layer | `updateService` | override the key with a later spread | keep | the factory map is a plain object |
| 1154 | Layer | `launch` | run the wiring, then wait on the process signal (or `runMain`) | keep | keep-alive is waiting on a signal |
| 1155 | Layer | `PartialEffectful` | `Partial<Port>` input of `fakeDeps` | keep | TypeScript `Partial` |
| 1156 | Layer | `mock` | `fakeDeps(…)` (`@better-effect/test`) | keep | 'mock' reads as call-recording to JS testers (vi.fn) |
| 1157 | LayerMap | `LayerMap` | `LeaseMap<K, V, E>` from `leaseMap(…)` | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 1158 | LayerMap | `make` | `leaseMap((key) => wire({…}), { idleTtl, capacity })` | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 1159 | LayerMap | `fromRecord` | `leaseMap((key) => table[key]())` | leaseMap / lease(key) (decided Q68) | owner Q68: one resource per key, opened once, shared through leases |
| 1160 | LayerRef | `LayerRef` | `Lazy<T, E>` handle from `lazy(…)` | keep | `Layer` is banned and `Ref` is FP vocabulary |
| 1161 | LayerRef | `make` | `lazy(…)` with `refresh` / `invalidate` / `lease` on the handle | keep | bare factory (C1) instead of `make` |
| 1162 | Schema | `SchemaError` | `ParseError` (`NamedError` with `{ issues, message }`) | keep | Effect 3's own name for this failure |
| 1163 | Schema | `isSchemaError` | `error.name === "ParseError"` | keep | guards become a `name` check like every error |
| 1164 | Schema | `decodeUnknownEffect` | `decode(schema)(input)` → `Op<A, ParseError>` | keep | all decode variants collapse into one curried `decode` |
| 1165 | Schema | `decodeEffect` | `decode(schema)(input)` → `Op<A, ParseError>` | keep | all decode variants collapse into one curried `decode` |
| 1166 | Schema | `decodeUnknownExit` | `run(decode(schema)(input), {})` → `Result` | keep | `Exit` is banned FP vocabulary |
| 1167 | Schema | `decodeExit` | `run(decode(schema)(input), {})` → `Result` | keep | `Exit` is banned FP vocabulary |
| 1168 | Schema | `decodeUnknownOption` | `run(decode(…))` then `r.kind === "ok" ? r.value : undefined` | keep | `Option` is banned |
| 1169 | Schema | `decodeOption` | `run(decode(…))` then `r.kind === "ok" ? r.value : undefined` | keep | `Option` is banned |
| 1170 | Schema | `decodeUnknownPromise` | `unwrap(await run(decode(schema)(input), {}))` | keep | no Promise twin (one way per task) |
| 1171 | Schema | `decodePromise` | `unwrap(await run(decode(schema)(input), {}))` | keep | no Promise twin (one way per task) |
| 1172 | Schema | `middlewareDecoding` | core combinators on the decode op (`recover`, `mapError`, …) | keep | no decode middleware: the decode op is wrapped like any other op |
| 1173 | Schema | `ErrorOptions` | `ParseError` fields `{ issues, message }` + `formatIssues(issues, options)` | keep | options object becomes the error's fields |
| 1174 | Schema | `Redacted` | `redacted(s)` from `@better-effect/config` inside a validator transform | keep | no schema of its own: the config factory keeps Effect's word `Redacted` … |
| 1175 | Schema | `RedactedFromValue` | `redacted(s)` from `@better-effect/config` inside a validator transform | keep | no schema of its own: the config factory keeps Effect's word `Redacted` … |
| 1176 | SchemaAST | `middlewareDecoding` | core combinators on the decode op (`recover`, `mapError`, …) | keep | no decode middleware: the decode op is wrapped like any other op |
| 1177 | SchemaParser | `makeEffect` | `decode(schema)(input)` | keep | constructing a value through its schema is decoding it |
| 1178 | SchemaParser | `makeOption` | `run(decode(…))` then `r.kind === "ok" ? r.value : undefined` | keep | `Option` is banned |
| 1179 | SchemaParser | `decodeUnknownEffect` | `decode(schema)(input)` → `Op<A, ParseError>` | keep | all decode variants collapse into one curried `decode` |
| 1180 | SchemaParser | `decodeEffect` | `decode(schema)(input)` → `Op<A, ParseError>` | keep | all decode variants collapse into one curried `decode` |
| 1181 | SchemaParser | `decodeUnknownPromise` | `unwrap(await run(decode(schema)(input), {}))` | keep | no Promise twin (one way per task) |
| 1182 | SchemaParser | `decodePromise` | `unwrap(await run(decode(schema)(input), {}))` | keep | no Promise twin (one way per task) |
| 1183 | SchemaParser | `decodeUnknownExit` | `run(decode(schema)(input), {})` → `Result` | keep | `Exit` is banned FP vocabulary |
| 1184 | SchemaParser | `decodeExit` | `run(decode(schema)(input), {})` → `Result` | keep | `Exit` is banned FP vocabulary |
| 1185 | SchemaParser | `decodeUnknownOption` | `run(decode(…))` then `r.kind === "ok" ? r.value : undefined` | keep | `Option` is banned |
| 1186 | SchemaParser | `decodeOption` | `run(decode(…))` then `r.kind === "ok" ? r.value : undefined` | keep | `Option` is banned |
| 1187 | SchemaParser | `Parser` | `Decoder<Out>` type: `(input: unknown) => Op<Out, ParseError>` | keep | named after Effect's verb `decode` that returns it, pairs with `encode` |
| 1188 | SchemaRepresentation | `RedactedReviver` | `redacted(s)` from `@better-effect/config` inside a validator transform | keep | no schema of its own: the config factory keeps Effect's word `Redacted` … |
| 1189 | SchemaTransformation | `Middleware` | core combinators on the decode op (`recover`, `mapError`, …) | keep | no decode middleware: the decode op is wrapped like any other op |
| 1190 | SchemaTransformation | `Middleware` | core combinators on the decode op (`recover`, `mapError`, …) | keep | no decode middleware: the decode op is wrapped like any other op |
| 1191 | encoding/SchemaBinary | `encode` | `map(values, pack)` from `@better-effect/stream` | keep | binary encoding is a stream `map` with a codec library |
| 1192 | encoding/SchemaBinary | `decode` | `mapOp(stream, decode(Msg))` | keep | frames decoded by `mapOp` (Effect→Op type name |
| 1193 | schema/Model | `DateWithNow` | one line in the op with `now()` from the op context | keep | an effectful default is plain code |
| 1194 | schema/Model | `DateTimeWithNow` | one line in the op with `now()` from the op context | keep | an effectful default is plain code |
| 1195 | schema/Model | `DateTimeFromDateWithNow` | one line in the op with `now()` from the op context | keep | an effectful default is plain code |
| 1196 | schema/Model | `DateTimeFromNumberWithNow` | one line in the op with `now()` from the op context | keep | an effectful default is plain code |
| 1197 | schema/SchemaCompiler | `DecodeEffect` | `decode(User)` → `Decoder<User>` | keep | Effect's type name embeds `Effect` |
| 1198 | schema/SchemaCompiler | `MakeEffect` | `decode(User)(fields)` | keep | construction with full issue reporting is a decode |
| 1199 | schema/VariantSchema | `Overrideable` | one line in the op with `now()` from the op context | keep | an effectful default is plain code |
| 1200 | sql/SqlModel | `makeResolvers` | `batch` over the same queries (`@better-effect/cache`) | keep | resolver factory becomes `batch` loaders written by hand |

## Batch 25 (rows 1201–1205)

| # | Module | Effect name | Our name | Verdict | Note |
| --- | --- | --- | --- | --- | --- |
| 1201 | sql/SqlSchema | `findAll` | `query(...)` then `decode(z.array(User))(rows)` | keep | no SQL schema helper: query plus decode, two lines |
| 1202 | sql/SqlSchema | `findNonEmpty` | `decode` + length check returning `fail(new NotFound(...))` | keep | helper becomes plain code |
| 1203 | sql/SqlSchema | `void` | `query(...)` returning `void` | keep | nothing to decode |
| 1204 | sql/SqlSchema | `findOne` | `query(...)` + `undefined` check + `decode(User)(row)` | keep | helper becomes plain code with a typed `NotFound` |
| 1205 | sql/SqlSchema | `findOneOption` | `query(...)` → `User \| undefined` | keep | `Option` is banned |
