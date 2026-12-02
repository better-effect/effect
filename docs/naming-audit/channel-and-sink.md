# Naming audit: Channel, Sink and ChannelSchema

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

64 rows: keep 62, revert-candidate 1, revert (decided by the owner) 0, unclear 1. Kinds: same-name 14, rename 2, shape-change 36, merged 12, split 0.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/Channel

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CHS-001 | [`Channel.fromEffect`](../migration/exports/effect/Channel.md#fromEffect) | async generator: `yield await use(op)` | shape-change | 1 | native async generator replaces the constructor; the op runs through `use` | DV-26 | keep |  |
| CHS-002 | [`Channel.fromEffectDone`](../migration/exports/effect/Channel.md#fromEffectDone) | `return await use(op)` in the generator | shape-change | 1 | generator return value replaces the done value | DV-26 | keep |  |
| CHS-003 | [`Channel.fromEffectDrain`](../migration/exports/effect/Channel.md#fromEffectDrain) | `await use(op)` in the generator, no `yield` | shape-change | 1 | native async generator replaces the constructor; the op runs through `use` | DV-26 | keep |  |
| CHS-004 | [`Channel.fromQueue`](../migration/exports/effect/Channel.md#fromQueue) | `for await` over a `@better-effect/sync` `channel` | shape-change | 1 | a channel receiver is an AsyncIterable; no conversion function | DL-34 | keep |  |
| CHS-005 | [`Channel.fromSubscription`](../migration/exports/effect/Channel.md#fromSubscription) | `for await` over a `topic` `Subscription` (page says `channel`) | shape-change | 1 | a subscription is AsyncIterable; page still says PubSub folds into `channel` | N-C10-02, Q-U-ROW-01 | keep |  |
| CHS-006 | [`Channel.fromPubSub`](../migration/exports/effect/Channel.md#fromPubSub) | `using sub = t.subscribe(); for await (…)` (page says `channel`) | shape-change | 1 | a subscription is AsyncIterable; page still says PubSub folds into `channel` | N-C10-02, Q-U-ROW-01 | keep |  |
| CHS-007 | [`Channel.fromSchedule`](../migration/exports/effect/Channel.md#fromSchedule) | async generator + schedule `Policy` + `sleep` | shape-change | 1 | native generator loop with a policy function | DV-26, D-12 | keep |  |
| CHS-008 | [`Channel.map`](../migration/exports/effect/Channel.md#map) | stream `map` | same-name | 1 | same name and meaning; also the TC39 iterator-helpers name | N-C08-05, DL-131 | keep |  |
| CHS-009 | [`Channel.mapEffect`](../migration/exports/effect/Channel.md#mapEffect) | `mapOp(src, f, { concurrency, use })` (spec); DL-131 says `map(f, { concurrency })` | rename | 4 | `Effect` is the upstream type name, ours is `Op`; DL-131 moved per-element async work to `map` with `concurrency` | N-C08-05, DL-131 | _unclear_ | Decide if DL-131 `map(f, { concurrency })` replaces `mapOp` (then mapEffect → `map`, rule 1) or `mapOp` stays (then two ways, DL-21) |
| CHS-010 | [`Channel.tap`](../migration/exports/effect/Channel.md#tap) | stream `tap` | same-name | 2 | same name and meaning | N-C08-05 | keep |  |
| CHS-011 | [`Channel.drain`](../migration/exports/effect/Channel.md#drain) | stream `drain` (returns an `Op`) | same-name | 2 | same name and meaning | N-C08-05 | keep |  |
| CHS-012 | [`Channel.schedule`](../migration/exports/effect/Channel.md#schedule) | async generator with `sleep` per element (page says `throttle` + policy) | shape-change | 1 | native generator loop; spec `throttle` has no policy option | DV-26 | keep |  |
| CHS-013 | [`Channel.filter`](../migration/exports/effect/Channel.md#filter) | stream `filter` | same-name | 1 | same name and meaning; also the TC39 iterator-helpers name | N-C08-05 | keep |  |
| CHS-014 | [`Channel.filterMap`](../migration/exports/effect/Channel.md#filterMap) | stream `filter` + `map` | shape-change | 1 | no Filter/Option type; compose platform-named `map` and `filter` | DL-21 | keep |  |
| CHS-015 | [`Channel.filterEffect`](../migration/exports/effect/Channel.md#filterEffect) | `mapOp` then `filter` | shape-change | 1 | async check per element via `mapOp`; `filter` stays sync | N-C08-05 | keep |  |
| CHS-016 | [`Channel.filterMapEffect`](../migration/exports/effect/Channel.md#filterMapEffect) | `mapOp` then `filter` | shape-change | 1 | compose `mapOp` and `filter`; `undefined` means drop | N-C08-05 | keep |  |
| CHS-017 | [`Channel.mapAccum`](../migration/exports/effect/Channel.md#mapAccum) | stream `scan` | merged | 2 | state-carrying map is `scan` (Effect's own name); outputs come from the state | N-C08-05, DL-21 | keep |  |
| CHS-018 | [`Channel.scan`](../migration/exports/effect/Channel.md#scan) | stream `scan` | same-name | 2 | same name and meaning (also RxJS) | N-C08-05 | keep |  |
| CHS-019 | [`Channel.scanEffect`](../migration/exports/effect/Channel.md#scanEffect) | stream `scan` with an async reducer | merged | 2 | one `scan` accepts a promise-returning reducer | N-C08-05, DL-21 | keep |  |
| CHS-020 | [`Channel.retry`](../migration/exports/effect/Channel.md#retry) | schedule `retry` around the consuming op | shape-change | 2 | retry wraps the op that opens and consumes; name kept | DL-33 | keep |  |
| CHS-021 | [`Channel.switchMap`](../migration/exports/effect/Channel.md#switchMap) | stream `switchMap` | same-name | 2 | same name and meaning (also RxJS) | N-C08-05, D-45 | keep |  |
| CHS-022 | [`Channel.mergeAll`](../migration/exports/effect/Channel.md#mergeAll) | `merge(streams, { concurrency })` | merged | 2 | one `merge` takes a list or a stream of streams | N-C08-05, DL-21 | keep |  |
| CHS-023 | [`Channel.HaltStrategy`](../migration/exports/effect/Channel.md#HaltStrategy) | option `until: "all" \| "first"` on `merge` | shape-change | 4 | strategy type became a merge option named for the end condition | N-C08-05 | keep |  |
| CHS-024 | [`Channel.merge`](../migration/exports/effect/Channel.md#merge) | stream `merge(streams, { concurrency })` | same-name | 2 | same name and meaning | N-C08-05 | keep |  |
| CHS-025 | [`Channel.mergeEffect`](../migration/exports/effect/Channel.md#mergeEffect) | `scope` + `group.spawn(op)` beside the loop | shape-change | 3 | side op lives in the consumer's scope; Rust `spawn` | DL-28 | keep |  |
| CHS-026 | [`Channel.splitLines`](../migration/exports/effect/Channel.md#splitLines) | stream `splitLines(src)` (page calls it a `TransformStream`) | same-name | 2 | same name and meaning | N-C08-05, N-C18-01 | keep |  |
| CHS-027 | [`Channel.buffer`](../migration/exports/effect/Channel.md#buffer) | stream `buffer(src, { capacity, overflow })` | same-name | 2 | same name and meaning | N-C08-05 | keep |  |
| CHS-028 | [`Channel.interruptWhen`](../migration/exports/effect/Channel.md#interruptWhen) | `takeUntil(src, signal)` | shape-change | 1 | interruption is replaced by the platform `AbortSignal` | N-C08-05, CC-02, PC-059, PC-102 | keep |  |
| CHS-029 | [`Channel.haltWhen`](../migration/exports/effect/Channel.md#haltWhen) | `takeUntil(src, signal)` | merged | 1 | both halt variants are `takeUntil` on an `AbortSignal` | N-C08-05, CC-02, PC-059 | keep |  |
| CHS-030 | [`Channel.withSpan`](../migration/exports/effect/Channel.md#withSpan) | otel `traced(name, op)` around the consuming op | shape-change | 4 | wrapping the consuming op is fine; `traced` replaces readable `withSpan` with no recorded reason | DV-23, DL-68 | **revert-candidate** | use `withSpan(name, op)` for the otel wrapper, or record why `traced` (decide on the effect/Effect withSpan row) |
| CHS-031 | [`Channel.runDrain`](../migration/exports/effect/Channel.md#runDrain) | stream `drain` (returns an `Op`) | merged | 2 | Effect's own `drain` name; `run` prefix dropped (core `run` is the edge runner) | N-C08-05, DL-27 | keep |  |
| CHS-032 | [`Channel.runForEach`](../migration/exports/effect/Channel.md#runForEach) | stream `forEach(src, f)` (returns an `Op`) | merged | 1 | platform `forEach` name; `run` prefix dropped | N-C08-05, DL-27 | keep |  |
| CHS-033 | [`Channel.runCollect`](../migration/exports/effect/Channel.md#runCollect) | stream `collect(src)` (returns `Op<T[]>`) | merged | 2 | Effect's Sink name and Rust's `collect`; `run` prefix dropped (core `run` is the edge runner) | N-C08-05, DL-27 | keep |  |
| CHS-034 | [`Channel.runIntoQueue`](../migration/exports/effect/Channel.md#runIntoQueue) | `for await` + `ch.send` into a `channel`, in a scope | shape-change | 3 | no operator; Rust `channel` with backpressure | DL-34 | keep |  |
| CHS-035 | [`Channel.toQueue`](../migration/exports/effect/Channel.md#toQueue) | `for await` + `ch.send` into a `channel`, in a scope | shape-change | 3 | no operator; Rust `channel` with backpressure | DL-34 | keep |  |
| CHS-036 | [`Channel.toPubSub`](../migration/exports/effect/Channel.md#toPubSub) | pump into a `topic` with `publish` (page says `channel`) | shape-change | 4 | operator dropped; `topic` name is judged under effect/PubSub; page still maps PubSub to `channel` | N-C10-02, Q-U-ROW-01 | keep |  |
| CHS-037 | [`Channel.runIntoPubSub`](../migration/exports/effect/Channel.md#runIntoPubSub) | `forEach(src, (x) => t.publish(x))` (page says `channel`) | shape-change | 4 | operator dropped; `topic` name is judged under effect/PubSub; page still maps PubSub to `channel` | N-C10-02, Q-U-ROW-01 | keep |  |

## effect/ChannelSchema

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CHS-038 | [`ChannelSchema.decode`](../migration/exports/effect/ChannelSchema.md#decode) | `mapOp(src, decode(schema), { use })` | shape-change | 2 | schema `decode` keeps its name; applied per element, no chunks | N-C08-05 | keep |  |
| CHS-039 | [`ChannelSchema.decodeUnknown`](../migration/exports/effect/ChannelSchema.md#decodeUnknown) | `mapOp(src, decode(schema), { use })` | merged | 2 | Standard Schema input is already `unknown`; one `decode` | DL-21 | keep |  |

## effect/Sink

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CHS-040 | [`Sink.Sink`](../migration/exports/effect/Sink.md#Sink) | terminal function `(src: AsyncIterable<T>) => Op`; bytes: `WritableStream` | shape-change | 1 | no Sink type; platform `WritableStream` for bytes | DV-26 | keep |  |
| CHS-041 | [`Sink.fromEffectEnd`](../migration/exports/effect/Sink.md#fromEffectEnd) | `await use(op)` | shape-change | 4 | no Sink type: the consuming op is an ordinary op, run with `use` | DV-26 | keep |  |
| CHS-042 | [`Sink.fromEffect`](../migration/exports/effect/Sink.md#fromEffect) | `await use(op)` | shape-change | 4 | no Sink type: the consuming op is an ordinary op, run with `use` | DV-26 | keep |  |
| CHS-043 | [`Sink.fromQueue`](../migration/exports/effect/Sink.md#fromQueue) | `forEach(src, (x) => ch.send(x, signal))` into a `channel` | shape-change | 3 | no Sink type; Rust `channel`, backpressure from awaiting `send` | DL-34 | keep |  |
| CHS-044 | [`Sink.fromPubSub`](../migration/exports/effect/Sink.md#fromPubSub) | `forEach(src, (x) => t.publish(x))` into a `topic` | shape-change | 4 | operator dropped; `topic` name is judged under effect/PubSub | N-C10-02 | keep |  |
| CHS-045 | [`Sink.fail`](../migration/exports/effect/Sink.md#fail) | core `fail` in the consuming op | shape-change | 2 | no Sink type; the consuming op fails; name kept | DV-26 | keep |  |
| CHS-046 | [`Sink.failSync`](../migration/exports/effect/Sink.md#failSync) | core `fail` | merged | 2 | no lazy twin; one `fail` | DL-21 | keep |  |
| CHS-047 | [`Sink.drain`](../migration/exports/effect/Sink.md#drain) | stream `drain` (returns an `Op`) | same-name | 2 | same name and meaning | N-C08-05 | keep |  |
| CHS-048 | [`Sink.mapInput`](../migration/exports/effect/Sink.md#mapInput) | `map` the stream before the terminal | shape-change | 1 | no Sink type; map the source with platform-named `map` | N-C08-05 | keep |  |
| CHS-049 | [`Sink.mapInputEffect`](../migration/exports/effect/Sink.md#mapInputEffect) | `mapOp` the stream before the terminal | shape-change | 4 | no Sink type; map the source with `mapOp` | N-C08-05 | keep |  |
| CHS-050 | [`Sink.mapInputArray`](../migration/exports/effect/Sink.md#mapInputArray) | `map` (over `chunk` for arrays) before the terminal | shape-change | 1 | no implicit chunks; explicit grouping then `map` | N-C08-05, D-45 | keep |  |
| CHS-051 | [`Sink.mapInputArrayEffect`](../migration/exports/effect/Sink.md#mapInputArrayEffect) | `mapOp(chunk(src, { size }), g, { use })` | shape-change | 4 | no implicit chunks; explicit grouping then `mapOp` | N-C08-05, D-45 | keep |  |
| CHS-052 | [`Sink.mapEffectEnd`](../migration/exports/effect/Sink.md#mapEffectEnd) | chained `await use(…)` on the terminal's result | shape-change | 4 | no Sink type: the consuming op is an ordinary op, run with `use` | DV-26 | keep |  |
| CHS-053 | [`Sink.mapEffect`](../migration/exports/effect/Sink.md#mapEffect) | chained `await use(…)` on the terminal's result | shape-change | 4 | no Sink type: the consuming op is an ordinary op, run with `use` | DV-26 | keep |  |
| CHS-054 | [`Sink.mapError`](../migration/exports/effect/Sink.md#mapError) | core `mapError` on the consuming op | same-name | 2 | same name and meaning, applied to the op |  | keep |  |
| CHS-055 | [`Sink.collect`](../migration/exports/effect/Sink.md#collect) | stream `collect(src)` (returns `Op<T[]>`) | same-name | 2 | same name and meaning (also Rust); outside an op `Array.fromAsync` | N-C08-05 | keep |  |
| CHS-056 | [`Sink.forEach`](../migration/exports/effect/Sink.md#forEach) | stream `forEach(src, f)` (returns an `Op`) | same-name | 1 | same name and meaning; platform `forEach` | N-C08-05, DL-131 | keep |  |
| CHS-057 | [`Sink.forEachArray`](../migration/exports/effect/Sink.md#forEachArray) | `forEach(chunk(src, { size }), f)` (page says `batch(stream, 100)`) | merged | 1 | array variant is `forEach` over `chunk` | N-C08-05, D-45 | keep |  |
| CHS-058 | [`Sink.unwrap`](../migration/exports/effect/Sink.md#unwrap) | `const c = await use(choose); await use(c(src))` | shape-change | 4 | no Sink type: the consuming op is an ordinary op, run with `use` | DV-26 | keep |  |
| CHS-059 | [`Sink.provideContext`](../migration/exports/effect/Sink.md#provideContext) | core `provide(op, deps)` | merged | 2 | one `provide` takes a deps object; Effect's own `provide` name kept | DL-21 | keep |  |
| CHS-060 | [`Sink.provideService`](../migration/exports/effect/Sink.md#provideService) | core `provide(op, { dep })` | merged | 2 | one `provide` takes a deps object; Effect's own `provide` name kept | DL-21 | keep |  |
| CHS-061 | [`Sink.orElse`](../migration/exports/effect/Sink.md#orElse) | core `orElse` on the consuming op | same-name | 2 | same name and meaning, applied to the op |  | keep |  |
| CHS-062 | [`Sink.catchCause`](../migration/exports/effect/Sink.md#catchCause) | core `settle(op)` → four-kind result | shape-change | 1 | `Cause` is banned FP vocabulary; `settle` echoes `Promise.allSettled`; 4-kind outcome | DL-91, DL-27 | keep |  |
| CHS-063 | [`Sink.catch`](../migration/exports/effect/Sink.md#catch) | core `recover(op, { ErrorName: handler })` | rename | 4 | `catch` is a reserved word (unusable as a named import); handlers keyed by error `name` | DL-58, DV-35 | keep |  |
| CHS-064 | [`Sink.onExit`](../migration/exports/effect/Sink.md#onExit) | core `settle(op)` then act on `kind` | shape-change | 4 | `Exit` is banned FP vocabulary; `onExit` is taken by the `scope` option | DL-91, DL-28 | keep |  |

Inconsistencies found while auditing this group: 7, listed under "channel-and-sink" in the [inconsistency files](README.md#inconsistencies).
