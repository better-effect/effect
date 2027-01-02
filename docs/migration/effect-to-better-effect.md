# Migrating from Effect to better-effect

This guide is for an agent or a person who has run the codemod and now has to finish and check the result. It describes the workflow, what the tool keeps the same on purpose, what it changes on purpose, the fallbacks, how to install without network access, and the practices to follow after the run. It is written in our own words. The tables between the generated markers are produced by `node tools/scripts/render-migration-guide.ts --write` from the mapping table, the rule catalogue and the deviation list; do not edit them by hand. A drift check (`--check`) fails when they are stale.

## workflow

1. Start from a clean git tree with a lockfile and a Node that satisfies the project's engines; otherwise the run stops with exit code 6.
2. Run `better-effect upgrade`. It rewrites imports and call sites, repairs types from the compiler's own diagnostics, runs the project's tests before and after, and writes a report. It also writes `src/deps.ts`, `src/config.ts` and `src/ops/` for each app and keeps files that exist. It never asks a question.
3. Run `better-effect check`. It reports every place where Effect is still present or where migrated code breaks a rule (the rules of the presets migrate-from-effect and strict run while a file still imports Effect; only the rules of strict run on code without Effect; the migrate-from-effect rules are listed below). Each finding links to a section of this guide and ends with a line that starts with "Fix:".
4. Fix the findings, then repeat step 3 until it is clean. Run the tests again.

Exit code of the commands:

| code | meaning |
|---|---|
| 0 | success: migrated, check clean, tests equal |
| 1 | check findings: Effect is still present |
| 2 | usage or configuration error |
| 3 | type errors remain after the repair loop |
| 4 | tests differ before and after, or an assertion changed |
| 6 | not reproducible: dirty tree, no lockfile, or Node does not satisfy engines |
| 7 | internal error of the tool |

## what-is-preserved

The migration keeps old behaviour by writing options out, so a diff of behaviour is empty even where our defaults differ. The preserved behaviours are numbered.

| id | old behaviour | what the migration writes |
|---|---|---|
| SP-01 | a collection of programs runs one after another | `all(..., { concurrency: 1 })`, or a loop with `await c.use(...)` |
| SP-02 | a race returns the first success | `any([...])` |
| SP-03 | children end with their parent | `scope(fn, { onExit: 'abort' })` |
| SP-04 | a timeout waits for the cleanup of the work | a small generated helper in `src/migrated/` |
| SP-05 | retry counts extra tries and waits only if told | `retry` with `times`; no delay is invented |
| SP-06 | durations carry units | numbers in milliseconds |
| SP-07 | an optional value may hold undefined | a union read by `kind` when the checker cannot prove otherwise |
| SP-08 | a thrown value is a defect | it stays a defect; `run` reports it by kind |
| SP-09 | a database library never retries a statement | the airlock is written with `retryOnError: false` |
| SP-10 | uninterruptible regions delay interruption | `shield(op)` |
| SP-11 | several runners, one rejects | `run`, which never rejects; unwrap at the edge |
| SP-12 | promise helper with a mapper per call, never retries | an inline airlock |
| SP-13 | a settle-once holder | `Promise.withResolvers` |
| SP-14 | layers are built once, lazily, closed in reverse | `wire`, which does the same |
| SP-15 | an effect has no name | every op is named where it is defined |
| SP-16 | tagged errors carry `_tag` | the `name` field; wire bytes keep `_tag` |
| SP-17 | retry does not know if repeating is safe | the `idempotent` mark where the old code already retried a timeout |

## naming

How each Effect name is rewritten, with the outcome and the confidence of the rewrite.

<!-- generated:naming -->
| Effect | better-effect | Outcome | Confidence | Group | Deviations |
|---|---|---|---|---|---|
| `Cache.get` | @better-effect/cache | inferred | medium | MG-11 | DV-29 |
| `Cache.invalidate` | @better-effect/cache | inferred | medium | MG-11 | DV-29 |
| `Cache.invalidateAll` | @better-effect/cache | inferred | medium | MG-11 | DV-29 |
| `Cache.make` | @better-effect/cache | inferred | medium | MG-11 | DV-29 |
| `Cache.makeWith` | @better-effect/cache | inferred | medium | MG-11 | DV-29 |
| `Cause.hasInterruptsOnly` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Cause.pretty` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Cause.squash` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Checks.canThrow` | @better-effect/schema | inferred | medium | MG-09 | DV-47 |
| `Clock.Clock` | @better-effect/core | exact | high | MG-01 | DV-20 |
| `Clock.currentTimeMillis` | @better-effect/core | exact | high | MG-01 | DV-20 |
| `Context.GenericTag` | @better-effect/core | inferred | medium | MG-07 | DV-18, DV-19 |
| `Context.Reference` | @better-effect/core | inferred | medium | MG-07 | DV-18, DV-19 |
| `Context.Service` | @better-effect/core | inferred | medium | MG-07 | DV-18, DV-19 |
| `Context.Tag` | @better-effect/core | inferred | medium | MG-07 | DV-18, DV-19 |
| `Data.Class` | platform | defaulted | medium | MG-01 | DV-19 |
| `Data.Error` | @better-effect/core | exact | high | MG-01 | DV-19 |
| `Data.TaggedClass` | platform | defaulted | medium | MG-01 | DV-19 |
| `Data.TaggedError` | @better-effect/core | exact | high | MG-01 | DV-19, DV-35 |
| `Duration.millis` | platform | exact | high | MG-01 | DV-20 |
| `Duration.minutes` | platform | exact | high | MG-01 | DV-20 |
| `Duration.seconds` | platform | exact | high | MG-01 | DV-20 |
| `Duration.toMillis` | platform | exact | high | MG-01 | DV-20 |
| `Duration.zero` | platform | exact | high | MG-01 | DV-20 |
| `Effect.All` | platform | fallback | low | IL |  |
| `Effect.Do` | platform | fallback | low | IL |  |
| `Effect.Effect` | @better-effect/core | inferred | high | MG-01 | DV-12, DV-13 |
| `Effect.EffectIterator` | platform | fallback | low | IL |  |
| `Effect.EffectTypeLambda` | platform | fallback | low | IL |  |
| `Effect.EffectUnify` | platform | fallback | low | IL |  |
| `Effect.Effectify` | platform | fallback | low | IL |  |
| `Effect.Error` | @better-effect/core | inferred | high | MG-01 | DV-12, DV-13 |
| `Effect.Repeat` | platform | fallback | low | IL |  |
| `Effect.Retry` | platform | fallback | low | IL |  |
| `Effect.RunOptions` | @better-effect/core | fallback | low | IL |  |
| `Effect.Services` | @better-effect/core | inferred | high | MG-01 | DV-12, DV-13 |
| `Effect.Success` | @better-effect/core | inferred | high | MG-01 | DV-12, DV-13 |
| `Effect.TagsWithReason` | platform | fallback | low | IL |  |
| `Effect.Transaction` | platform | fallback | low | IL |  |
| `Effect.TransactionMeta` | platform | fallback | low | IL |  |
| `Effect.TransactionMetaInner` | platform | fallback | low | IL |  |
| `Effect.TransactionRetryReason` | platform | fallback | low | IL |  |
| `Effect.TypeId` | platform | fallback | low | IL |  |
| `Effect.Variance` | platform | fallback | low | IL |  |
| `Effect.abortSignal` | @better-effect/core | fallback | low | IL |  |
| `Effect.acquireDisposable` | platform | fallback | low | IL |  |
| `Effect.acquireRelease` | @better-effect/core | inferred | high | MG-01 | DV-21 |
| `Effect.acquireUseRelease` | @better-effect/core | inferred | high | MG-01 | DV-21 |
| `Effect.addFinalizer` | @better-effect/core | inferred | high | MG-01 | DV-21 |
| `Effect.all` | @better-effect/core | defaulted | medium | MG-01 | DV-10 |
| `Effect.andThen` | @better-effect/core | inferred | high | MG-01 |  |
| `Effect.annotateCurrentSpan` | platform | fallback | low | IL |  |
| `Effect.annotateLogs` | platform | fallback | low | IL |  |
| `Effect.annotateLogsScoped` | platform | fallback | low | IL |  |
| `Effect.annotateSpans` | platform | fallback | low | IL |  |
| `Effect.as` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.asSome` | platform | fallback | low | IL |  |
| `Effect.asVoid` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.awaitAllChildren` | platform | fallback | low | IL |  |
| `Effect.bind` | platform | fallback | low | IL |  |
| `Effect.bindTo` | platform | fallback | low | IL |  |
| `Effect.cached` | platform | fallback | low | IL |  |
| `Effect.cachedInvalidateWithTTL` | platform | fallback | low | IL |  |
| `Effect.cachedWithTTL` | platform | fallback | low | IL |  |
| `Effect.callback` | @better-effect/core | inferred | medium | MG-01 | DV-14 |
| `Effect.catch` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.catchAll` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.catchCause` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.catchCauseFilter` | @better-effect/core | fallback | low | IL |  |
| `Effect.catchCauseIf` | @better-effect/core | fallback | low | IL |  |
| `Effect.catchDefect` | platform | fallback | low | IL |  |
| `Effect.catchEager` | platform | fallback | low | IL |  |
| `Effect.catchFilter` | @better-effect/core | fallback | low | IL |  |
| `Effect.catchIf` | @better-effect/core | fallback | low | IL |  |
| `Effect.catchNoSuchElement` | platform | fallback | low | IL |  |
| `Effect.catchReason` | platform | fallback | low | IL |  |
| `Effect.catchReasons` | platform | fallback | low | IL |  |
| `Effect.catchTag` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.catchTags` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.clockWith` | @better-effect/core | fallback | low | IL |  |
| `Effect.context` | @better-effect/core | fallback | low | IL |  |
| `Effect.contextWith` | @better-effect/core | fallback | low | IL |  |
| `Effect.currentParentSpan` | platform | fallback | low | IL |  |
| `Effect.currentSpan` | platform | fallback | low | IL |  |
| `Effect.delay` | @better-effect/core | fallback | low | IL |  |
| `Effect.die` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.effectify` | platform | fallback | low | IL |  |
| `Effect.either` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.ensuring` | @better-effect/core | inferred | high | MG-01 | DV-21 |
| `Effect.eventually` | platform | fallback | low | IL |  |
| `Effect.exit` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.fail` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.failCause` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.failCauseSync` | platform | fallback | low | IL |  |
| `Effect.failSync` | @better-effect/core | fallback | low | IL |  |
| `Effect.fiber` | platform | fallback | low | IL |  |
| `Effect.fiberId` | platform | fallback | low | IL |  |
| `Effect.filter` | @better-effect/core | fallback | low | IL |  |
| `Effect.filterMap` | @better-effect/core | fallback | low | IL |  |
| `Effect.filterMapEffect` | @better-effect/core | fallback | low | IL |  |
| `Effect.filterMapOrElse` | platform | fallback | low | IL |  |
| `Effect.filterMapOrFail` | platform | fallback | low | IL |  |
| `Effect.filterOrElse` | platform | fallback | low | IL |  |
| `Effect.filterOrFail` | @better-effect/core | inferred | high | MG-01 |  |
| `Effect.findFirst` | platform | fallback | low | IL |  |
| `Effect.findFirstFilter` | platform | fallback | low | IL |  |
| `Effect.firstSuccessOf` | @better-effect/core | fallback | low | IL |  |
| `Effect.flatMap` | @better-effect/core | inferred | high | MG-01 |  |
| `Effect.flatMapEager` | platform | fallback | low | IL |  |
| `Effect.flatten` | @better-effect/core | fallback | low | IL |  |
| `Effect.flip` | @better-effect/core | inferred | high | MG-01 |  |
| `Effect.fn` | @better-effect/core | inferred | high | MG-01 | DV-12, DV-13, DV-37 |
| `Effect.fnUntraced` | @better-effect/core | inferred | high | MG-01 | DV-12, DV-13 |
| `Effect.fnUntracedEager` | platform | fallback | low | IL |  |
| `Effect.forEach` | @better-effect/core | defaulted | medium | MG-01 | DV-10 |
| `Effect.forever` | platform | fallback | low | IL |  |
| `Effect.fork` | @better-effect/core | defaulted | medium | MG-01 | DV-05, DV-06 |
| `Effect.forkChild` | @better-effect/core | defaulted | medium | MG-01 | DV-05, DV-06 |
| `Effect.forkDetach` | @better-effect/core | fallback | low | IL |  |
| `Effect.forkIn` | @better-effect/core | fallback | low | IL |  |
| `Effect.forkScoped` | @better-effect/core | fallback | low | IL |  |
| `Effect.fromNullishOr` | platform | fallback | low | IL |  |
| `Effect.fromOption` | platform | fallback | low | IL |  |
| `Effect.fromResult` | @better-effect/core | fallback | low | IL |  |
| `Effect.gen` | @better-effect/core | inferred | high | MG-01 | DV-12, DV-13 |
| `Effect.head` | platform | fallback | low | IL |  |
| `Effect.ignore` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.ignoreCause` | @better-effect/core | fallback | low | IL |  |
| `Effect.interrupt` | platform | fallback | low | IL |  |
| `Effect.interruptible` | platform | fallback | low | IL |  |
| `Effect.interruptibleMask` | platform | fallback | low | IL |  |
| `Effect.isEffect` | platform | fallback | low | IL |  |
| `Effect.isFailure` | @better-effect/core | fallback | low | IL |  |
| `Effect.isSuccess` | @better-effect/core | fallback | low | IL |  |
| `Effect.let` | platform | fallback | low | IL |  |
| `Effect.linkSpans` | platform | fallback | low | IL |  |
| `Effect.log` | @better-effect/core | defaulted | medium | MG-16 | DV-24 |
| `Effect.logDebug` | @better-effect/core | defaulted | medium | MG-16 | DV-24 |
| `Effect.logError` | @better-effect/core | defaulted | medium | MG-16 | DV-24 |
| `Effect.logFatal` | platform | fallback | low | IL |  |
| `Effect.logInfo` | @better-effect/core | defaulted | medium | MG-16 | DV-24 |
| `Effect.logTrace` | platform | fallback | low | IL |  |
| `Effect.logWarning` | @better-effect/core | defaulted | medium | MG-16 | DV-24 |
| `Effect.logWithLevel` | platform | fallback | low | IL |  |
| `Effect.makeLatch` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Effect.makeSpan` | platform | fallback | low | IL |  |
| `Effect.makeSpanScoped` | platform | fallback | low | IL |  |
| `Effect.map` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.mapBoth` | @better-effect/core | fallback | low | IL |  |
| `Effect.mapBothEager` | platform | fallback | low | IL |  |
| `Effect.mapEager` | platform | fallback | low | IL |  |
| `Effect.mapError` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.mapErrorEager` | platform | fallback | low | IL |  |
| `Effect.match` | @better-effect/core | fallback | low | IL |  |
| `Effect.matchCause` | @better-effect/core | fallback | low | IL |  |
| `Effect.matchCauseEager` | platform | fallback | low | IL |  |
| `Effect.matchCauseEffect` | @better-effect/core | fallback | low | IL |  |
| `Effect.matchCauseEffectEager` | platform | fallback | low | IL |  |
| `Effect.matchEager` | platform | fallback | low | IL |  |
| `Effect.matchEffect` | @better-effect/core | fallback | low | IL |  |
| `Effect.never` | platform | fallback | low | IL |  |
| `Effect.onError` | @better-effect/core | fallback | low | IL |  |
| `Effect.onErrorFilter` | @better-effect/core | fallback | low | IL |  |
| `Effect.onErrorIf` | @better-effect/core | fallback | low | IL |  |
| `Effect.onExit` | @better-effect/core | fallback | low | IL |  |
| `Effect.onExitFilter` | @better-effect/core | fallback | low | IL |  |
| `Effect.onExitIf` | @better-effect/core | fallback | low | IL |  |
| `Effect.onExitPrimitive` | @better-effect/core | fallback | low | IL |  |
| `Effect.onInterrupt` | platform | fallback | low | IL |  |
| `Effect.option` | @better-effect/core | fallback | low | IL |  |
| `Effect.orDie` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.orElseSucceed` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.partition` | @better-effect/core | fallback | low | IL |  |
| `Effect.promise` | @better-effect/core | inferred | medium | MG-01 | DV-14 |
| `Effect.provide` | @better-effect/core | fallback | low | IL |  |
| `Effect.provideContext` | @better-effect/core | fallback | low | IL |  |
| `Effect.provideService` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.provideServiceEffect` | @better-effect/core | fallback | low | IL |  |
| `Effect.race` | @better-effect/core | defaulted | medium | MG-01 | DV-11 |
| `Effect.raceAll` | @better-effect/core | defaulted | medium | MG-01 | DV-11 |
| `Effect.raceAllFirst` | @better-effect/core | fallback | low | IL |  |
| `Effect.raceFirst` | @better-effect/core | fallback | low | IL |  |
| `Effect.reduce` | platform | fallback | low | IL |  |
| `Effect.repeat` | @better-effect/schedule | inferred | medium | MG-13 | DV-15, DV-17 |
| `Effect.repeatOrElse` | platform | fallback | low | IL |  |
| `Effect.replicate` | platform | fallback | low | IL |  |
| `Effect.replicateEffect` | @better-effect/core | fallback | low | IL |  |
| `Effect.request` | @better-effect/cache | inferred | medium | MG-11 | DV-29 |
| `Effect.requestUnsafe` | platform | fallback | low | IL |  |
| `Effect.result` | @better-effect/core | inferred | high | MG-01 | DV-02 |
| `Effect.retry` | @better-effect/schedule | defaulted | high | MG-13 | DV-15, DV-17, DV-38 |
| `Effect.retryOrElse` | platform | fallback | low | IL |  |
| `Effect.runCallback` | @better-effect/core | fallback | low | IL |  |
| `Effect.runCallbackWith` | @better-effect/core | fallback | low | IL |  |
| `Effect.runFork` | @better-effect/core | exact | high | MG-01 | DV-01 |
| `Effect.runForkWith` | @better-effect/core | fallback | low | IL |  |
| `Effect.runPromise` | @better-effect/core | exact | high | MG-01 | DV-01, DV-03, DV-36 |
| `Effect.runPromiseExit` | @better-effect/core | exact | high | MG-01 | DV-01, DV-02, DV-03 |
| `Effect.runPromiseExitWith` | @better-effect/core | fallback | low | IL |  |
| `Effect.runPromiseWith` | @better-effect/core | fallback | low | IL |  |
| `Effect.runSync` | @better-effect/core | exact | high | MG-01 | DV-01 |
| `Effect.runSyncExit` | @better-effect/core | exact | high | MG-01 | DV-01 |
| `Effect.runSyncExitWith` | platform | fallback | low | IL |  |
| `Effect.runSyncWith` | platform | fallback | low | IL |  |
| `Effect.sandbox` | @better-effect/core | fallback | low | IL |  |
| `Effect.satisfiesErrorType` | platform | fallback | low | IL |  |
| `Effect.satisfiesServicesType` | platform | fallback | low | IL |  |
| `Effect.satisfiesSuccessType` | platform | fallback | low | IL |  |
| `Effect.schedule` | platform | fallback | low | IL |  |
| `Effect.scheduleFrom` | platform | fallback | low | IL |  |
| `Effect.scope` | @better-effect/core | fallback | low | IL |  |
| `Effect.scoped` | @better-effect/core | inferred | high | MG-01 | DV-21 |
| `Effect.scopedWith` | @better-effect/core | fallback | low | IL |  |
| `Effect.service` | @better-effect/core | fallback | low | IL |  |
| `Effect.serviceOption` | @better-effect/core | fallback | low | IL |  |
| `Effect.setContext` | @better-effect/core | fallback | low | IL |  |
| `Effect.sleep` | @better-effect/core | exact | high | MG-01 | DV-20 |
| `Effect.spanAnnotations` | platform | fallback | low | IL |  |
| `Effect.spanLinks` | platform | fallback | low | IL |  |
| `Effect.succeed` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.succeedNone` | platform | fallback | low | IL |  |
| `Effect.succeedSome` | platform | fallback | low | IL |  |
| `Effect.suspend` | platform | fallback | low | IL |  |
| `Effect.sync` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.tap` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.tapCause` | @better-effect/core | fallback | low | IL |  |
| `Effect.tapCauseFilter` | @better-effect/core | fallback | low | IL |  |
| `Effect.tapCauseIf` | @better-effect/core | fallback | low | IL |  |
| `Effect.tapDefect` | @better-effect/core | fallback | low | IL |  |
| `Effect.tapError` | @better-effect/core | fallback | low | IL |  |
| `Effect.tapErrorTag` | @better-effect/core | fallback | low | IL |  |
| `Effect.timed` | @better-effect/core | fallback | low | IL |  |
| `Effect.timeout` | @better-effect/core | defaulted | medium | MG-01 |  |
| `Effect.timeoutOption` | @better-effect/core | fallback | low | IL |  |
| `Effect.timeoutOrElse` | @better-effect/core | defaulted | medium | MG-01 |  |
| `Effect.tracer` | platform | fallback | low | IL |  |
| `Effect.track` | platform | fallback | low | IL |  |
| `Effect.trackDefects` | platform | fallback | low | IL |  |
| `Effect.trackDuration` | platform | fallback | low | IL |  |
| `Effect.trackErrors` | platform | fallback | low | IL |  |
| `Effect.trackSuccesses` | platform | fallback | low | IL |  |
| `Effect.transposeOption` | platform | fallback | low | IL |  |
| `Effect.try` | @better-effect/core | inferred | medium | MG-01 | DV-14 |
| `Effect.tryPromise` | @better-effect/core | inferred | medium | MG-01 | DV-14 |
| `Effect.tx` | platform | fallback | low | IL |  |
| `Effect.txRetry` | platform | fallback | low | IL |  |
| `Effect.undefined` | platform | fallback | low | IL |  |
| `Effect.uninterruptible` | @better-effect/core | exact | high | MG-01 |  |
| `Effect.uninterruptibleMask` | platform | fallback | low | IL |  |
| `Effect.unsafeMakeLatch` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Effect.unwrapReason` | platform | fallback | low | IL |  |
| `Effect.updateContext` | @better-effect/core | fallback | low | IL |  |
| `Effect.updateService` | @better-effect/core | fallback | low | IL |  |
| `Effect.updateServiceScoped` | @better-effect/core | fallback | low | IL |  |
| `Effect.useSpan` | platform | fallback | low | IL |  |
| `Effect.validate` | @better-effect/core | fallback | low | IL |  |
| `Effect.void` | platform | fallback | low | IL |  |
| `Effect.when` | platform | fallback | low | IL |  |
| `Effect.whileLoop` | platform | fallback | low | IL |  |
| `Effect.withErrorReporting` | platform | fallback | low | IL |  |
| `Effect.withExecutionPlan` | platform | fallback | low | IL |  |
| `Effect.withFiber` | platform | fallback | low | IL |  |
| `Effect.withFiberSucceed` | platform | fallback | low | IL |  |
| `Effect.withLogSpan` | platform | fallback | low | IL |  |
| `Effect.withLogger` | @better-effect/core | fallback | low | IL |  |
| `Effect.withParentSpan` | platform | fallback | low | IL |  |
| `Effect.withSpan` | platform | fallback | low | IL |  |
| `Effect.withSpanScoped` | platform | fallback | low | IL |  |
| `Effect.withSupervisor` | platform | fallback | low | IL |  |
| `Effect.withTracer` | platform | fallback | low | IL |  |
| `Effect.withTracerEnabled` | platform | fallback | low | IL |  |
| `Effect.withTracerTiming` | platform | fallback | low | IL |  |
| `Effect.yieldNow` | platform | fallback | low | IL |  |
| `Effect.yieldNowWith` | platform | fallback | low | IL |  |
| `Effect.zip` | @better-effect/core | fallback | low | IL |  |
| `Effect.zipWith` | @better-effect/core | fallback | low | IL |  |
| `Exit.isFailure` | @better-effect/core | exact | high | MG-01 | DV-02 |
| `Exit.isSuccess` | @better-effect/core | exact | high | MG-01 | DV-02 |
| `Fiber` | @better-effect/core | defaulted | medium | MG-01 | DV-05, DV-06 |
| `Function.pipe` | platform | exact | high | MG-01 | DV-13 |
| `Imports.add` | @better-effect/core | exact | high | IL |  |
| `Imports.remove` | platform | exact | high | IL |  |
| `Latch.await` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Latch.close` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Latch.closeUnsafe` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Latch.isOpen` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Latch.make` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Latch.makeUnsafe` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Latch.open` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Latch.openUnsafe` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Latch.release` | @better-effect/sync | inferred | medium | MG-04 |  |
| `Layer.effect` | @better-effect/wire | inferred | medium | MG-07 | DV-18, DV-19 |
| `Layer.merge` | @better-effect/wire | inferred | medium | MG-07 | DV-18, DV-19 |
| `Layer.mergeAll` | @better-effect/wire | inferred | medium | MG-07 | DV-18, DV-19 |
| `Layer.provide` | @better-effect/wire | inferred | medium | MG-07 | DV-18, DV-19 |
| `Layer.provideMerge` | @better-effect/wire | inferred | medium | MG-07 | DV-18, DV-19 |
| `Layer.succeed` | @better-effect/wire | inferred | medium | MG-07 | DV-18, DV-19 |
| `Layer.sync` | @better-effect/wire | inferred | medium | MG-07 | DV-18, DV-19 |
| `Logger.layer` | @better-effect/core | defaulted | medium | MG-16 | DV-24 |
| `Logger.make` | @better-effect/core | defaulted | medium | MG-16 | DV-24 |
| `ManagedRuntime.make` | @better-effect/wire | inferred | medium | MG-07 | DV-18, DV-19, DV-34 |
| `Metric.counter` | platform | inferred | medium | MG-16 |  |
| `Metric.modify` | platform | inferred | medium | MG-16 |  |
| `Metric.update` | platform | inferred | medium | MG-16 |  |
| `Metric.withAttributes` | platform | inferred | medium | MG-16 |  |
| `Option.Option` | platform | inferred | high | MG-01 |  |
| `Option.fromNullOr` | platform | inferred | high | MG-01 |  |
| `Option.fromNullishOr` | platform | inferred | high | MG-01 |  |
| `Option.fromUndefinedOr` | platform | inferred | high | MG-01 |  |
| `Option.getOrElse` | platform | inferred | high | MG-01 |  |
| `Option.getOrNull` | platform | inferred | high | MG-01 |  |
| `Option.getOrUndefined` | platform | inferred | high | MG-01 |  |
| `Option.isNone` | platform | inferred | high | MG-01 |  |
| `Option.isSome` | platform | inferred | high | MG-01 |  |
| `Option.match` | platform | inferred | high | MG-01 |  |
| `Option.none` | platform | inferred | high | MG-01 |  |
| `Option.some` | platform | inferred | high | MG-01 |  |
| `Random.next` | @better-effect/core | exact | high | MG-01 |  |
| `Random.nextBetween` | @better-effect/core | exact | high | MG-01 |  |
| `Random.nextBoolean` | @better-effect/core | exact | high | MG-01 |  |
| `Random.nextInt` | @better-effect/core | exact | high | MG-01 |  |
| `Random.nextIntBetween` | @better-effect/core | exact | high | MG-01 |  |
| `Request.completeEffect` | @better-effect/cache | inferred | medium | MG-11 | DV-29 |
| `RequestResolver.batchN` | @better-effect/cache | inferred | medium | MG-11 | DV-29 |
| `RequestResolver.makeBatched` | @better-effect/cache | inferred | medium | MG-11 | DV-29 |
| `RequestResolver.setDelay` | @better-effect/cache | inferred | medium | MG-11 | DV-29 |
| `Run.provide` | @better-effect/core | exact | high | MG-01 | DV-01, DV-03 |
| `Schedule.exponential` | @better-effect/schedule | defaulted | high | MG-13 | DV-15, DV-17 |
| `Schedule.fixed` | @better-effect/schedule | inferred | medium | MG-13 | DV-15, DV-17 |
| `Schedule.recurs` | @better-effect/schedule | defaulted | high | MG-13 | DV-15, DV-17 |
| `Schedule.spaced` | @better-effect/schedule | defaulted | high | MG-13 | DV-15, DV-17 |
| `Schema.SchemaError` | @better-effect/schema | inferred | medium | MG-09 |  |
| `Schema.String` | @better-effect/schema | inferred | medium | MG-09 |  |
| `Schema.Struct` | @better-effect/schema | inferred | medium | MG-09 |  |
| `Schema.Type` | @better-effect/schema | inferred | medium | MG-09 |  |
| `Schema.annotate` | @better-effect/schema | inferred | medium | MG-09 |  |
| `Schema.annotateKey` | @better-effect/schema | inferred | medium | MG-09 |  |
| `Schema.decodeUnknownEffect` | @better-effect/schema | inferred | medium | MG-09 |  |
| `Schema.isNonEmpty` | @better-effect/schema | inferred | medium | MG-09 |  |
| `Schema.makeFilter` | @better-effect/schema | inferred | medium | MG-09 |  |
| `Schema.optionalKey` | @better-effect/schema | inferred | medium | MG-09 |  |
| `SchemaIssue.makeFormatterStandardSchemaV1` | @better-effect/schema | inferred | medium | MG-09 |  |
| `TestClock` | @better-effect/test | exact | high | MG-19 | DV-20, DV-32 |
| `pipe` | platform | fallback | low | IL |  |
<!-- /generated:naming -->

