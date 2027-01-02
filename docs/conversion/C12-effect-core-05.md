# Conversion bundle C12-effect-core-05 (C12-effect-core-05 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/Stream.md -->

# packages/effect/Stream → better-effect

Upstream purpose: The pull-based streaming type of the runtime: a description of a possibly infinite, possibly failing sequence of values with requirements, plus roughly 250 functions to create streams (from values, effects, queues, events, schedules, Web Streams), transform them (map, filter, scan, group, window, zip, merge, debounce, throttle), handle their errors, share them, and run them to a result.

Module disposition: package → `@better-effect/stream`: a small operator set over `AsyncIterable<T>` / `ReadableStream<T>` (`map`, `filter`, `tap`, `mapOp`, `scan`, `merge`, `switchMap`, `buffer`, `batch`, `throttle`, `takeUntil`, `splitLines`; terminals `collect`, `forEach`, `drain`), async generators for everything else

Package fate: see package summary

## Exports (249)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; `Symbol.asyncIterator in value` is the whole type test | Brands, unification and variance helpers of a type that does not exist |
| `TypeId` | const | `not-needed` | Nothing to write; `Symbol.asyncIterator in value` is the whole type test | Brands, unification and variance helpers of a type that does not exist |
| `Stream` | interface | `standard` | `AsyncIterable<T>` (or `ReadableStream<T>` for byte and Web-API sources) | No own stream type (DL-03) |
| `StreamUnify` | interface | `not-needed` | Nothing to write; `Symbol.asyncIterator in value` is the whole type test | Brands, unification and variance helpers of a type that does not exist |
| `StreamUnifyIgnore` | interface | `not-needed` | Nothing to write; `Symbol.asyncIterator in value` is the whole type test | Brands, unification and variance helpers of a type that does not exist |
| `StreamTypeLambda` | interface | `not-needed` | Nothing to write; `Symbol.asyncIterator in value` is the whole type test | Brands, unification and variance helpers of a type that does not exist |
| `Variance` | interface | `not-needed` | Nothing to write; `Symbol.asyncIterator in value` is the whole type test | Brands, unification and variance helpers of a type that does not exist |
| `VarianceStruct` | interface | `not-needed` | Nothing to write; `Symbol.asyncIterator in value` is the whole type test | Brands, unification and variance helpers of a type that does not exist |
| `Success` | type | `platform` | `type Item<S> = S extends AsyncIterable<infer T> ? T : never` | One conditional, where needed |
| `Error` | type | `open` | Today: the error type lives on the consuming op: `ErrorOf<typeof consume>` (N-C08-03). Q-C08-10 | A stream has no `E` parameter today |
| `Services` | type | `not-needed` | Nothing to write; `Deps<typeof consume>` on the op that consumes the stream | No requirements channel on streams (CC-03) |
| `isStream` | const | `platform` | `typeof x === "object" && x !== null && Symbol.asyncIterator in x` |  |
| `DefaultChunkSize` | const | `not-needed` | Nothing to write; Web Streams use `highWaterMark` where buffering is wanted | No implicit chunking |
| `HaltStrategy` | type | `package` | `merge([a, b], { until: "first" })` | Option of `@better-effect/stream` `merge`: `"all"` (default) or `"first"` |
| `fromChannel` | const | `not-needed` | Nothing to write; an `AsyncIterable` is already the source | No Channel layer under streams (batch C08) |
| `fromEffect` | const | `core` | `async function* () { yield await use(loadUser(id)); }` | `use` keeps the typed-failure rules of the enclosing op |
| `service` | const | `not-needed` | `deps.db` | Read the dep in the enclosing body (CC-03) |
| `serviceOption` | const | `not-needed` | `deps.cache` with the dep declared optional: `deps: { cache?: Cache }` | Optional dep is an optional property |
| `fromEffectDrain` | const | `core` | `await use(warmUp);` before the loop | An op that emits nothing is just an op |
| `fromEffectRepeat` | const | `core` | `async function* () { while (!signal.aborted) yield await use(poll); }` |  |
| `fromEffectSchedule` | const | `package` | `async function* () { for (let i = 0; ; i++) { yield await use(poll); const d = policy(i); if (d === undefined) return; await sleep(d); } }` | `policy` from `@better-effect/schedule`; ambient `sleep` Attempt numbering: ⚑ D-12 (user-owned, open); this recipe passes a 0-based index, the specs assume 1-based `attempt`. |
| `tick` | const | `core` | `async function* () { for (;;) { yield; await sleep(1000); } }` | Ambient `sleep`, so `fakeClock` controls it |
| `fromPull` | const | `not-needed` | `const it = src[Symbol.asyncIterator](); const { value, done } = await it.next()` | Pulling is the iterator protocol; no Channel or Pull layer (batches C08, C10) |
| `transformPull` | const | `not-needed` | `const it = src[Symbol.asyncIterator](); const { value, done } = await it.next()` | Pulling is the iterator protocol; no Channel or Pull layer (batches C08, C10) |
| `transformPullBracket` | const | `not-needed` | `const it = src[Symbol.asyncIterator](); const { value, done } = await it.next()` | Pulling is the iterator protocol; no Channel or Pull layer (batches C08, C10) |
| `toChannel` | const | `not-needed` | Nothing to write; pass the `AsyncIterable` itself | No Channel layer |
| `callback` | const | `standard` | `new ReadableStream<T>({ start(c) { source.on("data", (x) => c.enqueue(x)); source.on("end", () => c.close()); }, cancel() { source.destroy(); } })` | `c.desiredSize` gives backpressure; `cancel` is the cleanup hook |
| `empty` | const | `platform` | `[]` | Any iterable works with `for await` |
| `succeed` | const | `platform` | `[value]` |  |
| `make` | const | `platform` | `[a, b, c]` |  |
| `sync` | const | `platform` | `async function* () { yield compute(); }` | Evaluated when iteration starts |
| `suspend` | const | `platform` | `const lazy = async function* () { yield* open(); }` | A generator function is already lazy |
| `fail` | const | `open` | Today: the consuming op does `return fail(new SourceDown())`; a source that fails per element yields `Result<T, E>` values. Q-C08-10 | Typed stream failures are undecided |
| `failSync` | const | `open` | Today: same as `fail`: `return fail(makeError())` in the consuming op. Q-C08-10 | Typed stream failures are undecided |
| `failCause` | const | `platform` | `async function* () { throw defect; }` | Defects are throws; no Cause (DL-27) |
| `die` | const | `platform` | `async function* () { throw new Error("unreachable"); }` | Defect |
| `failCauseSync` | const | `platform` | `async function* () { throw makeDefect(); }` | Same |
| `fromIteratorSucceed` | const | `platform` | `Iterator.from(iterator)` | ES2025; or use the iterable it came from |
| `fromIterable` | const | `platform` | The iterable itself: `for await (const x of new Set([1, 2]))` | `ReadableStream.from(iterable)` when a stream object is needed |
| `fromIterableEffect` | const | `core` | `async function* () { yield* await use(loadRows); }` |  |
| `fromIterableEffectRepeat` | const | `core` | `async function* () { while (!signal.aborted) yield* await use(loadBatch); }` |  |
| `fromArray` | const | `platform` | The array itself |  |
| `fromArrayEffect` | const | `core` | `async function* () { yield* await use(loadRows); }` |  |
| `fromArrays` | const | `platform` | `[...first, ...second]` | Or `arrays.flat()` |
| `fromQueue` | const | `package` | `for await (const job of ch) …` | A `@better-effect/sync` `channel` is an `AsyncIterable`; ends when closed and drained |
| `fromPubSub` | const | `new-in-be` | `using sub = t.subscribe(); for await (const e of sub) …` | `topic` is N-C10-02 |
| `fromPubSubTake` | const | `not-needed` | `using sub = t.subscribe(); for await (const e of sub) …` | No `Take` envelope; closing the topic ends the loop |
| `fromReadableStream` | const | `standard` | `for await (const chunk of readable) …` | `ReadableStream` is async-iterable; `readable.values({ preventCancel: true })` to keep it open |
| `fromAsyncIterable` | const | `platform` | The async iterable itself | No conversion step |
| `fromSchedule` | const | `package` | `async function* () { for (let i = 0; ; i++) { const d = policy(i); if (d === undefined) return; await sleep(d); yield i; } }` | `policy` from `@better-effect/schedule` Attempt numbering: ⚑ D-12 (user-owned, open); this recipe passes a 0-based index, the specs assume 1-based `attempt`. |
| `fromSubscription` | const | `new-in-be` | `for await (const e of sub) …` | A subscription from `t.subscribe()` is a `Receiver<T>` (N-C10-02) |
| `EventListener` | interface | `platform` | `EventTarget` (or Node `EventEmitter`) | The platform interface |
| `fromEventListener` | const | `platform` | `for await (const [event] of on(target, "message", { signal })) …` | `on` from `node:events` accepts emitters and `EventTarget`; in browsers wrap `addEventListener(…, { signal })` in a `ReadableStream` |
| `unfold` | const | `platform` | `async function* () { let state = seed; for (;;) { const r = step(state); if (r === undefined) return; yield r[0]; state = r[1]; } }` | `await use(step(state))` when the step is an op |
| `paginate` | const | `core` | `async function* () { let cursor: string \| undefined; do { const page = await use(fetchPage(cursor)); yield* page.items; cursor = page.next; } while (cursor !== undefined); }` | The loop every API client writes |
| `iterate` | const | `platform` | `function* () { for (let x = seed; ; x = f(x)) yield x; }` |  |
| `range` | const | `platform` | `Array.from({ length: end - start + 1 }, (_, i) => start + i)` | A generator with a `for` loop when the range is large |
| `never` | const | `platform` | `async function* () { await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })); }` | Waits for the abort |
| `unwrap` | const | `core` | `async function* () { yield* await use(openStream); }` |  |
| `scoped` | const | `platform` | `async function* () { await using conn = await connect(); yield* conn.rows(); }` | Disposed on end, throw and early `return()` of the consumer (CC-05) |
| `map` | const | `package` | `map(src, (x) => x.id)` | `@better-effect/stream` (N-C08-05) |
| `as` | const | `package` | `map(src, () => value)` |  |
| `mapBoth` | const | `open` | Today: `map(src, onSuccess)` for values; `mapError(consume, onFailure)` on the consuming op. Q-C08-10 | The failure side is undecided |
| `mapArray` | const | `not-needed` | `map(batch(src, { size: 100 }), (xs) => f(xs))` | Array-chunk variant; elements travel one at a time, group explicitly with `batch` |
| `mapEffect` | const | `package` | `mapOp(src, (x) => enrich(x), { concurrency: 4 })` | `@better-effect/stream` (N-C08-05); runs an op per element |
| `flattenEffect` | const | `package` | `mapOp(ops, (sub) => sub, { concurrency: 4 })` | A stream of ops, run |
| `mapArrayEffect` | const | `not-needed` | `mapOp(batch(src, { size: 100 }), (xs) => saveAll(xs))` | Array-chunk variant; elements travel one at a time, group explicitly with `batch` |
| `result` | const | `open` | Today: `const r = await use(settle(consume)); if (r.kind === "failure") …` around the consuming op. Q-C08-10 | Per-element `Result` values are option (a) of the question |
| `tap` | const | `package` | `tap(src, (x) => metrics.seen(x))` | `@better-effect/stream` (N-C08-05) |
| `tapBoth` | const | `open` | Today: `tap(src, onElement)` for values; failures are observed on the consuming op. Q-C08-10 | Typed stream failures are undecided |
| `tapSink` | const | `package` | `tap(src, (x) => audit.write(x))` | A side consumer is a function called per element |
| `flatMap` | const | `platform` | `async function* () { for await (const x of src) yield* inner(x); }` | Sequential; concurrent form is `merge`. Not a better-effect name (CC-08) |
| `switchMap` | const | `package` | `switchMap(queries, (q) => search(q))` | `@better-effect/stream` (N-C08-05); aborts the previous inner stream |
| `flatten` | const | `platform` | `async function* () { for await (const inner of src) yield* inner; }` |  |
| `flattenArray` | const | `platform` | `async function* () { for await (const xs of src) yield* xs; }` |  |
| `drain` | const | `package` | `await use(drain(src))` | `@better-effect/stream` terminal (N-C08-05); or `for await (const _ of src) {}` |
| `drainFork` | const | `core` | `await scope(async (group) => { group.spawn(drain(background)); for await (const x of src) handle(x); }, { onExit: 'abort' })` | The side stream is aborted when the scope ends |
| `repeat` | const | `package` | `async function* () { for (let i = 0; ; i++) { yield* open(); const d = policy(i); if (d === undefined) return; await sleep(d); } }` | `policy` from `@better-effect/schedule`; `open` re-creates the source Attempt numbering: ⚑ D-12 (user-owned, open); this recipe passes a 0-based index, the specs assume 1-based `attempt`. |
| `schedule` | const | `core` | `async function* () { for await (const x of src) { await sleep(100); yield x; } }` | Fixed spacing; a policy function for variable delays; `throttle` to drop instead of delay (sleep before each element, as a fixed schedule waits before each; B-Stream-coreconc04-61) |
| `timeout` | const | `open` | Q-P03-02 (idle-timeout operator in `@better-effect/stream`?). Upstream ends the stream when no element arrives within the duration (idle limit). Today: race `it.next()` against `sleep(ms)` per element in a manual loop. `takeUntil(src, AbortSignal.timeout(ms))` is an overall deadline, a different thing Recommended (⚑ D-45 / Q-P03-02, not decided): `idleTimeout(src, ms, { orElse })`. | R-B: was `package` with an overall-deadline snippet; upstream semantics are per-element idle, which is exactly Q-P03-02 |
| `timeoutOrElse` | const | `open` | Q-P03-02. Today: the same per-element race; on idle, `yield* fallback` instead of ending Recommended (⚑ D-45 / Q-P03-02, not decided): `idleTimeout(src, ms, { orElse })`. | R-B: idle semantics as `timeout`; was `package` with an overall deadline |
| `repeatElements` | const | `platform` | `async function* () { for await (const x of src) for (let i = 0; i < n; i++) yield x; }` | With a policy: `await sleep(policy(i))` between repeats |
| `forever` | const | `platform` | `async function* () { while (!signal.aborted) yield* open(); }` |  |
| `flattenIterable` | const | `platform` | `async function* () { for await (const xs of src) yield* xs; }` |  |
| `flattenTake` | const | `not-needed` | `async function* () { for await (const xs of src) yield* xs; }` | No `Take` envelope; the end of the loop is the end |
| `concat` | const | `platform` | `async function* () { yield* a; yield* b; }` |  |
| `prepend` | const | `platform` | `async function* () { yield* head; yield* src; }` |  |
| `merge` | const | `package` | `merge([a, b])` | `@better-effect/stream` (N-C08-05) |
| `mergeEffect` | const | `core` | `await scope(async (group) => { group.spawn(heartbeat); for await (const x of src) handle(x); }, { onExit: 'abort' })` | The side op lives in the consumer's scope |
| `mergeResult` | const | `package` | `merge([map(a, (x) => ({ from: "a" as const, x })), map(b, (x) => ({ from: "b" as const, x }))])` | Tag with a discriminant instead of a Result |
| `mergeLeft` | const | `core` | `await scope(async (group) => { group.spawn(drain(b)); for await (const x of a) handle(x); }, { onExit: 'abort' })` | Right side runs for its effects only |
| `mergeRight` | const | `core` | `await scope(async (group) => { group.spawn(drain(a)); for await (const y of b) handle(y); }, { onExit: 'abort' })` |  |
| `mergeAll` | const | `package` | `merge(streams, { concurrency: 4 })` |  |
| `cross` | const | `platform` | `async function* () { const ys = await Array.fromAsync(b); for await (const x of a) for (const y of ys) yield [x, y] as const; }` | The right side is collected once |
| `crossWith` | const | `platform` | `async function* () { const ys = await Array.fromAsync(b); for await (const x of a) for (const y of ys) yield f(x, y); }` |  |
| `zipWith` | const | `platform` | `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done \|\| y.done) return; yield f(x.value, y.value); } }` | Ends with the shorter side |
| `zipWithArray` | const | `not-needed` | `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done \|\| y.done) return; yield f(x.value, y.value); } }` | Array-chunk variant; elements travel one at a time, group explicitly with `batch` |
| `zip` | const | `platform` | `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done \|\| y.done) return; yield [x.value, y.value] as const; } }` |  |
| `zipLeft` | const | `platform` | `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done \|\| y.done) return; yield x.value; } }` |  |
| `zipRight` | const | `platform` | `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done \|\| y.done) return; yield y.value; } }` |  |
| `zipFlatten` | const | `platform` | `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done \|\| y.done) return; yield [...x.value, y.value] as const; } }` |  |
| `zipWithIndex` | const | `platform` | `async function* () { let i = 0; for await (const x of src) yield [x, i++] as const; }` |  |
| `zipWithNext` | const | `platform` | `async function* () { let prev: T \| undefined, has = false; for await (const x of src) { if (has) yield [prev as T, x] as const; prev = x; has = true; } if (has) yield [prev as T, undefined] as const; }` |  |
| `zipWithPrevious` | const | `platform` | `async function* () { let prev: T \| undefined; for await (const x of src) { yield [prev, x] as const; prev = x; } }` |  |
| `zipWithPreviousAndNext` | const | `platform` | `async function* () { const w: T[] = []; for await (const x of src) { w.push(x); if (w.length === 2) yield [undefined, w[0], w[1]] as const; if (w.length === 3) { yield [w[0], w[1], w[2]] as const; w.shift(); } } if (w.length) yield [w.at(-2), w.at(-1), undefined] as const; }` | A three-element window |
| `zipLatestAll` | const | `package` | `async function* () { let x: A \| undefined, y: B \| undefined; for await (const m of merge([map(a, (v) => ({ a: v })), map(b, (v) => ({ b: v }))])) { if ("a" in m) x = m.a; else y = m.b; if (x !== undefined && y !== undefined) yield [x, y] as const; } }` | Uses `merge` and `map`; extend the state object for more inputs |
| `zipLatest` | const | `package` | `async function* () { let x: A \| undefined, y: B \| undefined; for await (const m of merge([map(a, (v) => ({ a: v })), map(b, (v) => ({ b: v }))])) { if ("a" in m) x = m.a; else y = m.b; if (x !== undefined && y !== undefined) yield [x, y] as const; } }` |  |
| `zipLatestWith` | const | `package` | `async function* () { let x: A \| undefined, y: B \| undefined; for await (const m of merge([map(a, (v) => ({ a: v })), map(b, (v) => ({ b: v }))])) { if ("a" in m) x = m.a; else y = m.b; if (x !== undefined && y !== undefined) yield f(x, y); } }` |  |
| `raceAll` | const | `platform` | `async function* () { const its = streams.map((st) => st[Symbol.asyncIterator]()); const win = await Promise.race(its.map((it, i) => it.next().then((r) => ({ r, i })))); its.forEach((it, i) => { if (i !== win.i) void it.return?.(); }); if (win.r.done) return; yield win.r.value; yield* { [Symbol.asyncIterator]: () => its[win.i] }; }` | First stream to produce wins; the others are closed |
| `race` | const | `platform` | The `raceAll` generator with `streams = [a, b]` | Same loop, two inputs |
| `filter` | const | `package` | `filter(src, (x) => x.active)` | `@better-effect/stream` (N-C08-05); type guards narrow |
| `filterMap` | const | `package` | `filter(map(src, parse), (x) => x !== undefined)` | `undefined` means "drop"; no Filter type |
| `filterEffect` | const | `package` | `map(filter(mapOp(src, async (x) => [x, await use(isAllowed(x))] as const), ([, ok]) => ok), ([x]) => x)` | Run the check per element, keep the passes |
| `filterMapEffect` | const | `package` | `filter(mapOp(src, (x) => tryEnrich(x)), (x) => x !== undefined)` |  |
| `partitionQueue` | const | `package` | `const pass = channel<T>({ capacity: 16 }), rest = channel<T>({ capacity: 16 }); group.spawn(forEach(src, (x) => (pred(x) ? pass : rest).send(x, signal)));` | Two `@better-effect/sync` channels; close both when the source ends |
| `partitionEffect` | const | `package` | The `partitionQueue` code with `(await use(check(x))) ? pass : rest` | Same, with an op as the test Early-stop rule: a side whose consumer stops closes its channel; the pump's `send` then resolves `false` and the item is dropped (⚑ D-48 close rule); a source failure fails the shared scope (⚑ D-06, open; S-stream-31). |
| `partition` | const | `package` | The `partitionQueue` code; each channel is the `AsyncIterable` for its side | For a finite source: `Object.groupBy(await Array.fromAsync(src), (x) => (pred(x) ? "pass" : "rest"))` Early-stop rule: a group or side whose consumer stops closes its channel; the pump's `send` then resolves `false` and the item is dropped (⚑ D-48 close rule); a source failure fails the shared scope, which aborts every consumer (⚑ D-06, open; S-stream-31). |
| `when` | const | `platform` | `cond ? src : []` |  |
| `peel` | const | `platform` | `const it = src[Symbol.asyncIterator](); const head = await it.next(); const rest = { [Symbol.asyncIterator]: () => it };` | Read a header, keep the rest |
| `buffer` | const | `package` | `buffer(src, { capacity: 16 })` | `@better-effect/stream` (N-C08-05); `overflow: "slide" \| "drop"` as for `channel` |
| `bufferArray` | const | `not-needed` | `buffer(src, { capacity: 16 })` | Array-chunk variant; elements travel one at a time, group explicitly with `batch` |
| `catchCause` | const | `platform` | `async function* () { try { yield* src; } catch (e) { yield* fallback(e); } }` | Defects are throws; no Cause (DL-27) |
| `catchDefect` | const | `platform` | `async function* () { try { yield* src; } catch (e) { yield* fallback(e); } }` | Defects are throws; no Cause (DL-27) |
| `tapCause` | const | `platform` | `async function* () { try { yield* src; } catch (e) { report(e); throw e; } }` | Defects are throws; no Cause (DL-27) |
| `catch` | re-export | `open` | Today: `recover(consume, { SourceDown: () => fallbackValue })` on the op that consumes the stream. Q-C08-10 | Typed stream failures are undecided |
| `tapError` | const | `open` | Today: `const r = await use(settle(consume)); if (r.kind === "failure") log(r.error);` around the consuming op. Q-C08-10 | Typed stream failures are undecided |
| `tapErrorTag` | const | `open` | Today: `if (r.kind === "failure" && r.error.name === "SourceDown") log(r.error)` after `settle(consume)`. Q-C08-10 | Typed stream failures are undecided |
| `tapDefect` | const | `platform` | `async function* () { try { yield* src; } catch (e) { report(e); throw e; } }` | Defects are throws; no Cause (DL-27) |
| `catchIf` | const | `open` | Today: `recover(consume, { SourceDown: (e) => (e.transient ? fallbackValue : fail(e)) })`. Q-C08-10 | Typed stream failures are undecided |
| `catchFilter` | const | `open` | Today: same as `catchIf`: decide inside the `recover` handler. Q-C08-10 | No Filter type |
| `catchTag` | const | `open` | Today: `recover(consume, { SourceDown: () => fallbackValue })`. Q-C08-10 | Typed stream failures are undecided |
| `catchTags` | const | `open` | Today: `recover(consume, { SourceDown: …, BadRow: … })`. Q-C08-10 | Typed stream failures are undecided |
| `catchReason` | const | `not-needed` | `switch (error.reason.name) { case "RateLimited": … }` inside the handler | Nested-reason helpers are a plain switch |
| `catchReasons` | const | `not-needed` | `switch (error.reason.name) { case "RateLimited": …; case "Expired": … }` inside the handler | Same |
| `unwrapReason` | const | `not-needed` | `mapError(consume, (e) => e.reason)` | Promote the nested union by mapping the error |
| `mapError` | const | `open` | Today: `mapError(consume, (e) => new ImportFailed({ cause: e }))` on the consuming op. Q-C08-10 | Typed stream failures are undecided |
| `catchCauseIf` | const | `platform` | `async function* () { try { yield* src; } catch (e) { if (!isRecoverable(e)) throw e; yield* fallback(e); } }` | Defects are throws; no Cause (DL-27) |
| `catchCauseFilter` | const | `platform` | `async function* () { try { yield* src; } catch (e) { if (!isRecoverable(e)) throw e; yield* fallback(e); } }` | Defects are throws; no Cause (DL-27) |
| `orElseIfEmpty` | const | `platform` | `async function* () { let seen = false; for await (const x of src) { seen = true; yield x; } if (!seen) yield* fallback; }` |  |
| `orElseSucceed` | const | `open` | Today: `recover(consume, { SourceDown: () => defaultValue })`. Q-C08-10 | Typed stream failures are undecided |
| `orDie` | const | `open` | Today: nothing to write under option (c): an undeclared failure cannot be raised; to turn a typed failure into a defect, `recover(consume, { SourceDown: (e) => { throw e; } })`. Q-C08-10 | Typed stream failures are undecided |
| `ignore` | const | `open` | Today: `recover(consume, { SourceDown: () => undefined })`. Q-C08-10 | Typed stream failures are undecided |
| `ignoreCause` | const | `platform` | `async function* () { try { yield* src; } catch (e) { /* swallowed on purpose */ } }` | Swallowing defects is rarely right; log at least |
| `retry` | const | `package` | `retry(consume, { times: 3, retryOnError: "SourceDown" })` | `@better-effect/schedule`, around the op that opens and consumes the stream; resume from a cursor in user code Note: `retry(consume, …)` restarts the whole consumption, so elements already emitted are emitted again; a resumable stream-level retry is a generator recipe (⚑ D-45 / Q-B-coreconc04-09). |
| `withExecutionPlan` | const | `new-in-be` | `fallback(consume, [{ deps: { model: primary }, times: 2 }, { deps: { model: backup } }])` | `@better-effect/schedule` `fallback` (N-C09-01), around the consuming op |
| `take` | const | `new-in-be` | `take(src, 10)` | N-C12-01; today: `async function* () { let n = 0; if (limit > 0) for await (const x of src) { yield x; if (++n >= limit) return; } }` |
| `limitBytes` | const | `platform` | `async function* () { let total = 0; for await (const chunk of src) { total += chunk.byteLength; if (total > limit) return; yield chunk; } }` | To reject instead: `return fail(new TooLarge())` in the consuming op |
| `takeRight` | const | `platform` | `(await Array.fromAsync(src)).slice(-n)` | Needs the whole stream; keep a ring of `n` for large inputs |
| `takeUntil` | const | `platform` | `async function* () { for await (const x of src) { yield x; if (pred(x)) return; } }` | Predicate form; `@better-effect/stream` `takeUntil(src, signal)` is the signal form (see notes) |
| `takeUntilEffect` | const | `core` | `async function* () { for await (const x of src) { yield x; if (await use(isLast(x))) return; } }` |  |
| `takeWhile` | const | `new-in-be` | `takeWhile(src, (x) => x.ts < cutoff)` | N-C12-01; today: `async function* () { for await (const x of src) { if (!pred(x)) return; yield x; } }` |
| `takeWhileFilter` | const | `new-in-be` | `map(takeWhile(map(src, parse), (r) => r !== undefined), (r) => r!)` | N-C12-01; no Filter type |
| `takeWhileEffect` | const | `core` | `async function* () { for await (const x of src) { if (!(await use(stillValid(x)))) return; yield x; } }` |  |
| `drop` | const | `platform` | `async function* () { let i = 0; for await (const x of src) if (i++ >= n) yield x; }` |  |
| `dropUntil` | const | `platform` | `async function* () { let on = false; for await (const x of src) { if (on) yield x; else if (pred(x)) on = true; } }` | The matching element itself is dropped |
| `dropUntilEffect` | const | `core` | `async function* () { let on = false; for await (const x of src) { if (on) yield x; else if (await use(isStart(x))) on = true; } }` |  |
| `dropWhile` | const | `platform` | `async function* () { let on = false; for await (const x of src) { on \|\|= !pred(x); if (on) yield x; } }` |  |
| `dropWhileFilter` | const | `platform` | `async function* () { let on = false; for await (const x of src) { on \|\|= parse(x) === undefined; if (on) yield x; } }` | No Filter type |
| `dropWhileEffect` | const | `core` | `async function* () { let on = false; for await (const x of src) { on \|\|= !(await use(isHeader(x))); if (on) yield x; } }` |  |
| `dropRight` | const | `platform` | `async function* () { const held: T[] = []; for await (const x of src) { held.push(x); if (held.length > n) yield held.shift() as T; } }` | Holds back the last `n` |
| `chunks` | const | `package` | `batch(src, { size: 100 })` | There are no underlying chunks to expose; group explicitly |
| `rechunk` | const | `package` | `batch(src, { size: 100 })` |  |
| `sliding` | const | `platform` | `async function* () { const w: T[] = []; for await (const x of src) { w.push(x); if (w.length > n) w.shift(); if (w.length === n) yield [...w]; } }` |  |
| `slidingSize` | const | `platform` | `async function* () { const w: T[] = []; let skip = 0; for await (const x of src) { w.push(x); if (w.length === size) { if (skip === 0) yield [...w]; skip = (skip + 1) % step; w.shift(); } } }` | Window `size`, advance `step` |
| `split` | const | `platform` | `async function* () { let group: T[] = []; for await (const x of src) { if (isDelimiter(x)) { if (group.length) yield group; group = []; } else group.push(x); } if (group.length) yield group; }` |  |
| `combine` | const | `not-needed` | Write the pull loop over two iterators directly (see the `zip` rows) | Low-level primitive behind zip and merge |
| `combineArray` | const | `not-needed` | Write the pull loop over two iterators directly (see the `zip` rows) | Array-chunk variant; elements travel one at a time, group explicitly with `batch` |
| `mapAccum` | const | `platform` | `async function* () { let state = initial; for await (const x of src) { const [next, out] = step(state, x); state = next; yield* out; } }` | Local state in a generator |
| `mapAccumArray` | const | `not-needed` | The `mapAccum` generator over `batch(src, { size })` | Array-chunk variant; elements travel one at a time, group explicitly with `batch` |
| `mapAccumEffect` | const | `core` | `async function* () { let state = initial; for await (const x of src) { const [next, out] = await use(step(state, x)); state = next; yield* out; } }` |  |
| `mapAccumArrayEffect` | const | `not-needed` | The `mapAccumEffect` generator over `batch(src, { size })` | Array-chunk variant; elements travel one at a time, group explicitly with `batch` |
| `scan` | const | `package` | `scan(src, (total, x) => total + x.amount, 0)` | `@better-effect/stream` (N-C08-05) |
| `scanEffect` | const | `package` | `scan(src, async (state, x) => await use(apply(state, x)), initial)` | Async reducer |
| `debounce` | const | `new-in-be` | `debounce(src, 300)` | N-C12-01; emits an element once no newer one arrived for 300 ms |
| `throttleEffect` | const | `package` | `throttle(src, { limit: 100, per: 1000, cost: (x) => x.tokens })` | Weighted form; the `cost` option is assumed |
| `throttle` | const | `package` | `throttle(src, { limit: 10, per: 1000 })` | `@better-effect/stream` (N-C08-05) |
| `grouped` | const | `package` | `batch(src, { size: 100 })` | `@better-effect/stream` (N-C08-05) |
| `groupedWithin` | const | `package` | `batch(src, { size: 100, maxWait: 50 })` | Emits on size or after 50 ms, whichever comes first |
| `groupBy` | const | `package` | `const groups = new Map<string, Channel<T>>(); for await (const x of src) { const k = await use(classify(x)); let ch = groups.get(k); if (!ch) { groups.set(k, ch = channel<T>({ capacity: 16 })); group.spawn(handleGroup(k, ch)); } await ch.send(x, signal); } for (const ch of groups.values()) ch.close();` | One `@better-effect/sync` channel and one scoped child per key Early-stop rule: a group or side whose consumer stops closes its channel; the pump's `send` then resolves `false` and the item is dropped (⚑ D-48 close rule); a source failure fails the shared scope, which aborts every consumer (⚑ D-06, open; S-stream-31). |
| `groupByKey` | const | `package` | The `groupBy` code with `const k = keyOf(x)` | For a finite source: `Map.groupBy(await Array.fromAsync(src), keyOf)` Early-stop rule: a group or side whose consumer stops closes its channel; the pump's `send` then resolves `false` and the item is dropped (⚑ D-48 close rule); a source failure fails the shared scope, which aborts every consumer (⚑ D-06, open; S-stream-31). |
| `groupAdjacentBy` | const | `platform` | `async function* () { let key: K \| undefined, group: T[] = []; for await (const x of src) { const k = keyOf(x); if (group.length && k !== key) { yield [key as K, group] as const; group = []; } key = k; group.push(x); } if (group.length) yield [key as K, group] as const; }` |  |
| `transduce` | const | `platform` | `async function* () { let acc = initial; for await (const x of src) { acc = step(acc, x); if (isComplete(acc)) { yield acc; acc = initial; } } yield acc; }` | A fold that emits and restarts; no Sink type (batch C11) |
| `aggregate` | const | `platform` | The `transduce` generator | Same loop; upstream runs it in the background |
| `aggregateWithin` | const | `package` | `map(batch(src, { size: 100, maxWait: 1000 }), summarize)` | Size-or-time grouping, then fold each group |
| `broadcastN` | const | `new-in-be` | `const t = topic<T>({ capacity: 16 }); group.spawn(forEach(src, (x) => t.publish(x, signal)));` then one `using sub = t.subscribe()` per consumer | `topic` (N-C10-02) inside a scope |
| `broadcast` | const | `new-in-be` | `const t = topic<T>({ capacity: 16 }); group.spawn(forEach(src, (x) => t.publish(x, signal)));` then one `using sub = t.subscribe()` per consumer | N-C10-02 |
| `share` | const | `new-in-be` | `const t = topic<T>({ capacity: 16 }); group.spawn(forEach(src, (x) => t.publish(x, signal)));` then one `using sub = t.subscribe()` per consumer | N-C10-02; `replay: 1` for late subscribers; start the pump on first subscribe with a `lazy()` handle |
| `pipeThroughChannel` | const | `standard` | `transform(src)` for a generator transform; `readable.pipeThrough(transformStream)` for Web Streams | A transform is a function over an iterable, or a `TransformStream` |
| `pipeThroughChannelOrFail` | const | `standard` | `readable.pipeThrough(transformStream)` | Same |
| `pipeThrough` | const | `not-needed` | `const it = src[Symbol.asyncIterator]();` consume what you need from `it`, pass `it` on | Sink leftovers do not exist; the iterator keeps its position |
| `collect` | const | `platform` | `async function* () { yield await Array.fromAsync(src); }` | One element: the whole array |
| `accumulate` | const | `package` | `scan(src, (all, x) => [...all, x], [] as T[])` |  |
| `changes` | const | `platform` | `async function* () { let has = false, prev: T \| undefined; for await (const x of src) { if (!has \|\| x !== prev) yield x; has = true; prev = x; } }` |  |
| `changesWith` | const | `platform` | `async function* () { let has = false, prev: T \| undefined; for await (const x of src) { if (!has \|\| !same(prev as T, x)) yield x; has = true; prev = x; } }` |  |
| `changesWithEffect` | const | `core` | `async function* () { let has = false, prev: T \| undefined; for await (const x of src) { if (!has \|\| !(await use(same(prev as T, x)))) yield x; has = true; prev = x; } }` |  |
| `decodeText` | const | `standard` | `readable.pipeThrough(new TextDecoderStream())` | Encoding Standard |
| `encodeText` | const | `standard` | `readable.pipeThrough(new TextEncoderStream())` | Encoding Standard |
| `splitLines` | const | `package` | `splitLines(text)` | `@better-effect/stream` (N-C08-05) |
| `intersperse` | const | `platform` | `async function* () { let first = true; for await (const x of src) { if (!first) yield separator; first = false; yield x; } }` |  |
| `intersperseAffixes` | const | `platform` | `async function* () { yield start; let first = true; for await (const x of src) { if (!first) yield middle; first = false; yield x; } yield end; }` |  |
| `interleave` | const | `platform` | `async function* () { const its = [a, b].map((st) => st[Symbol.asyncIterator]()); while (its.length) for (const it of [...its]) { const r = await it.next(); if (r.done) its.splice(its.indexOf(it), 1); else yield r.value; } }` | Alternates; continues with whichever side is left |
| `interleaveWith` | const | `platform` | `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for await (const left of chooser) { const r = await (left ? ia : ib).next(); if (!r.done) yield r.value; } }` | A boolean stream picks the side |
| `interruptWhen` | const | `package` | `const stop = new AbortController(); group.spawn(op<{}>('stopOnTrigger')(async ({ use }) => { await use(trigger); stop.abort(); })); for await (const x of takeUntil(src, stop.signal)) …` | `takeUntil` (N-C08-05); when you already have a signal, pass it directly takeUntil(src, signal) aborts the in-flight pull; finishing the current element first is the loop recipe (B-Stream-coreconc04-51/52). |
| `haltWhen` | const | `package` | `takeUntil(src, stop.signal)`; finish the current element first: `for await (const x of src) { yield x; if (stop.signal.aborted) return }` | `takeUntil(src, signal)` aborts the in-flight pull; the loop above is the variant that lets the current element finish (two upstream meanings; B-Stream-coreconc04-51/52) |
| `onExit` | const | `platform` | `async function* () { let ok = false; try { yield* src; ok = true; } finally { await cleanup(ok); } }` |  |
| `onError` | const | `platform` | `async function* () { try { yield* src; } catch (e) { await cleanup(e); throw e; } }` |  |
| `onStart` | const | `platform` | `async function* () { await announce(); yield* src; }` | Code before the first `yield` |
| `onFirst` | const | `platform` | `async function* () { let first = true; for await (const x of src) { if (first) { first = false; await greet(x); } yield x; } }` |  |
| `onEnd` | const | `platform` | `async function* () { yield* src; await finish(); }` | Runs only on normal completion |
| `ensuring` | const | `platform` | `async function* () { try { yield* src; } finally { await cleanup(); } }` | Runs on end, throw and early `return()` |
| `provide` | const | `not-needed` | Nothing to write; the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `provideContext` | const | `not-needed` | Nothing to write; the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `provideService` | const | `not-needed` | Nothing to write; the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `provideServiceEffect` | const | `not-needed` | Nothing to write; the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `updateContext` | const | `not-needed` | Nothing to write; the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `updateService` | const | `not-needed` | Nothing to write; the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `withSpan` | const | `package` | `traced("import.users", consume)` | `@better-effect/opentelemetry`, around the op that consumes the stream: one span per consumption |
| `Do` | const | `not-needed` | `const a = await use(loadA); const b = f(a);` inside the generator | Do-notation; local `const` in a generator |
| `let` | re-export | `not-needed` | `const a = await use(loadA); const b = f(a);` inside the generator | Do-notation; local `const` in a generator |
| `bind` | const | `not-needed` | `const a = await use(loadA); const b = f(a);` inside the generator | Do-notation; local `const` in a generator |
| `bindEffect` | const | `not-needed` | `const a = await use(loadA); const b = f(a);` inside the generator | Do-notation; local `const` in a generator |
| `bindTo` | const | `not-needed` | `const a = await use(loadA); const b = f(a);` inside the generator | Do-notation; local `const` in a generator |
| `run` | const | `package` | `await use(consume(src))` where `const consume = (src: AsyncIterable<T>) => op<{…}>('consume')(async () => { … })` | A consumer is a function from an iterable to an op (see Sink, batch C11) |
| `runCollect` | const | `package` | `const items = await use(collect(src))` | `@better-effect/stream` terminal (N-C08-05); or `await Array.fromAsync(src)` |
| `runCount` | const | `platform` | `let n = 0; for await (const _ of src) n++;` |  |
| `runSum` | const | `platform` | `let sum = 0; for await (const x of src) sum += x;` |  |
| `runFold` | const | `platform` | `let acc = initial; for await (const x of src) acc = f(acc, x);` |  |
| `runFoldEffect` | const | `core` | `let acc = initial; for await (const x of src) acc = await use(step(acc, x));` |  |
| `runHead` | const | `platform` | `let head: T \| undefined; for await (const x of src) { head = x; break; }` | `break` closes the source |
| `runLast` | const | `platform` | `let last: T \| undefined; for await (const x of src) last = x;` |  |
| `runForEach` | const | `package` | `await use(forEach(src, (x) => use(save(x))))` | `@better-effect/stream` terminal (N-C08-05); or a `for await` loop in the body The op form of the callback is ⚑ Q-API-stream-01 / D-06 (open) and is not applied here. |
| `runForEachWhile` | const | `platform` | `for await (const x of src) { if (!(await use(handle(x)))) break; }` | `break` calls the iterator's `return()` |
| `runForEachArray` | const | `package` | `await use(forEach(batch(src, { size: 100 }), (xs) => use(saveAll(xs))))` |  |
| `runDrain` | const | `package` | `await use(drain(src))` | `@better-effect/stream` terminal (N-C08-05) |
| `toPull` | const | `not-needed` | `const it = src[Symbol.asyncIterator](); const { value, done } = await it.next()` | Pulling is the iterator protocol; no Channel or Pull layer (batches C08, C10) |
| `mkString` | const | `platform` | `(await Array.fromAsync(src)).join("")` | For a byte stream: `await new Response(readable).text()` |
| `mkArrayBuffer` | const | `standard` | `await new Response(readable).arrayBuffer()` | Fetch Standard body mixin |
| `mkUint8Array` | const | `standard` | `await new Response(readable).bytes()` | Fetch Standard body mixin |
| `toReadableStreamWith` | const | `standard` | `ReadableStream.from(src)` | No services to supply |
| `toReadableStream` | const | `standard` | `ReadableStream.from(src)` | Streams Standard |
| `toReadableStreamEffect` | const | `standard` | `ReadableStream.from(src)` |  |
| `toAsyncIterableWith` | const | `platform` | The stream is the async iterable; nothing to convert |  |
| `toAsyncIterableEffect` | const | `platform` | The stream is the async iterable; nothing to convert |  |
| `toAsyncIterable` | const | `platform` | `for await (const x of stream) …` (a `ReadableStream` or async generator already is one) | R-B: concrete replacement added (thin target). |
| `runIntoPubSub` | const | `new-in-be` | `await use(forEach(src, (x) => t.publish(x, signal)))` | `topic` is N-C10-02 |
| `toPubSub` | const | `new-in-be` | `const t = topic<T>({ capacity: 16 }); group.spawn(forEach(src, (x) => t.publish(x, signal)));` | N-C10-02; close the topic when the pump ends |
| `toPubSubTake` | const | `not-needed` | The `toPubSub` code; `t.close()` marks the end | No `Take` envelope |
| `toQueue` | const | `package` | `const ch = channel<T>({ capacity: 16 }); group.spawn(op<{}>('pumpToChannel')(async ({ use }) => { try { await use(forEach(src, (x) => ch.send(x, signal))); } finally { ch.close(); } }));` | Bounded channel gives backpressure |
| `runIntoQueue` | const | `package` | `try { await use(forEach(src, (x) => ch.send(x, signal))); } finally { ch.close(); }` |  |

