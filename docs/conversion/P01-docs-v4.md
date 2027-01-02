# Conversion bundle P01-docs-v4 (re-checked 29 Nov: full read, 0 drop (R6 ledger fixes 29 Nov))


---
<!-- file: web/content/docs/v4/batching.mdx.md -->

# Batching → better-effect

Upstream page: content/docs/v4/batching.mdx

What it teaches:
- Why N+1 remote calls appear when composing per-item lookups, shown on a todo/user/notification model
- Describing each remote call as a request value plus a resolver that can serve many requests in one round trip
- Tuning the batch (size cap, collection delay, grouping) and giving resolvers access to services
- Request-level caching so repeated lookups inside one program hit the network once

Page disposition: merge into better-effect page "Batching and caching" (`@better-effect/cache`), section "Batching remote calls (upstream: Request, RequestResolver, Effect.request, withCache)"

Target: better-effect page "Batching and caching" (`@better-effect/cache`), section "Batching remote calls (upstream: Request, RequestResolver, Effect.request, withCache)". Reason: Request/RequestResolver collapse into `batch(loader)` with DataLoader semantics; the caching half is `memo` (B-02).

## better-effect page outline

- The N+1 problem in plain async code
- One loader per backend call: `batch(loader)` returns a per-key Op
- Using the batched Op with `all(items.map(...), { concurrency })`
- Batch options: max size, collection window, grouping key
- Loaders that need deps (declared `deps` on the loader Op)
- De-duplication and caching: `memo(op, { key, ttl, inFlight })`
- Typed failures per key with `NamedError` errors

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Request.Request` | not-needed | the key argument of the batched Op | no request classes; a key plus a loader |
| `Request.tagged` | not-needed | plain function arguments / key object |  |
| `Request.Entry` | not-needed | element of the `keys` array handed to the loader |  |
| `Request.completeEffect` | package | Inside the loader: `return run(allSettled(ids.map(loadOne), { concurrency: 8 }), deps, { signal })` | per-key failure as `Result`; aligned to API ledger packages/effect/Request#completeEffect (R-B) |
| `Effect.request` | package | `@better-effect/cache`: call the Op returned by `batch(loader)` |  |
| `RequestResolver.make` | package | `@better-effect/cache` `batch(loader)` |  |
| `RequestResolver.makeWith` | package | `batch(loader, options)` |  |
| `RequestResolver.fromEffect` | package | `batch((ids: readonly string[], { signal }) => run(allSettled(ids.map(loadOne), { concurrency: 8 }), deps, { signal }))` | aligned to API ledger packages/effect/RequestResolver#fromEffect (R-B) |
| `RequestResolver.batchN` | package | `batch(loader, { maxBatch: 50 })` | Q-C11-02 (batch options and loader contract); option names assumed |
| `RequestResolver.setDelay` | package | `batch(loader, { window: 10 })` | Q-C11-02; default window is one tick (assumed); option names assumed |
| `RequestResolver.setDelayEffect` | open | same `window` option | Q-C11-02, same `window` option |
| `RequestResolver.grouped` | package | `Object.groupBy(keys, (k) => k.region)` inside the loader, one call per group | Q-C11-02 and Q-C20-02 (`groupBy`, shared abort); a `groupBy` option is Q-C20-02 |
| `RequestResolver.withCache` | package | `memo(batchedOp, { key, ttl, capacity })` |  |
| `RequestResolver.asCache` | package | `memo(...)` |  |
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |
| `Effect.tryPromise` | core | `airlock({ classify: mapError })((signal) => …)` | same shape (R3 §3) |
| `Effect.forEach` | core | `all(items.map(f), { concurrency })`, or `for…of` with `await use` when sequential |  |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.catch` | core | `recover(op, handlers)` covering every tag, or `orElse(op, fallback)` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.void` | platform | `return` | aligned to API ledger packages/effect/Effect#void (R-B) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Context.Service` | not-needed | a field in the declared `deps` object type | no service tags (CC-03); disposition aligned to API ledger (R-B) |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Schedule.fixed` | platform | `policy: (i) => interval - (i.elapsed % interval)` | aligned to API ledger packages/effect/Schedule#fixed (R-B); an `every: ms` option is Q-U-P02-40 |
| `Layer.effect` | package | a factory entry in `@better-effect/wire` `wire({...})` | no layer algebra |
| `Effect.yieldNow` | platform | `await scheduler.yield()` where available, else `await sleep(0)` | event loop is the runtime (DL-01) |
| `Effect.repeat` | package | `@better-effect/schedule` `repeat(op, { times, delay \| policy })` |  |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Equals.equals` | platform | key function returning a string/primitive | batch and memo identify requests by `key`, not structural equality |

## You already have this

The whole request model is "a key, a loader, and a function call".

- `Request.Request`, `Request.tagged`, `Request.Entry` → the key you pass to the batched op
- `RequestResolver.make(entries => …)` → `const getUser = batch(async (ids: readonly number[]) => …)` returning one result per key
- `Request.completeEffect(entry, …)` → the loader returns one `Result<User, GetUserError>` per key, in key order
- `Effect.request(GetUserById({ id }), resolver)` → `await use(getUser(id))`
- `RequestResolver.fromEffect` (non-batched) → an ordinary op
- `Effect.forEach(todos, notifyOwner, { concurrency: "unbounded" })` → `await use(all(todos.map(notifyOwner), { concurrency: "unbounded" }))`; requests only share a batch when they start together, same rule as upstream
- `Context.Service` / `Layer.effect` for the resolver's HTTP service → a `deps: { http }` field, resolved in `wire`
- `Data.TaggedError("GetUserError")` → `class GetUserError extends NamedError("GetUserError")<{}> {}`

## Use these instead