## rules

The built rules of the preset migrate-from-effect.

<!-- generated:rules -->
| Rule | What | Fix | Severity | Presets |
|---|---|---|---|---|
| `bound-hard-deadlines` | A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it<br>Bound the wait of this scope | Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does<br>Add `abandonAfter` with the suggested milliseconds to the scope options | error | recommended, strict, migrate-from-effect |
| `check-signal-in-loops` | A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it<br>Check the run signal at the start of each pass | Add `signal.throwIfAborted()` in the loop body<br>Add `<signal>.throwIfAborted();` as the first statement of the loop body | warn | recommended, strict, migrate-from-effect |
| `consistent-type-imports` | A name used only as a type is imported as a value, so the import is not erased | Write a top-level `import type { Name }` statement; with ESLint, register the typescript-eslint plugin for `.ts` files | error | recommended, strict, migrate-from-effect |
| `explicit-scope-exit` | A `scope(...)` call does not state how it ends its children, so that is a silent default<br>This scope aborts the children still running when its body returns, then waits for them<br>This scope waits for the children still running when its body returns | Pass `scope(fn, { onExit: 'abort' })`, which aborts the children still running, then waits for them<br>State `scope(fn, { onExit: 'abort' })`<br>State `scope(fn, { onExit: 'join' })` | error | recommended, strict, migrate-from-effect |
| `fallible-returns-result` | The exported function `{{fn}}` can fail ({{reason}}), but its return type is not a `Result` or an op, so a caller cannot see the failure in the signature<br>The function `{{fn}}` is in an airlock file, but its return type is not a `Result` or an op, so a failure can leave the border as a throw<br>The function `{{fn}}` only passes its parameters on to `{{callee}}`, so it adds a name and no behaviour | declare `Result<T, E>` as the return type of `{{fn}}`, return `ok(...)` for a value and `err(...)` for a failure, and keep `panic` for a defect<br>declare `Result<T, E>` as the return type of `{{fn}}`<br>call `{{callee}}` directly and delete `{{fn}}` | warn | recommended, strict, migrate-from-effect |
| `forward-signal` | This call can be cancelled but the run signal is not passed, so cancelling will not stop it<br>The run signal is not passed<br>`{{controller}}.signal` is not linked to the run signal, so cancelling the op does not stop this work | Add `{ signal }` to the call options (options go last)<br>Pass `signal` in the call options, as in `{ signal }`<br>Replace `{{controller}}.signal` with `AbortSignal.any([{{run}}, {{controller}}.signal])` | error | recommended, strict, migrate-from-effect |
| `max-wrapper-depth` | Wrappers are nested {{depth}} deep, more than the limit of {{max}}<br>The inner wrappers can be a constant of their own | name the inner step as a `const`, then wrap that `const`<br>move them into `const {{name}}` and wrap that constant | error | recommended, strict, migrate-from-effect |
| `migrate-cache` | Effect's cache object becomes a memoised factory<br>A cache made inside an op is built again on every run<br>`Cache.get` is a call of the memoised function<br>Cache maintenance is a member of the memoised function<br>This TTL reads more than the Result of the load<br>`set` and `refresh` have no counterpart on `memo`<br>This cache construction has a shape without an automatic rewrite<br>A batched request resolver becomes a batch loader<br>`Effect.request` is a call of the batched function<br>This request resolver has a shape without an automatic rewrite<br>The resolver of this request is not a batched function in this file | Use `memo(factory, { key, ttl, capacity })`; the TTL reads a Result (`result.kind`), not an Exit; see `#cache-memo`<br>Create it once at module level and read it in the op; if it needs a value of the op, build it in a `wire` factory by hand; see `#cache-memo`<br>Call `cache(key)`; see `#cache-memo`<br>Call `cache.invalidate(key)` for one entry and `cache.invalidateAll()` for all entries; see `#cache-memo`<br>Write `ttl: (result, key) => ms` by hand and read `result.kind` first; see `#cache-memo`<br>Call `invalidate(key)`, then call the memoised function again; see `#cache-memo`<br>Write `memo(factory, { key, ttl, capacity })` by hand; see `#cache-memo`<br>Use `batch(loader, { maxBatch, window })` with one result for each key in key order; see `#cache-memo`<br>Call `load(key)`; see `#cache-memo`<br>Write `batch(loader, { maxBatch, window })` by hand and return one result for each key in key order; see `#cache-memo`<br>Call `load(key)` on the function that `batch` returns; see `#cache-memo` | error | migrate-from-effect |
| `migrate-combinators` | This Effect combinator has a direct counterpart<br>A callback that returns an effect becomes an op body<br>A standalone value, failure or defect is an op<br>`flip` has no core counterpart<br>`Effect.uninterruptible` becomes core `shield`, which lets the region finish when the caller aborts<br>This combinator has a shape without an automatic rewrite<br>An argument still holds an Effect call that another migration rule rewrites first | Use the data-first function (`map`, `tap`, `provide`, `orElse`); see `#combinators`<br>Write `op<Spec>('loadUser')(async ({ use, fail }) => { ... })` with `await use(...)`; see `#combinators`<br>Write `op<{ errors: E }>('rejectOrder')(async ({ fail }) => fail(e))` for a failure and `op('stopOnBadConfig')(async () => { throw e; })` for a defect; see `#combinators`<br>Import the generated `flip` helper; see `#flip`<br>Keep `shield`: after the region the caller ends aborted, and a typed failure inside is dropped (D-38); see `#combinators`<br>Write an op body with `use` by hand; see `#combinators`<br>Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again | error | migrate-from-effect |
| `migrate-concurrency` | Effect runs this one at a time unless told otherwise, while `all` is concurrent by default<br>Effect's `race` returns the first success, which is `any` here, while our `race` returns the first to settle<br>`timeout` takes milliseconds and waits for the aborted operation to stop<br>A forked fiber is a child of a `scope`<br>A latch is a gate with plain methods, where only the wait is async<br>This file has no import that selects the source of `gate`<br>The latch `{{name}}` is used in a way that this rewrite cannot follow: {{reason}}<br>The `orElse` fallback is not a plain value<br>This timeout has a shape without an automatic rewrite<br>The fiber escapes this block (stored, returned or passed on)<br>This option has no direct counterpart<br>An argument still holds an Effect call that another migration rule rewrites first | Pass `concurrency` explicitly, where `1` keeps the old behaviour; see `#concurrency`<br>Use `any([...])`; see `#concurrency`<br>Pass a number and, for a fallback, `{ orElse }`; see `#timeout`<br>Spawn it with `s.spawn` inside `scope(..., { onExit: 'abort' })`; see `#concurrency`<br>Write `gate({ startOpen })`, call its methods directly, and wait with `await g.wait({ signal })`; see `#concurrency`<br>Run `migrate-imports` with `migrate-concurrency` to add `gate` in the configured style before rewriting the latch<br>Rewrite each use of `{{name}}` by hand with `gate` from `@better-effect/sync`; see `#concurrency`<br>Rewrite it by hand as `() => value`; see `#timeout`<br>Write `timeout(op, ms, { orElse })` by hand with the duration in milliseconds; see `#timeout`<br>Write the child with `scope` and `s.spawn` yourself; see `#concurrency`<br>Write the concurrency by hand, because `allSettled` has a different result shape; see `#concurrency`<br>Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again | error | migrate-from-effect |
| `migrate-error-handling` | Effect's error combinator has a direct counterpart<br>An Effect fallback has a direct better-effect form<br>An Effect error mapping has a direct better-effect form<br>An Effect either has a direct better-effect form<br>A handler that fails again needs an op<br>Effect's cause handler becomes a settle body<br>`Effect.exit` is `settle`<br>`catchIf` is a handler that fails again when the predicate is false<br>This use of the exit value has no automatic rewrite<br>This handler reads the cause structure, which is flat here<br>Rendering a thrown value as text needs no cause<br>A cause has no counterpart here<br>An argument still holds an Effect call that another migration rule rewrites first | Replace the Effect combinator with `recover`; see `#error-handling`<br>Replace it with `orElse`; see `#error-handling`<br>Replace it with `mapError`; see `#error-handling`<br>Replace it with `asResult`; see `#error-handling`<br>Return an op that calls `fail(error)` from the handler; see `#error-handling`<br>Use `use(settle(op))`, then branch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#compensation-settle`<br>Use `use(settle(op))` and read `kind`; see `#error-handling`<br>Write `orElse` with that branch; see `#error-handling`<br>Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#error-handling`<br>Switch on `kind` of the result and read the member that `kind` names yourself; see `#compensation-settle`<br>Write `x instanceof Error ? x.stack ?? x.message : String(x)` (⚑ S4-08, default a); see `#error-handling`<br>Read the thrown value from the `defect` member of `settle(op)` and write the text by hand; see `#error-handling`<br>Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again | error | migrate-from-effect |
| `migrate-gen` | A generator is an Effect-style op body<br>This generator only runs synchronously and has no async step<br>The Effect type has a counterpart<br>The spec is written with type queries<br>This `yield` position has no automatic rewrite<br>This generator call has extra arguments or options with no automatic rewrite<br>An inner generator or pipeline is not converted yet<br>The spec of this op waits on a callee that is not an op yet: {{callees}}<br>The op context destructures a member the body never reads, or a member that hides a name of an enclosing scope | Write `op<Spec>('loadUser')(async ({ use }) => ...)` with `await use(...)`, a named `Effect.fn` keeps its span string as the op name; see `#generators`<br>Write a plain `function` that throws the tagged error; see `#generators`<br>Replace the Effect type with `Op<A, E, R>` and read its parts with `ValueOf`, `ErrorOf` and `Deps`; see `#generators`<br>Replace each `typeof` type query with the resolved type<br>Write `await use(x)` by hand; see `#generators`<br>Convert the generator by hand and apply the extra step to the resulting `op`; see `#generators`<br>Keep this call as it is, because the inner one is rewritten first, then run `better-effect check --fix` again<br>Run `better-effect check --fix` again; a callee that this report still names after that run never becomes an op, so write it as an `op` by hand and give a callback parameter its `Op` type; see `#generators`<br>Drop the members the body never reads, and give a member that hides an outer name (a nested op inside an op) a fresh name such as `use2`; see `#generators` | error | migrate-from-effect |
| `migrate-imports` | A better-effect name is used but not imported<br>The effect import `{{name}}` has no references left<br>`{{api}}` has no automatic migration<br>`{{api}}` is used as a value, and only a call of it migrates automatically<br>`{{api}}` has no automatic migration<br>`{{api}}` has no automatic migration<br>`{{api}}` has no automatic migration<br>The effect module `{{module}}` has no automatic path ({{fate}})<br>A default import of effect cannot be migrated automatically<br>A re-export from effect cannot be migrated automatically<br>The name `{{name}}` is retired and has no better-effect import | Import `{{name}}` from `{{source}}`<br>Remove `{{name}}` from the import<br>Rewrite `{{api}}` by hand; see `#{{anchor}}`<br>Write an arrow function that calls `{{api}}` with all its arguments, then run `better-effect check --fix` again; see `#{{anchor}}`<br>Rewrite `{{api}}` by hand with the replacement of `{{module}}`: {{replacement}}; see `#{{anchor}}`<br>Rewrite `{{api}}` by hand: {{replacement}}; see `#not-yet-covered`<br>Rewrite it by hand: build one module-level `wire(map)` and run each op with `run(op, deps)` over the deps it builds (DL-221); see `#runtime-lazy`<br>Rewrite the use of `{{module}}` by hand; see `#not-yet-covered`<br>Replace the default `import` with named imports by hand; see `#imports`<br>Write the `export ... from` re-export from the better-effect package by hand; see `#imports`<br>Replace `{{name}}` with the counterpart that the guide lists for it; see `#imports` | error | migrate-from-effect |
| `migrate-logging` | Effect's logger is an ambient service<br>A custom Effect logger is a factory entry<br>Log annotations are attributes of a child logger<br>This logger reads more than the message<br>Log spans and computed annotations have no counterpart<br>This log call has a shape with no automatic rewrite<br>An Effect counter belongs to the metric registry of the Effect runtime<br>The counter `{{name}}` is used in a way that this rewrite cannot follow: {{reason}}<br>The counter `{{name}}` has computed options and no automatic rewrite: {{reason}}<br>This code uses the metric `{{name}}`, and the call that makes the metric cannot be followed<br>An argument still holds an Effect call that another migration rule rewrites first | Use the declared dependency `deps.log.info(message, fields)` of type `MigratedLogger`; see `#logging`<br>Use `{ log: () => logger }` as the factory entry, where `logger` implements `MigratedLogger`; see `#logging`<br>Use `deps.log.child({ ... })` provided to the body; see `#logging`<br>Write a `MigratedLogger` by hand, one method per level; see `#logging`<br>Use `traced('name', op)` for spans and `deps.log.child(attributes)` for annotations by hand; see `#logging`<br>Write `deps.log.info(message)` by hand; see `#logging`<br>Create it with `metrics.getMeter(name).{{method}}(...)` from `@opentelemetry/api` and write `counter.add(n)`; the meter has the package name where Effect used the service name, and the counter records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`<br>Create it by hand with `metrics.getMeter(name).{{method}}(...)` from `@opentelemetry/api` and write `counter.add(n, attributes)` for each update; it records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`<br>Create it by hand with `metrics.getMeter(name).createCounter(...)` from `@opentelemetry/api` when its `incremental` option is `true`, and with `metrics.getMeter(name).createUpDownCounter(...)` when it is not, then write `counter.add(n, attributes)` for each update; it records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`<br>Replace the metric with its instrument of `@opentelemetry/api`, then write `counter.add(n, attributes)` for a counter, `gauge.record(value, attributes)` with the new total for a gauge, and `histogram.record(value, attributes)` for a histogram; it records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`<br>Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again | error | migrate-from-effect |
| `migrate-option` | Effect Option has a representation as an optional value or a tagged union<br>This Option constructor has a direct representation<br>This Option test has a direct representation<br>This Option match has a direct conditional form<br>This Option fallback has a direct value form<br>This Option bridge from a nullable value has a direct representation<br>This Option extractor has a direct value form<br>This Option use has a shape without a safe automatic rewrite<br>The type does not establish which Option representation is safe<br>Option truthiness also treats present falsy values as absent<br>Type information is needed to choose an Option representation | Use `T \| undefined` when `T` excludes `undefined`; write `{ kind: 'some'; value: T } \| { kind: 'none' }` when it includes it; see `#rule-migrate-option`<br>Write `T` for `some` and `undefined` for `none` in a plain representation; use `{ kind: 'some' as const, value: T }` and `{ kind: 'none' as const }` for a tagged representation; see `#rule-migrate-option`<br>Compare a plain value with `undefined`; check `kind === 'some'` to test for a tagged value and `kind === 'none'` to test for absence; see `#rule-migrate-option`<br>Keep both branches in `condition ? onNone() : onSome(value)`; see `#rule-migrate-option`<br>Use `value ?? fallback` for a plain value and `condition ? value : fallback` when `null` is a value; see `#rule-migrate-option`<br>Write `value ?? undefined` for a plain representation; test the value and build the tagged union for a tagged representation; see `#rule-migrate-option`<br>Use the value itself for `getOrUndefined` and `value ?? null` for `getOrNull` on a plain value; read `value` after a `kind` test for a tagged value; see `#rule-migrate-option`<br>Rewrite each reported use of `Option`, `some`, `none`, `isSome`, `isNone`, `match`, `getOrElse`, `fromNullishOr`, `fromUndefinedOr`, `fromNullOr`, `getOrUndefined` and `getOrNull` by hand; see `#rule-migrate-option`<br>Use `T \| undefined` when `T` excludes `undefined`; write `{ kind: 'some'; value: T } \| { kind: 'none' }` when it includes it; see `#rule-migrate-option`<br>Compare a plain value with `undefined` and a tagged union with `kind === 'some'`; see `#rule-migrate-option`<br>Run type-aware linting for `migrate-option` before applying this rewrite; see `#rule-migrate-option` | error | migrate-from-effect |
| `migrate-pipe` | A pipe chain has a direct form as nested data-first calls<br>This pipeline argument is not an Effect member and cannot be nested<br>This pipeline shape (spread or optional call) cannot be rewritten | Write this `pipe` chain as nested data-first calls; see `#pipe`<br>Rewrite this `pipe` argument as a nested data-first call by hand; see `#pipe`<br>Rewrite this `pipe` call as nested data-first calls by hand; see `#pipe` | error | migrate-from-effect |
| `migrate-promise-interop` | Effect's promise lifters have no counterpart<br>Effect.callback is replaced by a Promise executor inside an airlock<br>The cancellation signal is not passed to `{{name}}`<br>`resume` receives an effect that is not a plain succeed, fail or die<br>The catch mapping returns an effect, but `classify` must return an error value<br>The callback returns a finalizer that is not `Effect.sync` | Wrap the call once in an inline `airlock({ classify, retryOnError: false })` that names the failure; see `#promise-interop`<br>Call `resolve` for a value and `reject` for an error, and classify tagged failures; see `#promise-interop`<br>Add `{ signal }` to the call, and take `signal` in the callback, to cancel the real request; see `#promise-interop`<br>Call `resolve` with the value yourself inside the executor; see `#promise-interop`<br>Return the error object itself from `classify`; see `#promise-interop`<br>Add `signal.addEventListener('abort', cleanup)` by hand; see `#promise-interop` | error | migrate-from-effect |
| `migrate-resources` | Acquire and release of Effect have a counterpart<br>A finalizer of Effect has no counterpart<br>A scope finalizer has no counterpart<br>A scope is the body of an op<br>`release` receives only the value, never the exit<br>The release is not a function literal, so its effect cannot be seen<br>This resource call has a shape with no automatic rewrite<br>An argument still holds an Effect call that another migration rule rewrites first | Write `await using x = await use(resource(acquire, release))` and read the value as `x.value`; see `#resources`<br>Write `try { ... } finally { await use(shield(cleanup)); }`; see `#resources`<br>Put a resource with a no-op acquire in its place: `await using f = await use(resource(op('registerCleanup')(async () => undefined), release))`; see `#resources`<br>Drop `Effect.scoped`, because `await using` releases at the end of the body; see `#resources`<br>Check the `kind` of the `Result` inside the using code (`ok`, `failure`, `defect`, `aborted`) and release by value; see `#resources`<br>Write `resource(acquire, (x) => { ... })` with an `async` body; see `#resources`<br>Write `await using x = await use(resource(acquire, release))` by hand; see `#resources`<br>Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again | error | migrate-from-effect |
| `migrate-run` | Effect's runner rejects on failure, while `run` never rejects<br>The exit value of Effect is a cause tree, while `run` returns a flat result read by `kind`<br>A factory map is not a deps object<br>`run` takes the deps as its second argument<br>The layer list in `Effect.provide` cannot supply a deps object<br>The operand of the synchronous runner is already a plain function<br>This use of the exit value has no automatic rewrite<br>The flipped failure is not awaited where it is run, so no failure read can be written<br>An op is async and cannot be run synchronously<br>The migration removes the `@effect/vitest` plugin that runs this test<br>This file uses no form of the `@effect/vitest` plugin, only names of the runner<br>The plugin form `{{form}}` has no automatic rewrite<br>`run` has no background fork<br>The operand is still an `Effect.gen` | Write `unwrap(await run(op, deps))` where the caller relied on the rejection; see `#running`<br>Use `run` and switch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#running`<br>Create the deps with `wire(map)` and run the op with them; see `#running`<br>Write `run(op, deps)` instead of providing them with `Effect.provide`; see `#running`<br>Pass the built services by hand in `provide(op, { db, log })`; see `#running`<br>Replace the synchronous runner call with a direct call, as in `fn()`; see `#running`<br>Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#running`<br>Write `await run(op, {})` and read `error` when `kind` is `'failure'` yourself; see `#running`<br>Make the caller async and write `unwrap(await run(op, {}))`; see `#running`<br>Write a plain `it` that holds `assertOk(await run(program, deps, { clock }))`; see `#running`<br>Import these names from `vitest`; see `#running`<br>Write it by hand with `it` and the hooks of `vitest`; see `#running`<br>Run the op inside `scope` with `s.spawn`; see `#running`<br>Keep this call as it is, because `migrate-gen` converts the operand first, then run this rule again | error | migrate-from-effect |
| `migrate-schedule` | Effect's schedule options map to explicit `retry` options<br>A retry around a deadline needs the `idempotent` mark<br>Effect's `repeat` options map to `repeat(op, { times, delay })`<br>A fake error forces this retry<br>The check retries through an error<br>This schedule has no `retry` counterpart yet<br>The predicate `{{predicate}}` cannot be read as a choice between error classes, and a wrong guess could stop a retry that is needed<br>This duration is not a constant | Write `times`, `delay` and `retryOnError` in the retry options; see `#retry`<br>Add the `idempotent` mark to the call after you check that it is safe to repeat; see `#retry`<br>Write `repeat(op, { times, delay })` with the count and the wait; see `#retry`<br>Use `retryIf` on the value and delete the fake error; see `#retry-on-value`<br>Rewrite the check into `retryIf` on the value<br>Write `times` and `delay` in the retry options by hand; see `#retry`<br>Give the failures that are safe to retry a class of their own by hand, and name it, as in `retryOnError: ['Unavailable']`; see `#retry`<br>Pass the number of milliseconds as `delay`, computed by hand; see `#retry` | error | migrate-from-effect |
| `migrate-schema` | An Effect struct schema has a direct counterpart<br>An Effect string schema has a direct counterpart<br>An optional key is an optional schema in the shape<br>A custom message is the `error` parameter of the schema<br>A message for a missing key is an `error` callback that looks at the input<br>This annotation has no counterpart<br>A non-empty check is a minimum length of one<br>A filter that returns `true` or a message is a refinement<br>A filter that returns `true` or a message, written as a block or with a computed message, is a custom check<br>This filter builds its message at run time<br>A filter that returns `true` or a message is a refinement; this one can throw, and a throw now ends the decode as a defect, not an issue<br>A filter that returns `true` or a message, written as a block or with a computed message, is a custom check; this one can throw, and a throw now ends the decode as a defect, not an issue<br>This filter builds its message at run time and can throw; a throw now ends the decode as a defect, not an issue<br>This filter is an async or generator function: it returns a promise or an iterator, never `true` or a message<br>The decoded and encoded types come from the zod types<br>Decoding unknown input is an op that fails with `ParseError`<br>A parse that throws has no counterpart<br>The schema error is `ParseError`<br>The parse error carries a flat list `issues`<br>The standard-schema formatter is not needed, the issues are already flat<br>The first issue message is read from `issues` directly<br>Formatting the whole issue list can expose the rejected input<br>This formatter is used as a value<br>A transformation, class or brand has no automatic rewrite<br>A tagged struct schema is an object schema with a `kind` literal<br>A tagged union schema is a discriminated union on `kind`<br>This tagged schema has no automatic rewrite: it needs a different literal tag for each member, and plain fields with no `kind` and no `_tag`<br>This tagged schema keeps `_tag`, because `kind` is not safe here: it, or a schema of the same union, is exported, decoded, encoded, used as a value or not mapped, or a comment or another `z` is in the way<br>A `Model.Class` has no automatic rewrite yet | Write `z.object({ ... })` from `zod/mini`; see `#rule-migrate-schema`<br>Write `z.string()`; see `#rule-migrate-schema`<br>Write `z.optional(schema)`; see `#rule-migrate-schema`<br>Pass the message as the `error` option, as in `z.string({ error: 'message' })`; see `#rule-migrate-schema`<br>Write `z.string({ error: (issue) => (issue.input === undefined ? 'missing key message' : 'type message') })`; see `#rule-migrate-schema`<br>Write the `z` schema by hand without this annotation; see `#rule-migrate-schema`<br>Write `z.minLength(1, { error: 'message' })`; see `#rule-migrate-schema`<br>Write `z.refine<T>(test, { error: 'message' })`; see `#rule-migrate-schema`<br>Write `z.check<T>((ctx) => { ... ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true }) })`, with the function kept as it is; see `#rule-migrate-schema`<br>Write a `z.check` that pushes the issue by hand; see `#rule-migrate-schema`<br>Write `z.refine<T>(test, { error: 'message' })`; a value the check rejects is an issue, and an exception it throws still propagates as a defect; see `#rule-migrate-schema`<br>Write `z.check<T>((ctx) => { ... ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true }) })`, with the function kept as it is; an exception it throws still propagates as a defect; see `#rule-migrate-schema`<br>Write a `z.check` that pushes an issue for each value the function rejects; an exception it throws still propagates as a defect; see `#rule-migrate-schema`<br>Write a synchronous test, as in `z.refine<T>(test, { error: 'message' })`, and move async work out of the schema into the op that calls `decode(schema)(input)`; an exception the test throws still propagates as a defect; see `#rule-migrate-schema`<br>Write `z.infer<typeof S>` and `z.input<typeof S>`; see `#rule-migrate-schema`<br>Write `decode(schema)(input)` from `@better-effect/schema`; see `#rule-migrate-schema`<br>Write `decode(schema)(input)` inside an op, then handle `ParseError`; see `#rule-migrate-schema`<br>Write `ParseError` from `@better-effect/schema`; see `#rule-migrate-schema`<br>Read `error.issues`; see `#rule-migrate-schema`<br>Delete the formatter and read `issues` directly; see `#rule-migrate-schema`<br>Write `error.issues[0]?.message`; see `#rule-migrate-schema`<br>Write `formatIssues(error.issues, { includeInput: true })` and check that the input is not secret; see `#rule-migrate-schema`<br>Call `formatIssues(issues)` by hand; see `#rule-migrate-schema`<br>Write a `z.codec` by hand and read the report entry; see `#rule-migrate-schema`<br>Write `z.object({ kind: z.literal('Circle'), ... })` from `zod/mini`; see `#rule-migrate-schema`<br>Write `z.discriminatedUnion('kind', [Circle, Square])` from `zod/mini`; see `#rule-migrate-schema`<br>Write `z.object({ kind: z.literal('Circle'), ... })` by hand, and `z.discriminatedUnion('kind', [...])` for a union; see `#rule-migrate-schema`<br>Write the `kind` schema by hand, with a `z.codec` that maps `_tag` to `kind` where the other side still sends `_tag`; see `#rule-migrate-schema`<br>Write the sibling schemas by hand: `User = z.object({ ... })`, `UserInsert = z.omit(User, { id: true })`, `UserUpdate = z.partial(UserInsert)`, `UserJson = z.omit(User, { passwordHash: true })`, from `zod/mini`; see `#rule-migrate-schema` | error | migrate-from-effect |
| `migrate-services` | A service class is a plain interface in the deps object<br>The static layer becomes a factory entry<br>A layer becomes a factory entry<br>Merged layers are merged factory maps<br>The service named as the R of an effect type is a key of the deps object<br>A `Layer.Layer<X>` return type is the factory map of the entry<br>A `Layer.Layer<X, E>` return type has no factory map counterpart, because the error comes from the factory<br>A `Layer.Layer<...>` parameter holds a factory map now, and a map has no error or requirement arguments<br>A managed runtime is a `wire` handle, built lazily on first use<br>A static layer of a service class is an exported factory constant<br>An imported service class is only a type now<br>This layer use has no per-file rewrite<br>This service member has no counterpart on an interface<br>An argument still holds an Effect call that another migration rule rewrites first | Declare an interface and read it as `deps.<key>`; see `#services-wire`<br>Write an exported map entry `{ key: factory }` for `wire`; see `#services-wire`<br>Write `{ key: () => value }` and pass the map to `wire`; see `#services-wire`<br>Put the maps into one object with `...` spreads; see `#services-wire`<br>Write `{ <key>: X }` and import `X` as a type; see `#services-wire`<br>Write `{ <key>: () => X }`; see `#services-wire`<br>Drop the `Layer.Layer<X, E>` annotation and let the type be inferred; see `#services-wire`<br>Write `Record<string, (deps: never) => unknown>` as the parameter type; see `#services-wire`<br>Use `wire(factories, { onBuildFailure: 'keep' })` and `unwrap(await run(op, deps))`; see `#services-wire`<br>Replace the use with the factory constant named after the service and the member, and add its `import`; see `#services-wire`<br>Import it with a `type` specifier, and add the factory constants that the file uses; see `#services-wire`<br>Write the dependency by hand as a factory `function`; see `#services-wire`<br>Move the member to a plain `function` by hand; see `#services-wire`<br>Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again | error | migrate-from-effect |
| `migrate-tagged-error` | This failure class extends Effect's tagged error<br>This class extends Effect's untagged error<br>A tagged data class has no counterpart<br>A data class has no counterpart<br>The old class compared by structure, the plain class compares by reference<br>An anonymous class has no name to use as the tag<br>The fields of this data class are not an object type literal<br>A schema-backed error has no automatic rewrite<br>A failure is told apart by `name`, not by the old `_tag` field<br>This failure is serialised as a whole, and the new failure has `name` where the old one had `_tag` | Write `class X extends NamedError('X')<Fields> {}` from `@better-effect/core`; see `#tagged-errors`<br>Write `class X extends NamedError('X')<Fields> {}` with the class name as tag; see `#tagged-errors`<br>Write a plain class with `readonly kind = 'T'` and readonly fields set in the constructor; see `#tagged-errors`<br>Write a plain `class` with `readonly` fields set in the `constructor`; see `#tagged-errors`<br>Compare the fields with `===` where equality matters; see `#tagged-errors`<br>Name the class, then write `NamedError('Name')`; see `#tagged-errors`<br>Write the fields as `readonly` properties and a `constructor` by hand; see `#tagged-errors`<br>Write a `NamedError` class plus a plain decoder; see `#tagged-errors`<br>Compare `e.name === 'Name'` where the old code compared `_tag`, and write `switch (e.name)` for a switch; see `#tagged-errors`<br>Write the encoder by hand so that it reads `name` where the old one read `_tag`; see `#tagged-errors` | error | migrate-from-effect |
| `migrate-time` | A duration is a number of milliseconds, not an Effect value<br>The ambient clock is `now()` in the op context<br>Random numbers come from `random()` in the op context<br>A pinned clock layer is a fake clock passed to the run<br>A seed is a fake random passed to the run, and it draws other values than Effect did<br>TestClock moves with async mover calls<br>This duration text is not a plain literal of the duration grammar<br>This duration has no automatic rewrite<br>This clock use has no automatic rewrite<br>This random use has no automatic rewrite<br>The clock is provided to a runner that is not migrated yet | Write the millisecond value, e.g. `5_000`; see `#time`<br>Use `now()` instead of `Clock.currentTimeMillis`; see `#time`<br>Use `random()` instead of `Random.next`, with plain arithmetic for a range; see `#time`<br>Use `fakeClock({ now, sleep: 'real' })` and `run(op, deps, { clock })`; see `#time`<br>Use `run(op, deps, { random: fakeRandom({ seed }) })` and update the expected values; see `#time`<br>Write `await clock.advance(ms)` to move by a delta and `await clock.setTime(time)` to move to a time; see `#time`<br>Wrap it in `parseDurationMs(text)` from the generated duration helper; see `#time`<br>Write the number of milliseconds by hand, e.g. `5_000`; see `#time`<br>Create `const clock = fakeClock({ now, sleep })` and pass `{ clock }` as the third argument of `run`; see `#time`<br>Write it by hand over `random()` from the op context; see `#time`<br>Keep this call as it is, because `migrate-run` converts the runner first, then run this rule again | error | migrate-from-effect |
| `name-your-ops` | An op is defined without a name, so its span, its stack frame and `liveOps` cannot say which op it is<br>The constant that holds the op already has a good name | name it where it is defined, `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`; use `traced('name', x)` only for an extra span<br>use `{{name}}` as the name of the op | error | recommended, strict, migrate-from-effect |
| `no-ambient-clock` | `Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests<br>`crypto.randomUUID` inside an op makes an ID that tests cannot predict<br>`crypto.getRandomValues` inside an op makes random bytes that tests cannot predict<br>The op context has a clock that tests can control<br>The op context has a random source that tests can seed | Replace the ambient call with `now()` for the time, `await sleep(ms)` for a wait and `random()` for a random number, all from the op context<br>Declare `deps: { ids: IdSource }` on the op with `IdSource` from `@better-effect/core`, call `deps.ids.randomUUID()`, wire `cryptoIds` from `@better-effect/core` in the app, pass `fakeIds({ seed: 1 })` from `@better-effect/test` in tests, and do not write your own ID wrapper; see `#rule-no-ambient-clock`<br>Declare `deps: { ids: IdSource }` on the op with `IdSource` from `@better-effect/core`, call `deps.ids.randomBytes(length)` for a new `Uint8Array`, wire `cryptoIds` from `@better-effect/core` in the app, pass `fakeIds({ seed: 1 })` from `@better-effect/test` in tests, and do not write your own ID wrapper; see `#rule-no-ambient-clock`<br>Use `now()` from the op context<br>Use `random()` from the op context | warn | recommended, strict, migrate-from-effect |
| `no-ambient-deps` | An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency | add it to the app's `deps.ts` and to the op's declared deps and read it from `deps` | warn | recommended, strict, migrate-from-effect |
| `no-catch-all-in-op` | A bare `catch` turns every error, including defects, into a typed failure<br>This catch handles every error | use `recover` and list the error names you handle; let defects pass through<br>add a check on `name` and rethrow the rest | error | recommended, strict, migrate-from-effect |
| `no-detached-work` | Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it | Use `waitUntil(op)` on the op context so the app owns the work; where no op context exists, give `run` a `waitUntil` sink | error | recommended, strict, migrate-from-effect |
| `no-duplicate-error-name` | Two failure classes carry the same `name` string, so they merge in `recover` and on the wire | rename one class; the `name` equals the class name | error | recommended, strict, migrate-from-effect |
| `no-duration-string` | A duration is written as a string such as `"5 seconds"`, but durations are plain milliseconds | Write the number of milliseconds, for example `5_000` | error | recommended, strict, migrate-from-effect |
| `no-effect-data-shape` | An object or comparison uses an Effect data shape (`_tag` of `'Some'`, `'None'`, `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data | Use `T \| undefined` for a missing value, a `Result` (`ok` / `err`) for success and failure, and `{ kind }` for your own variants | error | recommended, strict, migrate-from-effect |
| `no-effect-import` | This file still imports Effect (`effect`, `@effect/*`) | Run `better-effect upgrade` | error | migrate-from-effect |
| `no-empty` | A block is empty; an empty `catch` swallows the error and the outcome is lost | Handle the error: convert it with `recover`, keyed by error `name` | error | recommended, strict, migrate-from-effect |
| `no-error-reporting-fields` | This error class carries the reporting field `{{field}}`, but how an error is reported is decided at the edge, not on the error | remove the field and add the error to the `exitCode` map of process-main, kept complete with `satisfies` | warn | recommended, strict, migrate-from-effect |
| `no-escaping-lease-value` | `lease.value` is stored or returned past the lease block, so it may be disposed when used | Keep every use of `lease.value` inside the lease block | warn | recommended, strict, migrate-from-effect |
| `no-fail-without-return` | `fail(...)` is not returned, so the code below it still runs and the op may end ok | Write `return fail(...)` | error | recommended, strict, migrate-from-effect |
| `no-floating-op` | The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost<br>The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost<br>This op is returned, not run, so the outer op ends ok with an op that nobody runs<br>A promise chain on the result of `use` is dropped, and its `.then`, `.catch` or `.finally` handler can swallow a defect<br>This op is built but never run | Put `await` in front of it<br>Put `await` in front of it; in a callback that returns `void`, run each op with `await use(<op>)` in a `for...of` loop<br>Write `return await use(<op>)`; an op body that hands out an op on purpose disables this rule with a reason<br>Await `use(<op>)` on its own and use its value after that; read a typed failure with `settle`, and let a defect reach the caller<br>Wrap it as `await use(<expr>)` | error | recommended, strict, migrate-from-effect |
| `no-floating-spawn` | `s.spawn(...)` is used on a scope handle that outlives the scope body (stored, returned, used in a timer or callback), so the child has no owner to wait for it | Spawn only inside the `scope` callback and keep `s` local | error | recommended, strict, migrate-from-effect |
| `no-foreign-fail` | this `fail(...)` belongs to op '{{outer}}' and runs inside op '{{inner}}', so it ends the run as a defect<br>this `use(...)` belongs to op '{{outer}}' and runs inside op '{{inner}}', so a failure of its sub-op ends the run as a defect | use this op's own `fail` and declare the error in this op's spec<br>use this op's own `use` and declare the errors and deps of the sub-op in this op's spec | error | recommended, strict, migrate-from-effect |
| `no-generator-ops` | An op body is a generator (`function*`, `yield*`), but op bodies are plain async functions<br>An Effect generator (`Effect.gen`, `Effect.fn`) is still in the code, but op bodies are plain async functions | Rewrite it as `async` with `await use(...)`<br>Run `better-effect upgrade`; the `migrate-gen` rule converts the generator | error | recommended, strict, migrate-from-effect |
| `no-generic-error` | A bare `new Error(...)` in app code has no name to recover by and no typed fields<br>`class {{name}} extends {{base}}` has no literal `name` and no typed fields, so callers cannot match it exhaustively | Declare `class X extends NamedError('X')<{ ... }> {}` in the same file, under a short name that says what went wrong, and `fail(new X(...))`; `new TypeError(...)` / `new AggregateError(...)` stay allowed, and tests are exempt<br>Replace `extends {{base}}` with `extends NamedError('{{name}}')<{ ... }>` and put the class fields in the type argument. Import `NamedError` from `@better-effect/core` | error | recommended, strict, migrate-from-effect |
| `no-hand-rolled-cache` | `{{entry}}` is returned only while its stored time `{{time}}` is younger than the clock, so this op holds a hand-written time-to-live cache, which only a cache that other processes share (a file store) may keep, with an inline disable that gives the reason (DL-368) | move the load into an op factory and wrap it in `memo` from `@better-effect/cache`: `const loadUser = memo((id: string) => fetchUser(id), { key: (id) => id, ttl: 60_000 })`, where `fetchUser` returns an op | error | recommended, strict, migrate-from-effect |
| `no-handle-in-op-body` | `memo`, `batch`, `lazy`, `resourceMap` or `wire` is created inside an op, so every run builds a new cache | Create it once in a `wire` factory | warn | recommended, strict, migrate-from-effect |
| `no-ignored-outcome` | The result of `run` or `settle` is dropped or never checked on `kind`, so a failure, an abort or a defect is lost<br>A test drops the result of `run` or `settle` | check `kind` of the result before you use the value<br>wrap the awaited call in `assertOk(...)` | warn | recommended, strict, migrate-from-effect |
| `no-instanceof-failure` | `instanceof` on a tagged failure breaks when the failure crossed a process or a second package copy | compare `e.name === 'Name'` | error | recommended, strict, migrate-from-effect |
| `no-instant-network-retry` | A retry of a network call has no delay, so a failing service is hit again at once | Add `delay: <milliseconds>` to the retry options | warn | recommended, strict, migrate-from-effect |
| `no-leaked-secret` | `reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret<br>`reveal(...)` is called in a file that is not listed in `allowRevealIn` | call `reveal` only at the last step, at the boundary that needs the raw value<br>move the `reveal(...)` call into a file listed in `allowRevealIn` | error | recommended, strict, migrate-from-effect |
| `no-manual-release` | `release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped<br>The block that declares the binding already releases it | Declare it with `await using` and let the scope release it<br>Delete the manual `release()` call | warn | recommended, strict, migrate-from-effect |
| `no-mixed-breakers` | This package imports the breaker of `{{found}}` and also the breaker of `{{other}}` at {{where}}, so two breakers can trip on the same calls with different rules | remove the import of `{{found}}` and wrap these calls with the breaker of `{{other}}`, so the package keeps one breaker | error | recommended, strict, migrate-from-effect |
| `no-mixed-rate-limiters` | This package imports the rate limiter of `{{found}}` and also the rate limiter of `{{other}}` at {{where}}, so the same calls can be limited twice with different rules | remove the import of `{{found}}` and limit these calls with the rate limiter of `{{other}}`, so the package keeps one rate limiter | error | recommended, strict, migrate-from-effect |
| `no-name-class-mismatch` | The class name and the string given to `NamedError` differ, so logs and `name` disagree<br>A failure class extends an error class directly<br>This class still extends an Effect tagged error<br>The string given to `NamedError` differs from the class name<br>The class does not extend `NamedError` | make the string given to `NamedError` equal to the class name<br>Use `NamedError(name)` as the base class instead of the error class<br>Rewrite it to `NamedError(name)`<br>Replace the string given to `NamedError` with the class name<br>Use `NamedError('<ClassName>')<{}>` as the base class | error | recommended, strict, migrate-from-effect |
| `no-nested-run` | `run(...)` inside an op starts a fresh call that loses the signal, clock and deps<br>The deps and options of this `run` call are inherited by `use`<br>The op context does not destructure `use` yet | Call the sub-op with `await use(sub)`<br>Call the sub-op with `use(sub)`<br>Call the sub-op with `use(sub)` and add `use` to the destructured context parameter | error | recommended, strict, migrate-from-effect |
| `no-nonexhaustive-switch` | A `switch` on an error's `name` or on `kind` has no exhaustive default, so a new failure falls through silently | add `default: return x satisfies never;` | error | recommended, strict, migrate-from-effect |
| `no-orphan-promise` | A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it (`void p` and `.catch(() => {})` do not count) | Put `await` in front of it | error | recommended, strict, migrate-from-effect, recommended-type-checked, strict-type-checked |
| `no-pipe-chains` | A `pipe(...)` or `flow(...)` chain is used to build an op | Write the steps as named `const`s and plain `await` calls | error | recommended, strict, migrate-from-effect |
| `no-platform-duplicate` | `{{name}}` from `{{module}}` duplicates a function the platform already has | use `{{platform}}` | error | recommended, strict, migrate-from-effect |
| `no-promise-all-in-op` | `Promise.all`, `allSettled`, `race` or `any` inside an op leaves losers running and loses typed failures<br>Run the ops through the core combinator instead of the `Promise` one | Use `await use(all([...]))`<br>Replace the call with `use(<combinator>([...]))` of the matching core combinator | warn | recommended, strict, migrate-from-effect |
| `no-raw-library-call` | Inside an op, a promise from an npm package is awaited directly, so its errors are untyped and the signal is not passed | Wrap it in the library's airlock so errors are typed and the signal is passed: create `airlocks/<lib>.ts` from the recipe in the agent guide | warn | recommended, strict, migrate-from-effect |
| `no-renamed-api` | `{{from}}` is the old name of `{{to}}` | Write `{{to}}` | error | recommended, strict, migrate-from-effect |
| `no-result-in-factory` | A `wire` factory returns a `Result` (`ok(...)`, `err(...)` or a `{ kind }` object), which would be stored as the dependency itself<br>A `wire` factory returns an op, which would be stored as the dependency and never run | Use `fail` of the factory context to raise the failure instead of returning a `Result`<br>Run it with `await use(op)` of the factory context and return its value | error | recommended, strict, migrate-from-effect |
| `no-retry-if` | `retryIf` decides on the returned value, but the types show this predicate takes the error<br>`retryIf` decides on the returned value, but the types show this predicate takes the error, and as written it does not fit `retryOnError`<br>`retryIf` decides on the returned value, but the types show this predicate takes the error, and `retryOnError` is already set | Rename the key to `retryOnError`<br>Move the predicate to `retryOnError`, widen its parameter to every error of the op and return a `boolean`<br>Move this check into `retryOnError` and remove `retryIf` | error | recommended, strict, migrate-from-effect, recommended-type-checked, strict-type-checked |
| `no-shared-op-state` | An op writes to state that outlives one run, so a retry or a memo re-run sees half-finished data | keep the state in a `const` inside the op body | warn | recommended, strict, migrate-from-effect |
| `no-signal-swallow` | This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened<br>Rethrow the abort before the catch block handles the error | Rethrow the abort in the handler with `if (signal.aborted) throw error;`<br>Add `if (signal.aborted) throw error;` as the first statement of the catch block | warn | recommended, strict, migrate-from-effect |
| `no-suspicious-duration` | A number under 50 is passed as milliseconds, which is almost always seconds<br>The number reads as seconds<br>The number is meant in milliseconds | Write the value in ms, for example `30_000`<br>Replace it with the value in milliseconds, for example `30_000`<br>Add the unit comment `/* ms */` right after the number | warn | recommended, strict, migrate-from-effect |
| `no-throw-in-op` | A `throw` inside an op body turns an expected failure into a defect, so `recover` and `retryOnError` never see it<br>The failure is thrown, not returned<br>The failure is thrown, not returned, and its class is not among the errors the op declares<br>A thrown `Error` marks a branch that cannot happen<br>A `panic` of a failure that the op declares ends the run as a defect, so `recover` and `retryOnError` never see it | Return it with `return fail(new X(...))` for an expected failure; for a branch that cannot happen call `unreachable()`<br>Return the failure with `return fail(...)`<br>Return it with `return fail(new X(...))` and add the class to the `errors` of the op spec<br>Call `return unreachable(...)` to end it as a defect on purpose<br>Return it with `return ctx.fail(new X(...))` | error | recommended, strict, migrate-from-effect |
| `no-throwing-parse` | `v.parse` throws, so bad input becomes a defect<br>A typed `ParseError` replaces the thrown library error | Use `await use(decode(schema)(input))` to get a typed `ParseError`<br>Use `await use(decode(schema)(input))` | warn | recommended, strict, migrate-from-effect |
| `no-traced-single-op` | `withSpan` wraps one named op, which already makes its own span, so the trace shows the same work twice | remove `withSpan`; the op name already gives you a span | warn | recommended, strict, migrate-from-effect |
| `no-unannotated-factory` | A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain<br>The map has no type that anchors inference of its factories | Add `satisfies Factories<AppDeps>` to the map<br>Add `satisfies Factories<AppDeps>` after the map | error | recommended, strict, migrate-from-effect |
| `no-unbounded-repeat` | `repeat` has no `times` and no `until`, so only the signal can end it | Add `times` to the repeat options | warn | recommended, strict, migrate-from-effect |
| `no-undeclared-use` | use: error not declared: {{name}}<br>use: dep not declared: {{name}} | declare it in the `errors` of the op's spec<br>declare it in the `deps` of the op's spec | error | recommended, strict, migrate-from-effect, recommended-type-checked, strict-type-checked |
| `no-underscore-tag` | A `_tag` field is declared on an error class or read from an error, but errors here are told apart by the platform `name` field<br>This reads `_tag` | declare the class with `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, compare `e.name === 'NotFound'`, and key `recover` by `name`<br>read `name` instead | error | recommended, strict, migrate-from-effect |
| `no-undisposed-handle` | A resource, lease or permit is bound with `const`, so it is never released | Use `await using x = ...` for a resource and a lease, and `using x = ...` for a permit | error | recommended, strict, migrate-from-effect |
| `no-unfiltered-retry` | `retry` without `retryOnError` retries permanent failures such as `NotFound` | Add `retryOnError` with the names of the transient errors | warn | recommended, strict, migrate-from-effect |
| `no-unmapped-failure` | `failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check | remove the `as any` cast and add the missing tag entry to `failures` | error | recommended, strict, migrate-from-effect, recommended-type-checked, strict-type-checked |
| `no-unsafe-transient` | `retryOnError` accepts every failure, so it also retries failures whose class declares `transient = false`<br>`retryOnError` can retry `{{name}}`, which declares `transient = false`, so a retry could repeat a side effect that is not safe to run twice<br>`retryOnError` retries the deadlock or serialization failure `{{name}}` on an airlock that wraps one SQL statement, so a retry could repeat one statement of a lost transaction | remove `retryOnError` to retry only the failures `isTransient` accepts<br>name only classes that declare `transient = true`<br>move the retry of `{{name}}` to the airlock that wraps the whole transaction | error | recommended, strict, migrate-from-effect |
| `no-unused-deps` | The spec of this op declares a dep that its body never reads, so every caller has to provide something the op does not use | remove the dep from the `deps` of the spec | warn | recommended, strict, migrate-from-effect |
| `no-use-in-stream-callback` | `use(...)` inside a stream element callback ties the element to the body and loses the per-element signal | return the op instead of calling `use` | warn | recommended, strict, migrate-from-effect |
| `no-wildcard-module-syntax` | `{{kind}} ... from '{{source}}'` takes a whole module under one name, so a reader cannot see which names this file uses<br>`{{kind}} from '{{source}}'` re-exports a whole module, so a reader cannot see which names this file exports | Import the names you use, as in `import { name } from '{{source}}'`, for example `import { z } from 'zod/mini'`<br>Replace the wildcard with the names you mean, as in `export { name } from '{{source}}'` | error | recommended, strict, migrate-from-effect |
| `no-wire-deps` | The wiring is the op, so a `wire()` result has no `.deps` (DL-221)<br>The wiring is the op, so a `wire()` result has no `.deps` (DL-221)<br>The wiring is the op, so a `wire()` result has no `.deps` (DL-221) | Replace `run(app.deps)` with `run(app)`<br>Replace `use(app.deps)` with `use(app)`<br>Replace `app.deps` with `app` | error | migrate-from-effect |
| `no-zod-classic-in-mini` | This file imports `{{source}}` next to `zod/mini`, so classic zod and the mini form are both bundled<br>`.{{method}}()` is a method of classic zod, and a `zod/mini` schema does not have it | use `import { z } from "zod/mini"` and function-form schemas such as `z.string().check(z.minLength(1))`; see `#rule-no-zod-classic-in-mini`<br>write the function form `{{form}}`; see `#rule-no-zod-classic-in-mini` | error | recommended, strict, migrate-from-effect |
| `race-semantics` | `race` here means the first to settle; in code that came from Effect it meant the first to succeed | Use `any` for the first success; keep `race` only where the first to settle is meant | warn | migrate-from-effect |
| `transient-flag` | `{{name}}` can be returned by an airlock `classify` and does not declare `transient`, so nobody has decided whether the call may be repeated<br>The deadlock or serialization failure `{{name}}` has `transient = true`, so each airlock that classifies into it retries it by default, and an airlock that wraps one SQL statement would repeat one statement of a lost transaction | Declare `readonly transient = true` in the class when a repeat is safe and may succeed, else `readonly transient = false`<br>Declare `readonly transient = false` in `{{name}}`, and name it in the `retryOnError` of the airlock that wraps the whole transaction, as in `retryOnError: ['{{name}}']` | error | recommended, strict, migrate-from-effect |
| `unwrap-at-edges` | `unwrap(...)` is called inside an op body; it throws the failure, and a throw inside an op is a defect, so the typed failure is lost<br>`unwrap(...)` is called inside the callback of `{{door}}`; it throws the failure, and `{{door}}` takes each throw as an error of the wrapped call, so the typed failure is lost<br>`unwrap(...)` is called outside the border folders (`{{borders}}`), so a typed failure becomes a throw away from the border<br>`unwrap(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}<br>This `unwrap` wraps `await run(...)` inside an op | write `await use(sub)` inside an op; keep `unwrap(await run(op, deps, { signal }))` for edges: a route handler, a fetch function, a script main function, a test<br>check `result.kind` outside the callback of `{{door}}`, where the failure keeps its type, and keep only the third-party call inside it<br>move the call into a file under `{{borders}}` and export that function from there<br>make `{{config}}` valid JSON; comments are allowed in it<br>write `await use(sub)` instead | error | recommended, strict, migrate-from-effect |
<!-- /generated:rules -->

## deviations-touched

The deviation table below lists every default where better-effect differs from Effect and what the migration does about it. Read the rows that apply to the code you migrated.

<!-- generated:deviations -->
| Deviation | Effect default | better-effect default | What the migration writes |
|---|---|---|---|
| DV-01 | Several runners: one resolves or rejects a promise, one gives back an exit value, one runs synchronously, one forks | One runner, `run(op, deps, { signal })`, which never rejects (DL-27) | The rejecting runner becomes `run`, plus an explicit `if (r.kind !== 'ok')` at the call site that reproduces the rejection where the caller relied on it |
| DV-02 | Effect v4 keeps a **flat list** of reasons in its Cause (v3 had a tree with sequential and parallel branches) | A flat result `{ kind }` (ok, failure, defect, aborted); the other outcomes are in the `errors` list (DL-46) | Cause inspection → `kind` plus `errors` |
| DV-03 | The rejecting runner wraps the error in a library error object | The defect keeps the **original error object** (same identity, real stack, `instanceof` works) | Nothing to rewrite |
| DV-05 | A finished parent interrupts its still-running children, then waits | **Same default** (exit mode `'abort'`, DL-28). Difference: every `scope` must **state** its exit mode | Writes the exit mode `'abort'` explicitly (replaces the old FIX-MIG-03) |
| DV-06 | Interruption can happen at any step boundary of the fiber, without the code asking | Cancellation is **cooperative**: the `AbortSignal` reaches every child within one event-loop turn, and code that ignores it keeps running until it stops | Long loops get a signal check; the report lists third-party calls that ignore the signal |
| DV-10 | **`all` / `forEach` run one after another unless concurrency is given** | **Decided 30 Nov (DL-59):** `all` is **parallel by default**, like `Promise.all`; `concurrency` is optional | `concurrency: 1` written |
| DV-11 | **`race` = the first contender to *succeed* wins**; it fails only when all fail | **Decided 30 Nov (DL-59):** both kept with JavaScript meanings: `race` = first to *settle* (like `Promise.race`), `any` = first success (like `Promise.any`) | `race` → `any` |
| DV-12 | Error and requirement types are inferred from generator code | **Declared** in the op spec, then checked (DL-02) | The codemod writes the spec from the inferred Effect type |
| DV-13 | Generators and `pipe` chains | Plain `async`/`await` | Rewrites |
| DV-14 | The promise-wrapping helpers bring one promise in, with an error mapper per call, and **no retry** | `airlock({ classify, transient })` is the only way in (DL-29). **Decided 30 Nov (DL-54):** errors flagged `transient` are retried by default in new code: 3 extra tries, 100 ms base, ×2 + jitter, cap 2 s; `retry: false` opts out | Inline airlock with `retry: false` (Effect behaviour kept) |
| DV-15 | `times` counts extra tries; no wait between tries unless a schedule is given | **Same** (DL-33) | — |
| DV-17 | A combinator algebra builds schedules | Policy objects and options (`exponential({ base, factor, max })`, `retryIf`, `retryOnError`) | Common combinations map one to one; others are reported (breaker DL-73 and limiter DL-81 map to ours with Effect's options written out; cron: platform scheduler plus a cron library) |
| DV-18 | Layers: built once and shared, independent ones in parallel, typed build failures, released in reverse order, built when the program first runs | **Same** (DL-32, `wire` lazy by default) | Layer graphs → `wire({...})` |
| DV-19 | Service tags, layers, provide, merge and a managed runtime (several concepts) | One function `wire` plus a plain object | Rewrites |
| DV-20 | Default clock service, swapped in tests | **Same** (DL-08: ambient `now()` / `sleep()`, fake clock per run) | — |
| DV-21 | Scoped resources with acquire/release; finalizer errors kept in the cause | `using` / `await using` + `resource`; cleanup errors kept in the `SuppressedError` style | Rewrites |
| DV-24 | Built-in logger, log levels and log spans | No own logger: the platform `console` or the user's logger through an airlock; OpenTelemetry logs when configured | Log calls → `console.*` or the logger recipe; the report lists them |
| DV-29 | Request batching inside `all` when batching is turned on | An explicit `batch(loader, { maxBatch, windowMs })`, with DataLoader semantics | Request resolvers → `batch` |
| DV-32 | A test-runner wrapper runs each test as an Effect and wires the test clock automatically | Runner-neutral helpers: `fakeClock`, `fakeDeps`, `expectOk`, `expectFailure`, passed explicitly | Test wrappers → plain tests + helpers |
| DV-34 | A failed layer build at runtime start is **cached**: later runs get the same build failure (Effect docs; reported as a Lambda cold-start trap) | A failed lazy build is **not** cached; the next first use retries (`retryFailedBuild` default true, DL-61) | Codemod writes `retryFailedBuild: false` |
| DV-35 | Errors carry a `_tag` string field as the discriminant | The platform `name` field is the discriminant (DL-58); `recover` keys by `name` | `_tag` → `name` |
| DV-36 | The rejecting runner throws a wrapped error at the edge | `unwrap(result)` throws the failure as a proper error, only at edges (DL-62) | Rejecting-runner call sites that feed a rejecting callback → `unwrap(await run(…))` |
| DV-37 | Ops are traced by the traced-function helper when you use it | Ops are **named at definition** (`op<Spec>('loadUser')`), lint requires the name (DL-50) | Names taken from the helper or the variable name |
| DV-38 | Timeouts and retries do not know whether an effect is safe to repeat | An `idempotent` type marker; `retry` / `timeout` around a non-idempotent call do not compile (DL-48) | The codemod marks ops it cannot prove idempotent as such only when Effect retried them; the report lists them for review (Q-MIG open) |
| DV-47 | A validator (check function) that throws is caught by decoding and reported as a path-less issue | A validator that throws is a **defect**, not an issue | **Accepted migration difference, no compat option.** A report entry lists every schema with a custom check function that can throw (SP-35) |
<!-- /generated:deviations -->

The DV-14 and DV-34 rows use two old option names. The migration writes the current ones: `retryOnError: false` on an airlock (DL-169) and `onBuildFailure: 'keep'` on `wire` (DL-271). In DV-38, a timeout alone always compiles; the compiler refuses a `retry` around a timeout of an op without the `idempotent` mark.

### dv-14

Effect makes the wrapped call once. An airlock tries a failure marked `transient` again, so that a short fault does not end the run. The migration writes `retryOnError: false`, so migrated code still makes one call.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// tryPromise makes the call once; a retry is always written by hand.
const answer = Effect.tryPromise({ try: () => request(), catch: () => new Unavailable() });
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/airlock-no-retry/after.ts`):