## You already have this

Two hundred and forty-nine exports. Async generators shipped in 2018 and cover about two hundred of them with `for await` and `yield`.

**The concept is gone; write this instead** (`not-needed`, 43)

- `Stream.TypeId` (type) → Nothing to write; `Symbol.asyncIterator in value` is the whole type test
- `Stream.TypeId` (const) → Nothing to write; `Symbol.asyncIterator in value` is the whole type test
- `Stream.StreamUnify` → Nothing to write; `Symbol.asyncIterator in value` is the whole type test
- `Stream.StreamUnifyIgnore` → Nothing to write; `Symbol.asyncIterator in value` is the whole type test
- `Stream.StreamTypeLambda` → Nothing to write; `Symbol.asyncIterator in value` is the whole type test
- `Stream.Variance` → Nothing to write; `Symbol.asyncIterator in value` is the whole type test
- `Stream.VarianceStruct` → Nothing to write; `Symbol.asyncIterator in value` is the whole type test
- `Stream.Services` → Nothing to write; `Deps<typeof consume>` on the op that consumes the stream
- `Stream.DefaultChunkSize` → Nothing to write; Web Streams use `highWaterMark` where buffering is wanted
- `Stream.fromChannel` → Nothing to write; an `AsyncIterable` is already the source
- `Stream.service` → `deps.db`
- `Stream.serviceOption` → `deps.cache` with the dep declared optional: `deps: { cache?: Cache }`
- `Stream.fromPull` → `const it = src[Symbol.asyncIterator](); const { value, done } = await it.next()`
- `Stream.transformPull` → `const it = src[Symbol.asyncIterator](); const { value, done } = await it.next()`
- `Stream.transformPullBracket` → `const it = src[Symbol.asyncIterator](); const { value, done } = await it.next()`
- `Stream.toChannel` → Nothing to write; pass the `AsyncIterable` itself
- `Stream.fromPubSubTake` → `using sub = t.subscribe(); for await (const e of sub) …`
- `Stream.mapArray` → `map(batch(src, { size: 100 }), (xs) => f(xs))`
- `Stream.mapArrayEffect` → `mapOp(batch(src, { size: 100 }), (xs) => saveAll(xs))`
- `Stream.flattenTake` → `async function* () { for await (const xs of src) yield* xs; }`
- `Stream.zipWithArray` → `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done || y.done) return; yield f(x.value, y.value); } }`
- `Stream.bufferArray` → `buffer(src, { capacity: 16 })`
- `Stream.catchReason` → `switch (error.reason.name) { case "RateLimited": … }` inside the handler
- `Stream.catchReasons` → `switch (error.reason.name) { case "RateLimited": …; case "Expired": … }` inside the handler
- `Stream.unwrapReason` → `mapError(consume, (e) => e.reason)`
- `Stream.combine` → Write the pull loop over two iterators directly (see the `zip` rows)
- `Stream.combineArray` → Write the pull loop over two iterators directly (see the `zip` rows)
- `Stream.mapAccumArray` → The `mapAccum` generator over `batch(src, { size })`
- `Stream.mapAccumArrayEffect` → The `mapAccumEffect` generator over `batch(src, { size })`
- `Stream.pipeThrough` → `const it = src[Symbol.asyncIterator]();` consume what you need from `it`, pass `it` on
- `Stream.provide` → Nothing to write; the generator closes over `deps` of the enclosing op body
- `Stream.provideContext` → Nothing to write; the generator closes over `deps` of the enclosing op body
- `Stream.provideService` → Nothing to write; the generator closes over `deps` of the enclosing op body
- `Stream.provideServiceEffect` → Nothing to write; the generator closes over `deps` of the enclosing op body
- `Stream.updateContext` → Nothing to write; the generator closes over `deps` of the enclosing op body
- `Stream.updateService` → Nothing to write; the generator closes over `deps` of the enclosing op body
- `Stream.Do` → `const a = await use(loadA); const b = f(a);` inside the generator
- `Stream.let` → `const a = await use(loadA); const b = f(a);` inside the generator
- `Stream.bind` → `const a = await use(loadA); const b = f(a);` inside the generator
- `Stream.bindEffect` → `const a = await use(loadA); const b = f(a);` inside the generator
- `Stream.bindTo` → `const a = await use(loadA); const b = f(a);` inside the generator
- `Stream.toPull` → `const it = src[Symbol.asyncIterator](); const { value, done } = await it.next()`
- `Stream.toPubSubTake` → The `toPubSub` code; `t.close()` marks the end

**The platform already does it** (`platform`, 91)

- `Stream.Success` → `type Item<S> = S extends AsyncIterable<infer T> ? T : never`
- `Stream.isStream` → `typeof x === "object" && x !== null && Symbol.asyncIterator in x`
- `Stream.empty` → `[]`
- `Stream.succeed` → `[value]`
- `Stream.make` → `[a, b, c]`
- `Stream.sync` → `async function* () { yield compute(); }`
- `Stream.suspend` → `const lazy = async function* () { yield* open(); }`
- `Stream.failCause` → `async function* () { throw defect; }`
- `Stream.die` → `async function* () { throw new Error("unreachable"); }`
- `Stream.failCauseSync` → `async function* () { throw makeDefect(); }`
- `Stream.fromIteratorSucceed` → `Iterator.from(iterator)`
- `Stream.fromIterable` → The iterable itself: `for await (const x of new Set([1, 2]))`
- `Stream.fromArray` → The array itself
- `Stream.fromArrays` → `[...first, ...second]`
- `Stream.fromAsyncIterable` → The async iterable itself
- `Stream.EventListener` → `EventTarget` (or Node `EventEmitter`)
- `Stream.fromEventListener` → `for await (const [event] of on(target, "message", { signal })) …`
- `Stream.unfold` → `async function* () { let state = seed; for (;;) { const r = step(state); if (r === undefined) return; yield r[0]; state = r[1]; } }`
- `Stream.iterate` → `function* () { for (let x = seed; ; x = f(x)) yield x; }`
- `Stream.range` → `Array.from({ length: end - start + 1 }, (_, i) => start + i)`
- `Stream.never` → `async function* () { await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })); }`
- `Stream.scoped` → `async function* () { await using conn = await connect(); yield* conn.rows(); }`
- `Stream.flatMap` → `async function* () { for await (const x of src) yield* inner(x); }`
- `Stream.flatten` → `async function* () { for await (const inner of src) yield* inner; }`
- `Stream.flattenArray` → `async function* () { for await (const xs of src) yield* xs; }`
- `Stream.repeatElements` → `async function* () { for await (const x of src) for (let i = 0; i < n; i++) yield x; }`
- `Stream.forever` → `async function* () { while (!signal.aborted) yield* open(); }`
- `Stream.flattenIterable` → `async function* () { for await (const xs of src) yield* xs; }`
- `Stream.concat` → `async function* () { yield* a; yield* b; }`
- `Stream.prepend` → `async function* () { yield* head; yield* src; }`
- `Stream.cross` → `async function* () { const ys = await Array.fromAsync(b); for await (const x of a) for (const y of ys) yield [x, y] as const; }`
- `Stream.crossWith` → `async function* () { const ys = await Array.fromAsync(b); for await (const x of a) for (const y of ys) yield f(x, y); }`
- `Stream.zipWith` → `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done || y.done) return; yield f(x.value, y.value); } }`
- `Stream.zip` → `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done || y.done) return; yield [x.value, y.value] as const; } }`
- `Stream.zipLeft` → `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done || y.done) return; yield x.value; } }`
- `Stream.zipRight` → `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done || y.done) return; yield y.value; } }`
- `Stream.zipFlatten` → `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for (;;) { const [x, y] = await Promise.all([ia.next(), ib.next()]); if (x.done || y.done) return; yield [...x.value, y.value] as const; } }`
- `Stream.zipWithIndex` → `async function* () { let i = 0; for await (const x of src) yield [x, i++] as const; }`
- `Stream.zipWithNext` → `async function* () { let prev: T | undefined, has = false; for await (const x of src) { if (has) yield [prev as T, x] as const; prev = x; has = true; } if (has) yield [prev as T, undefined] as const; }`
- `Stream.zipWithPrevious` → `async function* () { let prev: T | undefined; for await (const x of src) { yield [prev, x] as const; prev = x; } }`
- `Stream.zipWithPreviousAndNext` → `async function* () { const w: T[] = []; for await (const x of src) { w.push(x); if (w.length === 2) yield [undefined, w[0], w[1]] as const; if (w.length === 3) { yield [w[0], w[1], w[2]] as const; w.shift(); } } if (w.length) yield [w.at(-2), w.at(-1), undefined] as const; }`
- `Stream.raceAll` → `async function* () { const its = streams.map((st) => st[Symbol.asyncIterator]()); const win = await Promise.race(its.map((it, i) => it.next().then((r) => ({ r, i })))); its.forEach((it, i) => { if (i !== win.i) void it.return?.(); }); if (win.r.done) return; yield win.r.value; yield* { [Symbol.asyncIterator]: () => its[win.i] }; }`
- `Stream.race` → The `raceAll` generator with `streams = [a, b]`
- `Stream.when` → `cond ? src : []`
- `Stream.peel` → `const it = src[Symbol.asyncIterator](); const head = await it.next(); const rest = { [Symbol.asyncIterator]: () => it };`
- `Stream.catchCause` → `async function* () { try { yield* src; } catch (e) { yield* fallback(e); } }`
- `Stream.catchDefect` → `async function* () { try { yield* src; } catch (e) { yield* fallback(e); } }`
- `Stream.tapCause` → `async function* () { try { yield* src; } catch (e) { report(e); throw e; } }`
- `Stream.tapDefect` → `async function* () { try { yield* src; } catch (e) { report(e); throw e; } }`
- `Stream.catchCauseIf` → `async function* () { try { yield* src; } catch (e) { if (!isRecoverable(e)) throw e; yield* fallback(e); } }`
- `Stream.catchCauseFilter` → `async function* () { try { yield* src; } catch (e) { if (!isRecoverable(e)) throw e; yield* fallback(e); } }`
- `Stream.orElseIfEmpty` → `async function* () { let seen = false; for await (const x of src) { seen = true; yield x; } if (!seen) yield* fallback; }`
- `Stream.ignoreCause` → `async function* () { try { yield* src; } catch (e) { /* swallowed on purpose */ } }`
- `Stream.limitBytes` → `async function* () { let total = 0; for await (const chunk of src) { total += chunk.byteLength; if (total > limit) return; yield chunk; } }`
- `Stream.takeRight` → `(await Array.fromAsync(src)).slice(-n)`
- `Stream.takeUntil` → `async function* () { for await (const x of src) { yield x; if (pred(x)) return; } }`
- `Stream.drop` → `async function* () { let i = 0; for await (const x of src) if (i++ >= n) yield x; }`
- `Stream.dropUntil` → `async function* () { let on = false; for await (const x of src) { if (on) yield x; else if (pred(x)) on = true; } }`
- `Stream.dropWhile` → `async function* () { let on = false; for await (const x of src) { on ||= !pred(x); if (on) yield x; } }`
- `Stream.dropWhileFilter` → `async function* () { let on = false; for await (const x of src) { on ||= parse(x) === undefined; if (on) yield x; } }`
- `Stream.dropRight` → `async function* () { const held: T[] = []; for await (const x of src) { held.push(x); if (held.length > n) yield held.shift() as T; } }`
- `Stream.sliding` → `async function* () { const w: T[] = []; for await (const x of src) { w.push(x); if (w.length > n) w.shift(); if (w.length === n) yield [...w]; } }`
- `Stream.slidingSize` → `async function* () { const w: T[] = []; let skip = 0; for await (const x of src) { w.push(x); if (w.length === size) { if (skip === 0) yield [...w]; skip = (skip + 1) % step; w.shift(); } } }`
- `Stream.split` → `async function* () { let group: T[] = []; for await (const x of src) { if (isDelimiter(x)) { if (group.length) yield group; group = []; } else group.push(x); } if (group.length) yield group; }`
- `Stream.mapAccum` → `async function* () { let state = initial; for await (const x of src) { const [next, out] = step(state, x); state = next; yield* out; } }`
- `Stream.groupAdjacentBy` → `async function* () { let key: K | undefined, group: T[] = []; for await (const x of src) { const k = keyOf(x); if (group.length && k !== key) { yield [key as K, group] as const; group = []; } key = k; group.push(x); } if (group.length) yield [key as K, group] as const; }`
- `Stream.transduce` → `async function* () { let acc = initial; for await (const x of src) { acc = step(acc, x); if (isComplete(acc)) { yield acc; acc = initial; } } yield acc; }`
- `Stream.aggregate` → The `transduce` generator
- `Stream.collect` → `async function* () { yield await Array.fromAsync(src); }`
- `Stream.changes` → `async function* () { let has = false, prev: T | undefined; for await (const x of src) { if (!has || x !== prev) yield x; has = true; prev = x; } }`
- `Stream.changesWith` → `async function* () { let has = false, prev: T | undefined; for await (const x of src) { if (!has || !same(prev as T, x)) yield x; has = true; prev = x; } }`
- `Stream.intersperse` → `async function* () { let first = true; for await (const x of src) { if (!first) yield separator; first = false; yield x; } }`
- `Stream.intersperseAffixes` → `async function* () { yield start; let first = true; for await (const x of src) { if (!first) yield middle; first = false; yield x; } yield end; }`
- `Stream.interleave` → `async function* () { const its = [a, b].map((st) => st[Symbol.asyncIterator]()); while (its.length) for (const it of [...its]) { const r = await it.next(); if (r.done) its.splice(its.indexOf(it), 1); else yield r.value; } }`
- `Stream.interleaveWith` → `async function* () { const ia = a[Symbol.asyncIterator](), ib = b[Symbol.asyncIterator](); for await (const left of chooser) { const r = await (left ? ia : ib).next(); if (!r.done) yield r.value; } }`
- `Stream.onExit` → `async function* () { let ok = false; try { yield* src; ok = true; } finally { await cleanup(ok); } }`
- `Stream.onError` → `async function* () { try { yield* src; } catch (e) { await cleanup(e); throw e; } }`
- `Stream.onStart` → `async function* () { await announce(); yield* src; }`
- `Stream.onFirst` → `async function* () { let first = true; for await (const x of src) { if (first) { first = false; await greet(x); } yield x; } }`
- `Stream.onEnd` → `async function* () { yield* src; await finish(); }`
- `Stream.ensuring` → `async function* () { try { yield* src; } finally { await cleanup(); } }`
- `Stream.runCount` → `let n = 0; for await (const _ of src) n++;`
- `Stream.runSum` → `let sum = 0; for await (const x of src) sum += x;`
- `Stream.runFold` → `let acc = initial; for await (const x of src) acc = f(acc, x);`
- `Stream.runHead` → `let head: T | undefined; for await (const x of src) { head = x; break; }`
- `Stream.runLast` → `let last: T | undefined; for await (const x of src) last = x;`
- `Stream.runForEachWhile` → `for await (const x of src) { if (!(await use(handle(x)))) break; }`
- `Stream.mkString` → `(await Array.fromAsync(src)).join("")`
- `Stream.toAsyncIterableWith` → The stream is the async iterable; nothing to convert
- `Stream.toAsyncIterableEffect` → The stream is the async iterable; nothing to convert
- `Stream.toAsyncIterable` → `for await (const x of stream) …` (a `ReadableStream` or async generator already is one)