`batch` is the thin version of this package; if you want the full original:
- [`dataloader`](https://www.npmjs.com/package/dataloader) (2.2.3): batching and per-key caching; the reference implementation behind `batch`, plain promises.
- [`quick-lru`](https://www.npmjs.com/package/quick-lru) (8.0.0): bounded in-memory cache; MIT, small.
- [`p-limit`](https://www.npmjs.com/package/p-limit) (7.3.3): cap concurrent calls; a number, not a scheduler.

## Notes and gaps

- OPEN (Q-C11-02): `batch` options (`maxBatch`, `windowMs`, `groupBy`) and the loader contract (array in key order vs `Map`). Default window assumed to be one tick.
- OPEN (Q-C20-02): `groupBy(deps)` and abort shared by a batch, which affects `grouped` and the upstream "Resolvers with Context" section.
- Per-run vs per-instance caching of `batch` results is part of Q-C11-02; `memo` (N-C08-01) is the cache.

---
<!-- file: web/content/docs/v4/behaviour/equivalence.mdx.md -->

# Equivalence → better-effect

Upstream page: content/docs/v4/behaviour/equivalence.mdx

What it teaches:
- An equivalence is a two-argument predicate that decides when values count as the same
- Ready-made instances for primitives and dates
- Deriving one for a larger type by projecting to a field

Page disposition: platform-note, better-effect page "Plain data: use the platform", section "Equivalence relations (upstream: Equivalence, Equivalence.mapInput)"

Target: better-effect page "Plain data: use the platform", section "Equivalence relations (upstream: Equivalence, Equivalence.mapInput)". Reason: An equivalence is a two-argument boolean function; `===`, a key function and `Object.is` cover it (DL-03, DL-04).

## better-effect page outline

- Section "Equivalence relations (upstream: Equivalence, Equivalence.mapInput)": the old way (an `Equivalence<A>` value, derived with `mapInput`) beside the new way (a plain `(a, b) => boolean`, or compare a key)
- Built-ins become operators: strings, numbers, booleans, bigints and symbols use `===`; dates compare `getTime()`
- Deriving by a projection is one arrow function, not a combinator
- Cross-link to "Equality (upstream: Equal trait)" in the same page for structural comparison

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Equivalence.String` | platform | `===` |  |
| `Equivalence.Number` | platform | `===` (or `Object.is` for NaN) |  |
| `Equivalence.Date` | platform | `a.getTime() === b.getTime()`; `Temporal.Instant.compare(a, b) === 0` | Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `Equivalence.mapInput` | platform | inline arrow: `(a, b) => a.id === b.id` |  |

## You already have this

Every upstream built-in is an operator you already own. "`Equivalence.String`. For when `===` needed a type parameter."

- `Equivalence.String / Number / Boolean / BigInt` → `a === b`
- `Equivalence.strictEqual<symbol>()` → `a === b`
- `Equivalence.Date` → `a.getTime() === b.getTime()`
- `Equivalence.mapInput(Equivalence.Number, (u: User) => u.id)` → `const sameUser = (a: User, b: User): boolean => a.id === b.id`
- Deep structural comparison → `dequal(a, b)` from a small library, or compare `JSON.stringify` of a canonical form only for plain data you control

## Use these instead

Nothing to install: `===`, `Object.is` and a key function. Optional, when you really need deep comparison:
- [`dequal`](https://www.npmjs.com/package/dequal) (2.0.3): tiny deep-equal; synchronous, no runtime, works on plain data.
- [`fast-deep-equal`](https://www.npmjs.com/package/fast-deep-equal) (3.1.3): deep-equal; drop-in for hot paths, zero dependencies.

## Notes and gaps

- Nothing open beyond the table above.

---
<!-- file: web/content/docs/v4/behaviour/order.mdx.md -->

# Order → better-effect

Upstream page: content/docs/v4/behaviour/order.mdx

What it teaches:
- An ordering is a comparator returning negative, zero or positive
- Built-in comparators and sorting arrays with them
- Deriving, combining and reversing comparators
- Helpers built on a comparator: min, max, clamp, range checks

Page disposition: platform-note, better-effect page "Plain data: use the platform", section "Ordering and sorting (upstream: Order, Order.mapInput, Order.combine)"

Target: better-effect page "Plain data: use the platform", section "Ordering and sorting (upstream: Order, Order.mapInput, Order.combine)". Reason: A comparator is `(a, b) => number`; `toSorted`, `Intl.Collator` and `Math.min/max` cover the module (DL-03).

## better-effect page outline

- Section "Ordering and sorting (upstream: Order, Order.mapInput, Order.combine)": the old way (an `Order<A>` returning -1, 0 or 1, derived with `mapInput`, merged with `combine`) beside the new way (a plain comparator passed to `toSorted`)
- Built-in orders: numbers subtract, strings use `localeCompare` or `Intl.Collator`, bigints use two comparisons
- Sorting without mutation: `toSorted`, not `sort`
- Multi-key sorts: chain with `||`
- Reversing, clamping, range checks: one-liners with `Math`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Order.Number` | platform | `(a, b) => a - b` |  |
| `Order.String` | platform | `new Intl.Collator().compare` or `a.localeCompare(b)` |  |
| `Order.BigInt` | platform | `(a, b) => (a < b ? -1 : a > b ? 1 : 0)` |  |
| `Order.mapInput` | platform | `(a, b) => cmp(a.field, b.field)` |  |
| `Order.combine` | platform | `(a, b) => byName(a, b) \|\| byAge(a, b)` |  |
| `Order.flip` | platform | `(a, b) => cmp(b, a)`; or `toReversed()` |  |
| `Array.sort` | platform | `Array.prototype.toSorted(cmp)` | non-mutating |
| `Order.min` | platform | `Math.min` / `cmp(a, b) <= 0 ? a : b` |  |
| `Order.max` | platform | `Math.max` / ternary |  |
| `Order.clamp` | platform | `Math.min(Math.max(x, lo), hi)` |  |
| `Order.isLessThan` | platform | `<` |  |
| `Order.isLessThanOrEqualTo` | platform | `<=` |  |
| `Order.isGreaterThan` | platform | `>` |  |
| `Order.isGreaterThanOrEqualTo` | platform | `>=` |  |
| `Order.isBetween` | platform | `lo <= x && x <= hi` |  |

## You already have this

"`Order.combine`. For when `||` was not abstract enough."

- `Order.Number` → `(a: number, b: number) => a - b`
- `Order.String` → `(a: string, b: string) => a.localeCompare(b)` or `new Intl.Collator().compare`
- `Order.BigInt` → `(a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0)`
- `Order.Date` → `(a: Date, b: Date) => a.getTime() - b.getTime()`
- `Order.mapInput(Order.String, (p: Person) => p.name)` → `(a: Person, b: Person) => a.name.localeCompare(b.name)`
- `Order.combine(byName, byAge)` → `(a: Person, b: Person) => a.name.localeCompare(b.name) || a.age - b.age`
- `Array.sort(xs, order)` → `xs.toSorted(order)`
- `Order.flip(o)` → `(a: T, b: T) => o(b, a)`
- `Order.isLessThan(o)(a, b)` / `isGreaterThan` / `isLessThanOrEqualTo` / `isGreaterThanOrEqualTo` → `a < b`, `a > b`, `a <= b`, `a >= b`
- `Order.min / max` → `Math.min(a, b)` / `Math.max(a, b)`
- `Order.clamp(o)({ minimum: 20, maximum: 30 })(x)` → `Math.min(30, Math.max(20, x))`
- `Order.isBetween(o)({ minimum, maximum })(x)` → `x >= minimum && x <= maximum`

## Use these instead

Nothing to install: `toSorted`, `Intl.Collator`, `Math.min`, `Math.max`. There is no optional package worth the dependency.

## Notes and gaps

- Nothing open beyond the table above.

---
<!-- file: web/content/docs/v4/caching/cache.mdx.md -->

# Cache → better-effect

Upstream page: content/docs/v4/caching/cache.mdx

What it teaches:
- A keyed cache built from a lookup function, with capacity and time-to-live
- Concurrent lookups for the same key share one computation
- Inspecting and maintaining the cache: size, keys, invalidate, refresh

Page disposition: merge into better-effect page "Batching and caching" (`@better-effect/cache`), section "memo with a handle (upstream: Cache, Cache.make, Cache.get)"

Target: better-effect page "Batching and caching" (`@better-effect/cache`), section "memo with a handle (upstream: Cache, Cache.make, Cache.get)". Reason: `memo` is the single cache primitive (B-02); its handle is N-C08-01.

## better-effect page outline

- `memo(op, { key, ttl(result), inFlight, capacity })`
- In-flight sharing under concurrency
- Capacity and eviction
- TTL by result: do not cache failures or empty values
- Invalidating and refreshing
- Where the cache lives: in deps built by `wire` / `lazy` (RT-04)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Cache.make` | package | `@better-effect/cache` `memo(op, { key, ttl, capacity, inFlight })` |  |
| `Cache.get` | package | call the memoised Op: `await use(cached(key))` |  |
| `Cache.refresh` | new-in-be | N-C08-01: `memoised.refresh(key)` → `Op` that reloads and replaces the entry | N-C08-01; aligned to API ledger packages/effect/Cache#refresh (R-B) |
| `Cache.invalidate` | new-in-be | N-C08-01: `memoised.invalidate(key)` | N-C08-01; aligned to API ledger packages/effect/Cache#invalidate (R-B) |
| `Cache.invalidateAll` | new-in-be | N-C08-01: `memoised.invalidateAll()` | N-C08-01 (`invalidateAll`); aligned to API ledger packages/effect/Cache#invalidateAll (R-B) |
| `Cache.size` | open | `cached.size` | Q-P01-03 |
| `Cache.keys` | open | `cached.keys()` | Q-P01-03 |
| `Cache.has` | open | `cached.has(key)` | Q-P01-03 |
| `Cache.entries` | open | `cached.entries()` | Q-P01-03 |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Duration.infinity` | platform | `Infinity` |  |
| `Duration.Input` | open | milliseconds as `number` | see open question on `Temporal.Duration` input (duration page); Q-C08-06 |

## You already have this

"`Cache.make`. A map with a lookup function and an opinion about concurrency."

```ts reference
const lengthOf = memo(async (key: string) => ok(key.length), { key: (k) => k, ttl: 60_000, capacity: 100 });
// three concurrent callers, one lookup
await use(all([lengthOf("a"), lengthOf("a"), lengthOf("a")], { concurrency: "unbounded" }));
```

- `Cache.make({ capacity, timeToLive, lookup })` → `memo(op, { capacity, ttl, key })`
- `Cache.get(cache, key)` → call the memoized op: `await use(lengthOf(key))`
- Concurrent lookups collapse into one → `memo` shares the in-flight promise
- `Duration.infinity` TTL → omit `ttl`
- `Cache.refresh / invalidate / invalidateAll` → `lengthOf.refresh(key)`, `lengthOf.invalidate(key)`, `lengthOf.invalidateAll()` (N-C08-01)
- `Cache.has / size / keys / entries` → not part of N-C08-01 (Q-P01-03); keep your own `Map` if you need inspection, or use `keyed` (N-C10-03: `has`, `keys`, `peek`)

## Use these instead

The cache you were going to write anyway, with a bounded eviction policy:
- [`quick-lru`](https://www.npmjs.com/package/quick-lru) (8.0.0): bounded LRU Map; plain `Map`-like API, MIT.
- [`keyv`](https://www.npmjs.com/package/keyv) (6.1.0): key-value with TTL and pluggable stores; the persistent-store route of Q-C11-03.

## Notes and gaps

- Caveat: the registry's `lru-cache` is BlueOak-1.0.0, not on the permissive list (ST-44), so it is deliberately not recommended.
- OPEN (Q-P01-03): should the `memo` handle also offer `has(key)`, `size` and `keys()` (upstream Cache inspection), or stay at N-C08-01's `invalidate`/`invalidateAll`/`refresh`/`peek`/`set`?

---
<!-- file: web/content/docs/v4/caching/caching-effects.mdx.md -->

# Caching Effects → better-effect

Upstream page: content/docs/v4/caching/caching-effects.mdx

What it teaches:
- Memoising a function that returns an effect so equal arguments reuse the result
- Computing a single effect once and reusing its outcome
- The same with a time limit, and with a manual invalidation handle

Page disposition: merge into better-effect page "Batching and caching" (`@better-effect/cache`), section "Build once, memoize by key (upstream: Effect.cached, cachedWithTTL, cachedInvalidateWithTTL)"

Target: better-effect page "Batching and caching" (`@better-effect/cache`), section "Build once, memoize by key (upstream: Effect.cached, cachedWithTTL, cachedInvalidateWithTTL)". Reason: All variants are `memo` with or without `key`/`ttl`; build-once deps are `lazy()` (N-C09-05).

## better-effect page outline

- Memoise by arguments: `memo(op, { key })`
- Compute once: `memo(op)` with no key, or `lazy()` for composition roots
- Expire: `ttl`
- Invalidate on demand

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.cached` | package | `@better-effect/cache` `memo(op)` (single entry); `@better-effect/wire` `lazy()` for deps |  |
| `Effect.cachedWithTTL` | package | `memo(op, { ttl })` |  |
| `Effect.cachedInvalidateWithTTL` | package | `memo(op, { ttl })` plus `cached.invalidateAll()` | N-C08-01 (memo handle) |
| `Cache.get` | package | call the memoised Op |  |
| `Cache.make` | package | `memo(op, { key, … })` |  |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Console.log` | platform | `console.log` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Effect.sync` | platform | the statement itself, inside the body | no lazy description to build; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |

## You already have this

"`Effect.cached`. `let value; return () => (value ??= compute())`, with ceremony."

- Memoize a function by input → `const f = memo(op, { key: (n) => String(n) })`
- `Effect.cached(task)` (run once, share outcome incl. failure) → `memo(task)` with no key; or `lazy(task)` (N-C09-05) when the value is a dependency
- `Effect.cachedWithTTL(task, "150 millis")` → `memo(task, { ttl: 150 })`
- `Effect.cachedInvalidateWithTTL(task, ttl)` → `const cached = memo(task, { ttl }); cached.invalidateAll()` (N-C08-01)
- First execution still running → later callers wait on the same promise
- Interrupted first run → the entry is dropped when the caller aborts; the next call recomputes
- Timer-based fake tasks (`Effect.promise` + `setTimeout`) → `await sleep(ms)`, fake-able in `@better-effect/test`

## Use these instead

For the "compute once" part, a variable is enough; when keys vary:
- [`quick-lru`](https://www.npmjs.com/package/quick-lru) (8.0.0): bounded cache when keys vary; MIT, no runtime.

## Notes and gaps

- Whether `memo` caches typed failures (upstream does) is an option of the memo handle, to settle with N-C08-01 work; no new question.

---
<!-- file: web/content/docs/v4/code-style/branded-types.mdx.md -->

# Branded Types → better-effect

Upstream page: content/docs/v4/code-style/branded-types.mdx

What it teaches:
- Structural typing lets two same-shaped ids be mixed up
- A phantom brand makes them distinct at the type level
- Constructors with no check (nominal) and with a runtime check (refined), and combining brands

Page disposition: merge into better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Branded values (upstream: Brand, Brand.nominal, Brand.make, Brand.all)"

Target: better-effect page "Validation with Standard Schema" (`@better-effect/schema`), section "Branded values (upstream: Brand, Brand.nominal, Brand.make, Brand.all)". Reason: A brand is a type-only trick plus validation; validation is delegated to Standard Schema (DL-03).

## better-effect page outline

- The mix-up problem
- Type-only brand: `type UserId = string & { readonly __brand: "UserId" }`
- Constructor function with a cast
- Checked brands: validator of your choice via `decode(schema)(input)` → `Op<A, ParseError>`
- Combining checks is the validator library's job

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Brand.Brand` | platform | intersection type `T & { readonly __brand: "Name" }` | TypeScript only, no runtime |
| `Brand.nominal` | platform | `const UserId = (s: string) => s as UserId` |  |
| `Brand.make` | package | `decode(schema)` from `@better-effect/schema` with the validator's brand feature → `Op<UserId, ParseError>` | failure is a typed `ParseError`; aligned to API ledger packages/effect/Brand#make (R-B) |
| `Brand.all` | standard | compose in the validator library |  |

## You already have this

"`Brand.nominal`. A type assertion that writes its own documentation."

```ts reference
type UserId = string & { readonly __brand: "UserId" };
const UserId = (s: string) => s as UserId;                         // Brand.nominal: no check

const Int = z.int().brand<"Int">();       // Brand.make: checked
const PositiveInt = z.int().check(z.gte(1)).brand<"PositiveInt">(); // Brand.all
const r = await run(decode(PositiveInt)(input), {});               // Result<PositiveInt, ParseError>
```

- `Brand.Brand<"X">` → `T & { readonly __brand: "X" }` (or `z.output` of a branded schema)
- `Brand.nominal<UserId>()` → the cast function above
- `Brand.make(predicate)`, which throws `BrandError` → a validator with `.brand<"Name">()` (type-only brand); failure is a `ParseError` through `decode(schema)(input)`, never a throw
- `Brand.make(...).option / result / is` → `z.safeParse(schema, x).success`, or `decode(schema)(x)` as a `Result`
- `Brand.all(Int, Positive)` → one pipe holding both checks

## Use these instead

Any Standard Schema validator can brand; valibot does it in one action.
- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): validators with `z.brand`; Standard Schema, tree-shakeable, brand and check in one pipe.
- [`type-fest`](https://www.npmjs.com/package/type-fest) (6.0.3): `NamedError` and friends: type-only brands; no runtime at all.

## Notes and gaps

- Normalised: the checked-brand path is the curried `decode(schema)(input)` with valibot-style `v.` snippets.

---
<!-- file: web/content/docs/v4/code-style/control-flow.mdx.md -->

# Control Flow Operators → better-effect

Upstream page: content/docs/v4/code-style/control-flow.mdx

What it teaches:
- Branching: ordinary `if` and a conditional operator that runs an effect only when a condition holds
- Pairing two effects and combining their values
- Loops: a while-style loop and per-item iteration, optionally discarding results
- Collecting many effects (tuples, records, iterables), short-circuit vs collect-everything modes

Page disposition: merge into better-effect page "Writing ops" (`@better-effect/core`), section "Control flow is JavaScript (upstream: Effect.when, whileLoop, forEach, zip, all)"

Target: better-effect page "Writing ops" (`@better-effect/core`), section "Control flow is JavaScript (upstream: Effect.when, whileLoop, forEach, zip, all)". Reason: Native `if`/`for`/`while` with `await use`; only `all` (and proposed `allSettled`) survive as APIs.

## better-effect page outline

- `if` / `else`, early `return fail(...)`
- `for…of` and `while` with `await use`
- `all(ops, { concurrency })` for tuples and arrays
- Stop at first failure vs collect every outcome (`settle` per item)
- Randomness and determinism in tests

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.when` | platform | `if (cond) await use(op)` |  |
| `Effect.whileLoop` | platform | `while (cond) { await use(step) }` | check `signal.aborted` in long loops |
| `Effect.zip` | core | `const [a, b] = await use(all([x, y], { concurrency: 1 }))` (migration writes `concurrency: 1`, DL-59; drop it to run both at once) |  |
| `Effect.zipWith` | core | `all([x, y])` then a plain expression |  |
| `Effect.forEach` | core | `all(items.map(f), { concurrency })`, or `for…of` with `await use` when sequential |  |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Effect.all (mode: "result")` | new-in-be | `allSettled(ops, { concurrency })` → `Result<A, E>[]` | see proposals |
| `Effect.all / forEach (discard: true)` | not-needed | ignore the returned array |  |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.tap` | core | `tap(op, f)` or a statement after `await use(op)` |  |
| `Console.log` | platform | `console.log` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.delay` | core | `await sleep(ms)` before `await use(op)` |  |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Result.succeed` | core | `ok(value)` |  |
| `Result.fail` | core | `err(error)` |  |
| `Option.some` | platform | the value itself | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Option.Option` | platform | `T \| undefined` |  |
| `Exit.fail` | core | `err(error)` |  |
| `Exit.succeed` | core | `ok(value)` | `Result` replaces Exit for typed outcomes |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Random.nextInt` | platform | `crypto.getRandomValues(new Uint32Array(1))[0]` | Q-C10-05 only concerns ambient/seeded random |
| `Random.nextBoolean` | platform | `Math.random() < 0.5` | Q-C10-05 only concerns ambient/seeded random |

## You already have this

"`Effect.whileLoop`. A `while` loop, minus the `while`."

```ts reference
const doubled = await use(all([1, 2, 3, 4, 5].map((n) => task(n)), { concurrency: 2 }));
let state = 1; const results: number[] = [];
while (state <= 5 && !signal.aborted) { results.push(await use(step(state))); state++; }
const [a, b] = await use(all([x, y]));                  // Effect.zip
if (await use(isEnabled)) await use(sendEmail);         // Effect.when
```

- `Effect.when(op, cond)` (returned an Option) → `if (cond) { await use(op) }`; absence is `undefined`
- `Effect.zip(a, b)` / `zipWith(a, b, f)` → `const [x, y] = await use(all([a, b]))` then `f(x, y)`; `concurrency: 1` for sequential
- `Effect.whileLoop` → `while`; `{ discard: true }` → ignore the array
- `Effect.forEach(xs, f, { concurrency, discard })` → `all(xs.map(f), { concurrency })`, or `for…of` with `await use` when sequential
- `Effect.all` over tuples and iterables → `all([...])`, `all(xs.map(f))`; structs and records → `Object.fromEntries` over `all(entries)`
- `Effect.all` short-circuits on the first failure → default of `all`
- `Effect.all(..., { mode: "result" })` → `allSettled(ops, { concurrency })` (proposed, see Notes)
- `Effect.delay` → `await sleep(ms)`; `Random.nextInt` / `nextBoolean` → `Math.random()` today (Q-C10-05)

## Use these instead

Concurrency limits without a runtime:
- [`p-limit`](https://www.npmjs.com/package/p-limit) (7.3.3): cap concurrent async calls; a function wrapper, plays well with your own `AbortSignal`.

## Notes and gaps

- OPEN (Q-C10-05): ambient `random()` on the op context, overridable in `@better-effect/test`, so jitter and user code are deterministic in tests.
- NEW-IN-BE: `@better-effect/core` `allSettled(ops, { concurrency })`: run every op and return one `Result` per input, mirroring `Promise.allSettled`; covers the upstream collect-all mode, `validate` and `partition` (recorded in CONVENTIONS "From pages").

---
<!-- file: web/content/docs/v4/code-style/do.mdx.md -->

# Simplifying Excessive Nesting → better-effect

Upstream page: content/docs/v4/code-style/do.mdx

What it teaches:
- Chained callbacks nest deeply when later steps need earlier values
- A "do" emulation that accumulates named values
- Generators as the flattest form

Page disposition: platform-note, better-effect page "Writing ops" (`@better-effect/core`), section "Do notation (upstream: Effect.Do, bind, let)"

Target: better-effect page "Writing ops" (`@better-effect/core`), section "Do notation (upstream: Effect.Do, bind, let)". Reason: Op bodies are native async functions; `const x = await use(...)` is already flat (DL-01, DL-02).

## better-effect page outline

- Section "Do notation (upstream: Effect.Do, Effect.bind, Effect.let)": show the upstream timing helper written three ways (nested callbacks, do simulation, generator) beside the better-effect version, which is just an async body
- The elapsed-time example as an op: `const start = now(); const result = await use(task); log(now() - start); return result`
- Each bound name is a `const`; each `let` is a `const` (or `let`, if you really mutate)
- Short note linking to "Pipelines (upstream: pipe, map, flatMap, andThen, tap)" in the same page

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.Do` | not-needed | start of an `op` body |  |
| `Effect.bind` | not-needed | `const x = await use(op)` |  |
| `Effect.let` | not-needed | `const x = expr` |  |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.sync` | platform | the statement itself, inside the body | no lazy description to build; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.delay` | core | `await sleep(ms)` before `await use(op)` |  |
| `Effect.tap` | core | `tap(op, f)` or a statement after `await use(op)` |  |
| `Console.log` | platform | `console.log` |  |
| `Effect.flatMap` | core | `const a = await use(first); const b = await use(next(a))` | banned name (CC-08); aligned to API ledger packages/effect/Effect#flatMap (R-B) |

## You already have this

"`Effect.Do`. A starting gun for a race that has no other runners."

```ts reference
const timed = <A, E, R>(task: Op<A, E, R>) =>
  op<{ errors: E; deps: R }>('timed')(async ({ use, now }) => {
    const start = now();
    const result = await use(task);
    console.log(`Elapsed: ${now() - start}`);
    return result;
  });
```

- `Effect.Do` → nothing; the op body is the scope
- `Effect.bind("x", () => op)` → `const x = await use(op)`
- `Effect.let("y", ({ x }) => f(x))` → `const y = f(x)`
- `Effect.andThen`, `Effect.map`, `Effect.tap` inside the pipeline → the next statement in the body
- `Effect.flatMap` → `const b = await use(f(a))` (no public `flatMap`, CC-08)
- `Effect.sync(() => Date.now())` → `now()` from the op context (overridable in `@better-effect/test`)
- `Effect.delay("200 millis")` → `await sleep(200)` before `await use(op)`

## Use these instead

Nothing to install: `async` / `await` is the do notation.

## Notes and gaps

- The "Migrating from Effect" page, section "Migration table", paragraph from the first pass is replaced by the section above.

---
<!-- file: web/content/docs/v4/code-style/dual.mdx.md -->

# Dual APIs → better-effect

Upstream page: content/docs/v4/code-style/dual.mdx

What it teaches:
- Many upstream functions accept the subject either first or via a pipeline
- How to read both call shapes

Page disposition: platform-note, better-effect page "Writing ops" (`@better-effect/core`), section "Data-first and data-last (upstream: dual APIs)"

Target: better-effect page "Writing ops" (`@better-effect/core`), section "Data-first and data-last (upstream: dual APIs)". Reason: Data-first/data-last pairs are banned in the public API (CC-08); one call shape per function.

## better-effect page outline

- Section "Data-first and data-last (upstream: dual APIs, `Effect.map` overloads)": both upstream call shapes shown, then the single better-effect shape
- Rule: every function takes the op (the data) first, options second; there is no `pipe`
- Why: one spelling per concept (CC-08), nothing to choose between, no overload erasure when you pass a function point-free
- Curried by design only where a value is reused: `decode(schema)(input)`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |

## You already have this

"Two overloads for one function, so that nobody has to be told which one to use."

- `Effect.map(f)(self)` (data-last, in `pipe`) → not provided
- `Effect.map(self, f)` (data-first) → `map(op, f)`, or `const a = await use(op); return f(a)`
- `pipe(effect, Effect.map(f1), Effect.map(f2))` → `const a = await use(op); return f2(f1(a))`
- Reused configuration is the one place for currying: `const parseUser = decode(User); await use(parseUser(input))`

## Use these instead

Nothing to install: argument order is a style rule, and the lint preset enforces it.

## Notes and gaps

- Replaces the one-line entry in the "Migrating from Effect" page, section "Migration table".

---
<!-- file: web/content/docs/v4/code-style/guidelines.mdx.md -->

# Guidelines → better-effect

Upstream page: content/docs/v4/code-style/guidelines.mdx

What it teaches:
- Start an application through a platform main-runner that handles termination signals and exit codes
- Variants of that runner per runtime
- Avoid passing library functions point-free; wrap them in an explicit arrow

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Guidelines". Reason: Still useful: entry-point pattern and style rules, rewritten for ops.

## better-effect page outline

- Entry point: one `run` at the edge with an `AbortSignal` wired to SIGINT/SIGTERM
- Graceful shutdown: `scope`, `await using`, LIFO disposal
- Always forward `signal` (lint `forward-signal`)
- Never leave an Op un-run (lint `no-floating-op`)
- Prefer explicit arrows over point-free callbacks
- Declare the narrowest `errors` and `deps`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `NodeRuntime.runMain` | new-in-be | the process-main recipe (`airlocks/main.ts`) `runMain(op, deps)` | see proposals |
| `BunRuntime.runMain` | new-in-be | same `runMain` (Bun/Deno expose `process` signals) |  |
| `BrowserRuntime.runMain` | platform | `run(op, deps, { signal })` with a controller aborted on `pagehide` |  |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Console.log` | platform | `console.log` |  |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Schedule.spaced` | package | `@better-effect/schedule` `delay: ms` |  |
| `Effect.scoped` | core | `scope(async (group) => …, { onExit: 'abort' })` | joins children, disposes LIFO |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.repeat` | package | `@better-effect/schedule` `repeat(op, { times, delay \| policy })` |  |
| `Effect.addFinalizer` | platform | `await using` / `DisposableStack.defer`, or `resource(acquire, release)` | CC-05 |

## You already have this

"`NodeRuntime.runMain`. Your `process.on('SIGINT')`, in a trench coat."

```ts reference
import { runMain } from "./airlocks/main.ts";
runMain(app, deps);   // SIGINT/SIGTERM abort the signal, disposal runs LIFO, exit code from the Result
```

- `NodeRuntime.runMain` / `BunRuntime.runMain` → `runMain(op, deps)` from the process-main recipe (`airlocks/main.ts`) (Bun and Deno expose `process` signals); accepted proposal, CONVENTIONS "From pages"
- `BrowserRuntime.runMain` → `const c = new AbortController(); addEventListener("pagehide", () => c.abort()); await run(op, deps, { signal: c.signal })`
- `Effect.addFinalizer(() => log)` + `Effect.scoped` → `await using` or `scope(async (group) => …, { onExit: 'abort' })`, LIFO disposal
- `Effect.repeat(log, { schedule: Schedule.spaced("1 second") })` → `repeat(op, { delay: 1000 })` from `@better-effect/schedule`
- "Avoid tacit usage" (`Effect.map(fn)`) stays true for callbacks you pass: write `(x) => fn(x)`; the lint preset checks it

## Notes and gaps

- NEW-IN-BE (accepted): the process-main recipe (`airlocks/main.ts`) `runMain(op, deps, { exitCode? })`: links SIGINT/SIGTERM to an `AbortController`, awaits disposal, sets the exit code from the `Result`, prints defects once. Q-C11-04 covers error-to-exit metadata.

---
<!-- file: web/content/docs/v4/code-style/pattern-matching.mdx.md -->

# Pattern Matching → better-effect

Upstream page: content/docs/v4/code-style/pattern-matching.mdx

What it teaches:
- A matcher builder over a type or a concrete value
- Patterns: predicates, literal shapes, negation, discriminant tags, built-in type predicates
- Finishing a match: exhaustive check, fallback, or wrapping the outcome as optional/result

Page disposition: merge into better-effect page "Errors" (`recover`) plus "Plain data: use the platform", section "Pattern matching (upstream: Match module)"

Target: better-effect page "Errors" (`recover`) plus "Plain data: use the platform", section "Pattern matching (upstream: Match module)". Reason: No Match module; discriminated unions + `switch` with a `never` check, and `recover` for error tags.

## better-effect page outline

- `switch (x.name)` with `default: x satisfies never`
- `recover(op, { Tag: … })` is the exhaustive matcher for failures
- Type guards (`typeof`, `instanceof`, `in`)
- When a structural matcher is really wanted: use an ecosystem pattern-matching library

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Match.type` | platform | a function with a `switch` over the union |  |
| `Match.value` | platform | `switch` on the value |  |
| `Match.withReturnType` | platform | return type annotation on the function |  |
| `Match.when` | platform | `if` / `case` with a type guard |  |
| `Match.not` | platform | negated guard / `default` branch |  |
| `Match.tag` | platform | `case "Tag":` on `name`; for failures `recover(op, { Tag })` |  |
| `Match.exhaustive` | platform | `default: return x satisfies never` | lint `exhaustive-recover` covers `recover` |
| `Match.orElse` | platform | `default:` branch |  |
| `Match.option` | platform | return `undefined` in `default` |  |
| `Match.result` | platform | `default: return undefined` and let the caller branch; or return `Result` with `ok(v)` / `err(x)` from `@better-effect/core` | aligned to API ledger packages/effect/Match#result (R-B) |
| `Match.number / string / boolean / bigint / symbol / undefined / null / defined / date / record / nonEmptyString / any` | platform | `typeof`, `=== null`, `instanceof Date`, truthiness checks |  |
| `Match.is` | platform | `===` against literals |  |
| `Match.instanceOf` | platform | `instanceof` |  |
| `Result.succeed` | core | `ok(value)` |  |
| `Result.fail` | core | `err(error)` |  |
| `Option.some` | platform | the value itself | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |

## You already have this

"`Match.exhaustive`. A `switch` that has read a lot of Haskell."

```ts reference
type Event = { kind: "fetch" } | { kind: "success"; data: string } | { kind: "error"; error: Error } | { kind: "cancel" };
const label = (e: Event): string => {
  switch (e.kind) {
    case "fetch": case "success": return "Ok!";
    case "error": return `Error: ${e.error.message}`;
    case "cancel": return "Cancelled";
    default: return e satisfies never;           // Match.exhaustive
  }
};
```

- `Match.type<T>()` / `Match.value(v)` → a function with a `switch`, or the value as the `switch` subject
- `Match.tag("a", "b", f)` → `case "a": case "b":`; data unions use `kind`, failures are told apart by the platform `name` field, handled with `recover(op, { A: f, B: g })`
- `Match.when({ age: (a) => a > 18 }, f)` → `if (u.age > 18) …`; `Match.not("hi", f)` → `if (x !== "hi") …`
- `Match.number / string / boolean / bigint / symbol` → `typeof x === "number"` (and so on); `Match.date` → `x instanceof Date`; `Match.record` → `typeof x === "object" && x !== null`; `Match.null / undefined / defined` → `x === null`, `x === undefined`, `x != null`; `Match.any` → no check; `Match.nonEmptyString` → `typeof x === "string" && x !== ""`
- `Match.is("a", 42)` → `x === "a" || x === 42`; `Match.instanceOf(C)` → `x instanceof C`
- `Match.withReturnType<string>()` → the function's return type annotation
- `Match.orElse(f)` → `default:`; `Match.option` → return `undefined` from `default`; `Match.result` → return `ok(v)` / `err(x)`

## Use these instead

Only if you really want structural patterns; the platform covers the rest.
- [`ts-pattern`](https://www.npmjs.com/package/ts-pattern) (5.9.2): structural pattern matching with exhaustiveness; plain functions, no runtime to adopt, MIT.

## Notes and gaps

- Normalised: data unions use `kind`; failures are told apart by the platform `name` field (DL-58).
- OPEN (Q-P01-02): is a tiny `matchTag(value, { Tag: fn })` for non-error tagged unions worth one of the core exports, or is `switch` + `satisfies never` the only documented way?

---
<!-- file: web/content/docs/v4/concurrency/basic-concurrency.mdx.md -->

# Basic Concurrency → better-effect

Upstream page: content/docs/v4/concurrency/basic-concurrency.mdx

What it teaches:
- The concurrency option shared by collection operators: sequential, bounded number, unbounded
- Interrupting work, reacting to interruption, and how siblings are interrupted when one fails
- Racing: first success, first of many, first to settle

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Concurrency and cancellation" (`@better-effect/core`). Reason: Core capability with a direct equivalent: `all`, `race`, `timeout`, `scope`, AbortSignal.

## better-effect page outline

- `all(ops, { concurrency: 1 | n | "unbounded" })`
- Cancellation is an `AbortSignal`: one per invocation, always forwarded (CC-02)
- Reacting to abort: `signal` listener, `try/finally`, `await using`
- A failing child aborts its siblings (RT-02)
- `race([...])` and `timeout(op, ms, { orElse })`
- Caveat: cooperative only; code that ignores `signal` keeps running (RISK-02)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Effect.forEach` | core | `all(items.map(f), { concurrency })`, or `for…of` with `await use` when sequential |  |
| `Effect.interrupt` | platform | `controller.abort(reason)` on the owning scope or caller | cancellation is cooperative (RISK-02) |
| `Effect.onInterrupt` | platform | `signal.addEventListener("abort", …)` or `try/finally` checking `signal.aborted` | CC-02 |
| `Effect.race` | core | `race([a, b])` | losers are aborted through their signal |
| `Effect.raceAll` | core | `race([a, b, c, …])` |  |
| `Effect.raceFirst` | core | `race([a, b, c])` (first to settle, DL-59) | Q-C08-03 (race semantics) |
| `Console.log` | platform | `console.log` |  |
| `Effect.delay` | core | `await sleep(ms)` before `await use(op)` |  |
| `Effect.tap` | core | `tap(op, f)` or a statement after `await use(op)` |  |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.result` | open | `settle(op)` inside an op; `run(op, …)` at the edge | failure becomes a value; Q-C08-02 (`attempt(sub)` vs only `settle`); `settle` is the answer today |
| `Effect.promise` | platform | `await doThing(signal)` inside an op body | rejections are defects unless `mapError` is given; aligned to API ledger packages/effect/Effect#promise (R-B) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Duration.toMillis` | platform | the number itself, or `Temporal.Duration#total("milliseconds")` |  |
| `Duration.Input` | open | milliseconds as `number` | see open question on `Temporal.Duration` input (duration page); Q-C08-06 |
| `Exit.succeed` | core | `ok(value)` | `Result` replaces Exit for typed outcomes |
| `Exit.fail` | core | `err(error)` |  |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Result.fail` | core | `err(error)` |  |
| `Effect.runFork` | core | `run(op, deps, { signal: controller.signal })` without awaiting, or `scope` + `spawn` | no fiber handle; the promise plus an `AbortController` play that role |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |

## You already have this

"`Effect.interrupt`. `controller.abort()`, with a fiber id on top."

- `{ concurrency: 1 }` (default) / `n` / `"unbounded"` → `all(ops, { concurrency: 1 | n | "unbounded" })`
- `Effect.interrupt` → `controller.abort(reason)`; `Effect.onInterrupt(cleanup)` → `try { … } finally { … }` or `signal.addEventListener("abort", cleanup, { once: true })`
- Interrupting siblings when one fails → default of `all` (linked signals, RT-02)
- `Effect.race(a, b)` / `raceAll([…])` → `race([a, b, …])`; losers receive an aborted signal
- `Effect.raceFirst(a, b)` (and `Effect.result` inside a race) → `race([a, b, c])` (first to settle, DL-59) (first to settle, DL-59; Effect's `race` is `any`)
- `Duration.toMillis(delay)` in test timers → the number itself

## Notes and gaps

- DECIDED (Q-C08-03, DL-59, 30 Nov): `race` is first to settle (like `Promise.race`), `any` is first success (like `Promise.any`); migration maps Effect's `race` to `any` and `raceFirst` to `race`.
- The `Temporal.Duration` input question is Q-P01-05 (see the Durations section).

---
<!-- file: web/content/docs/v4/concurrency/deferred.mdx.md -->

# Deferred → better-effect

Upstream page: content/docs/v4/concurrency/deferred.mdx

What it teaches:
- A write-once cell that other tasks can wait on
- Completing it with a value, a failure or an effect; only the first completion counts
- Polling its state and typical hand-off uses

Page disposition: platform-note: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Promise.withResolvers (platform note)"

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section "Promise.withResolvers (platform note)". Reason: `deferred` was dropped from `@better-effect/sync` (DL-34, native first); the section shows the old shape beside `Promise.withResolvers()`.

## better-effect page outline

- Old shape beside new: `deferred<A, E>()` (dropped, DL-34) → `Promise.withResolvers<Result<A, E>>()`
- Waiting: `await d.promise`; abortable waiting is the waiter's own `AbortSignal` handling
- Completing: `d.resolve(ok(value))` / `d.resolve(err(error))` / `d.reject(defect)`; first call wins, later calls are ignored by the platform
- Status: a local flag (a promise has no status accessor)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Deferred.make` | platform | `const d = Promise.withResolvers<Result<A, E>>()` |  |
| `Deferred.await` | platform | `const result = await d.promise` | resolves to a `Result<A, E>`; check `result.kind` |
| `Deferred.succeed` | platform | `d.resolve(ok(value))` |  |
| `Deferred.fail` | platform | `d.resolve(err(error))` |  |
| `Deferred.done` | platform | `d.resolve(result)` with a `Result<A, E>` |  |
| `Deferred.complete` | platform | `d.resolve(await run(op, deps, { signal }))` | Run the op, hand its `Result` to the handle |
| `Deferred.completeWith` | platform | `d.resolve(result)` with a `Result<A, E>` | `Exit` becomes `Result` |
| `Deferred.die` | platform | `d.reject(defect)`: waiters get a native rejection | A defect rejects the promise; `run` reports it as `defect` (DL-27) |
| `Deferred.failCause` | platform | `d.reject(defect)`: waiters get a native rejection | no Cause; a defect rejects the promise (DL-27) |
| `Deferred.interrupt` | platform | abort the waiter's own signal: `controller.abort(reason)` | A promise is not cancelled; its waiters are |
| `Deferred.poll` | platform | `done ? result : undefined` with a local flag and the settled `Result` | No Option |
| `Deferred.isDone` | platform | a local flag set next to `d.resolve` | A promise has no status accessor |
| `Deferred.isDeferred` | not-needed | — | no runtime guard needed |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Fiber.join` | core | `await` the handle returned by `group.spawn` | typed failure propagates to the scope |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Option.none` | platform | `undefined` |  |
| `Effect.zip` | core | `const [a, b] = await use(all([x, y], { concurrency: 1 }))` (migration writes `concurrency: 1`, DL-59; drop it to run both at once) |  |
| `Effect.race` | core | `race([a, b])` | losers are aborted through their signal |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | aligned to API ledger packages/effect/Effect#andThen (R-B) |

## You already have this

"`Deferred.make`. `Promise.withResolvers`, with `Result` as the type argument for the sad path."

```ts reference
const d = Promise.withResolvers<Result<string, TimedOut>>();
d.resolve(ok("hello world"));                  // the first call wins; later calls are ignored
const r = await d.promise;                      // check r.kind
const plain = Promise.withResolvers<string>();  // when you do not need a typed failure
```

- `Deferred.await` → `await d.promise`; `Deferred.poll / isDone` → a local flag next to `d.resolve`
- `Deferred.succeed / fail / done` → `d.resolve(ok(v))`, `d.resolve(err(e))`, `d.resolve(result)`
- `Deferred.die / interrupt` → `d.reject(defect)`, or abort the waiter's own signal
- Coordinating two fibers → two `group.spawn(...)` children in a `scope` (with `onExit: 'join'`) sharing one `d`

## Use these instead

Nothing to install: `Promise.withResolvers`.

## Notes and gaps

- Nothing open beyond the table above.

---
<!-- file: web/content/docs/v4/concurrency/fibers.mdx.md -->

# Fibers → better-effect

Upstream page: content/docs/v4/concurrency/fibers.mdx

What it teaches:
- Fibers as runtime-managed lightweight threads with their own lifecycle
- Starting, joining, awaiting and interrupting them
- Who owns a child: parent-supervised, global (daemon), enclosing scope, or an explicit scope
- When a started fiber actually begins executing

Page disposition: merge into better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "scope and spawn (upstream: Fiber, Effect.forkChild, forkDetach, forkScoped, forkIn)"

Target: better-effect page "Concurrency and cancellation" (`@better-effect/core`), section "scope and spawn (upstream: Fiber, Effect.forkChild, forkDetach, forkScoped, forkIn)". Reason: No fibers (DL-01); structured concurrency is `scope` + `spawn` over AbortSignal.

## better-effect page outline

- Why there is no fiber type: the event loop is the runtime
- `scope(async (group) => { const h = group.spawn(op); … }, { onExit: 'abort' })`
- Awaiting a child and reading its outcome with `settle`
- Aborting one child or the whole scope
- Lifetimes: children never outlive their scope; long-lived background work belongs to an app-level scope owned by the composition root
- Ordering: a spawned op starts synchronously up to its first `await`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Fiber.join` | core | `await` the handle returned by `group.spawn` | typed failure propagates to the scope |
| `Fiber.await` | core | `settle` on the spawned handle | outcome as a value |
| `Fiber.interrupt` | open | abort the child or scope signal | Q-C09-01 (abort handle on spawn) |
| `Effect.forkScoped` | core | `group.spawn(op)` on the enclosing `scope` |  |
| `Effect.forkIn` | core | pass the scope handle `s` and call `group.spawn(op)` |  |
| `Effect.forkDetach` | open | spawn on an application-lifetime scope held in deps | Q-C08-04 (detached work) |
| `Effect.scope` | core | the `s` argument of `scope(async (group) => …, { onExit: 'abort' })` |  |
| `Effect.forever` | platform | `while (!signal.aborted) { … }`, or `@better-effect/schedule` `repeat` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Console.log` | platform | `console.log` |  |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Schedule.fixed` | platform | `policy: (i) => interval - (i.elapsed % interval)` | aligned to API ledger packages/effect/Schedule#fixed (R-B); an `every: ms` option is Q-U-P02-40 |
| `Effect.repeat` | package | `@better-effect/schedule` `repeat(op, { times, delay \| policy })` |  |
| `Effect.zipWith` | core | `all([x, y])` then a plain expression |  |
| `Effect.scoped` | core | `scope(async (group) => …, { onExit: 'abort' })` | joins children, disposes LIFO |
| `Effect.runFork` | core | `run(op, deps, { signal: controller.signal })` without awaiting, or `scope` + `spawn` | no fiber handle; the promise plus an `AbortController` play that role |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.interrupt` | platform | `controller.abort(reason)` on the owning scope or caller | cancellation is cooperative (RISK-02) |
| `Effect.delay` | core | `await sleep(ms)` before `await use(op)` |  |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.zip` | core | `const [a, b] = await use(all([x, y], { concurrency: 1 }))` (migration writes `concurrency: 1`, DL-59; drop it to run both at once) |  |
| `Effect.addFinalizer` | platform | `await using` / `DisposableStack.defer`, or `resource(acquire, release)` | CC-05 |
| `Exit.succeed` | core | `ok(value)` | `Result` replaces Exit for typed outcomes |
| `Effect.yieldNow` | platform | `await scheduler.yield()` where available, else `await sleep(0)` | event loop is the runtime (DL-01) |
| `Effect.onInterrupt` | platform | `signal.addEventListener("abort", …)` or `try/finally` checking `signal.aborted` | CC-02 |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.catchCause` | core | `settle(op)` then branch on the outcome kind | PT-22 compensation |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `SubscriptionRef.make` | open | none yet | Q-C12-01 |
| `SubscriptionRef.set` | new-in-be | `state.current = next; changes.tryPublish(next)` | Q-C12-01 |
| `SubscriptionRef.changes` | open | none yet (would be an `AsyncIterable`) | Q-C12-01 |
| `Stream.tap` | package | `@better-effect/stream` `tap`, or a `for await` loop body |  |
| `Stream.runDrain` | package | `await use(drain(src))` | aligned to API ledger packages/effect/Stream#runDrain (R-B) |

## You already have this

"`Fiber`. A promise that read a book about operating systems."

```ts reference
await scope(async (group) => {
  const h = group.spawn(fib(10));                 // Effect.forkChild
  const result = await h;                     // Fiber.join
  const r = await use(settle(fib(10)));            // Fiber.await: outcome as { kind }
}, { onExit: 'abort' });                                           // children never outlive the scope
```

- Virtual thread / main fiber → the event loop and the caller's promise
- `Effect.forkChild` → `group.spawn(op)`; `Effect.forkScoped` / `forkIn(scope)` → `group.spawn` on that scope handle; `group.spawn(op, { key })` replaces the previous child
- `Effect.forkDetach` (daemon) → spawn on an application-lifetime scope held in deps; Q-C08-04
- `Fiber.join / await` → `await h`, `settle(...)`; `Fiber.interrupt` → abort the child's signal
- Polling vs async interruption → cooperative cancellation through `signal`; critical sections use `shield(op)` (N-C08-02)
- "When do fibers run" (a late start captures one value) → a spawned op runs synchronously up to its first `await`
- `SubscriptionRef.make / set / changes` → Q-C12-01; `Effect.forever` → `while (!signal.aborted)`

## Use these instead

Nothing to install: `AbortController`, `Promise` and `scope`.

## Notes and gaps

- OPEN (Q-C08-04): detached work; sanctioned way to outlive a scope (app-level scope in deps) vs deliberately impossible.
- OPEN (Q-C12-01): observable value (upstream SubscriptionRef).

---
<!-- file: web/content/docs/v4/concurrency/latch.mdx.md -->

# Latch → better-effect

Upstream page: content/docs/v4/concurrency/latch.mdx

What it teaches:
- A gate that holds waiting tasks until it is opened
- Operations: open, close, wait, run-when-open, one-off release
- How it differs from a semaphore

Page disposition: merge into better-effect page "Coordination primitives" (`@better-effect/sync`), section "gate (upstream: Latch)"

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section "gate (upstream: Latch)". Reason: One-shot gate is `Promise.withResolvers<void>()`; the re-closable gate is accepted proposal N-C09-03.

## better-effect page outline

- One-shot readiness gate with `Promise.withResolvers<void>()`
- Re-closable gate: `gate()` (accepted, N-C09-03)
- Gate vs `semaphore`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Latch.make` | new-in-be | `@better-effect/sync` `gate({ open?: boolean })`; one-shot case: `Promise.withResolvers<void>()` | see proposals |
| `latch.open` | new-in-be | `g.open()` |  |
| `latch.close` | new-in-be | `g.close()` |  |
| `latch.await` | new-in-be | `g.wait` (abortable Op) |  |
| `latch.whenOpen` | new-in-be | `await use(g.wait); await use(op)` | no separate combinator |
| `latch.release` | new-in-be | `g.pulse()` | lets current waiters through without staying open |
| `Fiber.await` | core | `settle` on the spawned handle | outcome as a value |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Console.log` | platform | `console.log` |  |

## You already have this

"`Latch`. A boolean you can `await`."

```ts reference
const ready = Promise.withResolvers<void>();          // one-shot: a Latch that never closes again
ready.resolve();
await use(ready.wait);
const g = gate({ open: false });                // re-closable (N-C09-03)
g.open(); g.close(); await use(g.wait);
```

- `Latch.make(false)` → `gate({ open: false })` or `Promise.withResolvers<void>()`
- `latch.open / close / await` → `g.open()`, `g.close()`, `await use(g.wait)`
- `latch.whenOpen(effect)` → `await use(g.wait); await use(effect)`
- `latch.release` → `g.pulse()` (assumed spelling)
- Latch vs semaphore → gate for "wait for this event", `semaphore(1)` for mutual exclusion

## Use these instead

Nothing to install: `gate` from `@better-effect/sync` (`deferred` was dropped, DL-34: `Promise.withResolvers()`).

## Notes and gaps

- NEW-IN-BE (accepted, N-C09-03): `@better-effect/sync` `gate()`. Method names (`open`, `close`, `pulse`, `wait`) are assumed until the proposal's shape is confirmed.

---
<!-- file: web/content/docs/v4/concurrency/pubsub.mdx.md -->

# PubSub → better-effect

Upstream page: content/docs/v4/concurrency/pubsub.mdx

What it teaches:
- A hub that delivers every published message to every current subscriber
- Capacity strategies: bounded with backpressure, dropping, sliding, unbounded
- Bulk publish, size/capacity inspection and shutdown

Page disposition: merge into better-effect page "Coordination primitives" (`@better-effect/sync`), section "topic (upstream: PubSub)"

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section "topic (upstream: PubSub)". Reason: Broadcast is accepted proposal N-C10-02 (`@better-effect/sync` `topic`); point-to-point stays `channel`.

## better-effect page outline

- Point-to-point `channel` vs broadcast `topic` (N-C10-02, accepted)
- Broadcast with per-subscriber buffers and a strategy
- Subscriptions are `AsyncIterable` + `AsyncDisposable` (`await using sub = hub.subscribe()`)
- Closing: `t.close()`
- Platform alternatives: `EventTarget`, `BroadcastChannel`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `PubSub.bounded` | new-in-be | `topic<Event>({ capacity: 256 })` (`overflow: 'wait'` default) | N-C10-02; option names assumed; aligned to API ledger packages/effect/PubSub#bounded (R-B) |
| `PubSub.dropping` | new-in-be | `topic<Event>({ capacity: 256, overflow: 'drop' })` | N-C10-02; aligned to API ledger packages/effect/PubSub#dropping (R-B) |
| `PubSub.sliding` | new-in-be | `topic<Event>({ capacity: 256, overflow: 'slide' })` | N-C10-02; aligned to API ledger packages/effect/PubSub#sliding (R-B) |
| `PubSub.unbounded` | new-in-be | `topic<Event>(capacity)` | Always bounded (DL-109); the migration writes a large capacity |
| `PubSub.publish` | new-in-be | `const delivered = await t.publish(event, signal)` | aligned to API ledger packages/effect/PubSub#publish (R-B) |
| `PubSub.publishAll` | new-in-be | `for (const e of events) await t.publish(e, signal)` | aligned to API ledger packages/effect/PubSub#publishAll (R-B) |
| `PubSub.subscribe` | new-in-be | `using sub = t.subscribe()` then `for await (const e of sub) …` | N-C10-02; AsyncIterable + AsyncDisposable; aligned to API ledger packages/effect/PubSub#subscribe (R-B) |
| `PubSub.take` | new-in-be | `const e = await sub.receive(signal)` | aligned to API ledger packages/effect/PubSub#take (R-B) |
| `PubSub.takeAll` | new-in-be | `const first = await sub.receive(signal); const items = first === undefined ? [] : [first, ...sub.drain()]` | aligned to API ledger packages/effect/PubSub#takeAll (R-B) |
| `PubSub.capacity` | new-in-be | `t.capacity` | aligned to API ledger packages/effect/PubSub#capacity (R-B) |
| `PubSub.size` | new-in-be | `sub.size` per subscription; `t.subscribers` for the count of subscribers | aligned to API ledger packages/effect/PubSub#size (R-B) |
| `PubSub.shutdown` | new-in-be | `t.close({ discard: true })` | aligned to API ledger packages/effect/PubSub#shutdown (R-B) |
| `PubSub.isShutdown` | new-in-be | `t.closed` | aligned to API ledger packages/effect/PubSub#isShutdown (R-B) |
| `PubSub.awaitShutdown` | new-in-be | `await t.done` | aligned to API ledger packages/effect/PubSub#awaitShutdown (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.scoped` | core | `scope(async (group) => …, { onExit: 'abort' })` | joins children, disposes LIFO |

## You already have this

"`PubSub`. A queue that learned to share."

```ts reference
const t = topic<string>({ capacity: 16, overflow: "drop-oldest" });  // sliding; option names assumed
await using sub = t.subscribe();                                       // AsyncIterable + AsyncDisposable
await use(t.publish("hello"));
for await (const msg of sub) { /* … */ }
```

- `PubSub.bounded / dropping / sliding` → `topic({ capacity, overflow: "block" | "drop-newest" | "drop-oldest" })` (option names assumed)
- `PubSub.unbounded` → `topic<Event>(capacity)`; always bounded (DL-109)
- `PubSub.publish / publishAll` → `t.publish(v)`; loop for many
- `PubSub.subscribe` (scoped) → `await using sub = t.subscribe()`; subscribers only see messages published after subscribing, same as upstream
- `PubSub.take / takeAll` → `for await`, `sub.receive`, `sub.drain()`
- `capacity / size` → `t.capacity`, `t.size`; `shutdown / isShutdown / awaitShutdown` → `t.close()`, `t.closed`, `t.done`
- In-process fan-out without a library → `EventTarget`; across tabs or workers → `BroadcastChannel`

## Use these instead

If a typed emitter is all you need:
- [`mitt`](https://www.npmjs.com/package/mitt) (3.0.1): tiny typed event emitter; no back pressure, which is the point.
- [`eventemitter3`](https://www.npmjs.com/package/eventemitter3) (5.0.4): fast event emitter; Node-style API, MIT.

## Notes and gaps

- Resolves the first-pass open question (channel vs broadcast): N-C10-02 `topic`.
- Decided (Q-P01-04, DL-109): unbounded buffers (`PubSub.unbounded`, `Queue.unbounded`) are refused by design.

---
<!-- file: web/content/docs/v4/concurrency/queue.mdx.md -->

# Queue → better-effect

Upstream page: content/docs/v4/concurrency/queue.mdx

What it teaches:
- An in-memory async queue with backpressure
- Variants by overflow strategy: bounded, dropping, sliding, unbounded
- Offering one or many items; taking one, some, a fixed number, or everything; non-blocking poll
- Shutdown, and restricting a handle to send-only or receive-only

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section `channel`. Reason: Direct equivalent: `channel` (bounded, sliding, dropping), shape as in CONVENTIONS.

## better-effect page outline

- `channel<T>({ capacity, mode })`
- `send` waits when full (bounded), drops (dropping) or evicts oldest (sliding)
- `receive`, `tryReceive`, `for await (const x of ch)`
- Taking batches: `drain()` or `@better-effect/stream` `batch` (N-C08-05)
- Closing and draining; `await using`
- Send-only / receive-only views
- Bridge to Web Streams (`@better-effect/stream`)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Queue.bounded` | package | `@better-effect/sync` `channel({ capacity })` |  |
| `Queue.dropping` | package | `channel({ capacity, mode: "dropping" })` |  |
| `Queue.sliding` | package | `channel({ capacity, mode: "sliding" })` |  |
| `Queue.unbounded` | package | `channel<Job>(capacity)` | Always bounded (DL-109); the migration writes a large capacity |
| `Queue.offer` | package | `ch.send(value)` (Op; abortable wait) |  |
| `Queue.offerAll` | package | `for (const job of jobs) await ch.send(job, signal)` | aligned to API ledger packages/effect/Queue#offerAll (R-B) |
| `Queue.take` | package | `ch.receive` |  |
| `Queue.poll` | package | `ch.tryReceive()` → `T \| undefined` |  |
| `Queue.takeAll` | package | `ch.drain()` → `T[]` |  |
| `Queue.takeN` | package | `batch(ch, { size: n, maxWait })` or `ch.drain()` | N-C08-05; Q-P03-01 (stream operator scope) |
| `Queue.takeBetween` | package | `batch(ch, { size, maxWait })` or `ch.drain()` | N-C08-05 |
| `Queue.size` | package | `ch.size` |  |
| `Queue.shutdown` | package | `ch.close()` |  |
| `Queue.await` | package | `ch.onClose` |  |
| `Queue.Enqueue` | platform | `Pick<Channel<T>, "send" \| "close">` exported as `Sender<T>` | type-only view |
| `Queue.Dequeue` | platform | `Receiver<T>` type view |  |
| `Effect.onExit` | core | `settle(op)` then act, or `try/finally` |  |
| `Array.range` | platform | `Array.from({ length: n }, (_, i) => i + start)` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.forkChild` | core | `group.spawn(op)` inside `scope` | child signal linked to the scope |
| `Fiber.join` | core | `await` the handle returned by `group.spawn` | typed failure propagates to the scope |
| `Fiber.await` | core | `settle` on the spawned handle | outcome as a value |
| `Option.some` | platform | the value itself | `T \| undefined` replaces Option |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.runPromiseExit` | core | `run(op, deps, { signal })` → `Result<A, E>`; `settle(op)` when defect/abort must be told apart |  |
| `Effect.andThen` | core | `const a = await use(first); const b = await use(next(a))` | aligned to API ledger packages/effect/Effect#andThen (R-B) |
| `Console.log` | platform | `console.log` |  |

## You already have this

"`Queue.offer`. `await ch.send(x)`, minus the existential dread."

- `Queue.bounded / dropping / sliding` → `channel({ capacity, mode })`
- `Queue.offer / offerAll` → `await use(ch.send(v))`, `ch.trySend(v)`; loop for many
- `Queue.take / poll / takeAll` → `ch.receive`, `ch.tryReceive()`, `ch.drain()`
- `Queue.takeN / takeBetween` → `batch(ch, { size, maxWait })` from `@better-effect/stream` (N-C08-05), or `drain()`
- `Queue.shutdown / await` → `ch.close()`, `await ch.done`
- `Enqueue` / `Dequeue` views → `Sender<T>` / `Receiver<T>` type views
- Forking an `offer` so the main fiber is not blocked → `group.spawn(ch.send(v))` in a scope
- `for await (const x of ch)` consumes until close

## Use these instead

For a work queue with a concurrency limit in one process:
- [`p-queue`](https://www.npmjs.com/package/p-queue) (10.0.0): in-memory async queue with concurrency; plain promises, `AbortSignal` support.

## Notes and gaps

- Resolves the first-pass batch-receive question via N-C08-05 `batch`; no `receiveMany` method.
- Decided (Q-P01-04, DL-109): unbounded channels are refused.
- Q-C10-03 is decided: channels only close, with no typed failure (DL-103).

---
<!-- file: web/content/docs/v4/concurrency/semaphore.mdx.md -->

# Semaphore → better-effect

Upstream page: content/docs/v4/concurrency/semaphore.mdx

What it teaches:
- A permit counter that limits how many tasks enter a section at once
- Running an effect while holding one or more permits, released automatically

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Coordination primitives" (`@better-effect/sync`), section `semaphore`. Reason: Direct equivalent in `@better-effect/sync` (shape in CONVENTIONS).

## better-effect page outline

- `semaphore(permits)`
- `sem.with(op, { permits? })` releases on success, failure and abort
- Manual hold with `await using permit = await sem.acquire(n, { signal })`
- When `all(ops, { concurrency })` is the simpler tool

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Semaphore.make` | package | `@better-effect/sync` `semaphore(n)` |  |
| `Semaphore.withPermits` | package | `sem.with(op, { permits: k })` |  |
| `Semaphore.take` | package | `await using p = await sem.acquire(k, { signal })` | release via `Symbol.asyncDispose` |
| `Effect.withLogSpan` | package | `@better-effect/opentelemetry` `traced(name, op)` | spans, not log spans |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Effect.sleep` | core | ambient `await sleep(ms)` | overridable per run and in `@better-effect/test` (CC-04) |
| `Effect.flatMap` | core | `const a = await use(first); const b = await use(next(a))` | banned name (CC-08); aligned to API ledger packages/effect/Effect#flatMap (R-B) |
| `Effect.delay` | core | `await sleep(ms)` before `await use(op)` |  |

## You already have this

"`Semaphore.withPermits`. A lock that learned arithmetic."

```ts reference
const sem = semaphore(3);
await use(sem.with(task, { permits: 2 }));          // released on success, failure and abort
{ await using permit = await sem.acquire(); /* critical section */ }
```

- `Semaphore.make(n)` → `semaphore(n)`; `withPermits(k)(op)` → `sem.with(op, { permits: k })`; `Semaphore.take` → `await using` permit
- A one-permit semaphore is a mutex: `semaphore(1)`
- `Effect.withLogSpan` → `traced("loadUser", op)` (spans, not log spans); `Effect.log` → app logger dep, Q-C09-06
- Partitioned permits → N-C10-01; resize → `sem.resize(n)` (DL-172(3))

## Use these instead

Nothing to install: `semaphore`. If you only need to cap a loop:
- [`p-limit`](https://www.npmjs.com/package/p-limit) (7.3.3): concurrency cap for a batch of promises; one function.
- [`async-mutex`](https://www.npmjs.com/package/async-mutex) (0.5.0): mutex and semaphore; MIT; last release 2024, so prefer `semaphore` here.

## Notes and gaps

- Nothing open beyond the table above.

---
<!-- file: web/content/docs/v4/configuration.mdx.md -->

# Configuration → better-effect

Upstream page: content/docs/v4/configuration.mdx

What it teaches:
- Describing configuration declaratively and parsing it into typed values
- Primitive, schema-backed, array/record and nested configs; defaults, optional values and fallbacks
- Secret values that do not leak when printed
- Pluggable providers: environment, in-memory object, dotenv, directory of files; path transforms, provider chaining and installation

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Configuration" (`@better-effect/config`). Reason: Direct equivalent: `config(schema, source)` returning `Op<Config, ConfigError>`.

## better-effect page outline

- `config(schema, source)` with any Standard Schema validator
- Sources: `fromEnv()`, `fromObject()`, dotenv, directory of files
- Key mapping (nested object ↔ `CONSTANT_CASE` env names, prefixes)
- Defaults, optional and coercion live in the schema
- Layering sources: first defined wins
- Secrets: `redacted` values
- Load once in the composition root (`wire`), pass the typed object as a dep; tests pass a literal

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Config.schema` | package | `@better-effect/config` `config(schema, source)` |  |
| `Config.String / NonEmptyString / Number / Finite / Boolean / Port` | standard | field validators of the chosen Standard Schema library | coercion from strings is the validator's job |
| `Config.Array / Config.Record` | standard | validator array/record with a string-splitting transform |  |
| `Config.all` | standard | one object schema |  |
| `Config.nested` | platform | `z.object({ db: z.object({ … }) })`; prefix handling in the source (see ConfigProvider) | aligned to API ledger packages/effect/Config#nested (R-B) |
| `Config.withDefault` | standard | validator default |  |
| `Config.option` | standard | optional field |  |
| `Config.orElse` | platform | merge sources by spread (`{ ...fileValues, ...process.env }`); or `orElse` from `@better-effect/core` on the op | aligned to API ledger packages/effect/Config#orElse (R-B) |
| `Config.map` | standard | validator transform |  |
| `Config.mapEffect` | core | ordinary op after loading |  |
| `Config.Redacted` | standard | `z.string().check(z.minLength(1))`; do not log it (wrapping decision deferred to the `Redacted` module batch) | see proposals; aligned to API ledger packages/effect/Config#Redacted (R-B) |
| `Config.Wrap / Config.unwrap` | not-needed | the schema is already the single description |  |
| `ConfigProvider.fromEnv` | package | `@better-effect/config` `fromEnv(process.env)` |  |
| `ConfigProvider.fromUnknown` | platform | the object itself | also the test double; aligned to API ledger packages/effect/ConfigProvider#fromUnknown (R-B) |
| `ConfigProvider.fromDotEnv / fromDotEnvContents` | platform | `process.loadEnvFile` / `util.parseEnv` (Node) feeding `fromObject` | G2 says "env or files"; exact helper open |
| `ConfigProvider.fromDir` | new-in-be | N-C08-04: `@better-effect/config` `dirSource(path)` | N-C08-04 (accepted); aligned to API ledger packages/effect/ConfigProvider#fromDir (R-B) |
| `ConfigProvider.constantCase` | package | source option `{ case: "constant" }` |  |
| `ConfigProvider.nested` | package | source option `{ prefix }` |  |
| `ConfigProvider.mapInput` | platform | `Object.fromEntries(Object.entries(src).map(([k, v]) => [f(k), v]))` | aligned to API ledger packages/effect/ConfigProvider#mapInput (R-B) |
| `ConfigProvider.orElse` | platform | object spread: `{ ...fallback, ...primary }` | aligned to API ledger packages/effect/ConfigProvider#orElse (R-B) |
| `ConfigProvider.layer / layerAdd` | not-needed | pass the source as an argument | no layers (CC-03) |
| `Schema.Struct / String / Int / Array / Record / FiniteFromString / isMinLength / isBetween` | standard | any Standard Schema v1 validator | DL-03 |
| `Schema.RedactedFromValue` | new-in-be | `redacted` marker |  |
| `Redacted.value` | new-in-be | `reveal(secret)` |  |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Option.none` | platform | `undefined` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.provide` | core | `provide(op, partialDeps)` or pass deps to `run` |  |

## You already have this

"`Config.Port("PORT")`. A parser for a number with a very specific address."

```ts reference
const AppConfig = z.object({
  HOST: z.string().check(z.minLength(1)),
  PORT: z.prefault(z.pipe(z.pipe(z.string(), z.transform(Number)), z.int()).check(z.gte(1), z.lte(65535)), "8080"),
});
const cfg = await use(config(AppConfig, envSource(process.env)));   // Config.schema + fromEnv
```

- Naming: `config(schema, source)` is the op that loads; `loadConfig` in older sketches is a variable name for it, not an API (nothing to reconcile)
- `Config.String / NonEmptyString / Finite / Number / Int / Port / Boolean / Literal(s) / Duration / Date / URL / LogLevel` → `z.string()`, `z.string().check(z.minLength(1))`, `z.pipe(z.string(), z.transform(Number))`, `z.int()`, `z.enum([...])`, `z.url()`; coercion lives in the schema
- `Config.Array(v, "EXPORTERS")` / `Config.Record` → `z.pipe(z.string(), z.transform((s) => s.split(",")))`
- `Config.all({...})` / `Config.nested("DATABASE")` → `z.object({...})` plus the source's `rename` option (`DATABASE_HOST`)
- `Config.withDefault` → `z.optional(schema)`; `Config.option` → `z.optional(schema)`; `Config.orElse / map / mapEffect` → `z.catch`, `z.transform`, or plain code after `config()`
- `Config.Redacted` → `redacted` wrapper (see Secrets)
- `ConfigProvider.fromEnv({ env })` → `envSource(env)`; `fromUnknown(obj)` → an object source; `fromDotEnvContents(s)` → `envSource(util.parseEnv(s))`; `fromDotEnv()` → `process.loadEnvFile()` then `envSource(process.env)`; `fromDir(path)` → `dirSource(path)` (N-C08-04)
- `ConfigProvider.constantCase / nested / mapInput` → `envSource`'s `rename`; `orElse(primary, fallback)` → first defined source wins; `layer / layerAdd` → pass the source to `config()` in the composition root
- Tests: pass a literal object as the source

## Use these instead

The loading half already exists in Node (`process.loadEnvFile`, `util.parseEnv`). For the extras:
- [`dotenv`](https://www.npmjs.com/package/dotenv) (18.0.10): .env loading; only below the Node floor that has `loadEnvFile`.
- [`envalid`](https://www.npmjs.com/package/envalid) (9.0.0): env validation with defaults; validation without a schema library.
- [`@t3-oss/env-core`](https://www.npmjs.com/package/@t3-oss/env-core) (0.13.11): typed env with a Standard Schema validator; MIT, bring your own valibot schema.

## Notes and gaps

- Resolves the first-pass file-source question: dotenv via `util.parseEnv` plus `dirSource` (N-C08-04).
- Secret marking uses the accepted `redacted` / `reveal` wrappers (CONVENTIONS "From pages"); a `secrets: [...]` option is not proposed. Q-C11-01 covers guard/wipe.

---
<!-- file: web/content/docs/v4/data-types/bigdecimal.mdx.md -->

# BigDecimal → better-effect

Upstream page: content/docs/v4/data-types/bigdecimal.mdx

What it teaches:
- Arbitrary-precision decimals stored as an integer plus a scale
- Construction from bigint, string and number; arithmetic, comparison, normalisation and equality

Page disposition: platform-note, better-effect page "Plain data: use the platform", section "Decimals (upstream: BigDecimal)"

Target: better-effect page "Plain data: use the platform", section "Decimals (upstream: BigDecimal)". Reason: Arbitrary-precision decimals are a data library job; `bigint` scaled integers cover money, a decimal library covers the rest.

## better-effect page outline

- Section "Decimals (upstream: BigDecimal)": a table of the upstream constructors, arithmetic and comparisons beside the replacement
- Money: store integer minor units as `bigint` or `number`, format with `Intl.NumberFormat`
- General decimals: use a decimal library; keep the value as a string at the boundary (`z.string().check(z.regex(/^[+-]?\d+(\.\d+)?$/))`)
- Never use `number` arithmetic for money (0.1 + 0.2 stays 0.30000000000000004)
- Division and rounding are domain decisions: name the scale and rounding mode at the call site

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `BigDecimal.make / fromBigInt / fromString / fromStringUnsafe / fromNumberUnsafe` | out-of-scope | `BigInt` minor units, or an arbitrary-precision decimal library |  |
| `BigDecimal.sum / subtract / multiply / divide / divideUnsafe / remainderUnsafe / negate` | out-of-scope | same library, or `bigint` operators |  |
| `BigDecimal.isLessThan / isLessThanOrEqualTo / isGreaterThan / isGreaterThanOrEqualTo / between / min / max / equals` | out-of-scope | same |  |
| `BigDecimal.isZero / isPositive / isNegative / isInteger / normalize` | out-of-scope | same |  |
| `BigDecimal.format / toExponential` | out-of-scope | library formatting, or `Intl.NumberFormat` (accepts decimal strings) |  |
| `Option.some` | platform | the value itself | `T \| undefined` replaces Option |

## You already have this

"`BigDecimal.fromStringUnsafe`. Because `decimal.js` felt too short."

Minor units, no library:
```ts reference
const cents = 1999n;                       // BigDecimal.make(1999n, 2)
const total = cents * 3n;                  // BigDecimal.multiply
const label = new Intl.NumberFormat("en", { style: "currency", currency: "EUR" }).format(Number(total) / 100);
```

- `BigDecimal.make / fromBigInt / fromString / fromStringUnsafe / fromNumberUnsafe` → `new Decimal(value)` (decimal.js) or `new Big(value)`; a string is the safest input
- `sum / subtract / multiply / divide / divideUnsafe / remainderUnsafe / negate` → `a.plus(b)`, `a.minus(b)`, `a.times(b)`, `a.div(b)`, `a.mod(b)`, `a.neg()`
- `isLessThan / isLessThanOrEqualTo / isGreaterThan / isGreaterThanOrEqualTo / equals` → `a.lt(b)`, `a.lte(b)`, `a.gt(b)`, `a.gte(b)`, `a.eq(b)`
- `between / min / max` → `x.gte(lo) && x.lte(hi)`, `Decimal.min(a, b)`, `Decimal.max(a, b)`
- `isZero / isPositive / isNegative / isInteger` → `x.isZero()`, `x.isPositive()`, `x.isNegative()`, `x.isInteger()`
- `normalize` → `x.toSignificantDigits()` or compare with `eq`
- `format / toExponential` → `x.toFixed(2)`, `x.toExponential()`

## Use these instead

`decimal.js`, because `BigDecimal` is a library and so is this; the difference is that nobody asks you to learn a second runtime first.
- [`decimal.js`](https://www.npmjs.com/package/decimal.js) (10.6.0): arbitrary-precision decimals; plain values and methods, no wrapper types.
- [`big.js`](https://www.npmjs.com/package/big.js) (7.0.1): small decimal arithmetic; tiny, enough for money.
- [`bignumber.js`](https://www.npmjs.com/package/bignumber.js) (11.1.5): arbitrary-precision arithmetic; configurable rounding, maintained.

## Notes and gaps

- Library choice is not a better-effect decision; the page recommends none as default beyond the three listed.

---
<!-- file: web/content/docs/v4/data-types/cause.mdx.md -->

# Cause → better-effect

Upstream page: content/docs/v4/data-types/cause.mdx

What it teaches:
- A data structure that records why an effect ended: expected failure, defect, interruption, and combinations
- Building, inspecting, filtering and pretty-printing it

Page disposition: merge into better-effect page "Errors" (`@better-effect/core`), section "Failures, defects, aborts (upstream: Cause, Cause.die, Cause.fail, Cause.combine, Cause.pretty)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Failures, defects, aborts (upstream: Cause, Cause.die, Cause.fail, Cause.combine, Cause.pretty)". Reason: No `Cause` tree: `settle(op)` returns `{ kind }` (ok, failure, defect, aborted); `Error.cause` and `AggregateError` carry the rest (CC-01, B-04).

## better-effect page outline

- Three ways an op ends badly: typed failure (value), defect (throw), abort (signal)
- `settle(op)` → ok / failure / defect / aborted
- Several concurrent failures → `AggregateError`
- Printing: native stacks, `error.cause` chain
- Compensation pattern (PT-22)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Cause.fail` | core | a `NamedError` error in `Result` |  |
| `Cause.die` | platform | thrown `Error` |  |
| `Cause.interrupt` | platform | `signal.reason` / `AbortError` |  |
| `Cause.empty` | not-needed | — |  |
| `Cause.combine` | platform | `AggregateError` | JS standard (CC-01) |
| `Cause.isFailReason / hasFails` | core | `outcome.kind === "failure"` from `settle` |  |
| `Cause.isDieReason / hasDies` | core | `outcome.kind === "defect"` |  |
| `Cause.isInterruptReason / hasInterrupts / hasInterruptsOnly` | core | `outcome.kind === "aborted"` |  |
| `Cause.pretty` | platform | `console.error(error)` / `util.inspect` | native stacks, `cause` chain |
| `Effect.failCause` | not-needed | `fail(error)` or `throw` | no Cause value (DL-27, CC-01) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.exit` | core | `settle(op)` | ok / failure / defect / aborted (B-04) |
| `Exit.fail` | core | `err(error)` |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.runSyncExit` | not-needed | `await run(...)` / `settle` | no sync runner, no Exit |
| `Effect.die` | platform | `throw new Error(...)` | defects are native throws (DL-27) |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Exit.isFailure` | core | `result.kind !== 'ok'` |  |

## You already have this

"`Cause`. A stack trace that went to law school."

```ts reference
const r = await use(settle(op)); // one of four kinds: 'ok' | 'failure' | 'defect' | 'aborted'
```

- `failure` was `Cause.fail` (typed, `r.error`); `defect` was `Cause.die` (`r.defect`); `aborted` was `Cause.interrupt`. Inside ops use `use(…)`, in scripts and tests `unwrap(r)`, at the HTTP edge the shared `toResponse` helper; the full `switch` is on the concept page "Matching" (DL-97).

- `Effect.failCause / Cause.fail / die / interrupt / empty` → `fail(e)`, `throw new Error(msg)`, abort the signal, no value
- `Cause.combine` → `new AggregateError([a, b], "several failures")` (CC-01)
- `Effect.exit` → `settle(op)`
- `Cause.hasFails / hasDies / hasInterrupts / hasInterruptsOnly` and `isFailReason / isDieReason / isInterruptReason` → `r.kind === "failure" | "defect" | "aborted"`
- `Cause.pretty` → `error.stack`, `util.inspect(error, { depth: null })`; nested causes via `new Error(msg, { cause })`
- Filtering reasons → `aggregate.errors.filter((e) => e instanceof NotFound)`

## Use these instead

Nothing to install for the model. For logging or crossing a process boundary:
- [`serialize-error`](https://www.npmjs.com/package/serialize-error) (13.1.0): errors to plain objects and back; keeps `cause` chains, JSON friendly.

## Notes and gaps

- Settle outcome naming follows CONVENTIONS (`{ kind: "ok" | "failure" | "defect" | "aborted" }`).

---
<!-- file: web/content/docs/v4/data-types/chunk.mdx.md -->

# Chunk → better-effect

Upstream page: content/docs/v4/data-types/chunk.mdx

What it teaches:
- An immutable sequence optimised for repeated concatenation
- Creating, concatenating, dropping, comparing and converting to arrays

Page disposition: platform-note, better-effect page "Plain data: use the platform", section "Immutable sequences (upstream: Chunk)"

Target: better-effect page "Plain data: use the platform", section "Immutable sequences (upstream: Chunk)". Reason: An array is the sequence; `toSorted`, `with`, `concat` and `readonly T[]` give immutability by convention and type.

## better-effect page outline

- Section "Immutable sequences (upstream: Chunk)": the claim ("cheap appends, immutable") beside what arrays already do
- `readonly T[]` for immutability in types; `Object.freeze` only at boundaries
- Appending in a loop: `push` into a local array, return it; copying on every append is the problem Chunk existed to avoid
- Copy-on-write helpers on arrays: `toSorted`, `toSpliced`, `with`, `concat`, `slice`
- When persistent structures matter: a structural-sharing library

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Chunk.Chunk` | not-needed | `readonly T[]` | disposition aligned to API ledger (R-B) |
| `Chunk.empty` | platform | `[]` |  |
| `Chunk.make` | platform | array literal |  |
| `Chunk.fromIterable` | platform | `Array.from(iterable)` |  |
| `Chunk.fromArrayUnsafe` | not-needed | nothing to write: it is already an array (`a` → `a`) | aligned to API ledger packages/effect/Chunk#fromArrayUnsafe (R-B) |
| `Chunk.appendAll` | platform | `[...a, ...b]` |  |
| `Chunk.drop` | platform | `slice(n)` / `Iterator.prototype.drop` |  |
| `Chunk.toReadonlyArray` | not-needed | nothing to write: it is already an array (`a` → `a`) | aligned to API ledger packages/effect/Chunk#toReadonlyArray (R-B) |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | no structural-equality protocol; aligned to API ledger packages/effect/Equal#equals (R-B) |

## You already have this

"`Chunk.fromArrayUnsafe`. The method name says what the type system will not."

- `Chunk.empty` → `[]`
- `Chunk.make(1, 2, 3)` → `[1, 2, 3] as const`
- `Chunk.fromIterable(it)` → `Array.from(it)` or `[...it]`
- `Chunk.fromArrayUnsafe(arr)` → `arr` (no copy, same aliasing caveat)
- `Chunk.appendAll(a, b)` → `a.concat(b)` or `[...a, ...b]`
- `Chunk.drop(c, n)` → `c.slice(n)`
- `Equal.equals(c1, c2)` → compare lengths and elements, or `dequal(a, b)`
- `Chunk.toReadonlyArray(c)` → the array itself

## Use these instead

Nothing to install: arrays. For structural sharing when you truly update large collections:
- [`immer`](https://www.npmjs.com/package/immer) (11.2.13): copy-on-write updates; plain objects and arrays in, plain objects and arrays out.
- [`immutable`](https://www.npmjs.com/package/immutable) (5.2.1): persistent List/Map/Set; pick only when profiling says arrays copy too much.

## Notes and gaps

- Nothing open beyond the table above.

---
<!-- file: web/content/docs/v4/data-types/data.mdx.md -->

# Data → better-effect

Upstream page: content/docs/v4/data-types/data.mdx

What it teaches:
- Values compared by content instead of reference (structs, tuples, arrays)
- Constructors and classes for such values, with and without a discriminant tag
- NamedError unions with generated constructors, guards and matchers
- Error classes, tagged or not, that can be yielded as failures

Page disposition: merge into better-effect page "Errors", section "Defining errors with NamedError (upstream: Data.TaggedError, Data.Error)", and page "Plain data: use the platform", section "Value objects and tagged unions (upstream: Data.struct, Data.Class, Data.TaggedClass, Data.TaggedEnum)"

Target: better-effect page "Errors", section "Defining errors with NamedError (upstream: Data.TaggedError, Data.Error)", and page "Plain data: use the platform", section "Value objects and tagged unions (upstream: Data.struct, Data.Class, Data.TaggedClass, Data.TaggedEnum)". Reason: `NamedError` covers `Data.Error` / `TaggedError`; structural equality, constructors and tagged enums are plain TypeScript.

## better-effect page outline

- Errors: `class NotFound extends NamedError("NotFound")<{ id: string }> {}`
- Wrapping a native error: `cause` field
- NamedError unions: plain discriminated union types and object literals
- Equality: compare keys; deep equality only in tests

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |
| `Data.Error` | platform | `class ConfigMissing extends Error { override name = 'ConfigMissing' }` for defects; use `NamedError` when it is an expected failure | aligned to API ledger packages/effect/Data#Error (R-B) |
| `Data.struct / tuple / array` | platform | plain `readonly` literals (`as const`) | no content equality; compare by key |
| `Data.Class` | platform | plain class or `type` + object literal |  |
| `Data.TaggedClass` | platform | `type Circle = { readonly kind: 'Circle'; readonly r: number }` | Q-P01-01; NamedError for non-errors is Q-P01-01 |
| `Data.TaggedEnum / Data.taggedEnum / TaggedEnum.WithGenerics` | platform | discriminated union type + small constructor functions |  |
| `$is / $match` | platform | `x.name === "A"` / `switch (x.name)` |  |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | no structural-equality protocol; aligned to API ledger packages/effect/Equal#equals (R-B) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.catchTag` | core | `recover(op, { Tag: handler })` | removes the tag from `E` |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.catchTags` | core | `recover(op, { A: …, B: … })` | exhaustive when all tags handled |
| `Console.error` | platform | `console.error` |  |

## You already have this

"`Data.TaggedEnum`. A discriminated union, with a lawyer."

```ts reference
type State = { kind: "Loading" } | { kind: "Ready"; data: string };      // Data.TaggedEnum
const isReady = (s: State): s is Extract<State, { kind: "Ready" }> => s.kind === "Ready";   // $is
class NotFound extends NamedError("NotFound")<{ id: string }> {}             // Data.TaggedError
```

- `Equal.equals(a, b)` on plain objects → `dequal(a, b)` or compare keys (see "Equality" in the same page)
- `Data.struct / tuple / array` → object literal, tuple, array
- Constructor functions and tagged constructors → `const person = (name: string, age: number): Person => ({ name, age })`
- `Data.Class` (methods and getters) → a plain object type plus functions, or a class with explicit fields (erasable syntax: no parameter properties)
- `Data.TaggedClass` → Q-P01-01; today an object with a `kind` discriminant
- `Data.TaggedEnum / taggedEnum / $is / $match / WithGenerics` → a union with `kind`, a type guard, and a `switch` with `satisfies never`
- `Data.Error / TaggedError` → `class X extends NamedError("X")<{...}> {}`

## Notes and gaps

- OPEN (Q-P01-01): is `NamedError` meant only for failures, or also the recommended base for non-error tagged values (events, commands)? Current convention: data unions use `kind`; failures are told apart by the platform `name` field (DL-58).

---
<!-- file: web/content/docs/v4/data-types/datetime.mdx.md -->

# DateTime → better-effect

Upstream page: content/docs/v4/data-types/datetime.mdx

What it teaches:
- A point in time in two flavours: UTC-only and zoned
- Constructors from dates, parts and strings; reading the current time
- Time-zone handling, comparison, conversion, arithmetic and formatting
- A service that supplies the current time zone

Page disposition: platform-note, better-effect page "Plain data: use the platform", section "Dates and times (upstream: DateTime)"; the clock part cross-links to "Writing ops", section "Ambient context: now, sleep, signal"

Target: better-effect page "Plain data: use the platform", section "Dates and times (upstream: DateTime)"; the clock part cross-links to "Writing ops", section "Ambient context: now, sleep, signal". Reason: Date-time modelling is the platform's job (Temporal, Intl); better-effect only owns the clock (CC-04).

## better-effect page outline

- Section "Dates and times (upstream: DateTime)": upstream's UTC / zoned / offset values beside `Temporal.Instant`, `Temporal.ZonedDateTime`, `Temporal.PlainDate`
- Reading time: `now()` from the op context, never `Date.now()` directly (cross-link)
- Formatting and parts: `Intl.DateTimeFormat`, `Temporal` field accessors
- Time zone is ordinary configuration (a dep or config field), not an ambient service
- Tests: `fakeClock`
- Floor note: Temporal is not on every supported runtime; `@better-effect/*` packages never depend on it at runtime (C-03), applications opt in with a polyfill

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `DateTime.now / nowUnsafe` | core | ambient `now()` (epoch ms); `Temporal.Instant.fromEpochMilliseconds(now())` | CC-04 |
| `DateTime.nowInCurrentZone / withCurrentZoneNamed` | platform | `instant.toZonedDateTimeISO(deps.timeZone)` | zone is a declared dep or config value |
| `DateTime.make / makeUnsafe / fromDateUnsafe` | platform | `Temporal.Instant.from(...)`, `date.toTemporalInstant()` | |
| `DateTime.makeZoned / makeZonedUnsafe / makeZonedFromString` | platform | `Temporal.ZonedDateTime.from(...)` | |
| `DateTime.zoneFromString / zoneMakeNamedUnsafe / zoneMakeOffset / setZone` | platform | IANA id or offset string; `withTimeZone` |  |
| `DateTime.TimeZone / TimeZone.Named / TimeZone.Offset / DateTime.Zoned` | platform | time-zone id strings; `Temporal.ZonedDateTime` | |
| `DateTime.isDateTime / isUtc` | platform | `instanceof Temporal.Instant` / `Temporal.ZonedDateTime` | |
| `DateTime.Input / DateTime.Parts / getPart` | platform | Temporal property bags and getters |  |
| `DateTime.add / distance` | platform | `.add(duration)`, `.until()` / `.since()` |  |
| `Intl.DateTimeFormat` | platform | unchanged |  |
| `Option.isSome` | platform | `x !== undefined` |  |
| `Option.some` | platform | the value itself | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Duration.millis` | platform | a `number` of ms |  |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |

## You already have this

"`DateTime.makeZonedFromString`. One more way to say `Temporal.ZonedDateTime.from`."

- `DateTime.now` / `nowUnsafe` / `nowInCurrentZone` → `new Date(now())` in an op body, or `Temporal.Now.instant()` outside ops
- `DateTime.make / makeUnsafe / fromDateUnsafe` → `new Date(input)`, or `Temporal.Instant.from(iso)`
- `DateTime.makeZoned / makeZonedUnsafe / makeZonedFromString` → `Temporal.ZonedDateTime.from("2026-11-29T10:00[Europe/Prague]")`
- `DateTime.zoneFromString / zoneMakeNamedUnsafe / zoneMakeOffset / setZone / withCurrentZoneNamed` → `instant.toZonedDateTimeISO("Europe/Prague")`, `zdt.withTimeZone(...)`; zone name comes from config
- `DateTime.TimeZone / TimeZone.Named / TimeZone.Offset / DateTime.Zoned` → a time-zone string (IANA id) and `Temporal.ZonedDateTime`
- `DateTime.isDateTime / isUtc` → `x instanceof Date`, `x.timeZoneId === "UTC"`
- `DateTime.Input / Parts / getPart` → `d.getUTCFullYear()`, `zdt.year`, `zdt.month`
- `DateTime.add` → `zdt.add({ days: 1 })`; `DateTime.distance` → `a.until(b).total("milliseconds")`
- Formatting → `new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone }).format(d)`

## Use these instead

Nothing to install on runtimes with `Temporal`; on the others, one polyfill. `DateTime` was a second clock; `Temporal` is the one the language is shipping.
- [`temporal-polyfill`](https://www.npmjs.com/package/temporal-polyfill) (1.0.8): Temporal API polyfill; spec-following, tree-shakeable, applications opt in (C-03).
- [`date-fns`](https://www.npmjs.com/package/date-fns) (4.4.0): date helpers over `Date`; plain functions, no wrapper type.
- [`luxon`](https://www.npmjs.com/package/luxon) (3.7.2): zoned date-times today; the mature choice if Temporal is not an option yet.

## Notes and gaps

- RECONCILE: Temporal availability against the C-02 runtime floor (see CONVENTIONS, runtime floor note). The page recommends Temporal with a polyfill note; no new question.

---
<!-- file: web/content/docs/v4/data-types/duration.mdx.md -->

# Duration → better-effect

Upstream page: content/docs/v4/data-types/duration.mdx

What it teaches:
- A non-negative span of time with constructors per unit and a flexible input form
- Reading it in millis/nanos, comparing, adding, multiplying and formatting

Page disposition: platform-note, better-effect page "Plain data: use the platform", section "Durations (upstream: Duration)"; the sleeping part cross-links to "Writing ops", section "Ambient context: now, sleep, signal"

Target: better-effect page "Plain data: use the platform", section "Durations (upstream: Duration)"; the sleeping part cross-links to "Writing ops", section "Ambient context: now, sleep, signal". Reason: Durations are milliseconds as a number (house convention); `Temporal.Duration` covers calendar-aware cases.

## better-effect page outline

- Section "Durations (upstream: Duration)": the constructor family beside plain arithmetic on milliseconds
- Convention: every duration option is a `number` of milliseconds, named with a `Ms` suffix when it is not obvious
- Readable literals: `30 * 1000`, or tiny named constants (`const SECOND = 1000`)
- Calendar-aware durations: `Temporal.Duration`
- Parsing and printing: `Intl.DurationFormat` where available, `Temporal.Duration#toString` (ISO 8601)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Duration.millis / seconds / minutes / hours / weeks / micros / nanos` | platform | number of ms; `Temporal.Duration.from({ … })` |  |
| `Duration.fromInputUnsafe` | open | ms number today | see open question; Q-C08-06 |
| `Duration.infinity` | platform | `Infinity` |  |
| `Duration.toMillis` | platform | the number itself, or `Temporal.Duration#total("milliseconds")` |  |
| `Duration.toNanos / toNanosUnsafe` | platform | `BigInt(ms) * 1_000_000n`; `performance.now()` for sub-ms |  |
| `Duration.sum / times` | platform | `+`, `*` |  |
| `Duration.isLessThan / isLessThanOrEqualTo / isGreaterThan / isGreaterThanOrEqualTo` | platform | comparison operators; `Temporal.Duration.compare` | |
| `Duration.format` | platform | `Intl.DurationFormat` |  |
| `Option.some` | platform | the value itself | `T \| undefined` replaces Option |

## You already have this

"`Duration.weeks`. For when `7 * 24 * 60 * 60 * 1000` looked too honest."

```ts reference
const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, WEEK = 7 * 24 * HOUR;
```

- `Duration.millis(n)` → `n`; `seconds / minutes / hours / weeks` → `n * SECOND`, `n * MINUTE`, `n * HOUR`, `n * WEEK`
- `Duration.micros / nanos` → `Temporal.Duration.from({ microseconds: n })` (sub-millisecond is not an op concern)
- `Duration.infinity` → `Infinity`
- `Duration.fromInputUnsafe("5 seconds")` → a number; strings like `"5 seconds"` are not accepted (Q-P01-05)
- `Duration.toMillis(d)` → `d`; `toNanos / toNanosUnsafe` → `BigInt(d) * 1_000_000n`
- `Duration.sum(a, b)` → `a + b`; `times(d, n)` → `d * n`
- `isLessThan / isLessThanOrEqualTo / isGreaterThan / isGreaterThanOrEqualTo` → `<`, `<=`, `>`, `>=`
- `Duration.format(d)` → `Temporal.Duration.from({ milliseconds: d }).toString()`, or `new Intl.DurationFormat("en").format({ seconds: Math.floor(d / 1000) })`

## Use these instead

Nothing to install: numbers. Optional, for parsing human strings at the edge:
- [`ms`](https://www.npmjs.com/package/ms) (2.1.3): "5 minutes" to milliseconds and back; one function, no wrapper type.
- [`temporal-polyfill`](https://www.npmjs.com/package/temporal-polyfill) (1.0.8): `Temporal.Duration` where the runtime lacks it; calendar-aware math, applications opt in (C-03).

## Notes and gaps

- Nothing open beyond the table above.

---
<!-- file: web/content/docs/v4/data-types/exit.mdx.md -->

# Exit → better-effect

Upstream page: content/docs/v4/data-types/exit.mdx

What it teaches:
- The final outcome of running an effect: success value or failure cause
- Building and matching on it
- How it relates to the plain success/failure type and to effects themselves

Page disposition: merge into better-effect page "Result" (`@better-effect/core`), section "Exit (upstream: Exit, Exit.match, Exit.failCause)"

Target: better-effect page "Result" (`@better-effect/core`), section "Exit (upstream: Exit, Exit.match, Exit.failCause)". Reason: `Result` for typed outcomes; `settle(op)` when defect/abort must be told apart.

## better-effect page outline

- `run` → `Result<A, E>`
- `settle` → four-way outcome when defects and aborts matter
- Narrowing with `if (r.kind === 'ok')`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Exit.succeed` | core | `ok(value)` | `Result` replaces Exit for typed outcomes |
| `Exit.fail` | core | `err(error)` |  |
| `Exit.failCause` | not-needed | `err(error)`; defects are thrown |  |
| `Exit.match` | platform | `if (r.kind === 'ok') … else …` |  |
| `Exit.Success / Exit.Failure` | core | `{ ok: true; value }` / `{ ok: false; error }` |  |
| `Cause.pretty` | platform | `console.error(error)` |  |
| `Cause.fail` | core | the error value |  |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.runSyncExit` | not-needed | `await run(...)` / `settle` | no sync runner, no Exit |
| `Effect.failCause` | not-needed | `fail(error)` or `throw` | no Cause value (DL-27, CC-01) |

## You already have this

"`Exit`. A `Result` that wanted to be a `Cause` when it grew up."

- `Exit.succeed(v)` → `ok(v)`; `Exit.fail(e)` → `err(e)`
- `Exit.failCause(cause)` → a `settle` outcome `{ kind: "defect" | "aborted" }`, or `throw`
- `Exit.match(exit, { onSuccess, onFailure })` → `r.kind === 'ok' ? … : …`, or `switch (s.kind)` on a `settle` result
- `Exit.Success / Failure` types → `Result<A, E>` variants
- "Exit vs Result" (Cause carries defects and interrupts) → `settle` adds `defect` and `aborted`
- "Exit vs Effect" (an Exit is a constant effect) → an op that returns `ok(v)`: `async () => ok(v)`

## Use these instead

Nothing to install: `Result` and `settle`.

## Notes and gaps

- Nothing open beyond the table above.

---
<!-- file: web/content/docs/v4/data-types/hash-set.mdx.md -->

# HashSet → better-effect

Upstream page: content/docs/v4/data-types/hash-set.mdx

What it teaches:
- Sets that decide membership by structural equality, in immutable and mutable variants
- Performance profile and when to choose which variant
- Set algebra and conversion to and from native collections

Page disposition: platform-note, better-effect page "Plain data: use the platform", section "Sets (upstream: HashSet, MutableHashSet)"

Target: better-effect page "Plain data: use the platform", section "Sets (upstream: HashSet, MutableHashSet)". Reason: `Set` covers unique-membership collections; ES2025 set methods cover union, intersection and difference; keys replace `Equal`/`Hash` traits.

## better-effect page outline

- Section "Sets (upstream: HashSet, MutableHashSet)": both upstream variants beside `Set` / `ReadonlySet`
- The immutable variant: `ReadonlySet<T>` in types, `new Set([...a, x])` to "add"
- The mutable variant: plain `Set`
- Set algebra: `union`, `intersection`, `difference`, `isSubsetOf`
- Object members: dedupe by a string key (`Map<string, T>`), not by hash traits
- Decoded values: validate with the validator, then use plain `Set`s (`z.set(...)` / `decode(schema)(input)`)

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `HashSet.make / empty` | platform | `new Set([...])` |  |
| `HashSet.add / remove` | platform | `new Set(s).add(x)` (copy) or mutate a local set |  |
| `HashSet.size` | platform | `s.size` |  |
| `HashSet.map / filter` | platform | `new Set(s.values().map(f))` / `.filter(p)` (iterator helpers) |  |
| `HashSet.union / intersection / difference` | platform | `Set.prototype.union` / `intersection` / `difference` |  |
| `MutableHashSet.make / empty / add / remove / clear / size` | platform | `Set` methods |  |
| `Equal.Equal / Equal.symbol / Hash.symbol / Hash.hash` | not-needed | a `key(x)` function and `Map<string, T>` | no equality/hash protocol |
| `Equal.equals` | not-needed | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | no structural-equality protocol; aligned to API ledger packages/effect/Equal#equals (R-B) |
| `Schema.Struct / Finite / String / decodeSync` | standard | Standard Schema validator; no equality derivation |  |

## You already have this

"`MutableHashSet`. A `Set` with a longer import."

- `HashSet.empty / make / fromIterable` → `new Set<T>()`, `new Set([1, 2])`, `new Set(iterable)`
- `HashSet.has / some / every` → `s.has(x)`, `[...s].some(f)`, `[...s].every(f)`
- `HashSet.size` → `s.size`
- `HashSet.add / remove` (immutable) → `new Set(s).add(x)`, `new Set([...s].filter(y => y !== x))`
- `HashSet.union / intersection / difference / isSubset` → `a.union(b)`, `a.intersection(b)`, `a.difference(b)`, `a.isSubsetOf(b)` (ES2025; Node 24 has them)
- `HashSet.map / filter / reduce` → `new Set([...s].map(f))`, `new Set([...s].filter(f))`, `[...s].reduce(f, init)`
- `MutableHashSet.make / empty / add / remove / clear / size` → `new Set()`, `s.add(x)`, `s.delete(x)`, `s.clear()`, `s.size`
- Equality of members (`Equal`, `Hash`) → use a key: `const byId = new Map(users.map(u => [u.id, u]))`
- `Schema.decodeSync(Schema.HashSet(...))` → `decode(z.set(z.number()))(input)` returning `Result`

## Use these instead

Nothing to install: `Set`, `Map`, and the ES2025 set methods.
- [`immutable`](https://www.npmjs.com/package/immutable) (5.2.1): persistent `Set` and `Map`; only if you need structural sharing at scale.

## Notes and gaps

- Nothing open beyond the table above.

---
<!-- file: web/content/docs/v4/data-types/option.mdx.md -->

# Option → better-effect

Upstream page: content/docs/v4/data-types/option.mdx

What it teaches:
- An explicit container for a value that may be missing
- Creating, guarding, matching, mapping, chaining and filtering
- Extracting with defaults, fallbacks, nullable interop and conversion into effects
- Combining several optionals, generator syntax, equality and ordering

Page disposition: platform-note, better-effect page "Plain data: use the platform", section "Optional values (upstream: Option)"

Target: better-effect page "Plain data: use the platform", section "Optional values (upstream: Option)". Reason: `T | undefined` with `?.` and `??` replaces Option; no wrapper, no second null (DL-03).

## better-effect page outline

- Section "Optional values (upstream: Option)": a side-by-side table of every upstream function beside the operator
- House rule: optional is `T | undefined`; never `null` in our own types (cross-reference "Durations, timestamps, optionals" conventions)
- `null` appears only at boundaries (JSON, databases) and is normalised with `??`
- Combining optionals: early return, not `zipWith`
- Optional fields in objects: `readonly email?: string`
- Failing on absence: inside an op, `return fail(new NotFound({ id }))`; the old `NoSuchElementError` is an ordinary tagged failure
- Equivalence and ordering of optionals: write the comparator

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Option.some` | platform | the value itself | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Option.Option` | platform | `T \| undefined` |  |
| `Option.isSome` | platform | `x !== undefined` |  |
| `Option.isNone` | platform | `x === undefined` |  |
| `Option.fromNullishOr` | platform | `x ?? undefined` |  |
| `Option.liftPredicate / filter` | platform | `p(x) ? x : undefined` |  |
| `Option.map / flatMap` | platform | `x === undefined ? undefined : f(x)`; `x?.prop` |  |
| `Option.match` | platform | `if` / ternary |  |
| `Option.getOrElse / orElse / firstSomeOf` | platform | `a ?? b ?? c` |  |
| `Option.getOrNull / getOrUndefined` | platform | `x ?? null` / `x` |  |
| `Option.getOrThrow` | platform | explicit `if (x === undefined) throw …` |  |
| `Option.zipWith / all / gen` | platform | plain `if` checks then an expression |  |
| `Option.makeEquivalence / makeOrder` | platform | inline comparator handling `undefined` |  |
| `Effect.fromOption` | platform | `if (x == null) return fail(new Missing())` | aligned to API ledger packages/effect/Effect#fromOption (R-B) |
| `Array.sort / Array.sortWith` | platform | `toSorted(cmp)` |  |
| `Order.flip / Order.Number / Order.Date / Equivalence.Number` | platform | inline comparators |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |

## You already have this

"`Option.getOrElse`. The `??` operator, delivered in a box."

- `Option.some(x)` → `x`; `Option.none()` → `undefined`; `Option.Option<A>` → `A | undefined`
- `Option.liftPredicate(pred)(x)` → `pred(x) ? x : undefined`
- `Option.isSome / isNone` → `x !== undefined`, `x === undefined`
- `Option.match(o, { onNone, onSome })` → `x === undefined ? onNone() : onSome(x)`
- `Option.map(o, f)` → `x === undefined ? undefined : f(x)`, or `x?.prop`
- `Option.flatMap(o, f)` → `user.address?.street`
- `Option.filter(o, p)` → `x !== undefined && p(x) ? x : undefined`
- `Option.getOrThrow(o)` → `if (x === undefined) throw new Error("missing")`; inside an op, `fail(...)` instead
- `Option.getOrNull / getOrUndefined` → `x ?? null`, `x`
- `Option.getOrElse(o, () => d)` → `x ?? d`
- `Option.orElse(a, () => b)` → `a ?? b`; `Option.firstSomeOf([a, b, c])` → `a ?? b ?? c`
- `Option.fromNullishOr(x)` → `x ?? undefined`
- `Option.zipWith(a, b, f)` → `a !== undefined && b !== undefined ? f(a, b) : undefined`
- `Option.all([a, b])` → `a !== undefined && b !== undefined ? [a, b] as const : undefined`
- `Option.gen` → early `return undefined` in an ordinary function
- `Option.makeEquivalence / makeOrder` → `(a, b) => a === b`; a comparator that sorts `undefined` first: `(a, b) => (a ?? -Infinity) - (b ?? -Infinity)`
- `Effect.fromOption(o)` / yielding an Option in a generator → `if (x === undefined) return fail(new Missing())`

## Use these instead

Nothing to install: `?.`, `??` and a `NotFound` tag. If you miss a method chain on nullable values, resist.

## Notes and gaps

- The "Interop with Effect" table (None becomes NoSuchElementError) maps to a flat tagged failure of the app's choosing; no new question.

---
<!-- file: web/content/docs/v4/data-types/redacted.mdx.md -->

# Redacted → better-effect

Upstream page: content/docs/v4/data-types/redacted.mdx

What it teaches:
- Wrapping a secret so logging or serialising it shows a placeholder
- Reading the real value deliberately, wiping it, and comparing two secrets

Page disposition: merge into better-effect page "Configuration" (`@better-effect/config`), section "Secrets (upstream: Redacted, Redacted.make, Redacted.value)"

Target: better-effect page "Configuration" (`@better-effect/config`), section "Secrets (upstream: Redacted, Redacted.make, Redacted.value)". Reason: Capability kept as the accepted addition to `@better-effect/config` (`redacted` / `reveal`, CONVENTIONS).

## better-effect page outline

- `redacted(value)` and `Redacted<T>`
- `reveal(secret)` at the point of use
- What is protected: `toString`, `toJSON`, `util.inspect`
- Not protected: memory, deliberate reveal

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Redacted.make` | new-in-be | `@better-effect/config` `redacted(value)` | proposal recorded on the configuration page |
| `Redacted.value` | new-in-be | `reveal(secret)` |  |
| `Redacted.wipeUnsafe` | open | `secret[Symbol.dispose]()` clearing the reference | Q-C11-01 (redacted guard/wipe) |
| `Redacted.makeEquivalence` | platform | `crypto.timingSafeEqual` on revealed bytes | constant-time compare |
| `Equivalence.String` | platform | `===` |  |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Effect.log` | platform | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | no logger shipped (CC-07); aligned to API ledger packages/effect/Effect#log (R-B) |

## You already have this

"`Redacted.value`. A getter with a grudge."

```ts reference
const apiKey = redacted(process.env.API_KEY!);
console.log(String(apiKey), JSON.stringify({ apiKey }));   // "<redacted>", {"apiKey":"<redacted>"}
const headerValue = reveal(apiKey);                         // the one greppable place
```

- `Redacted.make(x)` → `redacted(x)`; `Redacted.value(r)` → `reveal(r)`
- `Redacted.makeEquivalence(Equivalence.String)` → `timingSafeEqual` from `node:crypto` on the revealed values, not `===`
- `Redacted.wipeUnsafe` → Q-C11-01 (JS strings cannot be zeroed)
- Logging safety → `toString`, `toJSON` and `util.inspect` all print a placeholder

## Use these instead

Nothing to install: a wrapper class with `Symbol.toPrimitive`, `toJSON` and a custom inspect.

## Notes and gaps

- OPEN (Q-C11-01): whether `redacted` exposes disposal/wipe at all.

---
<!-- file: web/content/docs/v4/data-types/result.mdx.md -->

# Result → better-effect

Upstream page: content/docs/v4/data-types/result.mdx

What it teaches:
- A synchronous value that is either a success or a failure
- Creating, guarding, matching and mapping either side
- Lifting into effects, combining several, and generator syntax

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Result" (`@better-effect/core`). Reason: `Result` is the typed outcome; same shape, no combinator set.

## better-effect page outline

- `type Result<A, E> = { ok: true; value: A } | { ok: false; error: E }`
- `ok(value)`, `err(error)`
- Narrowing with `if (r.kind === 'ok')`
- Results from `run` and `settle`
- Using a `Result` inside an op: `if (r.kind !== 'ok') return fail(r.error)`
- Sync functions that return `Result` need no library

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Result.succeed` | core | `ok(value)` |  |
| `Result.fail` | core | `err(error)` |  |
| `Result.Result` | core | `Result<A, E>` | plain discriminated union, discriminant `ok` |
| `Result.isSuccess / isFailure` | core | `r.kind === 'ok'` / `r.kind !== 'ok'` | narrowing helpers listed in G2 §5.2 |
| `Result.match` | platform | `if (r.kind === 'ok') … else …` |  |
| `Result.map / mapError / mapBoth / flatMap` | platform | narrow, then plain expressions | no combinator set on Result |
| `Result.all` | platform | `results.every((r) => r.kind === 'ok')` then map; inside ops use `all` |  |
| `Result.gen` | not-needed | early `return` on `r.kind !== 'ok'` |  |
| `Effect.fromResult` | core | `if (r.kind !== 'ok') return fail(r.error); r.value` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.runPromise` | core | `const r = await run(op, deps, { signal })` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |

## You already have this

"`Result.mapBoth`. For when you wanted `if` twice."

```ts reference
type Result<A, E> = { ok: true; value: A } | { ok: false; error: E };
const r: Result<number, string> = ok(1);
if (r.kind === 'ok') console.log(r.value); else console.error(r.error);
```

- `Result.succeed / fail` → `ok(v)`, `err(e)`; `isSuccess / isFailure` → `r.kind === 'ok'`, `r.kind !== 'ok'`
- `Result.match` → `r.kind === 'ok' ? onOk(r.value) : onErr(r.error)`
- `Result.map / mapError / mapBoth / flatMap` → narrow, then plain expressions
- `Result.all([a, b])` → `if (a.kind !== 'ok') return a; if (b.kind !== 'ok') return b; return ok([a.value, b.value] as const)`, or `allSettled` in an op
- `Result.gen` → early return in a plain function
- Interop: yielding a Result in `Effect.gen` / `Effect.fromResult` → `if (r.kind !== 'ok') return fail(r.error)` inside an op

## Use these instead

Nothing to install: `Result` is in `@better-effect/core`.

## Notes and gaps

- Nothing open beyond the table above.

---
<!-- file: web/content/docs/v4/error-management/error-accumulation.mdx.md -->

# Error Accumulation → better-effect

Upstream page: content/docs/v4/error-management/error-accumulation.mdx

What it teaches:
- Running every item and reporting all typed failures instead of stopping at the first
- Splitting outcomes into a failures list and a successes list

Page disposition: merge into better-effect page "Errors" (`@better-effect/core`), section "Collecting every failure (upstream: Effect.validate, Effect.partition)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Collecting every failure (upstream: Effect.validate, Effect.partition)". Reason: `allSettled(ops)` runs everything and returns one `Result` per input; validation errors are data.

## better-effect page outline

- Default `all` stops at the first failure and aborts siblings
- `allSettled(ops)` → `Result[]`
- Partition with `Object.groupBy` or two `filter`s
- Fail with one aggregate `NamedError` error when any failed

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.validate` | core | `const rs = await use(allSettled(items.map(check), { concurrency: 1 })); const errors = rs.flatMap((r) => (r.kind === 'ok' ? [] : [r.error])); if (errors.length) return fail(new Invalid({ errors }))` | `allSettled` accepted (CONVENTIONS) |
| `Effect.partition` | core | `const rs = await use(allSettled(xs.map(f)))`, then split on `r.kind === 'ok'` | `allSettled` accepted (CONVENTIONS) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Exit.fail` | core | `err(error)` |  |
| `Effect.runSyncExit` | not-needed | `await run(...)` / `settle` | no sync runner, no Exit |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Effect.forEach` | core | `all(items.map(f), { concurrency })`, or `for…of` with `await use` when sequential |  |
| `Effect.all` | core | `all(ops, { concurrency })` | runs inside a scope; children get linked signals |

## You already have this

"`Effect.validate`. `Promise.allSettled`, with a non-empty array of regrets."

```ts reference
const rs = await use(allSettled(inputs.map(check), { concurrency: 4 }));    // Effect.validate / partition
const errors = rs.flatMap((r) => (r.kind === 'ok' ? [] : [r.error]));
const values = rs.flatMap((r) => (r.kind === 'ok' ? [r.value] : []));
```

- `Effect.validate(xs, f)` → `allSettled` then fail with `errors` if non-empty (`return fail(new ValidationFailed({ errors }))`)
- `Effect.partition(xs, f)` → the `values` / `errors` pair above
- `{ concurrency }` / `{ discard: true }` → `allSettled` option / ignore the array

## Notes and gaps

- `allSettled` is the accepted core proposal (CONVENTIONS "From pages").

---
<!-- file: web/content/docs/v4/error-management/error-channel-operations.mdx.md -->

# Error Channel Operations → better-effect

Upstream page: content/docs/v4/error-management/error-channel-operations.mdx

What it teaches:
- Transforming the error, or both success and error
- Turning unwanted successes into failures with a predicate
- Observing failures, specific tags, full causes or defects without handling them
- Moving failures into the success side, and swapping the two sides

Page disposition: merge into better-effect page "Errors" (`@better-effect/core`), section "Transforming and observing failures (upstream: mapError, mapBoth, tapError, filterOrFail, flip)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Transforming and observing failures (upstream: mapError, mapBoth, tapError, filterOrFail, flip)". Reason: Failures are plain `Result`s inside ops; mapping, filtering and observing are ordinary statements.

## better-effect page outline

- `mapError(op, f)` at module boundaries
- Rejecting a value: `if (!ok(x)) return fail(...)`
- Observing: `settle`, inspect, re-fail; spans record the error tag (`@better-effect/opentelemetry`)
- Failure as a value: `settle`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.mapError` | core | `mapError(op, f)` |  |
| `Effect.mapBoth` | core | `mapError(map(op, f), g)` |  |
| `Effect.filterOrFail` | platform | `const a = await use(sub); if (!valid(a)) return fail(new Invalid({ a }))` | R3 §3; aligned to API ledger packages/effect/Effect#filterOrFail (R-B) |
| `Effect.filterOrElse` | platform | `pred(a) ? a : await use(other)` |  |
| `Effect.tapError` | core | `mapError(sub, (e) => { deps.log.warn(e.name); return e })` | Q-C08-02; a dedicated tap is Q-C08-02 |
| `Effect.tapErrorTag` | core | `mapError(sub, (e) => { if (e.name === 'NotFound') deps.log.warn(e.name); return e })` | Q-C08-02 |
| `Effect.tapCause` | core | `settle(op)` and inspect any non-ok outcome |  |
| `Effect.tapDefect` | core | `const o = await use(settle(sub)); if (o.kind === 'defect') deps.log.error(o.defect)` then continue with `o` | aligned to API ledger packages/effect/Effect#tapDefect (R-B) |
| `Effect.result` | open | `settle(op)` inside an op; `run(op, …)` at the edge | failure becomes a value; Q-C08-02 (`attempt(sub)` vs only `settle`); `settle` is the answer today |
| `Effect.exit` | core | `settle(op)` | ok / failure / defect / aborted (B-04) |
| `Effect.flip` | not-needed | `settle(op)` and branch | no channel swap |
| `Effect.ignoreCause` | core | `settle(op)` and discard the outcome | deliberate, visible swallow |
| `Effect.catch` | core | `recover(op, handlers)` covering every tag, or `orElse(op, fallback)` |  |
| `Result.Failure` | core | `{ ok: false; error }` |  |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.sync` | platform | the statement itself, inside the body | no lazy description to build; aligned to API ledger packages/effect/Effect#sync (R-B) |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.runSyncExit` | not-needed | `await run(...)` / `settle` | no sync runner, no Exit |
| `Exit.fail` | core | `err(error)` |  |
| `Effect.die` | platform | `throw new Error(...)` | defects are native throws (DL-27) |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Exit.die` | platform | `throw new Error(…)` | aligned to API ledger packages/effect/Exit#die (R-B) |
| `Effect.tap` | core | `tap(op, f)` or a statement after `await use(op)` |  |
| `Effect.map` | core | `map(op, f)` or an expression after `await use(op)` | single call shape, no dual form |
| `Effect.as` | platform | `await use(sub); return value` | aligned to API ledger packages/effect/Effect#as (R-B) |
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |

## You already have this

"`Effect.flip`. Swapping the channels, in case you got attached to the old ones."

```ts reference
const r = await use(settle(op));
if (r.kind === "failure") return fail(new Wrapped({ cause: r.error }));    // mapError
if (r.kind === "ok" && r.value < 0) return fail(new Negative({ value: r.value }));   // filterOrFail
```

- `Effect.mapError / mapBoth` → catch the failure with `recover(op, { Tag: (e) => fail(new Other(e)) })`, or the `settle` snippet; the success half is an expression
- `Effect.filterOrFail / filterOrElse` → an `if` after `await use(op)`
- `Effect.tapError / tapErrorTag` → Q-C08-02 (observe a failure without short-circuiting); today `settle` + inspect + re-fail
- `Effect.tapCause / tapDefect` → `settle(op)` and inspect `defect` / `aborted` outcomes
- `Effect.result / exit` → `settle(op)`; `Effect.flip` → `settle` and branch
- `Effect.ignoreCause` → `settle(op)` and discard the outcome; deliberate, visible swallow
- `Effect.catch(...)` to merge both channels into one value → `recover` returning the same type

## Notes and gaps

- OPEN (Q-C08-02): observe a typed failure without short-circuiting (`tapError`), or document `settle`/`traced` only.

---
<!-- file: web/content/docs/v4/error-management/expected-errors.mdx.md -->

# Expected Errors → better-effect

Upstream page: content/docs/v4/error-management/expected-errors.mdx

What it teaches:
- Declaring domain failures as tagged classes and seeing them in the type
- Exposing failures as values
- Recovering from all, some (by tag, predicate or filter) or nested reasons of errors

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Errors" (`@better-effect/core`). Reason: Expected errors are the declared `errors` of an op; handling is `recover`.

## better-effect page outline

- Define: `NamedError("X")<{…}>`
- Declare: `op<{ errors: A | B }>()`; undeclared failure is a compile error
- Raise: `return fail(new A(...))`
- Handle some tags: `recover(op, { A: … })` narrows `E`
- Handle all: exhaustive `recover` → `E = never`
- Conditional handling inside a handler (re-`fail` what you do not handle)
- Failures as values: `run`, `settle`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |
| `Data.Error` | platform | `class ConfigMissing extends Error { override name = 'ConfigMissing' }` for defects; use `NamedError` when it is an expected failure | aligned to API ledger packages/effect/Data#Error (R-B) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.failSync` | core | `return fail(makeError())` | plain expression |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Effect.result` | open | `settle(op)` inside an op; `run(op, …)` at the edge | failure becomes a value; Q-C08-02 (`attempt(sub)` vs only `settle`); `settle` is the answer today |
| `Effect.catch` | core | `recover(op, handlers)` covering every tag, or `orElse(op, fallback)` |  |
| `Effect.catchTag` | core | `recover(op, { Tag: handler })` | removes the tag from `E` |
| `Effect.catchTags` | core | `recover(op, { A: …, B: … })` | exhaustive when all tags handled |
| `Effect.catchCause` | core | `settle(op)` then branch on the outcome kind | PT-22 compensation |
| `Effect.flip` | not-needed | `settle(op)` and branch | no channel swap |
| `Effect.option` | core | `recover(op, { …all tags: () => undefined })` |  |
| `Effect.catchIf` | core | `recover(op, { Tag: (e) => pred(e) ? handle(e) : fail(e) })` | handlers are per tag; predicate goes inside |
| `Effect.catchFilter` | core | same pattern |  |
| `Filter.tagged` | core | `recover(op, { Tag: handler })`; elsewhere `x.name === 'Tag'` | aligned to API ledger packages/effect/Filter#tagged (R-B) |
| `Effect.catchEager` | not-needed | `recover` | no eager/lazy distinction without an interpreter |
| `Effect.catchReason / catchReasons / unwrapReason` | platform | model the inner reason as a tagged union field and `switch (e.reason.name)` in the handler | no dedicated API |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Option.some` | platform | the value itself | `T \| undefined` replaces Option |
| `Option.none` | platform | `undefined` |  |
| `Effect.gen` | core | `op<{ errors; deps }>('loadUser')(async ({ use, fail, deps, signal, now, sleep }) => …)` | native `await use(sub)` instead of `yield*` |
| `Result.match` | platform | `if (r.kind === 'ok')` |  |

## You already have this

"`Effect.catchTag`. A `switch` on a string, with a type-level hat."

```ts reference
const handled = recover(fetchUser, {                      // every declared tag must be covered
  NotFound: async () => ok(guest),
  Unauthorized: (e) => fail(new Forbidden({ reason: e.reason })),
});
```

- `Effect.fail(e)` / `failSync(() => e)` → `return fail(e)` (an op body is already lazy)
- `Data.Error / TaggedError` and yieldable errors → `class X extends NamedError("X")<{...}> {}`; `return fail(new X(...))`
- Tracking multiple error types → the op's declared `errors` union, checked by the compiler
- `Effect.result` → `settle(op)` inside an op; `Effect.option` → `(await use(settle(op))).kind === "ok" ? value : undefined`
- `Effect.catch / catchEager` → `recover(op, handlers)` covering every tag, or `orElse(op, fallback)`
- `Effect.catchTag / catchTags` → `recover` with partial handlers; unmatched tags stay in `errors`
- `Effect.catchIf / catchFilter / Filter.tagged` → `recover` handler with an `if`; rethrow with `return fail(e)`
- `Effect.catchReason / catchReasons / unwrapReason` (nested `reason` field) → a flat NamedError union; handle the reason inside the handler: `if (e.reason.kind === "RateLimited") …` (failures are flat, CONVENTIONS)
- `Effect.catchCause` → `settle(op)` and branch on `kind`; `Effect.flip` → `settle` and branch

## Notes and gaps

- Nested-reason errors (`catchReason`, `unwrapReason`) are modelled as flat NamedError unions; retryability lives in retry options, not on the error (CONVENTIONS).

---
<!-- file: web/content/docs/v4/error-management/fallback.mdx.md -->

# Fallback → better-effect

Upstream page: content/docs/v4/error-management/fallback.mdx

What it teaches:
- Replacing a failed effect with another effect or a constant
- Trying a list of alternatives until one succeeds

Page disposition: merge into better-effect page "Errors" (`@better-effect/core`), section "Fallbacks (upstream: Effect.catch, orElseSucceed, firstSuccessOf)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Fallbacks (upstream: Effect.catch, orElseSucceed, firstSuccessOf)". Reason: `orElse(op, fallback)` and `recover` cover fallbacks; first-success is a loop.

## better-effect page outline

- `orElse(op, (error) => fallbackOp)`
- Constant fallback: `orElse(op, () => value)`
- First success of many: a `for` loop over `settle`
- Defects are not caught by fallbacks

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.catch` | core | `recover(op, handlers)` covering every tag, or `orElse(op, fallback)` |  |
| `Effect.orElseSucceed` | core | `orElse(op, () => value)` | confirm `orElse` accepts a plain value |
| `Effect.firstSuccessOf` | core | `orElse(a, () => orElse(b, () => c))`; or a `for` loop over candidates keeping the last error | aligned to API ledger packages/effect/Effect#firstSuccessOf (R-B) |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.die` | platform | `throw new Error(...)` | defects are native throws (DL-27) |
| `Effect.catchTag` | core | `recover(op, { Tag: handler })` | removes the tag from `E` |
| `Effect.catchIf / catchFilter` | core | predicate inside a `recover` handler |  |

## You already have this

"`Effect.firstSuccessOf`. A `for` loop with a better publicist."

```ts reference
for (const alt of alternatives) {
  const r = await use(settle(alt));
  if (r.kind === "ok") return r.value;
}
return fail(new AllFailed({}));            // upstream propagates the last error; empty list is a defect upstream
```

- `Effect.catch(f)` → `recover(op, handlers)`; `Effect.catchTag / catchIf / catchFilter` → partial `recover`
- `Effect.orElseSucceed(op, () => d)` → `orElse(op, async () => ok(d))`; narrow first if only one tag should default
- `Effect.firstSuccessOf(ops)` → the loop above; `@better-effect/schedule` `fallback` (N-C09-01) for ordered alternatives with delays

## Notes and gaps

- Empty-list behaviour: the loop returns the declared failure; upstream raises a defect. Not worth a question.

---
<!-- file: web/content/docs/v4/error-management/matching.mdx.md -->

# Matching → better-effect

Upstream page: content/docs/v4/error-management/matching.mdx

What it teaches:
- Handling success and failure in one step, with pure or effectful branches
- Matching on the full cause including defects
- Deliberately discarding failures

Page disposition: merge into better-effect page "Errors" (`@better-effect/core`), section "Both outcomes at once (upstream: Effect.match, matchEffect, matchCause, matchCauseEffect, ignore)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Both outcomes at once (upstream: Effect.match, matchEffect, matchCause, matchCauseEffect, ignore)". Reason: `settle(op)` returns `{ kind }`; matching is `if` / `switch`.

## better-effect page outline

- `const r = await use(settle(op))`; branch on `r.kind`
- At the edge: `const r = await run(...)`; `if (r.kind === 'ok')`
- Ignoring a failure on purpose: exhaustive `recover` returning `undefined`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.match / matchEffect` | core | `settle(op)` then `if`/`switch`, branches may `await use(...)` |  |
| `Effect.matchCause / matchCauseEffect` | core | `settle(op)` with `defect` and `aborted` branches |  |
| `Effect.ignore` | core | `recover(op, { …all tags: () => undefined })` |  |
| `Effect.ignoreCause` | core | `settle(op)` and discard the outcome | deliberate, visible swallow |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.die` | platform | `throw new Error(...)` | defects are native throws (DL-27) |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.Effect` | core | `Op<A, E, R>` | async function `(options?: { deps, signal, … }) → Promise<Result<A, E>>` (one options object, DL-136); errors and deps declared (DL-02) |
| `Exit.die` | platform | `throw new Error(…)` | aligned to API ledger packages/effect/Exit#die (R-B) |
| `Effect.runSyncExit` | not-needed | `await run(...)` / `settle` | no sync runner, no Exit |
| `Cause.hasDies` | core | `r.kind === "defect"` |  |

## You already have this

"`Effect.matchCauseEffect`. A `switch`, in a four-word trench coat."

```ts reference
const r = await use(settle(op));
if (r.kind === "ok") return render(r.value);
if (r.kind === "failure") return renderError(r.error);
if (r.kind === "defect") throw r.defect;
return undefined; // aborted
```

- `Effect.match(op, { onFailure, onSuccess })` → `settle` then `if` / `switch` (typed failure only)
- `Effect.matchEffect` → same, branches may `await use(...)`
- `Effect.matchCause / matchCauseEffect` → the `defect` and `aborted` branches
- `Effect.ignore` → `await use(settle(op))` and carry on for typed failures only (`if (r.kind === "defect") throw r.defect`)
- `Effect.ignoreCause` → `await use(settle(op))`; discards everything, so it is greppable on purpose
- `Cause.hasDies` → `r.kind === "defect"`

## Notes and gaps

- Nothing open beyond the table above.

---
<!-- file: web/content/docs/v4/error-management/parallel-and-sequential-errors.mdx.md -->

# Parallel and Sequential Errors → better-effect

Upstream page: content/docs/v4/error-management/parallel-and-sequential-errors.mdx

What it teaches:
- How several failure reasons from concurrent or sequential work are kept together in one cause
- Looking up typed errors, defects and interruptions in it; pointer to accumulation helpers

Page disposition: merge into better-effect page "Errors" (`@better-effect/core`), section "More than one failure (upstream: Cause reasons, parallel and sequential errors)"

Target: better-effect page "Errors" (`@better-effect/core`), section "More than one failure (upstream: Cause reasons, parallel and sequential errors)". Reason: Fail-fast with sibling abort by default; several failures are an `AggregateError` or domain data from `allSettled`.

## better-effect page outline

- `all` reports the first typed failure and aborts the rest
- Several defects at once → `AggregateError`
- Disposal errors during failure → `SuppressedError` (platform)
- Want every failure: `allSettled`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Cause.Fail / Cause.Die / Cause.Interrupt` | not-needed | failure value / thrown error / abort reason |  |
| `Cause.fail / Cause.die` | not-needed | same |  |
| `Cause.combine` | platform | `AggregateError` |  |
| `Cause.hasFails / hasDies / hasInterrupts` | core | `settle` outcome kind |  |
| `Cause.findError` | core | `outcome.error` when `kind === "failure"` |  |
| `Cause.findDefect` | core | `outcome.defect`; `AggregateError#errors` for many |  |
| `Effect.validate / Effect.partition` | new-in-be | `allSettled` | proposal recorded on the control-flow page |

## You already have this

"`Cause.combine`. An array wearing a tree costume."

- Flat `Cause` reasons → `AggregateError.errors`, or the `errors` array from `allSettled`
- `Cause.Fail / Die / Interrupt` → `kind: "failure" | "defect" | "aborted"` in `settle`
- `Cause.combine` → `new AggregateError([a, b])`
- `Cause.hasFails / hasDies / hasInterrupts` → `r.kind` checks; `Cause.findError / findDefect` → `errors.find((e) => e instanceof X)`
- `Effect.validate` / `partition` → see "Collecting every failure"
- Fail-fast in concurrent work → `all` aborts siblings (RT-02)

## Notes and gaps

- OPEN (Q-P01-06): when a typed failure and a defect happen concurrently inside `all`, which wins, and is the other attached (`AggregateError`, `cause`)? CC-01 names `AggregateError` without fixing precedence.

---
<!-- file: web/content/docs/v4/error-management/retrying.mdx.md -->

# Retrying → better-effect

Upstream page: content/docs/v4/error-management/retrying.mdx

What it teaches:
- Re-running a failed effect a limited number of times
- Retrying only chosen errors, and pacing attempts with a schedule
- Running a fallback when retries are exhausted

Page disposition: keep (rewrite for better-effect)

Target: better-effect page "Retry and repeat" (`@better-effect/schedule`). Reason: Direct equivalent: `retry(op, { times, delay | policy, retryIf })`.

## better-effect page outline

- `retry(op, { times })`: always bounded (CC-06)
- Default policy: jittered exponential backoff; fixed `delay` is opt-in
- `retryOnError("Tag")` and `retryIf(value)`
- Policies: `exponential`, `jitter`, `maxElapsed`
- After exhaustion: `orElse(retry(...), fallback)`
- Idempotency and timeouts
- One span per attempt with `traced` (RT-03)
- Testing with `fakeClock`

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.retry` | package | `@better-effect/schedule` `retry(op, { times, delay \| policy, retryIf, retryOnError })` | always bounded; default jittered exponential (CC-06) |
| `Schedule.recurs` | package | `@better-effect/schedule` `{ times: n }` |  |
| `Effect.retryOrElse` | package | `orElse(retry(op, opts), fallback)` | `orElse` from core |
| `Effect.repeat` | package | `@better-effect/schedule` `repeat(op, { times, delay \| policy })` |  |
| `Effect.suspend` | not-needed | an Op is already a function, evaluated per call |  |
| `Effect.failSync` | core | `return fail(makeError())` | plain expression |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Data.TaggedError` | core | `class X extends NamedError("X")<{…}> {}` | plain class, `name` literal, erasable syntax |
| `Exit.fail` | core | `err(error)` |  |
| `Effect.runSyncExit` | not-needed | `await run(...)` / `settle` | no sync runner, no Exit |

## You already have this

"`Effect.retry`. A `for` loop with a sleep, now with a policy."

```ts reference
const result = await use(retry(fetchUser, { times: 5, delay: 200, retryOnError: (e) => e.name === "Timeout" }));
```

- `Effect.retry(op, { times: n })` → `retry(op, { times: n })` (`times` counts retries after the first attempt, same as upstream)
- `while` / `until` predicates → `retryIf` / `retryOnError`
- `schedule: Schedule.recurs(3)` → `times: 3`; other schedules → `policy: (info) => delayMs | undefined`
- `Effect.retryOrElse(op, schedule, fallback)` → `orElse(retry(op, …), fallback)`
- `Effect.repeat` → `repeat(op, …)` from `@better-effect/schedule`
- `Effect.suspend` / `failSync` fixtures → an op body that reads mutable state

## Notes and gaps

- Policy attempt numbering assumed to start at 1 (CONVENTIONS); Q-P03-06, Q-P03-07 cover generic policies and repeat-until.

---
<!-- file: web/content/docs/v4/error-management/sandboxing.mdx.md -->

# Sandboxing → better-effect

Upstream page: content/docs/v4/error-management/sandboxing.mdx

What it teaches:
- Surfacing the complete cause (failures, defects, interruptions) as the typed error so one handler can treat them uniformly

Page disposition: merge into better-effect page "Errors" (`@better-effect/core`), section "Seeing every outcome (upstream: Effect.sandbox, Effect.catchCause)"

Target: better-effect page "Errors" (`@better-effect/core`), section "Seeing every outcome (upstream: Effect.sandbox, Effect.catchCause)". Reason: `settle(op)` already exposes ok, failure, defect and aborted as a value; no channel swap.

## better-effect page outline

- Section "Seeing every outcome (upstream: Effect.sandbox)": the old two-step (`sandbox`, then `catch` the `Cause`, then `failCause` to put it back) beside `settle`
- `const r = await use(settle(op))`; branch on `r.kind`
- To put an outcome back: `return fail(r.error)` for `failure`, `throw r.defect` for `defect`
- One recovery step: `recover` for typed failures; `settle` when defects and aborts matter

## Upstream APIs mentioned → better-effect

| Upstream API | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `Effect.sandbox` | core | `settle(op)` |  |
| `Cause.isFailReason` | core | `r.kind === "failure"` |  |
| `Effect.fail` | core | `return fail(new X({...}))` | error must be in the declared `errors` |
| `Effect.catch` | core | `recover(op, handlers)` covering every tag, or `orElse(op, fallback)` |  |
| `Effect.failCause` | not-needed | `fail(error)` or `throw` | no Cause value (DL-27, CC-01) |
| `Exit.fail` | core | `err(error)` |  |
| `Effect.succeed` | platform | `return value` | no lifting of plain values; aligned to API ledger packages/effect/Effect#succeed (R-B) |
| `Effect.runSyncExit` | not-needed | `await run(...)` / `settle` | no sync runner, no Exit |
| `Effect.runSync` | not-needed | `await run(...)` | every Op is async; pure code needs no Op |
| `Effect.catchCause` | core | `settle(op)` then branch on the outcome kind | PT-22 compensation |

## You already have this

"`Effect.sandbox`. Opening the box to find out it was a `switch`."

```ts reference
const r = await use(settle(op));                    // Effect.sandbox + catch
if (r.kind === "failure") return fail(r.error);
if (r.kind === "defect") throw r.defect;       // Effect.failCause to restore
```

- `Effect.sandbox` → `settle(op)`
- `Cause.isFailReason` → `r.kind === "failure"`
- `Effect.catch(Effect.failCause)` (restore the failure model) → rethrow per `kind`
- `Effect.catchCause` → `settle` then branch on `kind` (PT-22 compensation)

## Notes and gaps

- Nothing open beyond the table above.