```ts
import { NamedError, airlock, panic, run } from '@better-effect/core';

class ServiceDown extends NamedError('ServiceDown')<{ readonly message: string }> {}

class Unavailable extends NamedError('Unavailable') {
  readonly transient = true;
}

/** Observable log of the call once, as Effect does, example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  let calls = 0;
  // Without the option, a failure marked transient is tried again.
  const once = airlock({ classify: () => new Unavailable(), retryOnError: false });
  const outcome = await run(
    once(async () => {
      calls += 1;
      panic(new ServiceDown({ message: 'down' }));
    }),
  );
  return [`outcome:${outcome.kind}`, `calls:${String(calls)}`];
}
```

The run of `scenario()` gives this log: `outcome:failure`, `calls:1`

### dv-34

Effect keeps a failed build, so every later run gets the same failure. `wire` builds again on the next use, because one bad cold start should not break a warm process. The migration writes `onBuildFailure: 'keep'`, which is the old behaviour.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// A managed runtime keeps a failed layer build: every later run reports the same failure.
const runtime = ManagedRuntime.make(ConfigLive);
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/build-failure/after.ts`):

```ts
import { NamedError, op, run } from '@better-effect/core';
import { wire } from '@better-effect/wire';
import type { FactoryContext } from '@better-effect/wire';