**An open standard covers it** (`standard`, 12)

- `Stream.Stream` → `AsyncIterable<T>` (or `ReadableStream<T>` for byte and Web-API sources)
- `Stream.callback` → `new ReadableStream<T>({ start(c) { source.on("data", (x) => c.enqueue(x)); source.on("end", () => c.close()); }, cancel() { source.destroy(); } })`
- `Stream.fromReadableStream` → `for await (const chunk of readable) …`
- `Stream.pipeThroughChannel` → `transform(src)` for a generator transform; `readable.pipeThrough(transformStream)` for Web Streams
- `Stream.pipeThroughChannelOrFail` → `readable.pipeThrough(transformStream)`
- `Stream.decodeText` → `readable.pipeThrough(new TextDecoderStream())`
- `Stream.encodeText` → `readable.pipeThrough(new TextEncoderStream())`
- `Stream.mkArrayBuffer` → `await new Response(readable).arrayBuffer()`
- `Stream.mkUint8Array` → `await new Response(readable).bytes()`
- `Stream.toReadableStreamWith` → `ReadableStream.from(src)`
- `Stream.toReadableStream` → `ReadableStream.from(src)`
- `Stream.toReadableStreamEffect` → `ReadableStream.from(src)`

## Use these instead

Until `@better-effect/stream` ships, and for the long tail it will never carry, these work on the same platform protocol.