class ConfigMissing extends NamedError('ConfigMissing') {}

/** Observable log of the keep or retry a failed build example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  let builds = 0;
  const readConfig = op<{ errors: ConfigMissing }>('readConfig')(async (c) => {
    builds += 1;
    if (builds === 1) return c.fail(new ConfigMissing());
    return 'ready';
  });
  const config = async (_deps: object, { use }: FactoryContext<ConfigMissing>) => use(readConfig);
  // The migration writes 'keep': like Effect, a failed build is reported again, not repeated.
  const kept = wire({ config }, { onBuildFailure: 'keep' });
  log.push(`kept:${(await run(kept)).kind}`);
  log.push(`kept:${(await run(kept)).kind}`);
  log.push(`builds:${String(builds)}`);
  builds = 0;
  // New code leaves the option out: the next use builds again.
  const retried = wire({ config });
  log.push(`retried:${(await run(retried)).kind}`);
  log.push(`retried:${(await run(retried)).kind}`);
  log.push(`builds:${String(builds)}`);
  return log;
}
```

The run of `scenario()` gives this log: `kept:failure`, `kept:failure`, `builds:1`, `retried:failure`, `retried:ok`, `builds:2`

### dv-35

Effect tells errors apart by a `_tag` field. Here the platform field `name` does it, so loggers and error trackers show it without extra work. Read the `kind` of a result first, then the `name` of its error; `recover` picks a handler by `name`.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// A tagged error is told apart by its _tag field, and catchTag picks the handler by that tag.
const user = Effect.catchTag(load(0), 'NotFound', () => Effect.succeed('guest'));
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/error-name/after.ts`):

```ts
import { NamedError, op, recover, run } from '@better-effect/core';

class NotFound extends NamedError('NotFound')<{ readonly id: number }> {}

const load = (id: number) =>
  op<{ errors: NotFound }>('load')(async (c) => {
    if (id <= 0) return c.fail(new NotFound({ id }));
    return 'user';
  });

/** Observable log of the tell errors apart by name example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  const missing = await run(load(0));
  // The kind says how the run ended; the name says which error it was.
  if (missing.kind === 'failure') log.push(`failure:${missing.error.name}`);
  const recovered = await run(recover(load(0), { NotFound: () => 'guest' }));
  if (recovered.kind === 'ok') log.push(`recovered:${recovered.value}`);
  return log;
}
```

The run of `scenario()` gives this log: `failure:NotFound`, `recovered:guest`

### dv-36

Effect has a runner that rejects with a wrapped error. Here `run` never rejects, and `unwrap` throws the original error where a caller needs a rejection. Use it only at an edge, such as a route handler: inside an op it would turn a typed failure into a defect.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// The rejecting runner turns a typed failure into a rejected promise with a wrapped error.
const handler = (amount: number) => Effect.runPromise(charge(amount));
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/unwrap-edge/after.ts`):

```ts
import { NamedError, op, run, unwrap } from '@better-effect/core';

class Declined extends NamedError('Declined') {}

const charge = (amount: number) =>
  op<{ errors: Declined }>('charge')(async (c) => {
    if (amount <= 0) return c.fail(new Declined());
    return amount;
  });

// An edge: the framework that calls this handler expects a rejected promise on failure.
const handler = async (amount: number): Promise<number> => unwrap(await run(charge(amount)));

/** Observable log of the reject at the edge example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  log.push(`value:${String(await handler(5))}`);
  try {
    await handler(0);
  } catch (error) {
    log.push(`rejected:${String(error instanceof Declined)}`);
  }
  return log;
}
```

The run of `scenario()` gives this log: `value:5`, `rejected:true`

### dv-37

In Effect, only a function made with the traced helper has a name in traces. Here every op gets its name where it is defined, so each trace and report can name it. The migration takes the name from the helper or from the variable.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// Only a function made with the traced helper has a name in traces.
const loadUser = Effect.fn('loadUser')(function* () { return 'ada'; });
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/named-op/after.ts`):

```ts
import { op, run } from '@better-effect/core';

const loadUser = op('loadUser')(async () => 'ada');

/** Observable log of the name an op where it is defined example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [`name:${loadUser.name}`];
  const outcome = await run(loadUser);
  if (outcome.kind === 'ok') log.push(`value:${outcome.value}`);
  return log;
}
```

The run of `scenario()` gives this log: `name:loadUser`, `value:ada`

### dv-38

Effect retries a timed-out call without asking whether a second call is safe. Here the compiler asks: after a timeout, the first call may have done its work already. Mark the op with `idempotent` only when a second call does no harm. The migration marks an op that Effect retried and lists it in the report for your review.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// Nothing says whether a second call is safe after the first one ran out of time.
const row = Effect.retry(Effect.timeout(read, '50 millis'), { times: 1 });
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/idempotent-retry/after.ts`):

```ts
import { idempotent, op, run, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import { fakeClock } from '@better-effect/test';

/** Observable log of the mark an op as safe to repeat example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const clock = fakeClock();
  const log: string[] = [];
  let calls = 0;
  const read = op('read')(async (c) => {
    calls += 1;
    if (calls === 1) await c.sleep(1000);
    return 'row';
  });
  // @ts-expect-error -- a timed-out op without the mark cannot be retried
  const unmarked = retry(timeout(read, 50), { times: 1 });
  log.push(`unmarked:${typeof unmarked}`);
  // The mark is a promise by the author: a second call does no harm.
  const pending = run(retry(timeout(idempotent(read), 50), { times: 1 }), {}, { clock });
  // Let the run start its timeout before the virtual time moves.
  await clock.advance(0);
  await clock.advance(50);
  const outcome = await pending;
  log.push(`calls:${String(calls)}`);
  if (outcome.kind === 'ok') log.push(`value:${outcome.value}`);
  return log;
}
```

The run of `scenario()` gives this log: `unmarked:function`, `calls:2`, `value:row`

## retired

These names no longer exist. A finding that mentions one means the old spelling was left behind.

<!-- generated:retired -->
These names no longer exist and have no replacement under the same name:

- `runOrThrow`
- `fromPromise`
<!-- /generated:retired -->

## fallbacks

A fallback is used per site, only where the type checker cannot see through the code. It compiles, and the report lists it.

- F1: an airlock around the original library, when a package wrapped a third-party library and its own default cannot be applied. The same underlying library does the work, only the typed-error layer is regenerated.
- F2: typed widening. When a failure type is unknown, the op declares `UnknownFailure` with an explicit union.
- F3: a clean-room shim in `src/migrated/` for an old primitive that has no counterpart, written from our own behaviour description.

## best-practices

Follow these practices after running `better-effect upgrade`.

1. **Keep the bridge short.** The bridge is temporary code that connects migrated files to files that still use the old library. Migrate leaf modules first and providers before consumers. Do not build a new feature on a call through the bridge; the bridge is there to be deleted.
2. **Modernize one default at a time.** The codemod writes the old behaviour out, so keep those options until the tests are green, then change one in a separate commit. `all`, `race` and the airlock retry are decided defaults (DL-54, DL-59), but removing an explicit option is still a behaviour change: tests green before and after. Delete `retryOnError: false` airlock by airlock, only where the call is known safe to repeat, after an explicit safety review of that airlock and with tests green before and after. Without the option the airlock uses the default `isTransient` and retries a failure whose `transient` property is `true`; no lint rule checks that choice for you, so the review is yours.
3. **Review generated recipes and rewritten tests.** A generated recipe is your code from the first commit: read `airlocks/main.ts` and the handler recipes once (exit codes, shutdown order, the defect report to the platform's error channel). A test the polish loop rewrote needs the same review as production code: check that it still fails when the behaviour it guards is broken, and never accept a weakened assertion.
4. **Run the old clients' contract tests.** The low-confidence groups touch wire formats (RPC, AI parts, protobuf). Run the old clients' contract tests against the migrated server before merging. Search logs and client code for `_tag` too, because the codemod cannot see another repository.
5. **Read the polish report first.** Start from the report, not the diff: read `Fallbacks` and `Marked idempotent, not proven` first. Under `Files`, look for `SP-35` in the `Rules` column. It marks a schema check that can throw. If the check throws after migration, the exception becomes a defect instead of a validation issue. Review the polish loop's diff apart from the codemod's, one batch at a time, like a pull request from a colleague.

# Sections by mapping group

Every group of the mapping table has a section below; findings link here.

## running

Running an op and reading the result. Effect has several runners: one rejects when the program fails, one hands back an exit value, one runs synchronously. Here there is exactly one runner, `run(op, deps, { signal })`. It never rejects. It resolves an outcome that you read by its `kind`: `ok`, `failure` (a typed error, in `error`), `defect` (something thrown that nobody declared) or `aborted`. At the edge of an application, where the caller needs a rejection, check the kind and throw the original error yourself. In a test, use `assertOk` from `@better-effect/test`.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled; Effect is not a dependency here).
// A program is an Effect value; it is run with a runtime and failure is read from an Exit.
const lookup = (id: number) =>
  id > 0 ? Effect.succeed(id * 7) : Effect.fail(new NotFound({ id }));
const good = await Effect.runPromiseExit(lookup(6));   // Exit.isSuccess(good) -> value 42
const bad = await Effect.runPromiseExit(lookup(0));    // Exit.isFailure(bad) -> NotFound
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/runners/after.ts`):

```ts
import { NamedError, op, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';

class NotFound extends NamedError('not-found')<{ readonly id: number }> {}

// A body is a native async function; a typed failure is raised through the context.
const lookup = (id: number) =>
  op<{ errors: NotFound }>('lookup')(async (c) => {
    if (id <= 0) return c.fail(new NotFound({ id }));
    return id * 7;
  });

// run never rejects: it resolves a Result that is read by its `kind`.
function describe(outcome: Result<number, NotFound>): string {
  if (outcome.kind === 'ok') return `ok:${String(outcome.value)}`;
  if (outcome.kind === 'failure') return `err:${outcome.error.name}`;
  return outcome.kind;
}

/** Observable log of the run an op and read its kind example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  return [describe(await run(lookup(6))), describe(await run(lookup(0)))];
}
```

The run of `scenario()` gives this log: `ok:42`, `err:not-found`

Tests of the `@effect/vitest` plugin become plain tests of `vitest`. `it.effect('title', () => program)` becomes `it('title', async () => { … })`, which makes its own `const clock = fakeClock()` and holds `assertOk(await run(program, {}, { clock }))`. `it.live` gets the same body with no clock, so it keeps the real clock. `skip`, `only`, `fails`, `skipIf` and `runIf` stay, and `each` becomes `for`. A form with no automatic rewrite stays and is reported: a suite (`it.layer`, `layer`), a property test (`it.prop`), `flakyTest`, `makeMethods`, or a hook that gives back a value. Write it with `it` and the hooks of `vitest`, and build the deps of a suite in `beforeAll` and dispose of them in `afterAll`. A `TestClock` call outside the test that owns the clock is reported too: pass the clock into that program by hand.

## promise-interop

Promise APIs and the airlock. A call that returns a promise and may throw anything goes through an airlock: `airlock({ classify })` gives you a function that wraps a call into an op. `classify` turns whatever was thrown into one typed error. The call gets the run's own abort signal, so cancelling the run reaches the library. An airlock retries a failure whose class declares `readonly transient = true`; `retryOnError: false` turns that off, which a database client keeps (preserved behaviour SP-09, SP-12), and migrated calls carry it. When the retries run out, the airlock returns the last classified failure through the typed channel, so `recover` can handle it. When a site has no mapper at all, widen to the generated `UnknownFailure` (fallback F2).

The `recommended` and `migrate-from-effect` presets accept an airlock in any file. The `strict` preset asks for a border folder: put the airlock in `airlocks/`, export the op from there and import it where it is used. For another layout, set `airlockDirs` of `airlock-at-edges`. In a monorepo, `upgrade` puts generated airlocks in the workspace library named by `init: airlocks`; set `"better-effect".init.layout` to `single-app` to keep them in `airlocks/`. A project that runs `strict` in its own lint config adds that library folder to `airlockDirs`.

For file reads, glob listings and paths from outside input, use the recipe in [File-system airlocks](file-system-airlocks.md).

For one database transaction, use the recipe in [SQL transaction airlocks](sql-transaction-airlocks.md).

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// A promise-returning call is lifted with tryPromise and a mapper for the thrown value.
const read = (key: string) =>
  Effect.tryPromise({ try: (signal) => store.get(key, { signal }), catch: (e) => new StoreError({ cause: e }) });
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/promise-interop/after.ts`):

```ts
import { NamedError, airlock, run } from '@better-effect/core';

class StoreError extends NamedError('store-error')<{ readonly cause: unknown }> {}

// One airlock per boundary: it maps whatever the promise API throws to a typed error.
const fromStore = airlock({ classify: (thrown) => new StoreError({ cause: thrown }) });

interface Store {
  get(key: string, options: { readonly signal: AbortSignal }): Promise<number>;
}

const read = (store: Store, key: string) => fromStore((signal) => store.get(key, { signal }));

function messageOf(error: StoreError): string {
  return error.cause instanceof Error ? error.cause.message : 'unknown';
}

/** Observable log of the wrap a promise api with an airlock example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  const good = await run(read({ get: () => Promise.resolve(5) }, 'a'));
  if (good.kind === 'ok') log.push(`value:${String(good.value)}`);
  const bad = await run(read({ get: () => Promise.reject(new Error('boom')) }, 'a'));
  if (bad.kind === 'failure') log.push(`err:${bad.error.name}:${messageOf(bad.error)}`);
  // The call receives the run's own signal, so cancelling the run reaches the store.
  let seen: AbortSignal | undefined;
  const hanging: Store = {
    get: (_key, { signal }) => {
      seen = signal;
      return new Promise<number>((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(signal.reason);
        });
      });
    },
  };
  const controller = new AbortController();
  const pending = run(read(hanging, 'a'), {}, { signal: controller.signal });
  controller.abort();
  await pending;
  log.push(`aborted:${String(seen?.aborted === true)}`);
  return log;
}
```

The run of `scenario()` gives this log: `value:5`, `err:store-error:boom`, `aborted:true`

## concurrency

Concurrency: all, race and any. Effect runs a list of programs one after another unless told otherwise. `all` here runs them in parallel, like `Promise.all`. The migration therefore writes `{ concurrency: 1 }` wherever the old call had no option, so the order stays as it was (SP-01). The old two-way race returned the first success; here `any` is the first success and `race` the first op to settle. Migrated code uses `any` for the old behaviour (SP-02). Losers are aborted and awaited in both.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// raceAll takes the first to finish, Effect.firstSuccessOf the first to succeed; the losers are interrupted.
const fastest = Effect.raceAll([slowMirror, fastMirror]);
const firstGood = Effect.firstSuccessOf([failingMirror, goodMirror]);
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/race-any/after.ts`):

```ts
import { NamedError, any, op, race, run } from '@better-effect/core';

class MirrorDown extends NamedError('mirror-down') {}

// An op that never finishes on its own: it only ends when the run aborts it.
function hang(name: string, aborted: string[]) {
  return op('hang')(async (c) => {
    await new Promise<never>((_resolve, reject) => {
      c.signal.addEventListener('abort', () => {
        aborted.push(name);
        reject(c.signal.reason);
      });
    });
    return name;
  });
}

const fast = op('fast')(async () => 'fast');
const down = op<{ errors: MirrorDown }>('down')(async (c) => c.fail(new MirrorDown()));
const second = op('second')(async () => 'second');

/** Observable log of the first success wins, losers are aborted example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const aborted: string[] = [];
  const log: string[] = [];
  // race: the first op to finish decides, whether it succeeded or failed.
  const raced = await run(race([hang('slow', aborted), fast]));
  if (raced.kind === 'ok') log.push(`race:${raced.value}`);
  // any: the first success decides; a failure before it is ignored.
  const picked = await run(any([down, second, hang('late', aborted)]));
  if (picked.kind === 'ok') log.push(`any:${picked.value}`);
  log.push(`losers-aborted:${String(aborted.includes('slow') && aborted.includes('late'))}`);
  return log;
}
```

The run of `scenario()` gives this log: `race:fast`, `any:second`, `losers-aborted:true`

For `Latch`, create a gate with `gate({ startOpen })`, call `open()` and `close()` directly, and use `if (g.closed) g.pulse()` for the old `release` behavior. Replace `await` with `await g.wait({ signal })` inside an op body. For `whenOpen`, wait with `await g.wait({ signal })` and then run the work, for example with `await use(work)`; a gate has no method that does both. If the file has no established import style, run `migrate-imports` with `migrate-concurrency` to add `gate` before applying the latch rewrite.

## timeout

Timeouts. `timeout(op, ms)` fails with a `Timeout` error that carries the limit in `ms`, or calls the `orElse` fallback when you give one. The work is aborted at the deadline. The old call waited for the work to finish cleaning up before it failed (SP-04); the migration keeps that through a small generated helper unless you choose the plain deadline. A retry around a timeout needs the `idempotent` mark (SP-17).

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// timeoutFail turns an overrun into a typed failure; the work is interrupted.
const guarded = Effect.timeoutFail(slowJob, { duration: '50 millis', onTimeout: () => new TimedOut() });
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/timeout/after.ts`):

```ts
import { op, run, timeout } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';

const quick = op('quick')(async () => 'ok');
const slow = op('slow')(async (c) => {
  await c.sleep(1000);
  return 'late';
});

/** Observable log of the give up after a limit example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const clock = fakeClock();
  const log: string[] = [];
  const done = await run(timeout(quick, 50), {}, { clock });
  if (done.kind === 'ok') log.push(`done:${done.value}`);
  // Time is virtual: the run waits on the fake clock, which the test moves.
  const guarded = run(timeout(slow, 50), {}, { clock });
  await clock.advance(50);
  const late = await guarded;
  if (late.kind === 'failure') log.push(`timeout:${String(late.error.ms)}`);
  return log;
}
```

The run of `scenario()` gives this log: `done:ok`, `timeout:50`

## resources

Resources and scope exit. A resource pairs an acquire op with a release function. `resource(acquire, release)` gives an op whose value is disposable: hold it with `await using` and the release runs on every exit, success or failure. Children started in a scope are aborted when the parent ends, and `scope(fn, { onExit: 'abort' })` states that out loud (SP-03). An uninterruptible region becomes `shield(op)` (SP-10).

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// acquireRelease pairs acquire with a release that runs on success, failure and interruption.
const conn = Effect.acquireRelease(openConnection, (c) => c.close());
const job = Effect.scoped(Effect.flatMap(conn, (c) => c.query('select 1')));
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/fork-scope/after.ts`):

```ts
import { NamedError, op, panic, resource, run } from '@better-effect/core';

class QueryError extends NamedError('QueryError')<{ readonly message: string }> {}

interface Connection {
  query(sql: string): string;
}

/** Observable log of the release a resource on every exit example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  const open = op('open')(async (): Promise<Connection> => {
    log.push('acquire');
    return { query: (sql) => sql };
  });
  // The release function runs when the held resource is disposed, on any exit.
  const connection = resource(open, () => {
    log.push('release');
  });
  const job = async (work: (c: Connection) => void): Promise<void> => {
    const opened = await run(connection);
    if (opened.kind !== 'ok') return;
    await using held = opened.value;
    work(held.value);
  };
  await job((c) => {
    c.query('select 1');
    log.push('use');
  });
  try {
    await job(() => {
      log.push('use-failed');
      panic(new QueryError({ message: 'boom' }));
    });
  } catch {
    // the failure is expected; the release already ran
  }
  return log;
}
```

The run of `scenario()` gives this log: `acquire`, `use`, `release`, `acquire`, `use-failed`, `release`

## retry

Retry. `retry(op, { times, delay | policy, retryOnError })`. The number is the count of extra tries: `times: 2` is three attempts at most. No wait is invented when the old code had none (SP-05). The retry package is `@better-effect/schedule`. Durations are plain milliseconds (SP-06). The migration turns a `while` predicate that compares the error's tag into class names, as in `retryOnError: 'Unavailable'`. A predicate that reads another field, such as a status, is reported: give the failures that are safe to retry a class of their own, and name that class.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// retry takes a Schedule: recurs(2) means two more tries after the first.
const resilient = Effect.retry(flakyCall, Schedule.recurs(2));
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/retry/after.ts`):

```ts
import { NamedError, op, run } from '@better-effect/core';
import { retry } from '@better-effect/schedule';

class Flaky extends NamedError('flaky')<{ readonly message: string }> {}

/** Observable log of the retry with a limit example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  // times: 2 means two more tries after the first, so three attempts at most.
  let calls = 0;
  const flaky = op<{ errors: Flaky }>('flaky')(async (c) => {
    calls += 1;
    if (calls < 3) return c.fail(new Flaky({ message: 'boom' }));
    return 'ok';
  });
  const recovered = await run(retry(flaky, { times: 2 }));
  log.push(`attempts:${String(calls)}`);
  if (recovered.kind === 'ok') log.push(`value:${recovered.value}`);
  calls = 0;
  const hopeless = op<{ errors: Flaky }>('hopeless')(async (c) => {
    calls += 1;
    return c.fail(new Flaky({ message: 'boom' }));
  });
  const gaveUp = await run(retry(hopeless, { times: 2 }));
  log.push(`attempts:${String(calls)}`);
  if (gaveUp.kind === 'failure') log.push(`gave-up:${gaveUp.error.message}`);
  return log;
}
```

The run of `scenario()` gives this log: `attempts:3`, `value:ok`, `attempts:3`, `gave-up:boom`

## cache-memo

Caching and memoising. `memo(factory, { key })` keeps the result of an op per key. Without `key`, one primitive argument is the key, and a factory with no arguments has the key `undefined`: its `ttl` callback receives `undefined`, so let that parameter's type infer, or write `MemoKey`. A factory with more arguments, or a non-primitive argument, names `key`. An explicit `key` also works on a factory with no arguments, and a `ttl` callback receives what `key` returned. A repeated key runs the function once, concurrent callers share one load, and a new key loads again. Options for time to live and capacity are in `MemoOptions`.

A batched request resolver becomes `batch(loader, { maxBatch, window })`. The loader gets the keys of one batch and returns one result for each key, in key order, so one failed key does not fail the others. `RequestResolver.batchN` gives `maxBatch`, `RequestResolver.setDelay` gives `window` in milliseconds, and `Effect.request(key, resolver)` becomes `resolver(key)`. The migration rewrites a `const` resolver from `RequestResolver.makeBatched` with one request type that completes each request in one `Effect.forEach`. It reports each other shape.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// Effect.cachedFunction memoises an effectful function; equal keys share one result.
const cachedLookup = await Effect.cachedFunction(lookupByKey);
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/cache-memo/after.ts`):

```ts
import { op, run } from '@better-effect/core';
import { memo } from '@better-effect/cache';

/** Observable log of the memoise a lookup by key example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  let calls = 0;
  // One primitive argument is its own key; equal keys share one stored result.
  const lookup = memo((_id: number) =>
    op('lookup')(async () => {
      calls += 1;
      return calls;
    }),
  );
  const show = async (label: string, id: number): Promise<void> => {
    const outcome = await run(lookup(id));
    if (outcome.kind === 'ok') log.push(`${label}:${String(outcome.value)}`);
  };
  await show('first', 1);
  await show('second', 1);
  log.push(`calls:${String(calls)}`);
  await show('other-key', 2);
  log.push(`calls:${String(calls)}`);
  return log;
}
```

The run of `scenario()` gives this log: `first:1`, `second:1`, `calls:1`, `other-key:2`, `calls:2`

## services-wire

Services and wire. Layers become a plain map of factories handed to `wire`. A factory reads the services it needs from its deps; the build follows that order, runs independent ones in parallel, and disposing the handle closes them in reverse order. The build is lazy: the first run of `app` builds, and a failed build is not kept (SP-14).

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// Services are Layers; a Layer is built in dependency order and its scope closes in reverse.
const Live = Layer.provide(HandlerLive, DbLive);
const out = await Effect.runPromise(Effect.provide(program, Live));
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/services-wire/after.ts`):

```ts
import { run } from '@better-effect/core';
import { wire } from '@better-effect/wire';

interface Db {
  query(): number;
}

/** Observable log of the wire services and dispose in reverse order example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  const disposed: string[] = [];
  // A factory asks for another by reading it from its deps; the build follows that order.
  const app = wire({
    db: () => {
      log.push('db:ready');
      return {
        query: () => 42,
        async [Symbol.asyncDispose]() {
          disposed.push('db');
        },
      };
    },
    handler: ({ db }: { readonly db: Db }) => ({
      answer: () => db.query(),
      async [Symbol.asyncDispose]() {
        disposed.push('handler');
      },
    }),
  });
  const built = await run(app);
  if (built.kind === 'ok') log.push(`handler:${String(built.value.handler.answer())}`);
  // Disposal runs in the reverse of the build order.
  await app[Symbol.asyncDispose]();
  log.push(`disposed:${disposed.join(',')}`);
  return log;
}
```

The run of `scenario()` gives this log: `db:ready`, `handler:42`, `disposed:handler,db`

## compensation-settle

Settling an op into a value. `settle(op)` turns every ending of an op into a value you can read by kind, and the settled op itself never fails. Use it where Effect code looked at an exit or caught a cause. A thrown value is a defect and stays one (SP-08); `instanceof` on a failure becomes a check on `name`.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// Effect.exit never fails: the outcome (success or Cause) becomes a plain value.
const outcome = await Effect.runPromise(Effect.exit(risky));
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/cause-settle/after.ts`):

```ts
import { NamedError, op, panic, run, settle } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';

class BrokenOperation extends NamedError('BrokenOperation')<{ readonly message: string }> {}

class Bad extends NamedError('bad') {}

const failing = op<{ errors: Bad }>('failing')(async (c) => c.fail(new Bad()));
const fine = op('fine')(async () => 1);
const broken = op('broken')(async (): Promise<number> => {
  panic(new BrokenOperation({ message: 'defect' }));
});

// settle turns every ending of an op into a value; the settled op itself cannot fail.
async function settled<A, E>(target: Op<A, E, object>): Promise<Result<A, E> | undefined> {
  const outer = await run(settle(target));
  return outer.kind === 'ok' ? outer.value : undefined;
}

function show(outcome: Result<number, Bad> | undefined): string {
  if (outcome?.kind === 'ok') return `ok:${String(outcome.value)}`;
  if (outcome?.kind === 'failure') return `err:${outcome.error.name}`;
  return outcome?.kind ?? 'none';
}

/** Observable log of the turn a failure into a value example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  log.push(`settled:${show(await settled(failing))}`);
  log.push(`settled:${show(await settled(fine))}`);
  let threw = false;
  let kind: string | undefined;
  try {
    kind = (await settled(broken))?.kind;
  } catch {
    threw = true;
  }
  log.push(`never-throws:${String(!threw && kind === 'defect')}`);
  return log;
}
```

The run of `scenario()` gives this log: `settled:err:bad`, `settled:ok:1`, `never-throws:true`

## time

Time and the fake clock. Code that needs the time or a pause asks the op context: `c.now()` and `c.sleep(ms)`. A test passes `fakeClock()` from `@better-effect/test` to `run`; the clock starts at 0 and only moves when the test calls `advance` or `setTime`, which also fires what is due.

Random numbers come from the op context too: `c.random()` gives a number from 0 up to, but not including, 1. A range is plain arithmetic: `Math.floor(c.random() * 6) + 1` is a whole number from 1 to 6. A test that fixed a seed passes `fakeRandom({ seed })` from `@better-effect/test` as the run option `random`. It draws other values than Effect did for the same seed, so update the expected values. Neither one is for security.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// TestClock replaces real time; adjust moves it and fires what is due.
await TestClock.adjust('1 seconds');
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/clock/after.ts`):

```ts
import { fakeClock } from '@better-effect/test';

/** Observable log of the control time in a test example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const log: string[] = [];
  // A fake clock starts at 0 and only moves when the test says so.
  const clock = fakeClock();
  log.push(`t0:${String(clock.now())}`);
  let fired = false;
  const sleeping = clock.sleep(1000).then(() => {
    fired = true;
  });
  await clock.advance(1000);
  await sleeping;
  log.push(`t1:${String(clock.now())}`);
  log.push(`fired:${String(fired)}`);
  return log;
}
```

The run of `scenario()` gives this log: `t0:0`, `t1:1000`, `fired:true`

## logging

Logging. There is no logger package. The op declares a small log port as a dep and the application provides it, so tests can read the lines. The log calls of Effect become calls on that port.

Before (Effect style, a sketch in plain text, not compiled):

```text
// Effect-style sketch (not compiled).
// Effect.logInfo and Effect.logError write through the current Logger.
const task = Effect.logInfo('started').pipe(Effect.zipRight(Effect.logError('failed', cause)));
```

After (real code, type-checked and run by the test suite; the example is `docs/migration/examples/logging/after.ts`):

```ts
import { NamedError, op, run } from '@better-effect/core';

// There is no logger package: the op asks for a small log port as a dep.
interface LogPort {
  info(message: string): void;
  error(message: string, cause: Error): void;
}

class Boom extends NamedError('boom')<{ readonly message: string }> {}

const risky = op<{ errors: Boom }>('risky')(async (c) => c.fail(new Boom({ message: 'boom' })));

const task = op<{ deps: { readonly log: LogPort } }>('task')(async (c) => {
  c.deps.log.info('started');
  const outcome = await run(risky);
  if (outcome.kind === 'failure') c.deps.log.error('failed', outcome.error);
});

/** Observable log of the structured log lines example, one line per step. */
export async function scenario(): Promise<readonly string[]> {
  const lines: string[] = [];
  const log: LogPort = {
    info: (message) => lines.push(`info:${message}`),
    error: (message, cause) => lines.push(`error:${message}:${cause.message}`),
  };
  await run(task, { log });
  return lines;
}
```

The run of `scenario()` gives this log: `info:started`, `error:failed:boom`

## generators

Generators. Generator-style programs (`Effect.gen`, `Effect.fn`) become `op` bodies written as native async functions. A sub-op is called with `c.use(sub)`; a typed failure is raised with `c.fail(error)`. Each op gets a name where it is defined (SP-15).

## combinators

Small combinators. Constructors such as succeed, sync and fail become a plain return or `c.fail` inside an op body; `map`, `mapError`, `tap` and `orElse` exist as functions on ops. Pipe chains are rewritten to calls or to `await` steps.

## error-handling

Error handling. Catch-all handlers become a typed `recover` or an explicit kind check after `run`. Making a failure fatal means throwing it, which is then a defect. Ignoring a failure is written out, not implied.

The text of a defect. `Cause.pretty(Cause.die(x))` becomes `x instanceof Error ? x.stack ?? x.message : String(x)`: an `Error` gives its stack, or its message when it has no stack, and any other value gives `String(x)`. When `x` is a call, the codemod reports it and changes nothing, because the new text reads `x` more than once: store the value in a `const` first, then write the same expression with that name.

## flip

Flip. Swapping the success and failure channels has no direct form. Use `settle` or `asResult` and read the kind, then build the op you need.

## recover

Recovering by name. Handlers picked by tag become `recover(op, { NotFound: handler })`, keyed by the error's `name` (SP-16). A handler key that names no declared error is a compile error.

## tagged-errors

Named errors. Error classes become `class NotFound extends NamedError('not-found')<{ id: number }> {}`; the tag is the error's `name`. A switch over `_tag` becomes a switch over `name`. Bytes that leave the process keep the old `_tag` key where a client depends on it (SP-16).

## runtime-lazy

Lazy runtimes. A managed runtime becomes a module-level `wire(...)` handle. Nothing is built until the first run, and the built value is kept for warm starts.

## pipe

Pipe. `pipe` chains are flattened. The helper itself lives in the platform, not in this library; the `no-pipe-chains` rule flags what is left.

## not-yet-covered

Not yet covered. Names in this group have no counterpart yet. The tool leaves a clear finding instead of guessing. Where a site cannot be rewritten, a fallback applies: F1 puts an airlock around the original library, F2 widens an untyped failure to `UnknownFailure`, F3 writes a small shim into `src/migrated/`. Each fallback compiles and is listed in the report.

# Rule sections

One heading per built rule of the preset migrate-from-effect, so the link in a finding resolves.

### rule-no-unsafe-transient

Retries stay on failures that are safe to repeat (G7). Severity: error. Fix: remove `retryOnError` to retry only the failures `isTransient` accepts.

### rule-transient-flag

Every failure class that an airlock `classify` can return declares `transient` itself or inherits it. Severity: error. Fix: Declare `readonly transient = true` in the class when a repeat is safe and may succeed, else `readonly transient = false`.

An airlock repeats a call by default when the failure is transient, and a class without the field silently means "not transient". The rule makes the author decide for each class. A `NamedError` class that declares the field must not also receive `transient` among its constructor fields: those fields are defined read-only, so the class field would throw.

A deadlock or serialization failure declares `readonly transient = false`, because repeating one statement of a lost transaction repeats half a transaction. The airlock around the whole transaction names it in `retryOnError`. A `retryOnError` list replaces the default, so an airlock that must also retry its transient failures writes `retryOnError: (failure) => isTransient(failure) || failure.name === 'Deadlock'`.

### rule-consistent-type-imports

Borrowed: a type-only name comes from import type (DL-166). Severity: error. Fix: Write a top-level `import type { Name }` statement; with ESLint, register the typescript-eslint plugin for `.ts` files.

The flat configs apply it to `.ts` files. ESLint needs the typescript-eslint plugin registered for those files, and rslint runs the rule only when the config lists `plugins: ['@typescript-eslint']`. The oxlint presets use the built-in `typescript/consistent-type-imports`.

### rule-explicit-return-type

Exported functions declare their return type, so op types stay visible. Severity: warn. Fix: Write the return type after the parameter list of this exported function, as in `function f(): T`.

With type information, `check --fix` writes the return type when all of these hold. The file is a TypeScript file. The type is made of primitives, literals, unions, arrays, tuples, type parameters and named types. Each name means the same type inside and outside the function. The function has no inferred type predicate. The type text has at most 80 characters. Write every other return type yourself: give an object type a named interface.

### rule-explicit-scope-exit

Scope exits are explicit after migration (DV-05). Severity: error. Fix: Pass `scope(fn, { onExit: 'abort' })`, which aborts the children still running, then waits for them.

### rule-forward-signal

Cancellable calls receive the run signal (G3). Severity: error. Fix: Add `{ signal }` to the call options (options go last).

The rule skips a call that `no-raw-library-call` reports: wrap that call in an airlock, and pass the signal inside the callback. When you set `allow` or `airlockDirs` on `no-raw-library-call`, give the same values to this rule as `noRawLibraryCall`. When you turn `no-raw-library-call` off, neither rule reports such a call in an op body.

### rule-check-signal-in-loops

Long loops can be cancelled (G5). Severity: warn. Fix: Add `signal.throwIfAborted()` in the loop body.

### rule-max-wrapper-depth

Wrappers nest at most two deep (QG-11). Severity: error. Fix: name the inner step as a `const`, then wrap that `const`.

### rule-migrate-cache

Caches become memoised factories. Severity: error. Fix: Use `memo(factory, { key, ttl, capacity })`; the TTL reads a Result (`result.kind`), not an Exit; see `#cache-memo`.

### rule-migrate-combinators

Map, tap and flatMap style combinators become ops. Severity: error. Fix: Use the data-first function (`map`, `tap`, `provide`, `orElse`); see `#combinators`.

### rule-migrate-concurrency

All, race, timeout and fork calls become their better-effect forms. Severity: error. Fix: Pass `concurrency` explicitly, where `1` keeps the old behaviour; see `#concurrency`.

### rule-migrate-error-handling

Catch, orElse and mapError calls become recover, orElse and mapError. Severity: error. Fix: Replace the Effect combinator with `recover`; see `#error-handling`.

### rule-migrate-gen

Effect generators become async op bodies and plain functions. Severity: error. Fix: Write `op<Spec>('loadUser')(async ({ use }) => ...)` with `await use(...)`, a named `Effect.fn` keeps its span string as the op name; see `#generators`.

### rule-migrate-imports

Effect imports are added, removed and reported. Severity: error. Fix: Import `{{name}}` from `{{source}}`.

### rule-migrate-logging

Effect log calls and logger layers become the declared logger dependency. Severity: error. Fix: Use the declared dependency `deps.log.info(message, fields)` of type `MigratedLogger`; see `#logging`.

A counter that a plain `const` holds becomes a counter of `@opentelemetry/api`: `Metric.counter('sent', { incremental: true })` becomes `metrics.getMeter('<package name>').createCounter('sent')`, and a counter without `incremental: true` becomes `createUpDownCounter`. Each `Metric.update` and `Metric.modify` in an op body becomes `sent.add(n)`, and the attributes of `Metric.withAttributes` become the second argument of `add`. `better-effect upgrade` adds `@opentelemetry/api` to `package.json` when it is missing.