- Nothing to install: `async function*`, `for await`, `yield*`, `Array.fromAsync`, `ReadableStream.from`, `pipeThrough` / `pipeTo`, `TextDecoderStream`, `events.on(emitter, name, { signal })`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables): `map`, `filter`, `batch`, `buffer`, `merge`, `parallelMap`, `take`, `collect` over async iterables. Fits because: plain functions on the iteration protocol, no stream type of its own; MIT.
- [iter-tools-es](https://www.npmjs.com/package/iter-tools-es): a wide catalogue of sync and async iterable helpers (zip, window, interleave, takeWhile, groupBy). Fits because: covers the long-tail rows of this table as functions over `AsyncIterable`; tree-shakeable; MIT.
- [rxjs](https://www.npmjs.com/package/rxjs): push-based observables with time operators (`debounceTime`, `combineLatest`, `share`). Fits because: for UI event pipelines where push semantics fit better than pull; an `Observable` can be consumed with `for await` through a small bridge; Apache-2.0.

## Notes and gaps

- G1 parity row: "Stream, Sink → async iterables + Web Streams + a small operator set with backpressure and `signal`", smaller by design (DL-03). A stream is an `AsyncIterable<T>`; there is no `Stream<A, E, R>` type. Backpressure is the consumer not asking for the next element; cancellation is `break` / `return` in the consumer (which calls the iterator's `return()` and runs the generator's `finally` and `await using`), plus the op's `signal` for sources that wait on I/O (CC-02, CC-05).
- How to read the table: about 50 rows name an API of `@better-effect/stream`, `@better-effect/sync`, `@better-effect/schedule` or `@better-effect/opentelemetry`; about 110 are an async generator or a `for await` loop of one to four lines, written out in the row; 12 are Web standards; the rest are plumbing for a type that no longer exists. Snippets live inside an op body, so `use`, `fail`, `deps`, `signal`, `sleep` and `now` are in scope; `src`, `a`, `b` are `AsyncIterable`s; `s` is a scope handle from `scope(async (group) => …, { onExit: 'abort' })`.
- Operator set: N-C08-05 (batch C08) pinned `map`, `filter`, `tap`, `mapOp(stream, f, { concurrency })`, `scan`, `merge`, `switchMap`, `buffer`, `batch`, `throttle`, `takeUntil(stream, signal)`, `splitLines`, and terminals `collect`, `forEach`, `drain` (each returns an `Op`). Option shapes assumed in the rows, to confirm in the `@better-effect/stream` design: `merge(streams, { concurrency, until: "all" | "first" })`, `buffer(src, { capacity, overflow })` (same words as `channel`), `batch(src, { size, maxWait })`, `throttle(src, { limit, per })`, `scan(src, f, initial)`.
- Proposal N-C12-01 (new-in-be, extends N-C08-05; answers the observation left in the Sink module, batch C11): add `take(src, n)`, `takeWhile(src, pred)` and `debounce(src, ms)` to `@better-effect/stream`. Rationale: `take` and `takeWhile` are the two most used operators of any stream library and their absence makes `takeUntil(signal)` look like an oversight; `debounce` needs a timer raced against the next pull with correct cleanup on abort, which is the kind of code a library exists to get right once. Each is under ten lines; the set stays at 18 names.
- Q-C08-10 (open, from batch C08; this module is where it bites hardest): how are expected failures typed in `@better-effect/stream`? Async iterables can only throw, and a throw is a defect (CC-01). Options recorded there: (a) elements are `Result<T, E>`; (b) a thin `Stream<T, E>` whose terminal ops return `Op<…, E>`; (c) streams carry no `E`, and typed errors exist only on the op that consumes the stream. All 17 `open` rows in this table are that one question. Each shows what works today under (c): the consuming op declares the error and calls `fail`, and `recover` / `mapError` / `retry` wrap that op.
- Observation for the same decision: under (c) a generator cannot call `fail` (it is not the op body), so a source that hits an expected failure mid-stream has to hand it to the consumer as a value. That pushes real code toward (a) for sources that fail per element (a bad row) and toward (b) for sources that fail as a whole (connection lost).
- Name clash to settle with N-C12-01: upstream `takeUntil(pred)` stops after the first element that matches a predicate, while N-C08-05 `takeUntil(stream, signal)` stops when a signal aborts. The rows keep the N-C08-05 meaning and write the predicate form as a loop.
- Time: every delay in a generator uses the ambient `sleep` (CC-04), so `fakeClock` from `@better-effect/test` drives stream timing in tests. Schedules are policy functions `(attempt) => delayMs | undefined` (policy-as-function, P02), consumed with a plain loop.
- Concurrency inside a stream is always scoped: side work is `group.spawn(…)` in the `scope` that also runs the consumer, so it is aborted and joined with it (RT-02). Fan-out to several consumers is `topic` (N-C10-02); hand-off between a producer and one consumer is `channel`.
- No implicit chunking (see Chunk, batch C08): every `…Array` variant collapses into its element-wise sibling, and explicit grouping is `batch`.
- `flatMap` is not a better-effect name (CC-08). Sequential flattening is a nested `for await` with `yield*`; concurrent flattening is `merge`; latest-wins is `switchMap`.
- Sketch (example only): `const importUsers = (file: string) => op<{ errors: ImportFailed; deps: { db: Db } }>('importUsers')(async ({ use, signal }) => { await using fh = await open(file); const rows = map(splitLines(fh.readableWebStream().pipeThrough(new TextDecoderStream())), parseRow); await use(forEach(batch(rows, { size: 500 }), (chunk) => use(insertUsers(chunk)))); });`

---
<!-- file: api/packages/effect/String.md -->

# packages/effect/String → better-effect

Upstream purpose: Function-style wrappers around the methods of `String.prototype` (with Option results where the native method returns a sentinel), a few line and margin helpers, type-level `Concat` / `Trim`, and a family of case converters (snake, camel, pascal, kebab, constant).

Module disposition: platform → `String.prototype` methods, template literals and the built-in `Capitalize` / `Uppercase` types; a case-conversion utility for the `fooCase` family

Package fate: see package summary

## Exports (67)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `String` | const | `platform` | `String(value)` | The global constructor, re-exported upstream |
| `isString` | const | `platform` | `typeof x === "string"` |  |
| `Order` | const | `platform` | `(a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)`; for people: `new Intl.Collator(locale).compare` | A comparator function (see Order, batch C10) |
| `Equivalence` | const | `platform` | `a === b` |  |
| `empty` | const | `platform` | `""` |  |
| `Concat` | type | `platform` | `` type Concat<A extends string, B extends string> = `${A}${B}` `` | Template literal type |
| `concat` | const | `platform` | `a + b` or `` `${a}${b}` `` |  |
| `toUpperCase` | const | `platform` | `s.toUpperCase()` | Typed result: `s.toUpperCase() as Uppercase<S>` |
| `toLowerCase` | const | `platform` | `s.toLowerCase()` | Typed result: `as Lowercase<S>` |
| `capitalize` | const | `platform` | `s.charAt(0).toUpperCase() + s.slice(1)` | Type: built-in `Capitalize<S>` |
| `uncapitalize` | const | `platform` | `s.charAt(0).toLowerCase() + s.slice(1)` | Type: built-in `Uncapitalize<S>` |
| `replace` | const | `platform` | `s.replace(pattern, replacement)` |  |
| `Trim` | type | `platform` | `` type Trim<S extends string> = S extends ` ${infer R}` \| `${infer R} ` ? Trim<R> : S `` | Rarely needed; `s.trim()` returns `string` |
| `trim` | const | `platform` | `s.trim()` |  |
| `TrimStart` | type | `platform` | `` type TrimStart<S extends string> = S extends ` ${infer R}` ? TrimStart<R> : S `` |  |
| `trimStart` | const | `platform` | `s.trimStart()` |  |
| `TrimEnd` | type | `platform` | `` type TrimEnd<S extends string> = S extends `${infer R} ` ? TrimEnd<R> : S `` |  |
| `trimEnd` | const | `platform` | `s.trimEnd()` |  |
| `slice` | const | `platform` | `s.slice(start, end)` |  |
| `isEmpty` | const | `platform` | `s === ""` |  |
| `isNonEmpty` | const | `platform` | `s !== ""` | Or `s.length > 0` |
| `isWellFormed` | const | `platform` | `s.isWellFormed()` | ES2024 |
| `hasNonWhitespace` | const | `platform` | `/\S/u.test(s)` | Or `s.trim() !== ""` |
| `length` | const | `platform` | `s.length` | UTF-16 code units; `[...s].length` for code points |
| `split` | const | `platform` | `s.split(separator)` |  |
| `includes` | const | `platform` | `s.includes(search, position)` |  |
| `startsWith` | const | `platform` | `s.startsWith(search, position)` |  |
| `endsWith` | const | `platform` | `s.endsWith(search, position)` |  |
| `charCodeAt` | const | `platform` | `const code = i < s.length ? s.charCodeAt(i) : undefined` | Native returns `NaN` out of range |
| `substring` | const | `platform` | `s.substring(start, end)` |  |
| `at` | const | `platform` | `s.at(i)` | Already `string \| undefined`; negative indices count from the end |
| `charAt` | const | `platform` | `s[i]` | Already `string \| undefined` under `noUncheckedIndexedAccess` |
| `codePointAt` | const | `platform` | `s.codePointAt(i)` | Already `number \| undefined` |
| `indexOf` | const | `platform` | `const i = s.indexOf(search); const found = i === -1 ? undefined : i` |  |
| `lastIndexOf` | const | `platform` | `const i = s.lastIndexOf(search); const found = i === -1 ? undefined : i` |  |
| `localeCompare` | const | `platform` | `a.localeCompare(b, locales, options)` | In a sort: one `Intl.Collator` reused is faster |
| `match` | const | `platform` | `s.match(regexp) ?? undefined` | `null` becomes `undefined` |
| `matchAll` | const | `platform` | `s.matchAll(regexp)` | An iterator; chain `.map` / `.toArray()` (ES2025 iterator helpers) |
| `normalize` | const | `platform` | `s.normalize("NFC")` |  |
| `toWellFormed` | const | `platform` | `s.toWellFormed()` | ES2024 |
| `padEnd` | const | `platform` | `s.padEnd(length, fill)` |  |
| `padStart` | const | `platform` | `s.padStart(length, fill)` |  |
| `repeat` | const | `platform` | `s.repeat(count)` |  |
| `replaceAll` | const | `platform` | `s.replaceAll(search, replacement)` |  |
| `search` | const | `platform` | `const i = s.search(regexp); const found = i === -1 ? undefined : i` |  |
| `toLocaleLowerCase` | const | `platform` | `s.toLocaleLowerCase(locale)` |  |
| `toLocaleUpperCase` | const | `platform` | `s.toLocaleUpperCase(locale)` |  |
| `takeLeft` | const | `platform` | `s.slice(0, n)` |  |
| `takeRight` | const | `platform` | `n > 0 ? s.slice(-n) : ""` | `slice(-0)` would return the whole string |
| `linesIterator` | const | `platform` | `s.split(/\r?\n/)` | An array; `Iterator.from(…)` if laziness matters |
| `linesWithSeparators` | const | `platform` | `s.split(/(?<=\n)/)` | Lookbehind keeps the line ending on each piece |
| `stripMarginWith` | const | `platform` | `s.replace(/^[ \t]*#/gm, "")` (for margin character `#`) | Or `dedent` on the template literal |
| `stripMargin` | const | `platform` | `s.replace(/^[ \t]*\|/gm, "")` | Or `dedent` on the template literal |
| `snakeToCamel` | const | `platform` | `s.replace(/_+([a-z0-9])/g, (_, c: string) => c.toUpperCase())` |  |
| `snakeToPascal` | const | `platform` | `s.replace(/(^\|_+)([a-z0-9])/g, (_, _sep, c: string) => c.toUpperCase())` |  |
| `snakeToKebab` | const | `platform` | `s.replaceAll("_", "-")` |  |
| `camelToSnake` | const | `platform` | `s.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())` |  |
| `pascalToSnake` | const | `platform` | `s.replace(/[A-Z]/g, (c, i: number) => (i ? "_" : "") + c.toLowerCase())` |  |
| `kebabToSnake` | const | `platform` | `s.replaceAll("-", "_")` |  |
| `noCase` | const | `out-of-scope` | `import { noCase } from "change-case"; noCase(s, { delimiter: " " })` | Tokenising converter; utility-library job |
| `pascalCase` | const | `out-of-scope` | `import { pascalCase } from "es-toolkit"; pascalCase(s)` | Same |
| `camelCase` | const | `out-of-scope` | `import { camelCase } from "es-toolkit"; camelCase(s)` | Same |
| `constantCase` | const | `out-of-scope` | `import { constantCase } from "es-toolkit"; constantCase(s)` | Same |
| `configCase` | const | `out-of-scope` | `import { constantCase } from "change-case"; constantCase(s)` | Upper-case with underscores, the form of environment variable names; `@better-effect/config` reads keys as written in the schema |
| `kebabCase` | const | `out-of-scope` | `import { kebabCase } from "es-toolkit"; kebabCase(s)` | Same |
| `snakeCase` | const | `out-of-scope` | `import { snakeCase } from "es-toolkit"; snakeCase(s)` | Same |
| `ReducerConcat` | const | `not-needed` | `parts.join("")` | No Reducer type (see Reducer, batch C11) |

## You already have this

Sixty-seven exports so that `s.trim()` can be written `String.trim(s)`. The method was already attached to the string.

**The concept is gone; write this instead** (`not-needed`, 1)

- `String.ReducerConcat` → `parts.join("")`

**The platform already does it** (`platform`, 59)

- `String.String` → `String(value)`
- `String.isString` → `typeof x === "string"`
- `String.Order` → `(a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)`; for people: `new Intl.Collator(locale).compare`
- `String.Equivalence` → `a === b`
- `String.empty` → `""`
- `String.Concat` → `` type Concat<A extends string, B extends string> = `${A}${B}` ``
- `String.concat` → `a + b` or `` `${a}${b}` ``
- `String.toUpperCase` → `s.toUpperCase()`
- `String.toLowerCase` → `s.toLowerCase()`
- `String.capitalize` → `s.charAt(0).toUpperCase() + s.slice(1)`
- `String.uncapitalize` → `s.charAt(0).toLowerCase() + s.slice(1)`
- `String.replace` → `s.replace(pattern, replacement)`
- `String.Trim` → `` type Trim<S extends string> = S extends ` ${infer R}` | `${infer R} ` ? Trim<R> : S ``
- `String.trim` → `s.trim()`
- `String.TrimStart` → `` type TrimStart<S extends string> = S extends ` ${infer R}` ? TrimStart<R> : S ``
- `String.trimStart` → `s.trimStart()`
- `String.TrimEnd` → `` type TrimEnd<S extends string> = S extends `${infer R} ` ? TrimEnd<R> : S ``
- `String.trimEnd` → `s.trimEnd()`
- `String.slice` → `s.slice(start, end)`
- `String.isEmpty` → `s === ""`
- `String.isNonEmpty` → `s !== ""`
- `String.isWellFormed` → `s.isWellFormed()`
- `String.hasNonWhitespace` → `/\S/u.test(s)`
- `String.length` → `s.length`
- `String.split` → `s.split(separator)`
- `String.includes` → `s.includes(search, position)`
- `String.startsWith` → `s.startsWith(search, position)`
- `String.endsWith` → `s.endsWith(search, position)`
- `String.charCodeAt` → `const code = i < s.length ? s.charCodeAt(i) : undefined`
- `String.substring` → `s.substring(start, end)`
- `String.at` → `s.at(i)`
- `String.charAt` → `s[i]`
- `String.codePointAt` → `s.codePointAt(i)`
- `String.indexOf` → `const i = s.indexOf(search); const found = i === -1 ? undefined : i`
- `String.lastIndexOf` → `const i = s.lastIndexOf(search); const found = i === -1 ? undefined : i`
- `String.localeCompare` → `a.localeCompare(b, locales, options)`
- `String.match` → `s.match(regexp) ?? undefined`
- `String.matchAll` → `s.matchAll(regexp)`
- `String.normalize` → `s.normalize("NFC")`
- `String.toWellFormed` → `s.toWellFormed()`
- `String.padEnd` → `s.padEnd(length, fill)`
- `String.padStart` → `s.padStart(length, fill)`
- `String.repeat` → `s.repeat(count)`
- `String.replaceAll` → `s.replaceAll(search, replacement)`
- `String.search` → `const i = s.search(regexp); const found = i === -1 ? undefined : i`
- `String.toLocaleLowerCase` → `s.toLocaleLowerCase(locale)`
- `String.toLocaleUpperCase` → `s.toLocaleUpperCase(locale)`
- `String.takeLeft` → `s.slice(0, n)`
- `String.takeRight` → `n > 0 ? s.slice(-n) : ""`
- `String.linesIterator` → `s.split(/\r?\n/)`
- `String.linesWithSeparators` → `s.split(/(?<=\n)/)`
- `String.stripMarginWith` → `s.replace(/^[ \t]*#/gm, "")` (for margin character `#`)
- `String.stripMargin` → `s.replace(/^[ \t]*|/gm, "")`
- `String.snakeToCamel` → `s.replace(/_+([a-z0-9])/g, (_, c: string) => c.toUpperCase())`
- `String.snakeToPascal` → `s.replace(/(^|_+)([a-z0-9])/g, (_, _sep, c: string) => c.toUpperCase())`
- `String.snakeToKebab` → `s.replaceAll("_", "-")`
- `String.camelToSnake` → `s.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())`
- `String.pascalToSnake` → `s.replace(/[A-Z]/g, (c, i: number) => (i ? "_" : "") + c.toLowerCase())`
- `String.kebabToSnake` → `s.replaceAll("-", "_")`

**Not a better-effect job; use this** (`out-of-scope`, 7)

- `String.noCase` → `import { noCase } from "change-case"; noCase(s, { delimiter: " " })`
- `String.pascalCase` → `import { pascalCase } from "es-toolkit"; pascalCase(s)`
- `String.camelCase` → `import { camelCase } from "es-toolkit"; camelCase(s)`
- `String.constantCase` → `import { constantCase } from "es-toolkit"; constantCase(s)`
- `String.configCase` → `import { constantCase } from "change-case"; constantCase(s)`
- `String.kebabCase` → `import { kebabCase } from "es-toolkit"; kebabCase(s)`
- `String.snakeCase` → `import { snakeCase } from "es-toolkit"; snakeCase(s)`

## Use these instead

Only the case converters need a package; everything else is a method on the value you are holding.

- Nothing to install: `String.prototype` (ES2024 adds `isWellFormed` / `toWellFormed`), template literals, `Intl.Collator`, `Intl.Segmenter`
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `camelCase`, `snakeCase`, `kebabCase`, `pascalCase`, `constantCase`, `capitalize`. Fits because: plain functions, tree-shakeable, no runtime; MIT.
- [change-case](https://www.npmjs.com/package/change-case): the full case-conversion family with split and delimiter options. Fits because: pure string functions with the same option names the upstream helpers use; MIT.
- [dedent](https://www.npmjs.com/package/dedent): strip indentation from multi-line template literals. Fits because: a tagged template, so it replaces margin-stripping at the source; MIT.

## Notes and gaps

- Rule used throughout: where upstream returns an Option because the native method has a sentinel (`-1`, `NaN`, `""`, `null`), the better-effect form is `T | undefined` with a one-expression guard (see the Option module, batch C10).
- Case converters are `out-of-scope`: better-effect ships no string utilities (DL-03, QG-08). The simple one-separator conversions are a single `replace`, shown in the rows; the tokenising ones (`camelCase`, `noCase` and friends) come from a utility library.
- Type-level string helpers: TypeScript ships `Uppercase`, `Lowercase`, `Capitalize`, `Uncapitalize` and template literal types. `Concat<A, B>` is a template literal type. A type-level `Trim` is a recursive conditional type; CC-09 caps public conditional depth at 2, so better-effect itself never uses one.
- Text comparison for people (sorting names, search) is `Intl.Collator`, not code-unit order; splitting into user-perceived characters is `Intl.Segmenter`.

---
<!-- file: api/packages/effect/Struct.md -->

# packages/effect/Struct → better-effect

Upstream purpose: Typed helpers for plain objects with known keys: pick, omit, merge, per-key value and key transforms, renaming, type-level lambdas for mapping every value, and builders for per-field equivalence, ordering, combiners and reducers.

Module disposition: platform → object spread, rest destructuring, `Object.entries` / `Object.fromEntries`, and the built-in `Pick` / `Omit` types

Package fate: see package summary

## Exports (23)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Simplify` | type | `platform` | `type Simplify<T> = { [K in keyof T]: T[K] } & {}` | One line; or `Simplify` from `type-fest`. CC-09 prefers named aliases over simplification tricks |
| `Mutable` | type | `platform` | `type Mutable<T> = { -readonly [K in keyof T]: T[K] }` | Mapped-type modifier |
| `Assign` | type | `platform` | `type Assign<T, U> = Omit<T, keyof U> & U` |  |
| `get` | const | `platform` | `user.name` | Property access |
| `keys` | const | `platform` | `Object.keys(user) as Array<keyof typeof user & string>` | The cast is the whole helper |
| `pick` | const | `platform` | `const { id, name } = user; const view = { id, name }` | Type: `Pick<User, "id" \| "name">` |
| `omit` | const | `platform` | `const { password, ...safe } = user` | Type: `Omit<User, "password">` |
| `assign` | const | `platform` | `{ ...a, ...b }` | Right side wins |
| `evolve` | const | `platform` | `{ ...user, name: user.name.trim(), age: user.age + 1 }` | Name the keys you change |
| `evolveKeys` | const | `platform` | `const { a, ...rest } = o; const next = { ...rest, [rename("a")]: a }`; with a known result simply `{ ...rest, A: a }` | Key transforms with static keys are a rename |
| `evolveEntries` | const | `platform` | `const { a, ...rest } = o; const next = { ...rest, A: String(a) }` | New key and new value in one literal |
| `renameKeys` | const | `platform` | `const { first_name: firstName, ...rest } = row; const user = { ...rest, firstName }` | Destructuring rename |
| `makeEquivalence` | const | `not-needed` | `const sameUser = (a: User, b: User) => a.id === b.id && a.email === b.email` | A plain function; no Equivalence type (batch C09) |
| `makeOrder` | const | `platform` | `users.toSorted((a, b) => a.last.localeCompare(b.last) \|\| a.first.localeCompare(b.first))` | Chain comparators with `\|\|` |
| `Lambda` | interface | `not-needed` | Nothing to write; pass an ordinary generic function | HKT encoding (see notes) |
| `Apply` | type | `not-needed` | Nothing to write; `ReturnType<typeof f>` when the function is not generic | HKT encoding |
| `lambda` | const | `not-needed` | Nothing to write; `const wrap = <T>(x: T) => [x] as const` is already a function | HKT encoding |
| `map` | const | `platform` | `Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)])) as { [K in keyof typeof o]: R }` | State the result type yourself |
| `mapPick` | const | `platform` | `{ ...o, a: f(o.a), b: f(o.b) }` | Name the keys |
| `mapOmit` | const | `platform` | `const { id, ...rest } = o; const next = { id, ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, f(v)])) }` |  |
| `makeCombiner` | function | `not-needed` | `const merge = (a: Stats, b: Stats): Stats => ({ hits: a.hits + b.hits, max: Math.max(a.max, b.max) })` | A plain binary function (see Combiner, batch C08) |
| `makeReducer` | function | `not-needed` | `rows.reduce(merge, { hits: 0, max: -Infinity })` | Function plus initial value (see Reducer, batch C11) |
| `Record` | function | `platform` | `Object.fromEntries(keys.map((k) => [k, value])) as Record<(typeof keys)[number], V>` | Same value under every listed key |

## You already have this

Object literals, with a manual. `{ ...a, ...b }` has been doing `assign` since 2018.

**The concept is gone; write this instead** (`not-needed`, 6)

- `Struct.makeEquivalence` → `const sameUser = (a: User, b: User) => a.id === b.id && a.email === b.email`
- `Struct.Lambda` → Nothing to write; pass an ordinary generic function
- `Struct.Apply` → Nothing to write; `ReturnType<typeof f>` when the function is not generic
- `Struct.lambda` → Nothing to write; `const wrap = <T>(x: T) => [x] as const` is already a function
- `Struct.makeCombiner` → `const merge = (a: Stats, b: Stats): Stats => ({ hits: a.hits + b.hits, max: Math.max(a.max, b.max) })`
- `Struct.makeReducer` → `rows.reduce(merge, { hits: 0, max: -Infinity })`

**The platform already does it** (`platform`, 17)

- `Struct.Simplify` → `type Simplify<T> = { [K in keyof T]: T[K] } & {}`
- `Struct.Mutable` → `type Mutable<T> = { -readonly [K in keyof T]: T[K] }`
- `Struct.Assign` → `type Assign<T, U> = Omit<T, keyof U> & U`
- `Struct.get` → `user.name`
- `Struct.keys` → `Object.keys(user) as Array<keyof typeof user & string>`
- `Struct.pick` → `const { id, name } = user; const view = { id, name }`
- `Struct.omit` → `const { password, ...safe } = user`
- `Struct.assign` → `{ ...a, ...b }`
- `Struct.evolve` → `{ ...user, name: user.name.trim(), age: user.age + 1 }`
- `Struct.evolveKeys` → `const { a, ...rest } = o; const next = { ...rest, [rename("a")]: a }`; with a known result simply `{ ...rest, A: a }`
- `Struct.evolveEntries` → `const { a, ...rest } = o; const next = { ...rest, A: String(a) }`
- `Struct.renameKeys` → `const { first_name: firstName, ...rest } = row; const user = { ...rest, firstName }`
- `Struct.makeOrder` → `users.toSorted((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first))`
- `Struct.map` → `Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)])) as { [K in keyof typeof o]: R }`
- `Struct.mapPick` → `{ ...o, a: f(o.a), b: f(o.b) }`
- `Struct.mapOmit` → `const { id, ...rest } = o; const next = { id, ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, f(v)])) }`
- `Struct.Record` → `Object.fromEntries(keys.map((k) => [k, value])) as Record<(typeof keys)[number], V>`

## Use these instead

Optional. Reach for one only when the destructuring gets longer than the import.

- Nothing to install: spread and rest (`{ ...a, b: 1 }`, `const { secret, ...rest } = user`), `Object.entries`, `Object.fromEntries`, `Pick`, `Omit`, `Readonly`
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `pick`, `omit`, `mapValues`, `mapKeys`, `isEqual`. Fits because: typed plain functions over plain objects; MIT.
- [remeda](https://www.npmjs.com/package/remeda): `pick`, `omit`, `evolve`, `mapValues`, `merge` with precise types. Fits because: works data-first as ordinary calls, tree-shakeable; MIT.
- [type-fest](https://www.npmjs.com/package/type-fest): `Simplify`, `Writable`, `Merge`, `SetRequired` and other object type helpers. Fits because: types only, zero bytes at run time; MIT or CC0.

## Notes and gaps

- An object with known keys needs no module: construction, copy-with-change, pick and omit are syntax. The rows show the literal expression.
- The type-level lambda machinery (`Lambda`, `Apply`, `lambda`, `map`, `mapPick`, `mapOmit`) exists to keep precise per-key types when one generic function is applied to every value. It is an HKT encoding (see HKT, batch C09) and has no counterpart; `Object.fromEntries(Object.entries(o).map(…))` with an explicit result type covers the run-time part.
- Per-field equivalence and ordering are ordinary functions: `(a, b) => a.id === b.id && a.rev === b.rev` and `(a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first)`.
- better-effect uses plain object types for deps (CC-03), so these idioms are the ones `provide` and `wire` users already write: `provide(op, { db })`, `wire({ ...production, db: () => fakeDb })`.

---
<!-- file: api/packages/effect/SubscriptionRef.md -->

# packages/effect/SubscriptionRef → better-effect

Upstream purpose: A mutable cell whose every change is also published to subscribers: readers can get the current value at any time or subscribe to a stream that starts with the current value and then emits each update. Updates are serialised by an internal one-permit semaphore.

Module disposition: open → Q-C12-01: ship `@better-effect/sync` `observable<T>(initial)`, or document the three-line composition of a variable, `topic<T>({ replay: 1 })` (N-C10-02) and `semaphore(1)`; today's answer is the composition

Package fate: see package summary

## Exports (26)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SubscriptionRef` | interface | `open` | Today: `{ state: { current: T }, changes: Topic<T> }` held in one object. Q-C12-01 | Would be `Observable<T>` if the primitive is added |
| `isSubscriptionRef` | const | `not-needed` | Nothing to write; the object is typed where it is created | No runtime type-id brands |
| `SubscriptionRef` | namespace | `not-needed` | Nothing to write; `T` is the only type parameter | Variance helpers |
| `make` | const | `open` | Today: `const state = { current: initial }; const changes = topic<T>({ capacity: Infinity, replay: 1 }); changes.tryPublish(initial)`. Q-C12-01 | Would be `observable(initial)` |
| `changes` | const | `open` | Today: `using sub = changes.subscribe(); for await (const v of sub) render(v)`. Q-C12-01 | Current value first (replay), then every update |
| `getUnsafe` | const | `platform` | `state.current` |  |
| `get` | const | `platform` | `state.current` | Reading a variable is not an effect |
| `getAndSet` | const | `new-in-be` | `const old = state.current; state.current = next; changes.tryPublish(next)` | `topic` is N-C10-02 |
| `getAndUpdate` | const | `new-in-be` | `const old = state.current; const next = f(old); state.current = next; changes.tryPublish(next)` | N-C10-02 |
| `getAndUpdateEffect` | const | `new-in-be` | `await using _lock = await lock.acquire({ signal }); const old = state.current; const next = await use(g(old)); state.current = next; changes.tryPublish(next); return old;` | N-C10-02; `semaphore(1)` because the update awaits |
| `getAndUpdateSome` | const | `new-in-be` | `const old = state.current; const next = f(old); if (next !== undefined) { state.current = next; changes.tryPublish(next); }` | N-C10-02 |
| `getAndUpdateSomeEffect` | const | `new-in-be` | `await using _lock = await lock.acquire({ signal }); const old = state.current; const next = await use(g(old)); if (next !== undefined) { state.current = next; changes.tryPublish(next); } return old;` | N-C10-02 |
| `modify` | const | `new-in-be` | `const [out, next] = f(state.current); state.current = next; changes.tryPublish(next)` | N-C10-02 |
| `modifyEffect` | const | `new-in-be` | `await using _lock = await lock.acquire({ signal }); const [out, next] = await use(g(state.current)); state.current = next; changes.tryPublish(next); return out;` | N-C10-02 |
| `modifySome` | const | `new-in-be` | `const r = f(state.current); if (r !== undefined) { state.current = r[1]; changes.tryPublish(r[1]); }` | N-C10-02 |
| `modifySomeEffect` | const | `new-in-be` | `await using _lock = await lock.acquire({ signal }); const r = await use(g(state.current)); if (r !== undefined) { state.current = r[1]; changes.tryPublish(r[1]); }` | N-C10-02 |
| `set` | const | `new-in-be` | `state.current = next; changes.tryPublish(next)` | N-C10-02; two statements, or one `set` helper you write once |
| `setAndGet` | const | `new-in-be` | `state.current = next; changes.tryPublish(next); return next` | N-C10-02 |
| `update` | const | `new-in-be` | `const next = f(state.current); state.current = next; changes.tryPublish(next)` | N-C10-02 |
| `updateEffect` | const | `new-in-be` | `await using _lock = await lock.acquire({ signal }); const next = await use(g(state.current)); state.current = next; changes.tryPublish(next);` | N-C10-02 |
| `updateAndGet` | const | `new-in-be` | `const next = f(state.current); state.current = next; changes.tryPublish(next); return next` | N-C10-02 |
| `updateAndGetEffect` | const | `new-in-be` | `await using _lock = await lock.acquire({ signal }); const next = await use(g(state.current)); state.current = next; changes.tryPublish(next); return next;` | N-C10-02 |
| `updateSome` | const | `new-in-be` | `const next = f(state.current); if (next !== undefined) { state.current = next; changes.tryPublish(next); }` | N-C10-02 |
| `updateSomeEffect` | const | `new-in-be` | `await using _lock = await lock.acquire({ signal }); const next = await use(g(state.current)); if (next !== undefined) { state.current = next; changes.tryPublish(next); }` | N-C10-02 |
| `updateSomeAndGet` | const | `new-in-be` | `const next = f(state.current) ?? state.current; if (next !== state.current) { state.current = next; changes.tryPublish(next); } return next` | N-C10-02 |
| `updateSomeAndGetEffect` | const | `new-in-be` | `await using _lock = await lock.acquire({ signal }); const next = (await use(g(state.current))) ?? state.current; if (next !== state.current) { state.current = next; changes.tryPublish(next); } return next;` | N-C10-02 |

## You already have this

A variable with a mailing list. Both halves already exist; the question is whether to sell them as a set.

**The concept is gone; write this instead** (`not-needed`, 2)

- `SubscriptionRef.isSubscriptionRef` → Nothing to write; the object is typed where it is created
- `SubscriptionRef.SubscriptionRef` (namespace) → Nothing to write; `T` is the only type parameter

**The platform already does it** (`platform`, 2)

- `SubscriptionRef.getUnsafe` → `state.current`
- `SubscriptionRef.get` → `state.current`

## Use these instead

For UI state the framework's own reactive primitive is the right tool; these are the framework-free ones.

- Nothing to install: `EventTarget` + `CustomEvent` when no backpressure, replay or `for await` is needed
- [@preact/signals-core](https://www.npmjs.com/package/@preact/signals-core): signals: a value, `effect`, `computed`, synchronous subscribers. Fits because: framework-independent, tiny, no async runtime of its own; MIT.
- [nanostores](https://www.npmjs.com/package/nanostores): atom stores with `get`, `set`, `subscribe`, `listen`. Fits because: plain objects and callbacks, recipes for every UI framework; MIT.
- [rxjs](https://www.npmjs.com/package/rxjs): `BehaviorSubject`: current value plus a change stream. Fits because: the widely known form of this exact primitive; interops with `for await` through a small bridge; Apache-2.0.

## Notes and gaps

- Q-C12-01 (open; carried from the provisional `index#SubscriptionRef` row in C09 and the page `state-management/subscriptionref.mdx` in P03): does `@better-effect/sync` get an observable value, `observable<T>(initial)` with `get()`, `set(v)`, `update(f)` and `changes()` (a `Receiver<T> & Disposable` that starts with the current value)? Or do the docs show the composition below and point UI code to framework signals? If added: does `changes()` deliver every change (buffered; needs `capacity` and `overflow` like `channel`) or only the latest (may skip)?
- Today's answer, used in every row: `const state = { current: initial }; const changes = topic<T>({ capacity: Infinity, replay: 1 }); changes.tryPublish(initial);`. A subscriber writes `using sub = changes.subscribe(); for await (const v of sub) …` and receives the current value first because of `replay: 1`. This is what upstream builds internally: a value, an unbounded pub/sub with a replay of one, and a one-permit semaphore.
- The lock is only needed for updates that span an `await` (the `…Effect` rows): `const lock = semaphore(1)`. Synchronous updates are atomic already, because JavaScript runs one callback at a time (see Ref, batch C10).
- Unbounded buffering per subscriber is upstream's choice. For state that changes often and where only the latest value matters, `topic<T>({ capacity: 1, overflow: "slide", replay: 1 })` is the safer shape; that difference is the second half of Q-C12-01.
- G1's parity table has no row for this capability (flagged for reconciliation by earlier batches).
- In the snippets `f` is a pure function and `g` returns an op; `undefined` from `f` means "leave it" in the `Some` variants (as in Ref).

---
<!-- file: api/packages/effect/Supervisor.md -->

# packages/effect/Supervisor → better-effect

Upstream purpose: A hook object that is told when fibers start, suspend, resume and end inside a region, a context reference holding the active supervisor, a way to stack two of them, and a layer that installs one.

Module disposition: not-needed → no fibers to supervise (DL-01); `scope` in `@better-effect/core` owns its children, and OpenTelemetry spans via `traced` are the lifecycle record

Package fate: see package summary

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Supervisor` | interface | `not-needed` | `class Live implements SpanProcessor { onStart(span) { live.add(span) } onEnd(span) { live.delete(span) } … }` | Start and end events of traced ops, in the OTel SDK |
| `Supervisor` | const | `not-needed` | Nothing to write; register the span processor on the tracer provider at start-up | No context reference; SDK configuration |
| `combine` | const | `not-needed` | `new NodeSDK({ spanProcessors: [first, second] })` | Processors are a list |
| `layer` | const | `not-needed` | `await scope(async (group) => { group.spawn(a); group.spawn(b); }, { onExit: 'join' })` | The scope owns its children; `{ onExit: 'join' }` waits for them (the default aborts them, DL-28) |

## You already have this

A babysitter for fibers. The children were replaced by promises, who mostly look after themselves.

**The concept is gone; write this instead** (`not-needed`, 4)

- `Supervisor.Supervisor` (interface) → `class Live implements SpanProcessor { onStart(span) { live.add(span) } onEnd(span) { live.delete(span) } … }`
- `Supervisor.Supervisor` (const) → Nothing to write; register the span processor on the tracer provider at start-up
- `Supervisor.combine` → `new NodeSDK({ spanProcessors: [first, second] })`
- `Supervisor.layer` → `await scope(async (group) => { group.spawn(a); group.spawn(b); }, { onExit: 'join' })`

## Use these instead

What people use supervisors for is "what is running and for how long". That is a tracing question.

- Nothing to install: `scope(async (group) => { group.spawn(a); group.spawn(b); }, { onExit: 'join' })`; Node `async_hooks` / `diagnostics_channel` for engine-level task tracking
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): spans around ops (start, end, status) through `traced("loadUser", op)`. Fits because: the one observability contract better-effect uses (CC-07); Apache-2.0.
- [@opentelemetry/sdk-trace](https://www.npmjs.com/package/@opentelemetry/sdk-trace): a `SpanProcessor` with `onStart` / `onEnd` callbacks. Fits because: the standard place to hook "something started / ended" without a library-specific supervisor; Apache-2.0.

## Notes and gaps

- Consistent with `Effect.withSupervisor` in batch C08 and the provisional index row in C09: not needed.
- Lifecycle observation without fibers: start and end of an op are the start and end of its span (`traced`, RT-03). A custom `SpanProcessor` receives both events for every traced op, which is the supervisor use case (counting live work, detecting stuck work) expressed in the standard.
- Suspend and resume events have no counterpart: an awaiting async function is not observable from the library, and better-effect has no scheduler to report it (G2 3.1).
- Tracking children of one region is the scope itself: with the `{ key }` option on `group.spawn` (P02 proposal) and `taskMap` (N-C09-02) the application can list and abort named children.

---
<!-- file: api/packages/effect/Symbol.md -->

# packages/effect/Symbol → better-effect

Upstream purpose: A single type guard that tells whether a value is a `symbol`.

Module disposition: platform → `typeof x === "symbol"`

Package fate: see package summary

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isSymbol` | const | `platform` | `typeof x === "symbol"` |  |

## You already have this

One export, one `typeof`. The module is longer than its replacement.

**The platform already does it** (`platform`, 1)

- `Symbol.isSymbol` → `typeof x === "symbol"`

## Notes and gaps

- Nothing else in the module. TypeScript narrows `typeof x === "symbol"` on its own.

---
<!-- file: api/packages/effect/SynchronizedRef.md -->

# packages/effect/SynchronizedRef → better-effect

Upstream purpose: A mutable cell whose update function may itself be an effect (a database read, an HTTP call); such updates run one at a time, so two concurrent read-await-write updates cannot interleave.

Module disposition: package → a `{ current: T }` holder guarded by `@better-effect/sync` `semaphore(1)` for updates that span an `await`

Package fate: see package summary

## Exports (24)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SynchronizedRef` | interface | `package` | `const ref = { current: initial }; const lock = semaphore(1)` | A holder and a one-permit `@better-effect/sync` semaphore |
| `makeUnsafe` | const | `package` | `const ref = { current: initial }; const lock = semaphore(1)` | No safe/unsafe pair: creating a variable is not an effect |
| `make` | const | `package` | `const ref = { current: initial }; const lock = semaphore(1)` |  |
| `getUnsafe` | const | `platform` | `ref.current` |  |
| `get` | const | `platform` | `ref.current` |  |
| `getAndSet` | const | `platform` | `const old = ref.current; ref.current = value` |  |
| `getAndUpdate` | const | `platform` | `const old = ref.current; ref.current = f(old)` |  |
| `getAndUpdateEffect` | const | `package` | `await using _lock = await lock.acquire({ signal }); const old = ref.current; ref.current = await use(g(old)); return old;` |  |
| `getAndUpdateSome` | const | `platform` | `const old = ref.current; ref.current = f(old) ?? old` |  |
| `getAndUpdateSomeEffect` | const | `package` | `await using _lock = await lock.acquire({ signal }); const old = ref.current; ref.current = (await use(g(old))) ?? old; return old;` |  |
| `modify` | const | `platform` | `const [out, next] = f(ref.current); ref.current = next` |  |
| `modifyEffect` | const | `package` | `await using _lock = await lock.acquire({ signal }); const [out, next] = await use(g(ref.current)); ref.current = next; return out;` |  |
| `modifySome` | const | `platform` | `const r = f(ref.current); if (r !== undefined) ref.current = r[1]` |  |
| `modifySomeEffect` | const | `package` | `await using _lock = await lock.acquire({ signal }); const r = await use(g(ref.current)); if (r !== undefined) ref.current = r[1];` |  |
| `set` | const | `platform` | `ref.current = value` |  |
| `setAndGet` | const | `platform` | `const now = (ref.current = value)` |  |
| `update` | const | `platform` | `ref.current = f(ref.current)` |  |
| `updateEffect` | const | `package` | `await using _lock = await lock.acquire({ signal }); ref.current = await use(g(ref.current));` | The one this module exists for |
| `updateAndGet` | const | `platform` | `const now = (ref.current = f(ref.current))` |  |
| `updateAndGetEffect` | const | `package` | `await using _lock = await lock.acquire({ signal }); return (ref.current = await use(g(ref.current)));` |  |
| `updateSome` | const | `platform` | `ref.current = f(ref.current) ?? ref.current` |  |
| `updateSomeEffect` | const | `package` | `await using _lock = await lock.acquire({ signal }); ref.current = (await use(g(ref.current))) ?? ref.current;` |  |
| `updateSomeAndGet` | const | `platform` | `const now = (ref.current = f(ref.current) ?? ref.current)` |  |
| `updateSomeAndGetEffect` | const | `package` | `await using _lock = await lock.acquire({ signal }); return (ref.current = (await use(g(ref.current))) ?? ref.current);` |  |

## You already have this

A variable with a queue at the door. The queue is the only part that needs a library.

**The platform already does it** (`platform`, 13)

- `SynchronizedRef.getUnsafe` → `ref.current`
- `SynchronizedRef.get` → `ref.current`
- `SynchronizedRef.getAndSet` → `const old = ref.current; ref.current = value`
- `SynchronizedRef.getAndUpdate` → `const old = ref.current; ref.current = f(old)`
- `SynchronizedRef.getAndUpdateSome` → `const old = ref.current; ref.current = f(old) ?? old`
- `SynchronizedRef.modify` → `const [out, next] = f(ref.current); ref.current = next`
- `SynchronizedRef.modifySome` → `const r = f(ref.current); if (r !== undefined) ref.current = r[1]`
- `SynchronizedRef.set` → `ref.current = value`
- `SynchronizedRef.setAndGet` → `const now = (ref.current = value)`
- `SynchronizedRef.update` → `ref.current = f(ref.current)`
- `SynchronizedRef.updateAndGet` → `const now = (ref.current = f(ref.current))`
- `SynchronizedRef.updateSome` → `ref.current = f(ref.current) ?? ref.current`
- `SynchronizedRef.updateSomeAndGet` → `const now = (ref.current = f(ref.current) ?? ref.current)`

## Notes and gaps

- Same answer as the page `state-management/synchronizedref.mdx` (P03) and the provisional index row (C09): the only thing this type adds over a plain variable is mutual exclusion across an `await`, and `semaphore(1)` provides exactly that.
- Shape used in the rows: `const ref = { current: initial }; const lock = semaphore(1);`. Rows that do not await need no lock and are identical to the Ref module (batch C10): JavaScript runs one callback at a time.
- The permit is released by `await using` at the end of the block, also on failure and abort (CC-05). `acquire` rejects with the abort reason if `signal` fires while waiting (CC-02).
- Strictly, a synchronous write can still land between a locked update's read and write. If plain `set` must also wait its turn, take the lock there too; upstream does. The rows keep the lock-free form for the synchronous cases and say so here.
- Shared state belongs in a dep built by `wire()` (`deps.session = { ref, lock }`) so it is visible in the op's declared deps (CC-03).
- In the snippets `f` is a pure function and `g` returns an op; `undefined` means "leave it" in the `Some` variants.

---
<!-- file: api/packages/effect/Take.md -->

# packages/effect/Take → better-effect

Upstream purpose: The envelope type used when stream output is passed through a queue or pub/sub: one message is either a non-empty batch of values, a failure, or end-of-stream; plus a converter back to a pull.

Module disposition: not-needed → `IteratorResult<T>` from the iteration protocol; over a `@better-effect/sync` `channel`, closing the channel is the end marker

Package fate: see package summary

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Take` | type | `not-needed` | `IteratorResult<T>`; across a channel: `channel<Result<T, E>>()` plus `ch.close()` for the end | Failure typing follows Q-C08-10 / Q-C10-03 |
| `toPull` | const | `not-needed` | `const { value, done } = await iterator.next()` | Pulling is the iterator protocol (see Pull, batch C10) |

## You already have this

A hand-rolled `{ value, done }`. The iterator protocol got there in 2015.

**The concept is gone; write this instead** (`not-needed`, 2)

- `Take.Take` → `IteratorResult<T>`; across a channel: `channel<Result<T, E>>()` plus `ch.close()` for the end
- `Take.toPull` → `const { value, done } = await iterator.next()`

## Use these instead

Nothing to install for the envelope itself; if you need a push-to-pull bridge, these do it on the platform protocol.

- Nothing to install: `IteratorResult<T>`, `for await`, `ReadableStream` (close and error are part of the stream)
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables): helpers over async iterables (`fromStream`, `buffer`, `collect`). Fits because: plain functions on the iteration protocol; MIT.
- [emittery](https://www.npmjs.com/package/emittery): event emitter whose events are async-iterable. Fits because: turns pushes into `for await` without an envelope type; MIT.

## Notes and gaps

- Three cases upstream, three places they already live: a value is `{ done: false, value }`; the end is `{ done: true }` (or `ch.close()` on a channel, after which `receive` resolves `undefined`); a failure depends on Q-C08-10 / Q-C10-03 (how streams and channels carry typed failures), and until those are decided a producer sends `Result<T, E>` elements.
- Batches: upstream moves arrays for throughput. Elements travel one at a time here; group explicitly with `batch` from `@better-effect/stream` (N-C08-05).

---
<!-- file: api/packages/effect/Terminal.md -->

# packages/effect/Terminal → better-effect

Upstream purpose: A service for interactive command-line I/O: terminal size (current and as a stream of resizes), a queue of key presses with modifier flags, reading one line, writing text, and a "user quit" error raised on Ctrl+C / Ctrl+D.

Module disposition: platform → `node:readline/promises` and `process.stdin` / `process.stdout` (Node, Bun, Deno), behind a small port type in `deps` where tests need a fake; prompt UIs come from a prompt library

Package fate: see package summary

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Terminal` | interface | `platform` | `interface Term { readLine(prompt: string, signal: AbortSignal): Promise<string>; write(text: string): void }` declared in `deps` | A port you own, backed by `node:readline/promises` |
| `Size` | interface | `platform` | `{ columns: process.stdout.columns, rows: process.stdout.rows }`; changes: `process.stdout.on("resize", …)` | Undefined when not a TTY |
| `Key` | interface | `platform` | The `key` argument of Node's `"keypress"` event: `{ name, ctrl, meta, shift, sequence }` | After `readline.emitKeypressEvents(process.stdin)` |
| `UserInput` | interface | `platform` | `for await (const [str, key] of on(process.stdin, "keypress", { signal })) …` | `on` from `node:events`; `str` is `undefined` for non-printing keys |
| `QuitError` | class | `core` | `class Quit extends NamedError("Quit") {}` | Your own tagged error, raised in `mapError` of `airlock` |
| `isQuitError` | const | `core` | `recover(ask, { Quit: () => undefined })` | Or `error.name === "Quit"` |
| `Terminal` | const | `not-needed` | Nothing to write; the dep is a named key: `deps: { term: Term }` | No service tags (CC-03) |
| `make` | const | `platform` | `const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); const line = await rl.question("name? ", { signal })` | As a `wire()` factory, with `rl.close()` on disposal |

## You already have this

A service tag for standard input. The runtime calls it `process.stdin` and charges nothing.

**The concept is gone; write this instead** (`not-needed`, 1)

- `Terminal.Terminal` (const) → Nothing to write; the dep is a named key: `deps: { term: Term }`

**The platform already does it** (`platform`, 5)

- `Terminal.Terminal` (interface) → `interface Term { readLine(prompt: string, signal: AbortSignal): Promise<string>; write(text: string): void }` declared in `deps`
- `Terminal.Size` → `{ columns: process.stdout.columns, rows: process.stdout.rows }`; changes: `process.stdout.on("resize", …)`
- `Terminal.Key` → The `key` argument of Node's `"keypress"` event: `{ name, ctrl, meta, shift, sequence }`
- `Terminal.UserInput` → `for await (const [str, key] of on(process.stdin, "keypress", { signal })) …`
- `Terminal.make` → `const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); const line = await rl.question("name? ", { signal })`

## Use these instead

For anything beyond one question, a prompt library draws the cursor so you do not have to.

- Nothing to install: `readline.createInterface`, `rl.question(text, { signal })`, `readline.emitKeypressEvents`, `process.stdout.columns` / `rows` and its `"resize"` event
- [@clack/prompts](https://www.npmjs.com/package/@clack/prompts): styled text, select, confirm and spinner prompts. Fits because: promise-based, returns a cancel symbol instead of throwing, easy to lift with `airlock`; MIT.
- [@inquirer/prompts](https://www.npmjs.com/package/@inquirer/prompts): input, select, checkbox, password prompts. Fits because: each prompt is an async function that accepts an `AbortSignal`, so op cancellation reaches it (CC-02); MIT.

## Notes and gaps

- Same answer as the page `platform/terminal.mdx` (P03): terminal I/O is a runtime built-in, and CLI frameworks are out of core (G1 parity row "CLI", DL-05).
- Port shape when a fake is wanted (example only): `interface Term { readLine(prompt: string, signal: AbortSignal): Promise<string>; write(text: string): void; size(): { columns: number; rows: number } }`, declared as `deps: { term: Term }`. Production builds it from `readline.createInterface({ input: process.stdin, output: process.stdout })` in `wire()` and closes it on disposal.
- Quit: `rl.question(text, { signal })` rejects with an `AbortError` when the signal fires, and the interface emits `"SIGINT"` on Ctrl+C and `"close"` on Ctrl+D. Map those to one tagged error in the `mapError` argument of `airlock`: `class Quit extends NamedError("Quit") {}`. At the entry point `runMain` (proposal from the page batches, the process-main recipe (`airlocks/main.ts`)) turns an abort into the conventional exit code.
- Key events and resizes are event emitters. To consume them with `for await`, use `events.on(process.stdin, "keypress", { signal })` from `node:events`, which returns an async iterator and stops on abort.

---
<!-- file: api/packages/effect/TextDiff.md -->

# packages/effect/TextDiff → better-effect

Upstream purpose: A minimal-edit-script diff: compare two arrays (with a custom equality), two strings by line or by code point; apply or invert an edit script; group line edits into hunks with context and print them in unified diff format; a typed error for scripts that do not fit their input.

Module disposition: out-of-scope → a text-diff library used directly (`diffLines`, `diffArrays`, `createTwoFilesPatch`, `applyPatch`); better-effect ships no diff algorithm

Package fate: see package summary

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Edit` | type | `out-of-scope` | The change object the library returns: `{ value, added, removed, count }` | One run of the edit script |
| `EditEqual` | interface | `out-of-scope` | A change with `added` and `removed` both false | Same object, flags unset |
| `EditInsert` | interface | `out-of-scope` | A change with `added: true` |  |
| `EditDelete` | interface | `out-of-scope` | A change with `removed: true` |  |
| `Hunk` | interface | `out-of-scope` | An element of `structuredPatch(…).hunks`: `{ oldStart, oldLines, newStart, newLines, lines }` |  |
| `HunkLine` | interface | `out-of-scope` | A string of `hunk.lines`, prefixed with `" "`, `"+"` or `"-"` | Unified-diff convention |
| `TextDiffError` | class | `core` | `class PatchRejected extends NamedError("PatchRejected")<{ file: string }> {}` | Your own tagged error; raised when `applyPatch` returns `false` |
| `isTextDiffError` | const | `core` | `recover(applyChanges, { PatchRejected: () => … })` | Or `error.name === "PatchRejected"` |
| `diffWith` | const | `out-of-scope` | `diffArrays(before, after, { comparator: (a, b) => a.id === b.id })` from the `diff` package |  |
| `diff` | const | `out-of-scope` | `diffArrays(before, after)` from the `diff` package |  |
| `lines` | const | `out-of-scope` | `diffLines(before, after)` from the `diff` package |  |
| `codePoints` | const | `out-of-scope` | `diffArrays([...before], [...after])` from the `diff` package | Spreading a string splits by code point; `diffChars` for the string-returning form |
| `apply` | const | `out-of-scope` | `changes.flatMap((c) => (c.removed ? [] : c.value))` | For array diffs: keep everything that is not a removal |
| `applyText` | const | `out-of-scope` | `const out = applyPatch(before, patch); if (out === false) return fail(new PatchRejected({ file }))` from the `diff` package |  |
| `invert` | const | `out-of-scope` | `reversePatch(patch)` from the `diff` package | For raw changes: swap the `added` and `removed` flags |
| `hunks` | const | `out-of-scope` | `structuredPatch("a.txt", "b.txt", before, after, "", "", { context: 3 }).hunks` from the `diff` package |  |
| `unified` | const | `out-of-scope` | `createTwoFilesPatch("a.txt", "b.txt", before, after)` from the `diff` package |  |

## You already have this

Myers diff, re-implemented next to a concurrency runtime. The standalone versions have had fifteen years of bug reports.

**Not a better-effect job; use this** (`out-of-scope`, 15)

- `TextDiff.Edit` → The change object the library returns: `{ value, added, removed, count }`
- `TextDiff.EditEqual` → A change with `added` and `removed` both false
- `TextDiff.EditInsert` → A change with `added: true`
- `TextDiff.EditDelete` → A change with `removed: true`
- `TextDiff.Hunk` → An element of `structuredPatch(…).hunks`: `{ oldStart, oldLines, newStart, newLines, lines }`
- `TextDiff.HunkLine` → A string of `hunk.lines`, prefixed with `" "`, `"+"` or `"-"`
- `TextDiff.diffWith` → `diffArrays(before, after, { comparator: (a, b) => a.id === b.id })` from the `diff` package
- `TextDiff.diff` → `diffArrays(before, after)` from the `diff` package
- `TextDiff.lines` → `diffLines(before, after)` from the `diff` package
- `TextDiff.codePoints` → `diffArrays([...before], [...after])` from the `diff` package
- `TextDiff.apply` → `changes.flatMap((c) => (c.removed ? [] : c.value))`
- `TextDiff.applyText` → `const out = applyPatch(before, patch); if (out === false) return fail(new PatchRejected({ file }))` from the `diff` package
- `TextDiff.invert` → `reversePatch(patch)` from the `diff` package
- `TextDiff.hunks` → `structuredPatch("a.txt", "b.txt", before, after, "", "", { context: 3 }).hunks` from the `diff` package
- `TextDiff.unified` → `createTwoFilesPatch("a.txt", "b.txt", before, after)` from the `diff` package

## Use these instead

Diffing is a solved, standalone problem; pick by output format.

- [diff](https://www.npmjs.com/package/diff): line, word, character and array diffs; unified patches; `applyPatch`, `reversePatch`, `structuredPatch`. Fits because: pure synchronous functions with bundled types, one call per row in the table; BSD-3-Clause.
- [fast-diff](https://www.npmjs.com/package/fast-diff): character-level diff returning `[op, text]` tuples. Fits because: tiny and fast when only an edit script is needed (editors, CRDT glue); Apache-2.0.
- [diff-match-patch-es](https://www.npmjs.com/package/diff-match-patch-es): diff, fuzzy match and patch application. Fits because: ESM, tree-shakeable rewrite of the classic algorithm set, for patches that must apply to drifted text; Apache-2.0.

## Notes and gaps

- Out of scope by DL-03 and QG-08: a diff algorithm is neither composition nor resilience, and a maintained library exists. Rows name the `diff` package call; any of the listed libraries works.
- Typed failure when a patch does not fit: `applyPatch` returns `false`. Inside an op: `const out = applyPatch(text, patch); if (out === false) return fail(new PatchRejected({ file }));` with `class PatchRejected extends NamedError("PatchRejected")<{ file: string }> {}`.
- Diffing large inputs is CPU-bound and synchronous; it blocks the event loop and cannot be aborted by `signal` (R1 RISK-02, cooperative cancellation). For large files run it in a worker thread.
- Test runners print diffs for failed assertions already; this module is for application features (showing changes to users, generating patches).

---
<!-- file: api/packages/effect/Tracer.md -->

# packages/effect/Tracer → better-effect

Upstream purpose: The tracing abstraction of the runtime: the tracer and span interfaces (identity, parent, attributes, events, links, status, kind), span options, references that hold the active tracer, the parent span, propagation and trace-level settings, and a built-in in-memory tracer used when no exporter is installed.

Module disposition: standard → the OpenTelemetry Trace API (`@opentelemetry/api`) used directly, with `traced("loadUser", op)` from `@better-effect/opentelemetry` for spans around ops (CC-07, ST-16, ST-17)

Package fate: see package summary

## Exports (22)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Tracer` | interface | `standard` | `import { trace, type Tracer } from "@opentelemetry/api"; const tracer = trace.getTracer("billing")` |  |
| `EffectPrimitive` | interface | `not-needed` | Nothing to write; an op is an async function and needs no tracer-specific evaluation hook | Interpreter plumbing (DL-01) |
| `SpanStatus` | type | `standard` | `span.setStatus({ code: SpanStatusCode.ERROR, message })`; `span.end()` | Start and end times are kept by the SDK |
| `AnySpan` | type | `standard` | `Span \| SpanContext` from `@opentelemetry/api` |  |
| `ParentSpanKey` | const | `not-needed` | Nothing to write; the parent lives in the OTel context | String key of a context service |
| `ParentSpan` | class | `standard` | `trace.getActiveSpan()`; to set one: `context.with(trace.setSpan(context.active(), parent), () => run(op, deps))` |  |
| `ExternalSpan` | interface | `standard` | `SpanContext`: `{ traceId, spanId, traceFlags, isRemote: true }` |  |
| `SpanOptions` | interface | `open` | Today: `tracer.startActiveSpan("charge", { kind: SpanKind.CLIENT, attributes, links }, async (span) => { try { … } finally { span.end(); } })`. Q-C12-02 | Does `traced` accept span options? R6: becomes `package` once ⚑ D-42 (recommended, not decided) is confirmed. |
| `SpanOptionsNoTrace` | interface | `standard` | `SpanOptions` from `@opentelemetry/api`: `{ kind, attributes, links, root, startTime }` |  |
| `TraceOptions` | interface | `not-needed` | Nothing to write; `span.recordException(error)` carries the native stack | No synthetic stack capture (QG-02) |
| `SpanKind` | type | `standard` | `SpanKind.CLIENT`, `SERVER`, `PRODUCER`, `CONSUMER`, `INTERNAL` from `@opentelemetry/api` |  |
| `Span` | interface | `standard` | `Span` from `@opentelemetry/api`: `setAttribute`, `addEvent`, `recordException`, `setStatus`, `end` |  |
| `SpanLink` | interface | `standard` | `Link`: `{ context: other.spanContext(), attributes }` |  |
| `make` | const | `standard` | `new NodeSDK({ spanProcessors: [new BatchSpanProcessor(exporter)] }).start()` | A custom backend is a `SpanExporter` or `SpanProcessor`, not a tracer |
| `externalSpan` | const | `standard` | `const ctx = propagation.extract(context.active(), request.headers)`; by hand: `trace.setSpanContext(context.active(), { traceId, spanId, traceFlags: TraceFlags.SAMPLED, isRemote: true })` | W3C Trace Context (ST-17) |
| `DisablePropagation` | const | `standard` | `context.with(suppressTracing(context.active()), () => run(op, deps))` | `suppressTracing` from `@opentelemetry/core` |
| `CurrentTraceLevel` | const | `standard` | `new NodeSDK({ sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(0.1) }) })` | No span levels in OTel; sampling is the control |
| `MinimumTraceLevel` | const | `standard` | The same sampler; or leave `traced` off ops whose spans are noise | Same |
| `TracerKey` | const | `not-needed` | Nothing to write; tracers are looked up by name | String key of a context reference |
| `Tracer` | const | `standard` | `trace.getTracer("billing", version)`; in tests `trace.setGlobalTracerProvider(testProvider)` | Same row as `Effect.tracer` (C08) |
| `nativeTracer` | const | `not-needed` | Nothing to write; with no SDK registered the OTel API hands out non-recording spans | The default is already a no-op |
| `NativeSpan` | class | `not-needed` | `new InMemorySpanExporter()` with a `SimpleSpanProcessor`, then `exporter.getFinishedSpans()` in tests | In-memory spans belong to the SDK |

## You already have this

A tracing interface shaped like OpenTelemetry, so that a recipe can translate it into OpenTelemetry.

**The concept is gone; write this instead** (`not-needed`, 6)

- `Tracer.EffectPrimitive` → Nothing to write; an op is an async function and needs no tracer-specific evaluation hook
- `Tracer.ParentSpanKey` → Nothing to write; the parent lives in the OTel context
- `Tracer.TraceOptions` → Nothing to write; `span.recordException(error)` carries the native stack
- `Tracer.TracerKey` → Nothing to write; tracers are looked up by name
- `Tracer.nativeTracer` → Nothing to write; with no SDK registered the OTel API hands out non-recording spans
- `Tracer.NativeSpan` → `new InMemorySpanExporter()` with a `SimpleSpanProcessor`, then `exporter.getFinishedSpans()` in tests

**An open standard covers it** (`standard`, 15)

- `Tracer.Tracer` (interface) → `import { trace, type Tracer } from "@opentelemetry/api"; const tracer = trace.getTracer("billing")`
- `Tracer.SpanStatus` → `span.setStatus({ code: SpanStatusCode.ERROR, message })`; `span.end()`
- `Tracer.AnySpan` → `Span | SpanContext` from `@opentelemetry/api`
- `Tracer.ParentSpan` → `trace.getActiveSpan()`; to set one: `context.with(trace.setSpan(context.active(), parent), () => run(op, deps))`
- `Tracer.ExternalSpan` → `SpanContext`: `{ traceId, spanId, traceFlags, isRemote: true }`
- `Tracer.SpanOptionsNoTrace` → `SpanOptions` from `@opentelemetry/api`: `{ kind, attributes, links, root, startTime }`
- `Tracer.SpanKind` → `SpanKind.CLIENT`, `SERVER`, `PRODUCER`, `CONSUMER`, `INTERNAL` from `@opentelemetry/api`
- `Tracer.Span` → `Span` from `@opentelemetry/api`: `setAttribute`, `addEvent`, `recordException`, `setStatus`, `end`
- `Tracer.SpanLink` → `Link`: `{ context: other.spanContext(), attributes }`
- `Tracer.make` → `new NodeSDK({ spanProcessors: [new BatchSpanProcessor(exporter)] }).start()`
- `Tracer.externalSpan` → `const ctx = propagation.extract(context.active(), request.headers)`; by hand: `trace.setSpanContext(context.active(), { traceId, spanId, traceFlags: TraceFlags.SAMPLED, isRemote: true })`
- `Tracer.DisablePropagation` → `context.with(suppressTracing(context.active()), () => run(op, deps))`
- `Tracer.CurrentTraceLevel` → `new NodeSDK({ sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(0.1) }) })`
- `Tracer.MinimumTraceLevel` → The same sampler; or leave `traced` off ops whose spans are noise
- `Tracer.Tracer` (const) → `trace.getTracer("billing", version)`; in tests `trace.setGlobalTracerProvider(testProvider)`

## Use these instead

The upstream types mirror these one for one; skip the mirror.

- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): `trace.getTracer`, `Span`, `SpanKind`, `SpanStatusCode`, `context`, `propagation`. Fits because: the API better-effect targets directly, a no-op until an SDK is registered; Apache-2.0.
- [@opentelemetry/sdk-trace](https://www.npmjs.com/package/@opentelemetry/sdk-trace): `NodeTracerProvider`, span processors and samplers for Node. Fits because: the standard SDK; registers the `AsyncLocalStorage` context manager so the active span follows `await`; Apache-2.0.

## Notes and gaps

- G1 parity row "Logging, metrics, tracing → OpenTelemetry API directly; `traced(name, op)`; no own logger" and DL-03. There is no better-effect tracer interface: application code and `@better-effect/opentelemetry` both talk to `@opentelemetry/api`.
- `traced("charge", op)` opens a span named `charge` around one run of the op, records a typed failure as status ERROR with the error tag as an attribute, records a defect with `recordException`, marks an abort, and ends the span (RT-03). Everything finer (attributes, events, links) is the OTel API on `trace.getActiveSpan()`.
- Q-C12-02 (open): does `traced` take span options as a third argument, `traced("charge", op, { kind: SpanKind.CLIENT, attributes, links, root })`, or is `traced` name-only and anything else done with `tracer.startActiveSpan` by hand? G2 lists only `traced(name, op)`. Outgoing calls want `kind: CLIENT` and consumers want links, so name-only pushes common cases to the long form. Related: the P03 tracing page asks how `traced` makes its span active for nested ops (OTel context manager versus carrying the context on the op `ctx`).
- Without a registered SDK the OTel API returns non-recording spans, which is the counterpart of upstream's built-in tracer: code runs, nothing is exported. Tests register a provider with `InMemorySpanExporter` and assert on finished spans.
- Trace levels do not exist in OpenTelemetry. The control that does exist is sampling (`ParentBasedSampler`, `TraceIdRatioBasedSampler`) on the provider, plus not wrapping an op in `traced` when its span would be noise.
- Incoming trace context is extracted from headers with `propagation.extract(context.active(), request.headers)` (W3C Trace Context, ST-17); recipes (the `airlocks/` recipes (DL-05)) do this at the edge.

---
<!-- file: api/packages/effect/Trie.md -->

# packages/effect/Trie → better-effect

Upstream purpose: An immutable prefix tree keyed by strings: insert, remove, look up, iterate in alphabetical order, list keys / values / entries under a prefix, find the longest stored prefix of a string, and map / filter / reduce over the values.

Module disposition: out-of-scope → a `Map<string, V>` with `startsWith` filtering for small sets; a trie library for large ones

Package fate: see package summary

## Exports (29)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Trie` | interface | `out-of-scope` | `Map<string, V>` (or `TrieMap<string, V>` from a trie library) |  |
| `empty` | const | `out-of-scope` | `new Map<string, V>()` |  |
| `fromIterable` | const | `out-of-scope` | `new Map(entries)` |  |
| `make` | const | `out-of-scope` | `new Map([["call", 1], ["me", 2]])` |  |
| `insert` | const | `out-of-scope` | `new Map(m).set(key, value)` | Drop the copy when sharing is not a concern |
| `keys` | const | `out-of-scope` | `[...m.keys()].toSorted()` |  |
| `values` | const | `out-of-scope` | `[...m].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v)` | Values in key order |
| `entries` | const | `out-of-scope` | `[...m].toSorted(([a], [b]) => (a < b ? -1 : 1))` |  |
| `toEntries` | const | `out-of-scope` | `[...m].toSorted(([a], [b]) => (a < b ? -1 : 1))` | Already an array |
| `keysWithPrefix` | const | `out-of-scope` | `m.keys().filter((k) => k.startsWith(prefix)).toArray().toSorted()` |  |
| `valuesWithPrefix` | const | `out-of-scope` | `m.entries().filter(([k]) => k.startsWith(prefix)).map(([, v]) => v).toArray()` |  |
| `entriesWithPrefix` | const | `out-of-scope` | `m.entries().filter(([k]) => k.startsWith(prefix)).toArray()` |  |
| `toEntriesWithPrefix` | const | `out-of-scope` | `m.entries().filter(([k]) => k.startsWith(prefix)).toArray()` | Already an array |
| `longestPrefixOf` | const | `out-of-scope` | `let best: [string, V] \| undefined; for (const e of m) if (text.startsWith(e[0]) && e[0].length > (best?.[0].length ?? -1)) best = e;` | `undefined` when no stored key is a prefix |
| `size` | const | `out-of-scope` | `m.size` |  |
| `get` | const | `out-of-scope` | `m.get(key)` | `V \| undefined` instead of Option |
| `has` | const | `out-of-scope` | `m.has(key)` |  |
| `isEmpty` | const | `out-of-scope` | `m.size === 0` |  |
| `getUnsafe` | const | `out-of-scope` | `const v = m.get(key); if (v === undefined) throw new Error("missing key " + key)` | A missing key you did not expect is a defect |
| `remove` | const | `out-of-scope` | `const next = new Map(m); next.delete(key)` |  |
| `reduce` | const | `out-of-scope` | `m.entries().reduce((acc, [k, v]) => f(acc, v, k), initial)` |  |
| `map` | const | `out-of-scope` | `new Map(m.entries().map(([k, v]) => [k, f(v, k)]))` |  |
| `filter` | const | `out-of-scope` | `new Map(m.entries().filter(([k, v]) => pred(v, k)))` |  |
| `filterMap` | const | `out-of-scope` | `new Map(m.entries().flatMap(([k, v]) => { const r = f(v, k); return r === undefined ? [] : [[k, r] as const]; }))` | `undefined` means "drop" |
| `compact` | const | `out-of-scope` | `new Map(m.entries().filter(([, v]) => v !== undefined))` |  |
| `forEach` | const | `out-of-scope` | `for (const [k, v] of m) f(v, k)` |  |
| `modify` | const | `out-of-scope` | `const v = m.get(key); const next = v === undefined ? m : new Map(m).set(key, f(v))` |  |
| `removeMany` | const | `out-of-scope` | `const next = new Map(m); for (const k of keys) next.delete(k)` |  |
| `insertMany` | const | `out-of-scope` | `new Map([...m, ...entries])` |  |

## You already have this

A prefix tree in the standard library of an effect system. For under ten thousand keys, `startsWith` in a loop wins on every axis including reading it.

**Not a better-effect job; use this** (`out-of-scope`, 29)

- `Trie.Trie` → `Map<string, V>` (or `TrieMap<string, V>` from a trie library)
- `Trie.empty` → `new Map<string, V>()`
- `Trie.fromIterable` → `new Map(entries)`
- `Trie.make` → `new Map([["call", 1], ["me", 2]])`
- `Trie.insert` → `new Map(m).set(key, value)`
- `Trie.keys` → `[...m.keys()].toSorted()`
- `Trie.values` → `[...m].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v)`
- `Trie.entries` → `[...m].toSorted(([a], [b]) => (a < b ? -1 : 1))`
- `Trie.toEntries` → `[...m].toSorted(([a], [b]) => (a < b ? -1 : 1))`
- `Trie.keysWithPrefix` → `m.keys().filter((k) => k.startsWith(prefix)).toArray().toSorted()`
- `Trie.valuesWithPrefix` → `m.entries().filter(([k]) => k.startsWith(prefix)).map(([, v]) => v).toArray()`
- `Trie.entriesWithPrefix` → `m.entries().filter(([k]) => k.startsWith(prefix)).toArray()`
- `Trie.toEntriesWithPrefix` → `m.entries().filter(([k]) => k.startsWith(prefix)).toArray()`
- `Trie.longestPrefixOf` → `let best: [string, V] | undefined; for (const e of m) if (text.startsWith(e[0]) && e[0].length > (best?.[0].length ?? -1)) best = e;`
- `Trie.size` → `m.size`
- `Trie.get` → `m.get(key)`
- `Trie.has` → `m.has(key)`
- `Trie.isEmpty` → `m.size === 0`
- `Trie.getUnsafe` → `const v = m.get(key); if (v === undefined) throw new Error("missing key " + key)`
- `Trie.remove` → `const next = new Map(m); next.delete(key)`
- `Trie.reduce` → `m.entries().reduce((acc, [k, v]) => f(acc, v, k), initial)`
- `Trie.map` → `new Map(m.entries().map(([k, v]) => [k, f(v, k)]))`
- `Trie.filter` → `new Map(m.entries().filter(([k, v]) => pred(v, k)))`
- `Trie.filterMap` → `new Map(m.entries().flatMap(([k, v]) => { const r = f(v, k); return r === undefined ? [] : [[k, r] as const]; }))`
- `Trie.compact` → `new Map(m.entries().filter(([, v]) => v !== undefined))`
- `Trie.forEach` → `for (const [k, v] of m) f(v, k)`
- `Trie.modify` → `const v = m.get(key); const next = v === undefined ? m : new Map(m).set(key, f(v))`
- `Trie.removeMany` → `const next = new Map(m); for (const k of keys) next.delete(k)`
- `Trie.insertMany` → `new Map([...m, ...entries])`

## Use these instead

When the key set is large enough that a linear scan shows up in a profile:

- Nothing to install: `Map<string, V>`, `m.keys().filter((k) => k.startsWith(prefix))` (ES2025 iterator helpers), `toSorted()`
- [mnemonist](https://www.npmjs.com/package/mnemonist): `Trie` and `TrieMap` (prefix search), plus heaps, LRU caches and other structures. Fits because: plain classes with bundled types, no runtime of their own; MIT.
- [trie-search](https://www.npmjs.com/package/trie-search): prefix search over objects for autocomplete. Fits because: small and purpose-built for the usual use case (type-ahead); MIT.

## Notes and gaps

- Out of scope: better-effect ships no collections (DL-03; see HashMap, Chunk and Graph in earlier batches). The rows show the `Map` expression, which is correct for any size and fast enough for small ones; swap in a trie library behind the same three functions if profiling says so.
- Ordering: upstream iterates alphabetically. A `Map` iterates in insertion order, so rows that expose order add `.toSorted()`.
- Immutability: upstream returns a new trie from every update. With a `Map`, copy when an update must not be shared: `const next = new Map(m).set(key, value)`.
- HTTP routing, the classic trie use, belongs to the framework behind the `airlocks/` recipes (DL-05) (Hono and Fastify bring their own routers).
- In the snippets `m` is a `Map<string, V>`.

---
<!-- file: api/packages/effect/Tuple.md -->

# packages/effect/Tuple → better-effect

Upstream purpose: Typed helpers for fixed-length arrays: construct, read by index, pick or omit indices, append, transform selected positions, reorder, map with type-level lambdas, and build element-wise equivalence, ordering, combiners and reducers.

Module disposition: platform → array literals with `as const`, tuple types, destructuring and spread

Package fate: see package summary

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `platform` | `const pair = [1, "a"] as const` |  |
| `get` | const | `platform` | `pair[0]` |  |
| `pick` | const | `platform` | `const picked = [t[0], t[2]] as const` |  |
| `omit` | const | `platform` | `const [first, , third] = t; const rest = [first, third] as const` |  |
| `appendElement` | const | `platform` | `[...pair, true] as const` |  |
| `appendElements` | const | `platform` | `[...a, ...b] as const` |  |
| `evolve` | const | `platform` | `const [name, age] = t; const next = [name.trim(), age + 1] as const` |  |
| `renameIndices` | const | `platform` | `const [a, b] = pair; const swapped = [b, a] as const` | Reordering is destructuring |
| `map` | const | `platform` | `pair.map(f) as [R, R]` | Annotate the tuple shape; no type-level lambda |
| `mapPick` | const | `platform` | `const next = [f(t[0]), t[1], f(t[2])] as const` |  |
| `mapOmit` | const | `platform` | `const next = [t[0], f(t[1]), f(t[2])] as const` |  |
| `makeEquivalence` | const | `not-needed` | `const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1]` | A plain function |
| `makeOrder` | const | `platform` | `points.toSorted((a, b) => a[0] - b[0] \|\| a[1] - b[1])` |  |
| `isTupleOf` | re-export | `platform` | `const isPair = <T>(xs: readonly T[]): xs is readonly [T, T] => xs.length === 2` |  |
| `isTupleOfAtLeast` | re-export | `platform` | `const hasTwo = <T>(xs: readonly T[]): xs is readonly [T, T, ...T[]] => xs.length >= 2` |  |
| `makeCombiner` | function | `not-needed` | `const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]]` | A plain binary function |
| `makeReducer` | function | `not-needed` | `points.reduce(add, [0, 0])` | Function plus initial value |

## You already have this

A tuple is an array that knows its length. TypeScript already knows it too.

**The concept is gone; write this instead** (`not-needed`, 3)

- `Tuple.makeEquivalence` → `const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1]`
- `Tuple.makeCombiner` → `const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]]`
- `Tuple.makeReducer` → `points.reduce(add, [0, 0])`

**The platform already does it** (`platform`, 14)

- `Tuple.make` → `const pair = [1, "a"] as const`
- `Tuple.get` → `pair[0]`
- `Tuple.pick` → `const picked = [t[0], t[2]] as const`
- `Tuple.omit` → `const [first, , third] = t; const rest = [first, third] as const`
- `Tuple.appendElement` → `[...pair, true] as const`
- `Tuple.appendElements` → `[...a, ...b] as const`
- `Tuple.evolve` → `const [name, age] = t; const next = [name.trim(), age + 1] as const`
- `Tuple.renameIndices` → `const [a, b] = pair; const swapped = [b, a] as const`
- `Tuple.map` → `pair.map(f) as [R, R]`
- `Tuple.mapPick` → `const next = [f(t[0]), t[1], f(t[2])] as const`
- `Tuple.mapOmit` → `const next = [t[0], f(t[1]), f(t[2])] as const`
- `Tuple.makeOrder` → `points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])`
- `Tuple.isTupleOf` → `const isPair = <T>(xs: readonly T[]): xs is readonly [T, T] => xs.length === 2`
- `Tuple.isTupleOfAtLeast` → `const hasTwo = <T>(xs: readonly T[]): xs is readonly [T, T, ...T[]] => xs.length >= 2`

## Use these instead

Optional; destructuring covers nearly all of it.

- Nothing to install: `[a, b] as const`, `const [x, y] = pair`, `[...pair, c] as const`, `satisfies readonly [A, B]`
- [type-fest](https://www.npmjs.com/package/type-fest): tuple type helpers (`FixedLengthArray`, `ReadonlyTuple`, `LastArrayElement`). Fits because: types only; MIT or CC0.
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `zip`, `unzip`, `isEqual` for element-wise work on arrays. Fits because: plain typed functions; MIT.

## Notes and gaps

- TypeScript tracks tuple types through destructuring and spread, so the run-time helpers reduce to literals. `as const` (or a `satisfies` annotation) keeps the tuple type instead of widening to an array.
- The lambda-based `map` family shares the HKT encoding of the Struct module and has no counterpart; `pair.map(f)` returns an array type, so annotate the result when the tuple shape matters: `pair.map(f) as [R, R]`.
- `isTupleOf` / `isTupleOfAtLeast` are length checks with a type predicate; write the predicate once where it is needed.

---
<!-- file: api/packages/effect/TxChunk.md -->

# packages/effect/TxChunk → better-effect

Upstream purpose: A transactional variable holding an immutable sequence, with append, prepend, take, drop, slice, map, filter and concat as transactional updates.

Module disposition: not-needed → a plain array in a variable, updated with native array methods in a synchronous block

Package fate: see package summary

## Exports (23)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TxChunk` | interface | `not-needed` | `let items: T[] = []` |  |
| `make` | const | `not-needed` | `let items = [...initial]` |  |
| `empty` | const | `not-needed` | `let items: T[] = []` |  |
| `fromIterable` | const | `not-needed` | `let items = Array.from(iterable)` |  |
| `makeUnsafe` | const | `not-needed` | `let items = [...initial]` | No safe/unsafe pair |
| `isTxChunk` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |
| `modify` | const | `not-needed` | `const [out, next] = f(items); items = next` |  |
| `update` | const | `not-needed` | `items = f(items)` |  |
| `get` | const | `not-needed` | `items` | Hand out `items.slice()` if the reader must not see later changes |
| `set` | const | `not-needed` | `items = next` |  |
| `append` | const | `not-needed` | `items.push(x)` |  |
| `prepend` | const | `not-needed` | `items.unshift(x)` |  |
| `size` | const | `not-needed` | `items.length` |  |
| `isEmpty` | const | `not-needed` | `items.length === 0` |  |
| `isNonEmpty` | const | `not-needed` | `items.length > 0` |  |
| `take` | const | `not-needed` | `items = items.slice(0, n)` |  |
| `drop` | const | `not-needed` | `items = items.slice(n)` |  |
| `slice` | const | `not-needed` | `items = items.slice(start, end)` |  |
| `map` | const | `not-needed` | `items = items.map(f)` |  |
| `filter` | const | `not-needed` | `items = items.filter(pred)` |  |
| `appendAll` | const | `not-needed` | `items.push(...more)` |  |
| `prependAll` | const | `not-needed` | `items.unshift(...more)` |  |
| `concat` | const | `not-needed` | `items = items.concat(other)` |  |

## You already have this

An array in a transaction in a single-threaded language. Belt, braces, and a second belt.

**The concept is gone; write this instead** (`not-needed`, 23)

- `TxChunk.TxChunk` → `let items: T[] = []`
- `TxChunk.make` → `let items = [...initial]`
- `TxChunk.empty` → `let items: T[] = []`
- `TxChunk.fromIterable` → `let items = Array.from(iterable)`
- `TxChunk.makeUnsafe` → `let items = [...initial]`
- `TxChunk.isTxChunk` → Nothing to write; the value is typed where it is created
- `TxChunk.modify` → `const [out, next] = f(items); items = next`
- `TxChunk.update` → `items = f(items)`
- `TxChunk.get` → `items`
- `TxChunk.set` → `items = next`
- `TxChunk.append` → `items.push(x)`
- `TxChunk.prepend` → `items.unshift(x)`
- `TxChunk.size` → `items.length`
- `TxChunk.isEmpty` → `items.length === 0`
- `TxChunk.isNonEmpty` → `items.length > 0`
- `TxChunk.take` → `items = items.slice(0, n)`
- `TxChunk.drop` → `items = items.slice(n)`
- `TxChunk.slice` → `items = items.slice(start, end)`
- `TxChunk.map` → `items = items.map(f)`
- `TxChunk.filter` → `items = items.filter(pred)`
- `TxChunk.appendAll` → `items.push(...more)`
- `TxChunk.prependAll` → `items.unshift(...more)`
- `TxChunk.concat` → `items = items.concat(other)`

## Use these instead

Nothing is needed for the array. For exclusion across awaits or all-or-nothing nested updates:

- Nothing to install: `Array.prototype` (`push`, `unshift`, `slice`, `map`, `filter`, `concat`, ES2023 `toSpliced` / `with`)
- [async-mutex](https://www.npmjs.com/package/async-mutex): promise-based `Mutex` and `Semaphore` with `runExclusive`. Fits because: for code that has not adopted `@better-effect/sync` yet; plain promises, no runtime; MIT.
- [immer](https://www.npmjs.com/package/immer): build the next state from a draft and swap it in one assignment. Fits because: gives all-or-nothing updates of nested state without a journal; MIT.

## Notes and gaps

- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- What a transaction added upstream, and where each part goes: (1) atomic multi-step updates: a synchronous block; (2) exclusion across an `await`: `await using _lock = await lock.acquire({ signal })` with `semaphore(1)` from `@better-effect/sync`; (3) "retry until the state allows it": wait on a `gate` (N-C09-03), a `Promise.withResolvers()` handle, or `channel.receive`; (4) rollback when a later step fails: validate before mutating, or build the next value and assign it in one statement.
- No Chunk type (see Chunk, batch C08): the value is a plain array. The rows use reassignment (`items = …`) for the operations that upstream expresses as replacing the whole sequence, and in-place methods where that is what the code means.
- In the snippets `let items: T[] = []`.

---
<!-- file: api/packages/effect/TxDeferred.md -->

# packages/effect/TxDeferred → better-effect

Upstream purpose: A write-once transactional cell: it starts empty, is completed exactly once with a success or failure, and transactions that read it before then wait until it is completed.

Module disposition: platform → `Promise.withResolvers()` (DL-34; no transaction is needed: code between two `await`s is already atomic)

Package fate: see package summary

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TxDeferred` | interface | `platform` | `PromiseWithResolvers<Result<A, E>>`, from `Promise.withResolvers<Result<A, E>>()` | Part of TxDeferred → platform (DL-34) |
| `make` | const | `platform` | `const d = Promise.withResolvers<Result<A, E>>()` | Part of TxDeferred → platform (DL-34) |
| `await` | re-export | `platform` | `const result = await d.promise` | Resolves to a `Result<A, E>` |
| `poll` | const | `platform` | `done ? result : undefined` with a local flag and the settled `Result` | A `Result<A, E>` or `undefined`; no Option |
| `done` | const | `platform` | `d.resolve(result)` | With a `Result<A, E>`; a second `resolve` is ignored by the platform |
| `succeed` | const | `platform` | `d.resolve(ok(value))` | Part of TxDeferred → platform (DL-34) |
| `fail` | const | `platform` | `d.resolve(err(error))` | Part of TxDeferred → platform (DL-34) |
| `isTxDeferred` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |

## You already have this
A promise, with a journal. `Promise.withResolvers()` skipped the journal.

**Built into the language or runtime** (`platform`, 7)

- `TxDeferred.TxDeferred` → `PromiseWithResolvers<Result<A, E>>`, from `Promise.withResolvers<Result<A, E>>()`
- `TxDeferred.make` → `const d = Promise.withResolvers<Result<A, E>>()`
- `TxDeferred.await` → `const result = await d.promise`
- `TxDeferred.poll` → `done ? result : undefined` with a local flag and the settled `Result`
- `TxDeferred.done` → `d.resolve(result)`
- `TxDeferred.succeed` → `d.resolve(ok(value))`
- `TxDeferred.fail` → `d.resolve(err(error))`

**The concept is gone; write this instead** (`not-needed`, 1)

- `TxDeferred.isTxDeferred` → Nothing to write; the value is typed where it is created

## Notes and gaps
- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- Same handle as the Deferred module (batch C08): `Promise.withResolvers<Result<A, E>>()` (DL-34; `deferred` is not in `@better-effect/sync`). A local flag replaces `isDone`; a second `resolve` is ignored by the platform.
- The transactional part (compose "wait for this cell" with other conditions atomically) has no counterpart; wait for several things with `race` or `all` from `@better-effect/core`.

---
<!-- file: api/packages/effect/TxHashMap.md -->

# packages/effect/TxHashMap → better-effect

Upstream purpose: A transactional key-value map: lookups, inserts, removals, bulk updates, snapshots and whole-map transforms (map, filter, reduce, find) performed atomically inside transactions.

Module disposition: not-needed → a `Map` in a variable or a dep, updated in a synchronous block

Package fate: see package summary

## Exports (38)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TxHashMap` | interface | `not-needed` | `Map<K, V>` |  |
| `TxHashMap` | namespace | `not-needed` | Nothing to write; `K` and `V` are the type parameters of `Map<K, V>` | Key/value type extractors |
| `empty` | const | `not-needed` | `new Map<K, V>()` |  |
| `make` | const | `not-needed` | `new Map([["a", 1], ["b", 2]])` |  |
| `fromIterable` | const | `not-needed` | `new Map(entries)` |  |
| `get` | const | `not-needed` | `m.get(key)` | `V \| undefined` instead of Option |
| `set` | const | `not-needed` | `m.set(key, value)` |  |
| `has` | const | `not-needed` | `m.has(key)` |  |
| `remove` | const | `not-needed` | `m.delete(key)` | Returns whether the key was present |
| `clear` | const | `not-needed` | `m.clear()` |  |
| `size` | const | `not-needed` | `m.size` |  |
| `isEmpty` | const | `not-needed` | `m.size === 0` |  |
| `isNonEmpty` | const | `not-needed` | `m.size > 0` |  |
| `modify` | const | `not-needed` | `const v = m.get(key); if (v !== undefined) m.set(key, f(v))` |  |
| `modifyAt` | const | `not-needed` | `const next = f(m.get(key)); if (next === undefined) m.delete(key); else m.set(key, next)` | Upsert or delete in one step |
| `keys` | const | `not-needed` | `[...m.keys()]` |  |
| `values` | const | `not-needed` | `[...m.values()]` |  |
| `entries` | const | `not-needed` | `[...m]` |  |
| `snapshot` | const | `not-needed` | `new Map(m)` |  |
| `union` | const | `not-needed` | `for (const [k, v] of other) m.set(k, v)` |  |
| `removeMany` | const | `not-needed` | `for (const k of keys) m.delete(k)` |  |
| `setMany` | const | `not-needed` | `for (const [k, v] of entries) m.set(k, v)` |  |
| `isTxHashMap` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |
| `getHash` | const | `not-needed` | `m.get(key)` | No precomputed hashes |
| `hasHash` | const | `not-needed` | `m.has(key)` | No precomputed hashes |
| `map` | const | `not-needed` | `for (const [k, v] of m) m.set(k, f(v, k))` | New map: `new Map(m.entries().map(([k, v]) => [k, f(v, k)]))` |
| `filter` | const | `not-needed` | `for (const [k, v] of m) if (!pred(v, k)) m.delete(k)` | Deleting during `Map` iteration is safe |
| `reduce` | const | `not-needed` | `m.entries().reduce((acc, [k, v]) => f(acc, v, k), initial)` |  |
| `filterMap` | const | `not-needed` | `for (const [k, v] of m) { const r = f(v, k); if (r === undefined) m.delete(k); else m.set(k, r); }` |  |
| `hasBy` | const | `not-needed` | `m.entries().some(([k, v]) => pred(v, k))` |  |
| `findFirst` | const | `not-needed` | `m.entries().find(([k, v]) => pred(v, k))` | `[K, V] \| undefined` |
| `some` | const | `not-needed` | `m.entries().some(([k, v]) => pred(v, k))` |  |
| `every` | const | `not-needed` | `m.entries().every(([k, v]) => pred(v, k))` |  |
| `forEach` | const | `not-needed` | `for (const [k, v] of m) f(v, k)` | With an op per entry: `for (const [k, v] of m) await use(g(v, k))`, or `all([...m].map(…), { concurrency })` |
| `flatMap` | const | `not-needed` | `new Map(m.entries().flatMap(([k, v]) => f(v, k)))` | Each entry expands to zero or more entries; a platform method call, not a better-effect API (CC-08) |
| `compact` | const | `not-needed` | `for (const [k, v] of m) if (v === undefined) m.delete(k)` |  |
| `toEntries` | const | `not-needed` | `[...m]` |  |
| `toValues` | const | `not-needed` | `[...m.values()]` |  |

## You already have this

Thirty-eight exports to make `Map` safe from threads it will never meet.

**The concept is gone; write this instead** (`not-needed`, 38)

- `TxHashMap.TxHashMap` (interface) → `Map<K, V>`
- `TxHashMap.TxHashMap` (namespace) → Nothing to write; `K` and `V` are the type parameters of `Map<K, V>`
- `TxHashMap.empty` → `new Map<K, V>()`
- `TxHashMap.make` → `new Map([["a", 1], ["b", 2]])`
- `TxHashMap.fromIterable` → `new Map(entries)`
- `TxHashMap.get` → `m.get(key)`
- `TxHashMap.set` → `m.set(key, value)`
- `TxHashMap.has` → `m.has(key)`
- `TxHashMap.remove` → `m.delete(key)`
- `TxHashMap.clear` → `m.clear()`
- `TxHashMap.size` → `m.size`
- `TxHashMap.isEmpty` → `m.size === 0`
- `TxHashMap.isNonEmpty` → `m.size > 0`
- `TxHashMap.modify` → `const v = m.get(key); if (v !== undefined) m.set(key, f(v))`
- `TxHashMap.modifyAt` → `const next = f(m.get(key)); if (next === undefined) m.delete(key); else m.set(key, next)`
- `TxHashMap.keys` → `[...m.keys()]`
- `TxHashMap.values` → `[...m.values()]`
- `TxHashMap.entries` → `[...m]`
- `TxHashMap.snapshot` → `new Map(m)`
- `TxHashMap.union` → `for (const [k, v] of other) m.set(k, v)`
- `TxHashMap.removeMany` → `for (const k of keys) m.delete(k)`
- `TxHashMap.setMany` → `for (const [k, v] of entries) m.set(k, v)`
- `TxHashMap.isTxHashMap` → Nothing to write; the value is typed where it is created
- `TxHashMap.getHash` → `m.get(key)`
- `TxHashMap.hasHash` → `m.has(key)`
- `TxHashMap.map` → `for (const [k, v] of m) m.set(k, f(v, k))`
- `TxHashMap.filter` → `for (const [k, v] of m) if (!pred(v, k)) m.delete(k)`
- `TxHashMap.reduce` → `m.entries().reduce((acc, [k, v]) => f(acc, v, k), initial)`
- `TxHashMap.filterMap` → `for (const [k, v] of m) { const r = f(v, k); if (r === undefined) m.delete(k); else m.set(k, r); }`
- `TxHashMap.hasBy` → `m.entries().some(([k, v]) => pred(v, k))`
- `TxHashMap.findFirst` → `m.entries().find(([k, v]) => pred(v, k))`
- `TxHashMap.some` → `m.entries().some(([k, v]) => pred(v, k))`
- `TxHashMap.every` → `m.entries().every(([k, v]) => pred(v, k))`
- `TxHashMap.forEach` → `for (const [k, v] of m) f(v, k)`
- `TxHashMap.flatMap` → `new Map(m.entries().flatMap(([k, v]) => f(v, k)))`
- `TxHashMap.compact` → `for (const [k, v] of m) if (v === undefined) m.delete(k)`
- `TxHashMap.toEntries` → `[...m]`
- `TxHashMap.toValues` → `[...m.values()]`

## Use these instead

Nothing is needed for the map. For exclusion across awaits or all-or-nothing nested updates:

- Nothing to install: `Map`, ES2025 iterator helpers on `m.entries()` / `m.values()`, `new Map(m)` for a snapshot
- [async-mutex](https://www.npmjs.com/package/async-mutex): promise-based `Mutex` and `Semaphore` with `runExclusive`. Fits because: for code that has not adopted `@better-effect/sync` yet; plain promises, no runtime; MIT.
- [immer](https://www.npmjs.com/package/immer): build the next state from a draft and swap it in one assignment. Fits because: gives all-or-nothing updates of nested state without a journal; MIT.

## Notes and gaps

- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- What a transaction added upstream, and where each part goes: (1) atomic multi-step updates: a synchronous block; (2) exclusion across an `await`: `await using _lock = await lock.acquire({ signal })` with `semaphore(1)` from `@better-effect/sync`; (3) "retry until the state allows it": wait on a `gate` (N-C09-03), a `Promise.withResolvers()` handle, or `channel.receive`; (4) rollback when a later step fails: validate before mutating, or build the next value and assign it in one statement.
- Keys follow `Map` identity (`SameValueZero`), not structural equality; use a string or number key, or a key function (see Hash and HashMap, batches C09). `getHash` / `hasHash` therefore have no meaning.
- A consistent snapshot is `new Map(m)` taken in the same synchronous block as the reads that must agree with it.
- In the snippets `const m = new Map<K, V>()`.

---
<!-- file: api/packages/effect/TxHashSet.md -->

# packages/effect/TxHashSet → better-effect

Upstream purpose: A transactional set of unique values: add, remove, membership, set algebra (union, intersection, difference, subset) and transforms performed atomically inside transactions.

Module disposition: not-needed → a `Set` in a variable or a dep, with the ES2025 set methods, updated in a synchronous block

Package fate: see package summary

## Exports (24)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TxHashSet` | interface | `not-needed` | `Set<T>` |  |
| `TxHashSet` | namespace | `not-needed` | Nothing to write; `T` is the type parameter of `Set<T>` | Value type extractor |
| `empty` | const | `not-needed` | `new Set<T>()` |  |
| `make` | const | `not-needed` | `new Set(["a", "b"])` |  |
| `fromIterable` | const | `not-needed` | `new Set(iterable)` |  |
| `fromHashSet` | const | `not-needed` | `new Set(other)` | The source is a `Set` too |
| `isTxHashSet` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |
| `add` | const | `not-needed` | `s.add(x)` |  |
| `remove` | const | `not-needed` | `s.delete(x)` | Returns whether it was present |
| `has` | const | `not-needed` | `s.has(x)` |  |
| `size` | const | `not-needed` | `s.size` |  |
| `isEmpty` | const | `not-needed` | `s.size === 0` |  |
| `isNonEmpty` | const | `not-needed` | `s.size > 0` |  |
| `clear` | const | `not-needed` | `s.clear()` |  |
| `union` | const | `not-needed` | `s = s.union(other)` |  |
| `intersection` | const | `not-needed` | `s = s.intersection(other)` |  |
| `difference` | const | `not-needed` | `s = s.difference(other)` |  |
| `isSubset` | const | `not-needed` | `s.isSubsetOf(other)` |  |
| `some` | const | `not-needed` | `s.values().some(pred)` |  |
| `every` | const | `not-needed` | `s.values().every(pred)` |  |
| `map` | const | `not-needed` | `s = new Set(s.values().map(f))` |  |
| `filter` | const | `not-needed` | `s = new Set(s.values().filter(pred))` |  |
| `reduce` | const | `not-needed` | `s.values().reduce(f, initial)` |  |
| `toHashSet` | const | `not-needed` | `new Set(s)` | A snapshot copy |

## You already have this

A `Set`, transactionally. ES2025 even brought the algebra.

**The concept is gone; write this instead** (`not-needed`, 24)

- `TxHashSet.TxHashSet` (interface) → `Set<T>`
- `TxHashSet.TxHashSet` (namespace) → Nothing to write; `T` is the type parameter of `Set<T>`
- `TxHashSet.empty` → `new Set<T>()`
- `TxHashSet.make` → `new Set(["a", "b"])`
- `TxHashSet.fromIterable` → `new Set(iterable)`
- `TxHashSet.fromHashSet` → `new Set(other)`
- `TxHashSet.isTxHashSet` → Nothing to write; the value is typed where it is created
- `TxHashSet.add` → `s.add(x)`
- `TxHashSet.remove` → `s.delete(x)`
- `TxHashSet.has` → `s.has(x)`
- `TxHashSet.size` → `s.size`
- `TxHashSet.isEmpty` → `s.size === 0`
- `TxHashSet.isNonEmpty` → `s.size > 0`
- `TxHashSet.clear` → `s.clear()`
- `TxHashSet.union` → `s = s.union(other)`
- `TxHashSet.intersection` → `s = s.intersection(other)`
- `TxHashSet.difference` → `s = s.difference(other)`
- `TxHashSet.isSubset` → `s.isSubsetOf(other)`
- `TxHashSet.some` → `s.values().some(pred)`
- `TxHashSet.every` → `s.values().every(pred)`
- `TxHashSet.map` → `s = new Set(s.values().map(f))`
- `TxHashSet.filter` → `s = new Set(s.values().filter(pred))`
- `TxHashSet.reduce` → `s.values().reduce(f, initial)`
- `TxHashSet.toHashSet` → `new Set(s)`

## Use these instead

Nothing is needed for the set. For exclusion across awaits or all-or-nothing nested updates:

- Nothing to install: `Set`, `a.union(b)`, `a.intersection(b)`, `a.difference(b)`, `a.isSubsetOf(b)` (ES2025), iterator helpers on `s.values()`
- [async-mutex](https://www.npmjs.com/package/async-mutex): promise-based `Mutex` and `Semaphore` with `runExclusive`. Fits because: for code that has not adopted `@better-effect/sync` yet; plain promises, no runtime; MIT.
- [immer](https://www.npmjs.com/package/immer): build the next state from a draft and swap it in one assignment. Fits because: gives all-or-nothing updates of nested state without a journal; MIT.

## Notes and gaps

- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- What a transaction added upstream, and where each part goes: (1) atomic multi-step updates: a synchronous block; (2) exclusion across an `await`: `await using _lock = await lock.acquire({ signal })` with `semaphore(1)` from `@better-effect/sync`; (3) "retry until the state allows it": wait on a `gate` (N-C09-03), a `Promise.withResolvers()` handle, or `channel.receive`; (4) rollback when a later step fails: validate before mutating, or build the next value and assign it in one statement.
- Membership follows `Set` identity (`SameValueZero`); for structured values store a string key (see HashSet, batch C09).
- Set algebra methods return a new `Set`; assign it back (`let s`) when the upstream call mutated the transactional set.
- In the snippets `let s = new Set<T>()`.

---
<!-- file: api/packages/effect/TxPriorityQueue.md -->

# packages/effect/TxPriorityQueue → better-effect

Upstream purpose: A transactional priority queue ordered by a comparator: offer elements, peek at or take the smallest (waiting inside the transaction while the queue is empty), take several, and remove or keep elements by predicate.

Module disposition: out-of-scope → a binary heap from a heap library (or a sorted array for small sizes) in a variable; a `gate` from `@better-effect/sync` (N-C09-03) when a consumer must wait for the next element

Package fate: see package summary

## Exports (19)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TxPriorityQueue` | interface | `out-of-scope` | `Heap<Job>` from a heap library | better-effect ships no collections (DL-03) |
| `empty` | const | `out-of-scope` | `const heap = new Heap<Job>((a, b) => a.due - b.due)` |  |
| `fromIterable` | function | `out-of-scope` | `const heap = new Heap<Job>(compare); heap.init([...jobs])` |  |
| `make` | const | `out-of-scope` | `const heap = new Heap<Job>(compare); heap.init([a, b, c])` |  |
| `size` | const | `out-of-scope` | `heap.size()` |  |
| `isEmpty` | const | `out-of-scope` | `heap.isEmpty()` |  |
| `isNonEmpty` | const | `out-of-scope` | `!heap.isEmpty()` |  |
| `peek` | const | `open` | Today: `while (heap.isEmpty()) { ready.close(); await ready.wait(signal); } const next = heap.peek()`. Q-C12-03 | Waits for an element; `gate` is N-C09-03 |
| `peekOption` | const | `out-of-scope` | `heap.peek()` | `undefined` when empty |
| `offer` | const | `out-of-scope` | `heap.push(job); ready.open()` | Open the gate only if a consumer may be waiting |
| `offerAll` | const | `out-of-scope` | `for (const job of jobs) heap.push(job); ready.open()` |  |
| `take` | const | `open` | Today: `while (heap.isEmpty()) { ready.close(); await ready.wait(signal); } const job = heap.pop()`. Q-C12-03 | Waits for an element |
| `takeAll` | const | `out-of-scope` | `const all: Job[] = []; while (!heap.isEmpty()) all.push(heap.pop()!)` | In priority order |
| `takeOption` | const | `out-of-scope` | `heap.pop()` | `undefined` when empty |
| `takeUpTo` | const | `out-of-scope` | `const some: Job[] = []; while (some.length < n && !heap.isEmpty()) some.push(heap.pop()!)` |  |
| `removeIf` | const | `out-of-scope` | `const keep = heap.toArray().filter((j) => !pred(j)); heap.init(keep)` |  |
| `retainIf` | const | `out-of-scope` | `heap.init(heap.toArray().filter(pred))` |  |
| `toArray` | const | `out-of-scope` | `heap.toArray().toSorted(compare)` | Heap order is not sorted order |
| `isTxPriorityQueue` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |

## You already have this

A heap wearing a transaction. The heap is the useful part and somebody else maintains several.

**The concept is gone; write this instead** (`not-needed`, 1)

- `TxPriorityQueue.isTxPriorityQueue` → Nothing to write; the value is typed where it is created

**Not a better-effect job; use this** (`out-of-scope`, 16)

- `TxPriorityQueue.TxPriorityQueue` → `Heap<Job>` from a heap library
- `TxPriorityQueue.empty` → `const heap = new Heap<Job>((a, b) => a.due - b.due)`
- `TxPriorityQueue.fromIterable` → `const heap = new Heap<Job>(compare); heap.init([...jobs])`
- `TxPriorityQueue.make` → `const heap = new Heap<Job>(compare); heap.init([a, b, c])`
- `TxPriorityQueue.size` → `heap.size()`
- `TxPriorityQueue.isEmpty` → `heap.isEmpty()`
- `TxPriorityQueue.isNonEmpty` → `!heap.isEmpty()`
- `TxPriorityQueue.peekOption` → `heap.peek()`
- `TxPriorityQueue.offer` → `heap.push(job); ready.open()`
- `TxPriorityQueue.offerAll` → `for (const job of jobs) heap.push(job); ready.open()`
- `TxPriorityQueue.takeAll` → `const all: Job[] = []; while (!heap.isEmpty()) all.push(heap.pop()!)`
- `TxPriorityQueue.takeOption` → `heap.pop()`
- `TxPriorityQueue.takeUpTo` → `const some: Job[] = []; while (some.length < n && !heap.isEmpty()) some.push(heap.pop()!)`
- `TxPriorityQueue.removeIf` → `const keep = heap.toArray().filter((j) => !pred(j)); heap.init(keep)`
- `TxPriorityQueue.retainIf` → `heap.init(heap.toArray().filter(pred))`
- `TxPriorityQueue.toArray` → `heap.toArray().toSorted(compare)`

## Use these instead

The data structure is the real need here.

- Nothing to install: for small queues: `items.push(x); items.sort(compare)` and `items.shift()`
- [heap-js](https://www.npmjs.com/package/heap-js): binary min/max heap with a custom comparator (`push`, `pop`, `peek`, `remove`). Fits because: a plain class with bundled types; BSD-3-Clause.
- [@datastructures-js/priority-queue](https://www.npmjs.com/package/@datastructures-js/priority-queue): `PriorityQueue`, `MinPriorityQueue`, `MaxPriorityQueue`. Fits because: plain classes, comparator-based, typed; MIT.
- [p-queue](https://www.npmjs.com/package/p-queue): a promise job queue with per-job `priority` and a concurrency limit. Fits because: when "priority queue" really means "run the important jobs first"; supports `AbortSignal`; MIT.

## Notes and gaps

- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- Q-C12-03 (open): should `@better-effect/sync` `channel` accept a priority comparator, `channel<Job>({ capacity, priority: (a, b) => a.due - b.due })`, so that `receive` waits and returns the smallest element? Without it, a waiting priority consumer is a heap plus a `gate` (shown in the `take` and `peek` rows), which is six lines every time. Arguments against: QG-01 surface, and job scheduling by priority is usually better served by a job-queue library with concurrency control.
- Waiting pattern used today: `const ready = gate({ open: false })`; the producer does `heap.push(job); ready.open()`, the consumer does `while (heap.isEmpty()) { ready.close(); await ready.wait(signal); } const job = heap.pop()`. Both sides are synchronous around the wait, so no lock is needed.
- If the goal is "process the most important work first, at most N at a time", that is a job queue, not a data structure: `p-queue` with `priority`, or sort the batch and use `all(ops, { concurrency: N })`.
- In the snippets `heap` is a binary heap from a heap library, created as `const heap = new Heap<Job>((a, b) => a.due - b.due)`.

---
<!-- file: api/packages/effect/TxPubSub.md -->

# packages/effect/TxPubSub → better-effect

Upstream purpose: A transactional broadcast hub: every published message goes to every current subscriber through its own transactional queue, with bounded, dropping, sliding and unbounded variants and scoped or manual subscription.

Module disposition: new-in-be → `@better-effect/sync` `topic<T>({ capacity, overflow, replay })` (proposal N-C10-02, reused)

Package fate: see package summary

## Exports (19)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TxPubSub` | interface | `new-in-be` | `Topic<T>` from `@better-effect/sync` | N-C10-02 |
| `bounded` | const | `new-in-be` | `topic<Event>({ capacity: 256 })` | N-C10-02; `overflow: "wait"` is the default |
| `dropping` | const | `new-in-be` | `topic<Event>({ capacity: 256, overflow: "drop" })` | N-C10-02 |
| `sliding` | const | `new-in-be` | `topic<Event>({ capacity: 256, overflow: "slide" })` | N-C10-02 |
| `unbounded` | const | `new-in-be` | `topic<Event>(capacity)` | Always bounded (DL-109); the migration writes a large capacity |
| `capacity` | const | `new-in-be` | `t.capacity` | N-C10-02; getter |
| `size` | const | `new-in-be` | `sub.size` | N-C10-02; per subscription |
| `isEmpty` | const | `new-in-be` | `sub.size === 0` | N-C10-02 |
| `isNonEmpty` | const | `new-in-be` | `sub.size > 0` | N-C10-02 |
| `isFull` | const | `new-in-be` | `sub.size >= t.capacity` | N-C10-02 |
| `isShutdown` | const | `new-in-be` | `t.closed` | N-C10-02 |
| `publish` | const | `new-in-be` | `const delivered = await t.publish(event, signal)` | N-C10-02; `t.tryPublish(event)` when it must not wait |
| `publishAll` | const | `new-in-be` | `for (const e of events) await t.publish(e, signal)` | N-C10-02 |
| `subscribe` | const | `new-in-be` | `using sub = t.subscribe(); for await (const e of sub) handle(e)` | N-C10-02; unsubscribes at the end of the block |
| `acquireSubscriber` | const | `new-in-be` | `const sub = t.subscribe()` | N-C10-02; without `using`, you own the disposal |
| `releaseSubscriber` | const | `new-in-be` | `sub[Symbol.dispose]()` | N-C10-02; normally implicit with `using` |
| `shutdown` | const | `new-in-be` | `t.close({ discard: true })` | N-C10-02 |
| `awaitShutdown` | const | `new-in-be` | `await t.done` | N-C10-02 |
| `isTxPubSub` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |

## You already have this

PubSub again, this time inside transactions. One broadcast primitive is plenty.

**The concept is gone; write this instead** (`not-needed`, 1)

- `TxPubSub.isTxPubSub` → Nothing to write; the value is typed where it is created

## Notes and gaps

- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- Reuses N-C10-02 exactly as the PubSub module (batch C10) records it: `const t = topic<T>({ capacity, overflow })`; `await t.publish(x, signal)`; `using sub = t.subscribe()` gives a receive-only channel view (`receive`, `tryReceive`, `drain`, `for await`), unsubscribed on disposal; `t.close()`; getters `t.capacity`, `t.subscribers`, `t.closed`, promise `t.done`.
- Fullness and size are per subscriber (each has its own buffer), so the hub-level `size` / `isFull` rows point at the subscription.
- Composing "publish here and update that" atomically needs no transaction: use `t.tryPublish(x)` next to the other synchronous statements. Only the waiting form (`publish` under `overflow: "wait"`) is async.

---
<!-- file: api/packages/effect/TxQueue.md -->

# packages/effect/TxQueue → better-effect

Upstream purpose: A transactional queue with bounded, unbounded, dropping and sliding variants: offer and take inside transactions (waiting when full or empty), batch takes, peek, and a lifecycle of open, closing, done with end, fail, interrupt and shutdown.

Module disposition: package → `@better-effect/sync` `channel<T>({ capacity, overflow })` (same mapping as the Queue module, batch C10)

Package fate: see package summary

## Exports (38)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `State` | type | `package` | `ch.closed` and `ch.size` | Three states derived from two getters (see notes) |
| `TxEnqueue` | namespace | `not-needed` | Nothing to write; `T` is the only type parameter | Variance helpers |
| `TxDequeue` | namespace | `not-needed` | Nothing to write; `T` is the only type parameter | Variance helpers |
| `TxQueue` | namespace | `not-needed` | Nothing to write; `T` is the only type parameter | Variance helpers |
| `TxQueueState` | interface | `not-needed` | Nothing to write; channel internals are not exported | Internal state holder |
| `TxEnqueue` | interface | `package` | `Sender<T>`: `Pick<Channel<T>, "send" \| "trySend" \| "close">` | Write side, as in Queue |
| `TxDequeue` | interface | `package` | `Receiver<T>`: the read side of `Channel<T>`, also `AsyncIterable<T>` | Read side, as in Queue |
| `TxQueue` | interface | `package` | `Channel<T>` from `@better-effect/sync` |  |
| `isTxEnqueue` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |
| `isTxDequeue` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |
| `isTxQueue` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |
| `bounded` | const | `package` | `channel<Job>({ capacity: 100 })` | `overflow: "wait"` is the default |
| `unbounded` | const | `package` | `channel<Job>(capacity)` | Always bounded (DL-109); the migration writes a large capacity |
| `dropping` | const | `package` | `channel<Job>({ capacity: 100, overflow: "drop" })` |  |
| `sliding` | const | `package` | `channel<Job>({ capacity: 100, overflow: "slide" })` |  |
| `offer` | const | `package` | `const accepted = await ch.send(job, signal)` | `ch.trySend(job)` inside a synchronous block |
| `offerAll` | const | `package` | `for (const job of jobs) await ch.send(job, signal)` |  |
| `take` | const | `package` | `const job = await ch.receive(signal)` | `undefined` once closed and drained |
| `poll` | const | `package` | `const job = ch.tryReceive()` |  |
| `takeAll` | const | `package` | `const first = await ch.receive(signal); const items = first === undefined ? [] : [first, ...ch.drain()]` |  |
| `takeN` | const | `package` | `const first = await ch.receive(signal); const items = first === undefined ? [] : [first, ...ch.drain(n - 1)]` |  |
| `takeBetween` | const | `package` | `const items: Job[] = []; while (items.length < min) { const x = await ch.receive(signal); if (x === undefined) break; items.push(x, ...ch.drain(max - items.length - 1)); }` | Or `batch` from `@better-effect/stream` |
| `peek` | const | `package` | `const head = await ch.receive({ signal })` | No `peek` (DL-172(4)); keep the head in a variable |
| `size` | const | `package` | `ch.size` |  |
| `isEmpty` | const | `package` | `ch.size === 0` |  |
| `isNonEmpty` | const | `package` | `ch.size > 0` |  |
| `isFull` | const | `package` | `ch.size >= ch.capacity` |  |
| `interrupt` | const | `package` | `ch.close()` | Graceful: buffered items are still delivered |
| `fail` | const | `package` | On a `channel<Result<Job, E>>`, in a producer op with `fail`, write `const failure = err(error);`. For zero-capacity slide: `if (!ch.close({ reason: failure })) return fail(error);` with no send. In every other case, in a distinct branch: `const sent = ch.trySend(failure); if (!ch.close(sent ? undefined : { reason: failure })) return fail(error);`. Determine slide from the options used to create the channel; the handle has no overflow getter. Throw a defect in the producer | DL-103: channels only close; see Queue |
| `failCause` | const | `package` | For an expected failure use the nonwaiting `fail` row of this module. Throw a defect in the producer so it reaches its scope | No Cause (CC-01); DL-103, see Queue |
| `end` | const | `package` | `ch.close()` |  |
| `clear` | const | `package` | `const dropped = ch.drain()` |  |
| `shutdown` | const | `package` | `ch.close({ discard: true })` |  |
| `isOpen` | const | `package` | `!ch.closed` |  |
| `isClosing` | const | `package` | Only for positive capacity, `ch.closed && ch.size > 0`. At zero, getters cannot distinguish closing from done. Track pending sends separately for a synchronous query or use `await ch.done` for completion |  |
| `isDone` | const | `package` | Only for positive capacity, `ch.closed && ch.size === 0`. At zero, getters cannot distinguish done from closing. Use `await ch.done` for completion or track pending sends separately for a synchronous query |  |
| `isShutdown` | const | `package` | `ch.closed` |  |
| `awaitCompletion` | const | `package` | `await ch.done` |  |

## You already have this

The Queue module, re-entered through a transaction. The channel does not need the second door.

**The concept is gone; write this instead** (`not-needed`, 7)

- `TxQueue.TxEnqueue` (namespace) → Nothing to write; `T` is the only type parameter
- `TxQueue.TxDequeue` (namespace) → Nothing to write; `T` is the only type parameter
- `TxQueue.TxQueue` (namespace) → Nothing to write; `T` is the only type parameter
- `TxQueue.TxQueueState` → Nothing to write; channel internals are not exported
- `TxQueue.isTxEnqueue` → Nothing to write; the value is typed where it is created
- `TxQueue.isTxDequeue` → Nothing to write; the value is typed where it is created
- `TxQueue.isTxQueue` → Nothing to write; the value is typed where it is created

## Notes and gaps

- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- Uses the `channel` shape assumed in the Queue module (batch C10): `await ch.send(x, signal)` (resolves `false` if closed or dropped), `ch.trySend(x)`, `await ch.receive(signal)` (resolves `undefined` once closed and drained), `ch.tryReceive()`, `ch.drain(max?)`, `ch.close()`, `ch.close({ discard: true })`, getters `ch.size`, `ch.capacity`, `ch.closed`, promise `ch.done`; a channel is an `AsyncIterable<T>`.
- Atomic combinations that needed a transaction upstream (move an item from one queue to another, take only if a flag is set) are a synchronous block over the non-waiting methods: `const job = inbox.tryReceive(); if (job !== undefined) outbox.trySend(job);`.
- Lifecycle states: open means `!ch.closed`. For positive capacity, a closed queue with buffered items is closing and an empty closed queue is done. At zero both states have `closed === true` and `size === 0`. An outstanding send keeps completion pending until taken, withdrawn or discarded. Track outstanding sends and their disposition separately for synchronous queries. Use `await ch.done` for completion at any capacity.
- DL-103 and DL-62 (see Queue). Channels only close. For a terminal failure have one producer own the last send and graceful close. Reserve a tagged failure reason for a refused item or zero-capacity slide. Full positive buffers under drop refuse both calls. Under wait, send waits and trySend refuses. Under slide, both accept and evict the oldest item. At zero, wait needs a receiver, trySend never waits, and drop refuses without a receiver. Zero slide can discard even on success, so close with the failure directly. A closed channel refuses new sends. A losing close leaves the first reason intact and the producer reports the failure. After reading all items, check the reason: handle `item.kind === "failure"` during iteration; after the end use `const r = ch.closeReason;` and `typeof r === "object" && r !== null && "kind" in r && r.kind === "failure" && "error" in r`. Handle `r.error` as unknown and validate it for the domain. The tag distinguishes `err(undefined)` from ordinary completion (DL-394). A channel read never fails with the reason. An aborted wait rejects, so propagate cancellation and close in `finally` (S-sync-07, BP-04). There is no `peek` (DL-172(4)): keep the head in a variable, `const head = await ch.receive({ signal })`.

---
<!-- file: api/packages/effect/TxReentrantLock.md -->

# packages/effect/TxReentrantLock → better-effect

Upstream purpose: A transactional read/write lock: many readers or one writer at a time, re-entrant for the fiber that already holds it, with scoped acquisition, run-with-lock wrappers and counters of current holders.

Module disposition: package → `@better-effect/sync` `semaphore(n)` used as a read/write lock: a reader takes 1 permit, a writer takes all `n`

Package fate: see package summary

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TxReentrantLock` | interface | `package` | `const rw = semaphore(READERS)` | A weighted `@better-effect/sync` semaphore |
| `make` | const | `package` | `const READERS = 64; const rw = semaphore(READERS)` |  |
| `acquireRead` | const | `package` | `const permit = await rw.acquire({ signal })` | One permit |
| `acquireWrite` | const | `package` | `const permit = await rw.acquire({ permits: READERS, signal })` | Every permit |
| `releaseRead` | const | `platform` | `permit[Symbol.dispose]()` | Normally implicit at the end of a `using` block (CC-05) |
| `releaseWrite` | const | `platform` | `permit[Symbol.dispose]()` | Same |
| `readLock` | const | `package` | `using read = await rw.acquire({ signal })` | The block is the scope |
| `writeLock` | const | `package` | `using write = await rw.acquire({ permits: READERS, signal })` |  |
| `withReadLock` | const | `package` | `using read = await rw.acquire({ signal }); return await use(query);` |  |
| `withWriteLock` | const | `package` | `using write = await rw.acquire({ permits: READERS, signal }); return await use(mutation);` |  |
| `withLock` | const | `package` | `using write = await rw.acquire({ permits: READERS, signal }); return await use(mutation);` | Upstream alias for the write lock |
| `readLocks` | const | `package` | `const used = rw.capacity - rw.available; const readers = used === READERS ? 0 : used` | Derived from two getters |
| `writeLocks` | const | `package` | `rw.available === 0 ? 1 : 0` | At most one writer; no re-entrant count |
| `locked` | const | `package` | `rw.available < rw.capacity` |  |
| `readLocked` | const | `package` | `rw.available < rw.capacity && rw.available > 0` |  |
| `writeLocked` | const | `package` | `rw.available === 0` | Also true when exactly `READERS` readers hold it; pick `READERS` above your real reader count |
| `isTxReentrantLock` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |

## You already have this

A read/write lock for state that only one callback can touch at a time. It earns its keep only across an `await`.

**The concept is gone; write this instead** (`not-needed`, 1)

- `TxReentrantLock.isTxReentrantLock` → Nothing to write; the value is typed where it is created

**The platform already does it** (`platform`, 2)

- `TxReentrantLock.releaseRead` → `permit[Symbol.dispose]()`
- `TxReentrantLock.releaseWrite` → `permit[Symbol.dispose]()`

## Use these instead

For code outside `@better-effect/sync`:

- Nothing to install: nothing needed when the guarded section does not `await`
- [async-mutex](https://www.npmjs.com/package/async-mutex): promise-based `Mutex` and weighted `Semaphore`. Fits because: the same "writer takes every permit" recipe works with its weighted acquire; MIT.
- [p-limit](https://www.npmjs.com/package/p-limit): cap the number of concurrently running async functions. Fits because: when the lock was really a concurrency limit; plain promises; MIT.

## Notes and gaps

- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- Answer to the question left on the provisional index row in C09 ("is a read/write lock needed in `@better-effect/sync`?"): no new primitive. With weighted permits a semaphore is a read/write lock: `const READERS = 64; const rw = semaphore(READERS);` readers `acquire({ signal })`, a writer `acquire({ permits: READERS, signal })`. `READERS` caps concurrent readers, which is a feature.
- Assumption to confirm in the `@better-effect/sync` design (noted, not blocking): waiters are served in arrival order and a large request at the head is not overtaken by later small ones. Otherwise a steady stream of readers starves the writer. The semaphore notes in batches C10 and C11 do not state the ordering rule.
- Re-entrancy has no counterpart. Upstream tracks the owning fiber; an async function has no identity to track (DL-01). Code that would re-enter passes the held permit down, or splits into an outer locked function and an inner unlocked one. A second `acquire` of the write lock from inside the section deadlocks, as with any non-re-entrant lock.
- Read locks are only meaningful if the readers `await` while they hold them. A synchronous read never needs one.
- In the snippets `const READERS = 64; const rw = semaphore(READERS)`.

---
<!-- file: api/packages/effect/TxRef.md -->

# packages/effect/TxRef → better-effect

Upstream purpose: The basic transactional variable: a cell that can be read and written inside a transaction, with the transaction retried if another fiber changed the cell in the meantime.

Module disposition: not-needed → a plain variable (`let`) or a `{ current: T }` holder; updates in a synchronous block are atomic

Package fate: see package summary

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TxRef` | interface | `not-needed` | `const ref = { current: 0 }` | A holder object when the cell is shared; `let` otherwise |
| `isTxRef` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |
| `make` | const | `not-needed` | `const ref = { current: initial }` |  |
| `makeUnsafe` | const | `not-needed` | `const ref = { current: initial }` | No safe/unsafe pair |
| `modify` | const | `not-needed` | `const [out, next] = f(ref.current); ref.current = next` |  |
| `update` | const | `not-needed` | `ref.current = f(ref.current)` |  |
| `get` | const | `not-needed` | `ref.current` |  |
| `set` | const | `not-needed` | `ref.current = value` |  |

## You already have this

Optimistic concurrency control for a runtime with one thread. The conflict it guards against cannot be scheduled.

**The concept is gone; write this instead** (`not-needed`, 8)

- `TxRef.TxRef` → `const ref = { current: 0 }`
- `TxRef.isTxRef` → Nothing to write; the value is typed where it is created
- `TxRef.make` → `const ref = { current: initial }`
- `TxRef.makeUnsafe` → `const ref = { current: initial }`
- `TxRef.modify` → `const [out, next] = f(ref.current); ref.current = next`
- `TxRef.update` → `ref.current = f(ref.current)`
- `TxRef.get` → `ref.current`
- `TxRef.set` → `ref.current = value`

## Use these instead

Nothing is needed for the variable. For the two things people actually reach for:

- Nothing to install: `let`, `{ current: T }`, a synchronous block
- [async-mutex](https://www.npmjs.com/package/async-mutex): promise-based `Mutex` and `Semaphore` with `runExclusive`. Fits because: for code that has not adopted `@better-effect/sync` yet; plain promises, no runtime; MIT.
- [immer](https://www.npmjs.com/package/immer): build the next state from a draft and swap it in one assignment. Fits because: gives all-or-nothing updates of nested state without a journal; MIT.

## Notes and gaps

- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- What a transaction added upstream, and where each part goes: (1) atomic multi-step updates: a synchronous block; (2) exclusion across an `await`: `await using _lock = await lock.acquire({ signal })` with `semaphore(1)` from `@better-effect/sync`; (3) "retry until the state allows it": wait on a `gate` (N-C09-03), a `Promise.withResolvers()` handle, or `channel.receive`; (4) rollback when a later step fails: validate before mutating, or build the next value and assign it in one statement.
- Same expressions as the Ref module (batch C10).

---
<!-- file: api/packages/effect/TxSemaphore.md -->

# packages/effect/TxSemaphore → better-effect

Upstream purpose: A transactional counting semaphore: acquire one or several permits (waiting inside the transaction until enough are free), try without waiting, release, and run an effect while holding permits.

Module disposition: package → `@better-effect/sync` `semaphore(permits)`; permits are `Disposable` and released by `using`

Package fate: see package summary

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TxSemaphore` | interface | `package` | The handle returned by `semaphore(permits)` from `@better-effect/sync` |  |
| `make` | const | `package` | `const sem = semaphore(5)` |  |
| `available` | const | `package` | `sem.available` | Getter |
| `capacity` | const | `package` | `sem.capacity` | Getter |
| `acquire` | const | `package` | `const permit = await sem.acquire({ signal })` |  |
| `acquireN` | const | `package` | `const permit = await sem.acquire({ permits: 3, signal })` |  |
| `tryAcquire` | const | `package` | `const permit = sem.tryAcquire()` | `Disposable \| undefined` instead of a boolean |
| `tryAcquireN` | const | `package` | `const permit = sem.tryAcquire({ permits: 3 })` |  |
| `release` | const | `platform` | `permit[Symbol.dispose]()` | Normally implicit at the end of the `using` block |
| `releaseN` | const | `platform` | `permit[Symbol.dispose]()` | The permit object remembers how many it holds |
| `withPermit` | const | `package` | `using _p = await sem.acquire({ signal }); return await use(work);` |  |
| `withPermits` | const | `package` | `using _p = await sem.acquire({ permits: 3, signal }); return await use(work);` |  |
| `withPermitScoped` | const | `package` | `using permit = await sem.acquire({ signal })` | The enclosing block is the scope |
| `isTxSemaphore` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |

## You already have this

The Semaphore module with a transaction around the counter. The counter was never contended.

**The concept is gone; write this instead** (`not-needed`, 1)

- `TxSemaphore.isTxSemaphore` → Nothing to write; the value is typed where it is created

**The platform already does it** (`platform`, 2)

- `TxSemaphore.release` → `permit[Symbol.dispose]()`
- `TxSemaphore.releaseN` → `permit[Symbol.dispose]()`

## Notes and gaps

- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- Same handle as the Semaphore module (batch C11), assumed shape: `semaphore(permits)` returns `{ acquire(opts?): Promise<Disposable>, tryAcquire(opts?): Disposable | undefined, available, capacity }` with `opts = { permits?, signal?, partition? }`.
- A permit is released by disposal (CC-05), so there is no free-standing `release` to forget or call twice. `acquire` rejects with the abort reason when `signal` fires while waiting (CC-02).
- Combining "take a permit and update that variable" atomically: `using p = sem.tryAcquire(); if (p) counter.current += 1;` is one synchronous block.

---
<!-- file: api/packages/effect/TxSubscriptionRef.md -->

# packages/effect/TxSubscriptionRef → better-effect

Upstream purpose: The transactional form of a subscribable cell: read and update a value inside transactions while every committed change is published to subscribers, either as a scoped transactional queue or as a stream.

Module disposition: open → Q-C12-01 (same decision as SubscriptionRef): `observable<T>(initial)` in `@better-effect/sync`, or the composition of a variable and `topic<T>({ replay: 1 })` (N-C10-02); today's answer is the composition

Package fate: see package summary

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TxSubscriptionRef` | interface | `open` | Today: `{ state: { current: T }, changes: Topic<T> }`. Q-C12-01 | Would be `Observable<T>` |
| `make` | const | `open` | Today: `const state = { current: initial }; const changes = topic<T>({ capacity: Infinity, replay: 1 }); changes.tryPublish(initial)`. Q-C12-01 | Would be `observable(initial)` |
| `get` | const | `platform` | `state.current` |  |
| `modify` | const | `new-in-be` | `const [out, next] = f(state.current); state.current = next; changes.tryPublish(next)` | `topic` is N-C10-02 |
| `set` | const | `new-in-be` | `state.current = next; changes.tryPublish(next)` | N-C10-02 |
| `update` | const | `new-in-be` | `const next = f(state.current); state.current = next; changes.tryPublish(next)` | N-C10-02 |
| `getAndSet` | const | `new-in-be` | `const old = state.current; state.current = next; changes.tryPublish(next)` | N-C10-02 |
| `getAndUpdate` | const | `new-in-be` | `const old = state.current; const next = f(old); state.current = next; changes.tryPublish(next)` | N-C10-02 |
| `updateAndGet` | const | `new-in-be` | `const next = f(state.current); state.current = next; changes.tryPublish(next); return next` | N-C10-02 |
| `changes` | const | `open` | Today: `using sub = changes.subscribe(); const v = await sub.receive(signal)`. Q-C12-01 | Current value first (replay), then every update |
| `changesStream` | const | `open` | Today: `using sub = changes.subscribe(); for await (const v of sub) render(v)`. Q-C12-01 | The same subscription, iterated |
| `isTxSubscriptionRef` | const | `not-needed` | Nothing to write; the value is typed where it is created | No runtime type-id brands |

## You already have this

The variable with a mailing list, now with a transaction. Still two existing parts.

**The concept is gone; write this instead** (`not-needed`, 1)

- `TxSubscriptionRef.isTxSubscriptionRef` → Nothing to write; the value is typed where it is created

**The platform already does it** (`platform`, 1)

- `TxSubscriptionRef.get` → `state.current`

## Use these instead

Same picks as SubscriptionRef: for UI state use the framework's reactive primitive, otherwise one of these.

- Nothing to install: `EventTarget` + `CustomEvent` when no replay or `for await` is needed
- [@preact/signals-core](https://www.npmjs.com/package/@preact/signals-core): signals with `batch(() => …)` for several writes seen as one change. Fits because: the closest plain-JS match to "transactional update, then notify"; MIT.
- [nanostores](https://www.npmjs.com/package/nanostores): atom stores with `get`, `set`, `subscribe`. Fits because: plain objects and callbacks; MIT.

## Notes and gaps

- No software transactional memory (consistent with `Effect.tx` in batch C08 and the provisional index rows in C09). JavaScript runs one callback at a time, so a block of synchronous statements between two `await`s is already atomic and isolated: nothing else can observe a half-finished update, and there is nothing to retry or roll back.
- Follows SubscriptionRef in this batch: `const state = { current: initial }; const changes = topic<T>({ capacity: Infinity, replay: 1 }); changes.tryPublish(initial);`. The decision whether this becomes one `observable` primitive is Q-C12-01, recorded there.
- All updates here are synchronous, so no lock is needed. Several writes that subscribers should see as one change: compute the final value first, then assign and publish once.
- Upstream offers the change feed twice (a scoped transactional queue and a stream). Here both are the same subscription: `using sub = changes.subscribe()` is a receiver and an `AsyncIterable`.

---
<!-- file: api/packages/effect/Types.md -->

# packages/effect/Types → better-effect

Upstream purpose: A grab-bag of type-level utilities: fixed-length tuples, tag extraction for discriminated unions, union-to-intersection, type equality, object merging, readonly removal, variance markers, a concurrency option type, and helpers for errors that carry a nested `reason` union.

Module disposition: platform → TypeScript built-in utility types (`Extract`, `Exclude`, `NoInfer`, `Pick`, `Omit`, mapped-type modifiers) written inline; `ValueOf` / `ErrorOf` / `Deps` in `@better-effect/core` for ops

Package fate: see package summary

## Exports (35)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TupleOf` | type | `platform` | `type Triple = readonly [number, number, number]` | Write the tuple; `FixedLengthArray<T, N>` in `type-fest` for a computed length |
| `TupleOfAtLeast` | type | `platform` | `type AtLeastTwo<T> = readonly [T, T, ...T[]]` |  |
| `Tags` | type | `platform` | `type Tags = MyError["name"]` | Indexed access on the union |
| `ExcludeTag` | type | `platform` | `Exclude<MyError, { name: "NotFound" }>` |  |
| `ExtractTag` | type | `platform` | `Extract<MyError, { name: "NotFound" }>` |  |
| `UnionToIntersection` | type | `platform` | `type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never` | Or from `type-fest`; not used in better-effect public types (CC-09) |
| `Simplify` | type | `platform` | `type Simplify<T> = { [K in keyof T]: T[K] } & {}` |  |
| `Equals` | type | `platform` | `type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false` | In tests: `expectTypeOf<A>().toEqualTypeOf<B>()` from the test runner |
| `EqualsWith` | type | `platform` | `Equals<A, B> extends true ? Yes : No` |  |
| `Has` | type | `platform` | `type Has<T, K extends PropertyKey> = Extract<keyof T, K> extends never ? false : true` |  |
| `MergeLeft` | type | `platform` | `Omit<Target, keyof Source> & Source` |  |
| `MergeRight` | type | `platform` | `Omit<Source, keyof Target> & Target` |  |
| `Concurrency` | type | `core` | `all(ops, { concurrency: 5 })` or `{ concurrency: "unbounded" }` | Option of `all` in `@better-effect/core`; no `"inherit"` |
| `Mutable` | type | `platform` | `type Mutable<T> = { -readonly [K in keyof T]: T[K] }` |  |
| `DeepMutable` | type | `platform` | `import type { WritableDeep } from "type-fest"` | Recursive; take it from a type library |
| `NoInfer` | type | `platform` | Built-in `NoInfer<T>` (TypeScript 5.4) | Shipped by the compiler |
| `Invariant` | type | `not-needed` | Nothing to write; `interface Box<in out T> { … }` when a marker is wanted | Variance annotations are a language feature |
| `Invariant` | namespace | `not-needed` | Nothing to write; delete the import | Variance helper namespace |
| `Covariant` | type | `not-needed` | Nothing to write; `interface Source<out T> { … }` | Same |
| `Covariant` | namespace | `not-needed` | Nothing to write; delete the import | Variance helper namespace |
| `Contravariant` | type | `not-needed` | Nothing to write; `interface Sink<in T> { … }` | Same |
| `Contravariant` | namespace | `not-needed` | Nothing to write; delete the import | Variance helper namespace |
| `VoidIfEmpty` | type | `platform` | `type Arg<S> = keyof S extends never ? void : S` | One conditional |
| `NotFunction` | type | `platform` | `Exclude<T, Function>` |  |
| `NoExcessProperties` | type | `platform` | `const x = { a: 1 } satisfies Config` | `satisfies` and fresh-literal checks reject excess keys |
| `unassigned` | interface | `not-needed` | Nothing to write; a declared spec has no unassigned parameters (DL-02) | Marker for inference plumbing |
| `unhandled` | interface | `not-needed` | Nothing to write; unhandled tags stay in `E` of the op that `recover` returns | Marker for inference plumbing |
| `IsUnion` | type | `platform` | `type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never` | Or from `type-fest` |
| `ReasonOf` | type | `platform` | `MyError["reason"]` |  |
| `ReasonTags` | type | `platform` | `MyError["reason"]["name"]` |  |
| `ExtractReason` | type | `platform` | `Extract<MyError["reason"], { name: "RateLimited" }>` |  |
| `NarrowReason` | type | `platform` | `MyError & { reason: Extract<MyError["reason"], { name: "RateLimited" }> }` |  |
| `OmitReason` | type | `platform` | `Omit<MyError, "reason"> & { reason: Exclude<MyError["reason"], { name: "RateLimited" }> }` |  |
| `ExcludeReason` | type | `platform` | `Exclude<MyError["reason"], { name: "RateLimited" }>` |  |
| `RequiredKeys` | type | `platform` | `type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T]` | Or `RequiredKeysOf` from `type-fest` |

## You already have this

Thirty-five type aliases, a third of which TypeScript has since shipped under the same name.

**The concept is gone; write this instead** (`not-needed`, 8)

- `Types.Invariant` (type) → Nothing to write; `interface Box<in out T> { … }` when a marker is wanted
- `Types.Invariant` (namespace) → Nothing to write; delete the import
- `Types.Covariant` (type) → Nothing to write; `interface Source<out T> { … }`
- `Types.Covariant` (namespace) → Nothing to write; delete the import
- `Types.Contravariant` (type) → Nothing to write; `interface Sink<in T> { … }`
- `Types.Contravariant` (namespace) → Nothing to write; delete the import
- `Types.unassigned` → Nothing to write; a declared spec has no unassigned parameters (DL-02)
- `Types.unhandled` → Nothing to write; unhandled tags stay in `E` of the op that `recover` returns

**The platform already does it** (`platform`, 26)

- `Types.TupleOf` → `type Triple = readonly [number, number, number]`
- `Types.TupleOfAtLeast` → `type AtLeastTwo<T> = readonly [T, T, ...T[]]`
- `Types.Tags` → `type Tags = MyError["name"]`
- `Types.ExcludeTag` → `Exclude<MyError, { name: "NotFound" }>`
- `Types.ExtractTag` → `Extract<MyError, { name: "NotFound" }>`
- `Types.UnionToIntersection` → `type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never`
- `Types.Simplify` → `type Simplify<T> = { [K in keyof T]: T[K] } & {}`
- `Types.Equals` → `type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false`
- `Types.EqualsWith` → `Equals<A, B> extends true ? Yes : No`
- `Types.Has` → `type Has<T, K extends PropertyKey> = Extract<keyof T, K> extends never ? false : true`
- `Types.MergeLeft` → `Omit<Target, keyof Source> & Source`
- `Types.MergeRight` → `Omit<Source, keyof Target> & Target`
- `Types.Mutable` → `type Mutable<T> = { -readonly [K in keyof T]: T[K] }`
- `Types.DeepMutable` → `import type { WritableDeep } from "type-fest"`
- `Types.NoInfer` → Built-in `NoInfer<T>` (TypeScript 5.4)
- `Types.VoidIfEmpty` → `type Arg<S> = keyof S extends never ? void : S`
- `Types.NotFunction` → `Exclude<T, Function>`
- `Types.NoExcessProperties` → `const x = { a: 1 } satisfies Config`
- `Types.IsUnion` → `type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never`
- `Types.ReasonOf` → `MyError["reason"]`
- `Types.ReasonTags` → `MyError["reason"]["name"]`
- `Types.ExtractReason` → `Extract<MyError["reason"], { name: "RateLimited" }>`
- `Types.NarrowReason` → `MyError & { reason: Extract<MyError["reason"], { name: "RateLimited" }> }`
- `Types.OmitReason` → `Omit<MyError, "reason"> & { reason: Exclude<MyError["reason"], { name: "RateLimited" }> }`
- `Types.ExcludeReason` → `Exclude<MyError["reason"], { name: "RateLimited" }>`
- `Types.RequiredKeys` → `type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T]`

## Use these instead

Types cost nothing at run time, so a type library is the one dependency nobody has to argue about.

- Nothing to install: `Extract`, `Exclude`, `NoInfer` (TS 5.4), `Pick`, `Omit`, `Required`, `Readonly`, `-readonly` / `-?` mapped modifiers, `in` / `out` variance annotations
- [type-fest](https://www.npmjs.com/package/type-fest): `Simplify`, `UnionToIntersection`, `IsEqual`, `Writable`, `WritableDeep`, `RequiredKeysOf`, `IsUnion`, `Merge`, `Exact`. Fits because: the de-facto set, types only; MIT or CC0.
- [ts-essentials](https://www.npmjs.com/package/ts-essentials): `DeepWritable`, `Merge`, `StrictOmit`, `XOR`, `Exact`. Fits because: types only, strict variants; MIT.

## Notes and gaps

- G1 keeps a short list of named aliases in `@better-effect/core` (`Op`, `Result`, `Deps<op>`, plus `ValueOf` / `ErrorOf` from N-C08-03). CC-09 limits public conditional-type depth to 2, so the heavier helpers here are deliberately not re-exported; an application that wants them takes them from a type library.
- NamedError unions: `Extract<E, { name: "NotFound" }>` and `Exclude<E, { name: "NotFound" }>` are the whole of `ExtractTag` / `ExcludeTag`; `E["name"]` is `Tags<E>`. `recover` uses exactly these internally to remove handled tags.
- Variance markers exist upstream to make phantom type parameters behave. An `Op<A, E, R>` is a function type, so TypeScript derives variance structurally; where a marker is wanted, `in` / `out` annotations on the type parameter are the language feature.
- The `Reason*` helpers support upstream errors that wrap a nested `reason` union. In better-effect a nested union is narrowed with `switch (error.reason.name)` inside a `recover` handler, and the types fall out of control-flow narrowing.
- `Concurrency` maps to the option type of `all`: `{ concurrency: number | "unbounded" }` (R3 uses `"unbounded"`). Upstream also has `"inherit"`, which reads an ambient setting; there is no ambient setting to inherit.

---
<!-- file: api/packages/effect/UndefinedOr.md -->

# packages/effect/UndefinedOr → better-effect

Upstream purpose: Small helpers for values of type `A | undefined`: map when defined, branch on defined or undefined, unwrap or throw, lift a throwing function to one that returns `undefined`, and reducers that prefer the first defined value or fail fast.

Module disposition: platform → `??`, `?.`, `if (x === undefined)` and control-flow narrowing

Package fate: see package summary

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `map` | const | `platform` | `x === undefined ? undefined : f(x)` | For a method call: `x?.trim()` |
| `match` | const | `platform` | `x === undefined ? onUndefined() : onDefined(x)` |  |
| `getOrThrowWith` | const | `platform` | `if (x === undefined) throw new Error("no user")` | In an op, prefer `return fail(new NotFound({ id }))` |
| `getOrThrow` | const | `platform` | `if (x === undefined) throw new Error("value is undefined")` |  |
| `liftThrowable` | const | `platform` | `const safe = (s: string) => { try { return JSON.parse(s) as unknown; } catch { return undefined; } }` |  |
| `makeReducer` | function | `not-needed` | `values.find((v) => v !== undefined)` | First defined value; no Reducer type |
| `makeCombinerFailFast` | function | `not-needed` | `a === undefined \|\| b === undefined ? undefined : combine(a, b)` | A plain binary function |
| `makeReducerFailFast` | function | `not-needed` | `values.includes(undefined) ? undefined : (values as A[]).reduce(combine, initial)` | Function plus initial value |

## You already have this

Helpers for `T | undefined`, the one container JavaScript ships with operators for.

**The concept is gone; write this instead** (`not-needed`, 3)

- `UndefinedOr.makeReducer` → `values.find((v) => v !== undefined)`
- `UndefinedOr.makeCombinerFailFast` → `a === undefined || b === undefined ? undefined : combine(a, b)`
- `UndefinedOr.makeReducerFailFast` → `values.includes(undefined) ? undefined : (values as A[]).reduce(combine, initial)`

**The platform already does it** (`platform`, 5)

- `UndefinedOr.map` → `x === undefined ? undefined : f(x)`
- `UndefinedOr.match` → `x === undefined ? onUndefined() : onDefined(x)`
- `UndefinedOr.getOrThrowWith` → `if (x === undefined) throw new Error("no user")`
- `UndefinedOr.getOrThrow` → `if (x === undefined) throw new Error("value is undefined")`
- `UndefinedOr.liftThrowable` → `const safe = (s: string) => { try { return JSON.parse(s) as unknown; } catch { return undefined; } }`

## Notes and gaps

- This is upstream meeting the platform halfway: the module already works on `A | undefined` instead of Option. The remaining step is to use the operators.
- Same mapping as the Option module (batch C10), minus the wrapper.
- Throwing on a missing value is a defect (CC-01). Inside an op an expected absence is a typed failure instead: `if (user === undefined) return fail(new NotFound({ id }))`.

---
<!-- file: api/packages/effect/Unify.md -->

# packages/effect/Unify → better-effect

Upstream purpose: Type-level machinery that collapses a union of effect-like types (for example the two branches of a conditional) into one type with merged parameters, driven by symbol-keyed protocol fields on each data type.

Module disposition: not-needed → declared specs: `op<{ errors: NotFound | DbError; deps: { db: Db } }>()` states the union once, so there is nothing to unify (DL-02)

Package fate: see package summary

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `unifySymbol` | const | `not-needed` | Nothing to write; delete the import | Protocol key |
| `unifySymbol` | type | `not-needed` | Nothing to write; delete the import | Protocol key type |
| `typeSymbol` | const | `not-needed` | Nothing to write; delete the import | Protocol key |
| `typeSymbol` | type | `not-needed` | Nothing to write; delete the import | Protocol key type |
| `ignoreSymbol` | const | `not-needed` | Nothing to write; delete the import | Protocol key |
| `ignoreSymbol` | type | `not-needed` | Nothing to write; delete the import | Protocol key type |
| `Unify` | type | `not-needed` | `op<{ errors: NotFound \| DbError }>('loadUser')(async ({ use }) => (cond ? await use(a) : await use(b)))` | The declared spec is the unified type |
| `unify` | const | `not-needed` | Nothing to write; give the function a declared return type | Identity at run time |

## You already have this

A protocol for teaching the compiler what you meant to return. Writing it down turned out to be shorter.

**The concept is gone; write this instead** (`not-needed`, 8)

- `Unify.unifySymbol` (const) → Nothing to write; delete the import
- `Unify.unifySymbol` (type) → Nothing to write; delete the import
- `Unify.typeSymbol` (const) → Nothing to write; delete the import
- `Unify.typeSymbol` (type) → Nothing to write; delete the import
- `Unify.ignoreSymbol` (const) → Nothing to write; delete the import
- `Unify.ignoreSymbol` (type) → Nothing to write; delete the import
- `Unify.Unify` → `op<{ errors: NotFound | DbError }>('loadUser')(async ({ use }) => (cond ? await use(a) : await use(b)))`
- `Unify.unify` → Nothing to write; give the function a declared return type

## Use these instead

Nothing replaces this, because the problem it solves is created by inference. The closest things you might actually want:

- Nothing to install: a declared return type; `satisfies`; discriminated unions narrowed by `switch`
- [type-fest](https://www.npmjs.com/package/type-fest): `UnionToIntersection`, `Simplify` and friends for the rare hand-written type merge. Fits because: types only; MIT or CC0.
- [ts-pattern](https://www.npmjs.com/package/ts-pattern): exhaustive matching when the two branches should stay a union. Fits because: works on plain discriminated unions, no runtime types of its own; MIT.

## Notes and gaps

- Upstream infers `E` and `R` from the body, so `cond ? effectA : effectB` yields a union of two effect types that must be merged by a type-level protocol. In better-effect the error and dep sets are declared in the spec and each `use(sub)` is checked against them (DL-02), so both branches already have the same declared type.
- An op body that returns different ops per branch just awaits them: `return cond ? await use(a) : await use(b)`.
- CC-09 (max conditional depth 2) would rule this machinery out even if it were wanted.

---
<!-- file: api/packages/effect/Utils.md -->

# packages/effect/Utils → better-effect

Upstream purpose: Internal support for generator-based composition (a one-shot iterator wrapper, the generic generator signature, a variance marker) and a call wrapper that marks library frames so they can be hidden from traces.

Module disposition: not-needed → native `async` / `await` with `await use(sub)`; native stack traces (QG-02)

Package fate: see package summary

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SingleShotGen` | class | `not-needed` | `const user = await use(loadUser(id))` | No generator protocol to adapt |
| `Variance` | interface | `not-needed` | Nothing to write; delete the import | HKT variance marker (see HKT, batch C09) |
| `Gen` | type | `not-needed` | `op<{ errors: E; deps: R }>('loadUser')(async ({ use }) => …)` | The body is an async function; its type is ordinary |
| `internalCall` | const | `not-needed` | Nothing to write; call the function | Frame-marking trick for the upstream tracer |

## You already have this

The scaffolding behind `yield*`. With `await` the building stands up by itself.

**The concept is gone; write this instead** (`not-needed`, 4)

- `Utils.SingleShotGen` → `const user = await use(loadUser(id))`
- `Utils.Variance` → Nothing to write; delete the import
- `Utils.Gen` → `op<{ errors: E; deps: R }>('loadUser')(async ({ use }) => …)`
- `Utils.internalCall` → Nothing to write; call the function

## Use these instead

Nothing to install. The replacement is a keyword.

- Nothing to install: `async` / `await`, `Error.captureStackTrace`, source maps, the debugger's "ignore list" for library frames

## Notes and gaps

- better-effect bodies are native async functions (DL-01, DL-02): no generator `adapter` argument, no single-shot iterators, no typed `Gen` signature.
- Hiding library frames is not done by wrapping calls. QG-02 sets the budget instead: at most 2 library frames between user frames, and debuggers can ignore-list `node_modules/@better-effect/*`.

---
<!-- file: api/packages/effect/Version.md -->

# packages/effect/Version → better-effect

Upstream purpose: Reads (and lets tests override) the version string of the installed `effect` package, which the runtime uses to detect mismatched copies of itself.

Module disposition: not-needed → no runtime version registry; the version is a build-time constant that `@better-effect/opentelemetry` attaches as the ST-42 version attribute

Package fate: see package summary

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `getCurrentVersion` | const | `not-needed` | `import pkg from "@better-effect/core/package.json" with { type: "json" }; pkg.version` | Read the manifest; `@better-effect/opentelemetry` already reports it (ST-42) |
| `setCurrentVersion` | const | `not-needed` | Nothing to write; there is no version check to defeat in tests | Test hook for a check that does not exist |

## You already have this

A global that exists so two copies of the runtime can notice each other. No runtime, no reunion.

**The concept is gone; write this instead** (`not-needed`, 2)

- `Version.getCurrentVersion` → `import pkg from "@better-effect/core/package.json" with { type: "json" }; pkg.version`
- `Version.setCurrentVersion` → Nothing to write; there is no version check to defeat in tests

## Use these instead

For the version of your own service, the package manifest was there all along.

- Nothing to install: `import pkg from "./package.json" with { type: "json" }` (import attributes), `process.env.npm_package_version` under npm scripts
- [std-env](https://www.npmjs.com/package/std-env): runtime and platform detection (`isCI`, `runtime`, `provider`). Fits because: pure constants, no dependencies, works on every target in C-02; MIT.
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): where the service version actually belongs: the `service.version` resource attribute. Fits because: the standard better-effect targets (CC-07, ST-42); Apache-2.0.

## Notes and gaps

- Upstream needs a mutable current-version cell because two different versions of the runtime in one process break fiber interop. An `Op` is an async function returning a plain `Result`, so two copies of `@better-effect/core` interoperate by construction (QG-03) and nothing needs to be checked.
- The library version is exposed for telemetry only: `@better-effect/opentelemetry` sets the instrumentation scope version from a constant inlined at publish time (ST-42 Version attribute). Whether `@better-effect/core` also exports that constant is a one-line decision for the package design, not a registry.

> Synced from Google Drive (master) at H12, 2026-12-01; do not edit here — edit on Drive. (Placed at the end, not the top: lint mapping provenance tests refer to line numbers of these files.)