A counter that is exported, passed on, read, or updated outside an op body keeps its text and gets one report. Write it by hand with the method that the report names: `createCounter` for a counter with `incremental: true`, and `createUpDownCounter` for each other counter, because Effect lets that one go down. An update of a metric from another file gets a report of its own. Write `add` for a counter, `record` with the new total for a gauge, and `record` for a histogram.

Three things change. The meter has the name of the nearest `package.json`, where Effect used the service name, so a dashboard that filters by scope needs the new name. Effect adds the attributes of the fiber context (`Metric.CurrentMetricAttributes`) to each update, and `add` does not, so pass those attributes to `add`. The counter records nothing until the app registers an OpenTelemetry SDK with a metric reader.

### rule-migrate-option

Effect Option becomes an optional value when its type excludes `undefined`, or a tagged `some`/`none` union when it may contain `undefined`. Severity: error. Fix: Use `T | undefined` when `T` excludes `undefined`; write `{ kind: 'some'; value: T } | { kind: 'none' }` when it includes it; see `#rule-migrate-option`.

The tagged union preserves a present `undefined` value. Update serializers and decoders at module boundaries when the representation changes, and compare with `undefined` or inspect `kind` instead of testing an Option value by truthiness.

A truthiness test in another file than the declaration is seen only while the types are still `Option`. After the rewrite to `T | undefined` the rule cannot tell the value from any other optional value, so check the truthiness tests of the importing files before you apply the fix to the declaration.

### rule-migrate-pipe

pipe chains become nested data-first calls. Severity: error. Fix: Write this `pipe` chain as nested data-first calls; see `#pipe`.

### rule-migrate-promise-interop

Promise lifters become inline airlock calls. Severity: error. Fix: Wrap the call once in an inline `airlock({ classify, retryOnError: false })` that names the failure; see `#promise-interop`.

### rule-migrate-resources

Acquire/release and ensuring become resource, await using and try/finally. Severity: error. Fix: Write `await using x = await use(resource(acquire, release))` and read the value as `x.value`; see `#resources`.

### rule-migrate-run

Effect run entry points become run and its result kinds. Severity: error. Fix: Write `unwrap(await run(op, deps))` where the caller relied on the rejection; see `#running`.

### rule-migrate-schedule

Retry and repeat schedules become retry and repeat options. Severity: error. Fix: Write `times`, `delay` and `retryOnError` in the retry options; see `#retry`.

### rule-migrate-schema

Effect Schema values become `zod/mini` values, and decoding becomes `decode(schema)(input)` from `@better-effect/schema`, an op that fails with `ParseError` (a flat `issues` list and a `message`). A transformation, class or brand has no automatic rewrite and gets a report entry (DL-104, DL-106, D-32). Severity: error. Fix: Write `z.object({ ... })` from `zod/mini`; see `#rule-migrate-schema`.

A tagged struct becomes a `z.object` whose first field is a `kind` literal, such as `z.object({ kind: z.literal('Circle'), radius: z.string() })`, and a tagged union becomes `z.discriminatedUnion('kind', [...])` (DL-118). A tagged schema that any code uses as a value (exported, decoded, encoded, passed to a function) keeps `_tag` and gets a report. The rewrite reaches only schemas that the file uses for their types. A schema that the rule cannot read, such as one with a computed tag or a spread field, is also reported. Code that reads `_tag` or calls `.make`, `.match` or `.cases` needs a change by hand.

A `Model.Class` is reported, keeps its text and has no automatic rewrite yet (DL-134). Write its four sibling schemas by hand: `User`, `UserInsert`, `UserUpdate` and `UserJson`. A field schema that is declared outside the class, such as `const id = Schema.String`, is still rewritten to its `zod/mini` form. The class then holds a zod value, so the type check fails there until you write the siblings.

### rule-migrate-services

Service classes, layers and runtimes become interfaces, factories and wire. Severity: error. Fix: Declare an interface and read it as `deps.<key>`; see `#services-wire`.

### rule-migrate-tagged-error

Tagged error and data classes become NamedError(tag) and plain classes. Severity: error. Fix: Write `class X extends NamedError('X')<Fields> {}` from `@better-effect/core`; see `#tagged-errors`.

### rule-migrate-time

Durations, sleeps and clocks become milliseconds, op context calls and fake clocks. Severity: error. Fix: Write the millisecond value, e.g. `5_000`; see `#time`.

### rule-name-your-ops

Ops have names in traces (QG-02). Severity: error. Fix: name it where it is defined, `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`; use `traced('name', x)` only for an extra span.

### rule-no-ambient-clock

Time and randomness come from the op context, and IDs from the `ids` dep (G2). Severity: warn. Fix: Replace the ambient call with `now()` for the time, `await sleep(ms)` for a wait and `random()` for a random number, all from the op context.

For crypto IDs and random bytes, declare `deps: { ids: IdSource }` on the op. Wire `cryptoIds` in the app and pass `fakeIds({ seed: 1 })` in tests.

### rule-no-ambient-deps

Ops declare every dependency they read (G2). Severity: warn. Fix: add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`.

### rule-no-catch-all-in-op

Defects stay defects (G6). Severity: error. Fix: use `recover` and list the error names you handle; let defects pass through.

### rule-no-detached-work

Work runs inside a structured scope (G5). Severity: error. Fix: Use `waitUntil(op)` on the op context so the app owns the work; where no op context exists, give `run` a `waitUntil` sink.

### rule-no-duration-string

Durations are numbers of milliseconds (CK-05, MR-04). Severity: error. Fix: Write the number of milliseconds, for example `5_000`.

### rule-no-effect-data-shape

Plain data replaces Effect data shapes (CK-05, MR-04). Severity: error. Fix: Use `T | undefined` for a missing value, a `Result` (`ok` / `err`) for success and failure, and `{ kind }` for your own variants.

### rule-no-effect-import

Migration is done when no Effect import remains (QG-03). Severity: error. Fix: Run `better-effect upgrade`.

### rule-no-empty

Borrowed: errors are handled, not dropped (G6). Severity: error. Fix: Handle the error: convert it with `recover`, keyed by error `name`.

The old rule id `no-empty-catch` no longer exists. A config line `@better-effect/no-empty-catch` switches to the core rule `no-empty` with `allowEmptyCatch: false`.

### rule-no-escaping-lease-value

Lease values stay inside the lease block (G4). Severity: warn. Fix: Keep every use of `lease.value` inside the lease block.

### rule-no-fail-without-return

A failure ends the op body (G1). Severity: error. Fix: Write `return fail(...)`.

### rule-no-floating-op

A dropped result loses its failure (G1). Severity: error. Fix: Put `await` in front of it.

### rule-no-floating-promises

Borrowed: promises are awaited or handled. Severity: error. Fix: Put `await` in front of the promise, and start a program with `runMain` from `@better-effect/core`.

### rule-no-floating-spawn

Spawned children have an owner (G5). Severity: error. Fix: Spawn only inside the `scope` callback and keep `s` local.

### rule-no-foreign-fail

Only an op's own fail ends that op as a failure (DL-333). Severity: error. Fix: Use this op's own `fail` and declare the error in this op's spec.

### rule-no-generator-ops

Op bodies are plain async functions (QG-11). Severity: error. Fix: Rewrite it as `async` with `await use(...)`.

### rule-no-generic-error

A created error carries a name to recover by (G1, DL-122). Severity: error. Fix: Declare `class X extends NamedError('X')<{ ... }> {}` in the same file, under a short name that says what went wrong, and `fail(new X(...))`; `new TypeError(...)` / `new AggregateError(...)` stay allowed, and tests are exempt.

### rule-no-hand-rolled-cache

A value cached with an age limit comes from `memo` (DL-34, QG-11). Severity: error. The rule reports an op that returns a member of an object only while another member of it is younger than the clock. A cache that other processes share, such as a file store, keeps an inline disable with a reason (DL-368). Fix: move the load into an op factory and wrap it in `memo` from `@better-effect/cache`: `const loadUser = memo((id: string) => fetchUser(id), { key: (id) => id, ttl: 60_000 })`, where `fetchUser` returns an op.

### rule-no-handle-in-op-body

Handles are created once, not per run (G7). Severity: warn. Fix: Create it once in a `wire` factory.

### rule-no-ignored-outcome

Settled outcomes are branched on kind (G6). Severity: warn. Fix: check `kind` of the result before you use the value.

### rule-no-instanceof-failure

Failures are compared by tag (G1). Severity: error. Fix: compare `e.name === 'Name'`.

### rule-no-instant-network-retry

Retries wait before the next attempt (DL-33). Severity: warn. Fix: Add `delay: <milliseconds>` to the retry options.

### rule-no-leaked-secret

Secrets are revealed only at the boundary. Severity: error. Fix: call `reveal` only at the last step, at the boundary that needs the raw value.

### rule-no-manual-release

Scopes release handles (G4). Severity: warn. Fix: Declare it with `await using` and let the scope release it.

### rule-no-mixed-breakers

A package uses one circuit breaker (DL-73, RP-17). Severity: error. The rule reports the second breaker source that a package imports: our `breaker` and a breaker library, or two breaker libraries. Fix: remove the import of `{{found}}` and wrap these calls with the breaker of `{{other}}`, so the package keeps one breaker.

### rule-no-mixed-rate-limiters

A package uses one rate limiter (DL-81, DL-88, RP-20). Severity: error. The rule reports the second rate limiter source that a package imports: our `limiter` and a limiter library, or two limiter libraries. Fix: remove the import of `{{found}}` and limit these calls with the rate limiter of `{{other}}`, so the package keeps one rate limiter.

### rule-no-misused-promises

Borrowed: promises are not used where a value is expected. Severity: error. Fix: Put `await` on the promise before the call.

### rule-no-namespace

Borrowed: namespaces are not erasable syntax. Severity: warn. Fix: Replace the `namespace` with a module.

### rule-no-nested-run

Sub-ops are called with use, not run (G2). Severity: error. Fix: Call the sub-op with `await use(sub)`.

### rule-no-nonexhaustive-switch

New failures never fall through a tag switch (G1). Severity: warn. Fix: add `default: return x satisfies never;`.

### rule-no-orphan-promise

Started promises have an owner (G3). Severity: error. Fix: Put `await` in front of it.

### rule-no-pipe-chains

Ops are built with named steps (QG-11). Severity: error. Fix: Write the steps as named `const`s and plain `await` calls.

### rule-no-platform-duplicate

Platform functions are used where they exist (QG-11, QG-14). Severity: error. Fix: use `{{platform}}`.

### rule-no-promise-all-in-op

Concurrency inside ops uses typed combinators (G5). Severity: warn. Fix: Use `await use(all([...]))`.

### rule-no-raw-library-call

Library promises inside ops go through an airlock (G1, G2). Severity: warn. Fix: Wrap it in the library's airlock so errors are typed and the signal is passed: create `airlocks/<lib>.ts` from the recipe in the agent guide.

The old id `no-raw-throwing-call` no longer exists. Change a config that names it to `no-raw-library-call`.

With type information, the rule skips a call only when its result type rules out `then`. A synchronous helper with an open object result is still reported. Wrap it in an airlock, or add its package to the `allow` option of the rule. When you set `allow` in the options object of this rule, such as `{ allow: ['zod'] }`, give the same value to `forward-signal` as `noRawLibraryCall`: `{ noRawLibraryCall: { allow: ['zod'] } }`. Then that rule still reports a call that does not receive the signal.

### rule-no-renamed-api

A public name that core has renamed is rewritten to its new name (DL-123). Severity: error. Fix: Write `{{to}}`.

### rule-no-result-in-factory

Factories return the dependency itself (G2). Severity: error. Fix: Use `fail` of the factory context to raise the failure instead of returning a `Result`.

### rule-no-retry-if

Failures are retried through `retryOnError`, values through `retryIf` (QG-12). The rule reads the types, so it runs only in ESLint with typescript-eslint and a project service; oxlint and rslint skip it. It renames the key only when the predicate accepts every error of the op and returns a boolean or a promise of one, and the options object writes `retryIf` once, has no `retryOnError`, and has no spread and no bracketed key that is not a string literal; otherwise it reports without a fix. A renamed string key keeps its quotes and brackets. Severity: error. Fix: Rename the key to `retryOnError`.

### rule-no-shared-op-state

Ops are re-runnable (G7). Severity: warn. Fix: keep the state in a `const` inside the op body.

### rule-no-signal-swallow

Aborts are not swallowed (G3). Severity: warn. Fix: Rethrow the abort in the handler with `if (signal.aborted) throw error;`.

### rule-no-suspicious-duration

Durations are written in milliseconds (QG-14). Severity: warn. Fix: Write the value in ms, for example `30_000`.

### rule-no-name-class-mismatch

A failure class and its tag agree (G1, QG-02). Severity: error. Fix: make the string given to `NamedError` equal to the class name.

### rule-no-throw-in-op

A throw in an op body is returned with `fail`, or ended with `unreachable()`; a `panic` of a declared failure is returned with `fail` (G1, DL-122). Severity: error. Fix: Return it with `return fail(new X(...))` for an expected failure; for a branch that cannot happen call `unreachable()`.

### rule-no-throwing-parse

Bad input is a typed failure (G1). Severity: warn. Fix: Use `await use(decode(schema)(input))` to get a typed `ParseError`.

### rule-no-traced-single-op

A named op is traced once, by its own span (DL-68, DL-232). Severity: warn (error in strict and migrate-from-effect). When the span name is computed by a call, the rule reports without a fix. For a call of a factory in the same file that returns only named ops, the rule offers an editor suggestion and no autofix. Fix: remove `withSpan`; the op name already gives you a span.

### rule-no-unannotated-factory

Wire factories are typed so the chain infers (G2). Severity: error. Fix: Add `satisfies Factories<AppDeps>` to the map.

### rule-no-unbounded-repeat

Repeats are bounded (G3). Severity: warn. Fix: Add `times` to the repeat options.

### rule-no-undeclared-use

A use() of an op with an undeclared failure or dep names what to declare (G1, DL-309). Severity: error. Fix: declare it in the `errors` of the op's spec.

### rule-no-underscore-tag

Errors are told apart by `name`, not `_tag` (DL-58). Severity: error. Fix: read `name` instead.

### rule-no-unfiltered-retry

Retries skip permanent failures (G1). Severity: warn. Fix: Add `retryOnError` with the names of the transient errors.

### rule-no-unmapped-failure

Every failure tag has a mapping entry (G1). Severity: error. Fix: remove the `as any` cast and add the missing tag entry to `failures`.

### rule-no-error-reporting-fields

Errors carry no reporting policy (DL-135). Severity: warn. Fix: remove the field and add the error to the `exitCode` map of process-main, kept complete with `satisfies`.

Choose the exit code and logging policy at the process boundary. Pass expected errors to `traced` there. Keep `transient` on the class for retry decisions.

### rule-no-unused-deps

An op declares only the deps its body reads (G2). Severity: warn. Fix: remove the dep from the `deps` of the spec.

### rule-no-use-in-stream-callback

Stream callbacks return ops (G3). Severity: warn. Fix: return the op instead of calling `use`.

### rule-no-wildcard-module-syntax

Imports and re-exports name what they take (DL-264). Severity: error. Fix: Import the names you use, as in `import { name } from '{{source}}'`, for example `import { z } from 'zod/mini'`.

### rule-no-wire-deps

A `wire()` result is the op, so `.deps` is removed (DL-221). Severity: error. Fix: replace `app.deps` with `app`.

### rule-no-zod-classic-in-mini

A file that uses `zod/mini` uses no classic zod import and no classic zod method (DL-104). Severity: error. Fix: use `import { z } from "zod/mini"` and function-form schemas such as `z.string().check(z.minLength(1))`; see `#rule-no-zod-classic-in-mini`.

### rule-prefer-zod-mini

A project that says it uses `zod/mini` imports zod only from `zod/mini` (DL-104). A project that keeps classic zod sets `validator: 'zod'`. Severity: warn. Fix: use `import { z } from "zod/mini"` and function-form schemas such as `z.string().check(z.minLength(1))`; see `#rule-prefer-zod-mini`.

### rule-race-semantics

`race` is the first to settle; use `any` for the first success (DV-11). Severity: warn. Fix: Use `any` for the first success; keep `race` only where the first to settle is meant.

### rule-bound-hard-deadlines

Hard-deadline edges cannot hang (G3). Severity: error. Fix: Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does.

### rule-no-undisposed-handle

Resources, leases and permits are released (G4). Severity: error. Fix: Use `await using x = ...` for a resource and a lease, and `using x = ...` for a permit.

### rule-no-duplicate-error-name

Failure tags identify one class (G1). Severity: error. Fix: rename one class; the `name` equals the class name.

### rule-unwrap-at-edges

`unwrap` belongs at edges, never inside an op (DL-62). Severity: error. Fix: write `await use(sub)` instead.

### rule-fallible-returns-result

A function that can fail says so in its return type, and airlock files return Results (DL-557). Severity: warn. Fix: declare `Result<T, E>` as the return type of `{{fn}}`

## offline-install

When the machine has no registry access, build the tarballs where there is access and carry them over.

1. On a connected machine run `pnpm nx run tools:pack`. It builds every publishable package and writes one tarball each into `artifacts/`, plus a `SHA256SUMS` file.
2. Copy the folder to the target machine and verify the checksums.
3. Install the tarballs, for example with `pnpm add ./artifacts/<package>.tgz`, then run `better-effect upgrade` as usual.

## pr55-worked-example

A worked example on a real service: a webhook router for a payment provider (a Lambda function, 1,192 source files in the type-check, 30 tests). The numbers are from the baseline measured before the migration, on Node 24.15.0 with pnpm 12.6.0 on an Apple M3 Max.

| measure | before | after |
|---|---|---|
| bundle, raw `dist/lambda.mjs` | 132,572 B | pending T-854 |
| bundle, minified | 80,069 B | pending T-854 |
| bundle, minified and gzip | 27,580 B | pending T-854 |
| bundle, minified and brotli | 24,880 B | pending T-854 |
| tests | 30 of 30 pass | pending T-854 |
| type-check, median check time | 0.28 s | pending T-854 |
| type-check, types / instantiations | 17,011 / 28,812 | pending T-854 |

Two notes. The minified size is the number to compare; the raw bundle is unmangled by configuration. The check time is not comparable with older figures from other machines and Node versions. The after column is filled once the migration of the router lands (T-854).
