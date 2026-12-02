# Naming audit: Cache, ScopedCache, Request and RequestResolver

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

46 rows: keep 38, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 1, other owner decision 7, unclear 0. Kinds: same-name 7, rename 6, shape-change 18, merged 15, split 0.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/Cache

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CAC-001 | [`Cache.Cache`](../migration/exports/effect/Cache.md#Cache) | `Memoised` function + handle from `@better-effect/cache` `memo` | shape-change | 4 | no cache object: the memoised function is the cache; `memo` is the React word for it; package keeps `cache` | N-C08-01, DL-83 | keep |  |
| CAC-002 | [`Cache.makeWith`](../migration/exports/effect/Cache.md#makeWith) | `memo(make, { key, ttl: (result) => ms, shareInFlight, capacity })` | merged | 4 | both constructors collapse into one wrapper; TTL is a function of the result | DL-21 | keep |  |
| CAC-003 | [`Cache.make`](../migration/exports/effect/Cache.md#make) | `memo(make, { key, ttl: () => ms, capacity })` | merged | 4 | fixed TTL is the constant-function case of the same wrapper | DL-21 | keep |  |
| CAC-004 | [`Cache.get`](../migration/exports/effect/Cache.md#get) | call the memoised function: `use(memoised(key))` | shape-change | 4 | calling the wrapped function is the lookup | N-C08-01 | keep |  |
| CAC-005 | [`Cache.getOption`](../migration/exports/effect/Cache.md#getOption) | `memoised.peek(key)` → `Result \| undefined` | rename | 3 | `Option` is banned FP vocabulary; `peek` (read without loading) is the Rust `lru` / npm lru-cache word | N-C08-01, D-49 | keep |  |
| CAC-006 | [`Cache.getSuccess`](../migration/exports/effect/Cache.md#getSuccess) | `memoised.peek(key)` then check `kind === "ok"` | merged | 3 | success-only read is `peek` plus a kind check; no second method (one way) | N-C08-01, DL-21 | keep |  |
| CAC-007 | [`Cache.set`](../migration/exports/effect/Cache.md#set) | `memoised.set(key, value)` | same-name | 1 | same name and meaning (also `Map.prototype.set`) | N-C08-01 | keep |  |
| CAC-008 | [`Cache.invalidate`](../migration/exports/effect/Cache.md#invalidate) | `memoised.invalidate(key)` | same-name | 2 | same name and meaning | N-C08-01 | keep |  |
| CAC-009 | [`Cache.invalidateWhen`](../migration/exports/effect/Cache.md#invalidateWhen) | `peek` + `invalidate` (spec `invalidateIf` is over all entries) | shape-change | 4 | per-key predicate is two handle calls; `invalidateIf(predicate)` filters all entries, different semantics | N-C08-01, DL-112, DV-46 | keep |  |
| CAC-010 | [`Cache.refresh`](../migration/exports/effect/Cache.md#refresh) | `memoised.refresh(...args)` → `Op` | same-name | 2 | same name and meaning | N-C08-01 | keep |  |
| CAC-011 | [`Cache.invalidateAll`](../migration/exports/effect/Cache.md#invalidateAll) | `memoised.invalidateAll()` (spec; migration says `clear()`) | same-name | 2 | spec keeps Effect's name (DL-112); the migration text points to `clear()`, a near-duplicate | DL-112, D-23 | keep |  |

## effect/Request

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CAC-012 | [`Request.Error`](../migration/exports/effect/Request.md#Error) | `ErrorOf<ReturnType<typeof getUser>>` (core) | merged | 4 | one core helper for every op; a bare `Error` export would shadow the global `Error` | N-C08-03 | keep |  |
| CAC-013 | [`Request.Success`](../migration/exports/effect/Request.md#Success) | `ValueOf<ReturnType<typeof getUser>>` (core) | merged | 4 | one core helper for every op; "value" is the `ok` field name of `Result` | N-C08-03, D-01 | keep |  |
| CAC-014 | [`Request.Services`](../migration/exports/effect/Request.md#Services) | `Deps<…>` (core) | merged | 4 | no service tags: requirements are a plain deps object, different model | DV-19 | keep |  |
| CAC-015 | [`Request.Result`](../migration/exports/effect/Request.md#Result) | `Result<A, E>` (core) | same-name | 2 | same name and meaning (also Rust's `Result`) | D-01 | keep |  |
| CAC-016 | [`Request.complete`](../migration/exports/effect/Request.md#complete) | loader returns one `Result` per key | shape-change | 4 | completing a request becomes the loader's return value | Q-C11-02 | keep |  |
| CAC-017 | [`Request.completeEffect`](../migration/exports/effect/Request.md#completeEffect) | loader returns `allSettled(...)` results | shape-change | 4 | effectful completion is the loader running ops and returning results | Q-C11-02 | keep |  |
| CAC-018 | [`Request.fail`](../migration/exports/effect/Request.md#fail) | `err(e)` at the key's position | rename | 3 | pairs with `ok`; Rust `Result` constructors (`succeed` is banned, so the pair follows Rust) | D-01 | keep |  |
| CAC-019 | [`Request.succeed`](../migration/exports/effect/Request.md#succeed) | `ok(value)` at the key's position | rename | 3 | `succeed` is banned FP vocabulary; Rust `Ok` | D-01 | keep |  |

## effect/RequestResolver

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CAC-020 | [`RequestResolver.RequestResolver`](../migration/exports/effect/RequestResolver.md#RequestResolver) | `BatchLoader` function type passed to `batch` | shape-change | 4 | no resolver object: a plain loader function `(keys, signal) => results` (DataLoader shape) | D-49, Q-C11-02 | keep |  |
| CAC-021 | [`RequestResolver.makeWith`](../migration/exports/effect/RequestResolver.md#makeWith) | `batch(loader, { key, maxBatch, windowMs })` | merged | 4 | resolver construction becomes one wrapper that returns `(key) => Op` | Q-C11-02, DL-21 | keep |  |
| CAC-022 | [`RequestResolver.make`](../migration/exports/effect/RequestResolver.md#make) | `batch(loader)` | merged | 4 | same wrapper with defaults | DL-21 | keep |  |
| CAC-023 | [`RequestResolver.makeGrouped`](../migration/exports/effect/RequestResolver.md#makeGrouped) | `batch` with `Object.groupBy` inside the loader | shape-change | 1 | grouping is the platform `Object.groupBy` | DL-21 | keep |  |
| CAC-024 | [`RequestResolver.fromFunction`](../migration/exports/effect/RequestResolver.md#fromFunction) | `batch(async (ids) => …)` | merged | 4 | all constructor variants collapse into `batch` | DL-21 | keep |  |
| CAC-025 | [`RequestResolver.fromFunctionBatched`](../migration/exports/effect/RequestResolver.md#fromFunctionBatched) | `batch(async (ids) => …)` | merged | 4 | all constructor variants collapse into `batch` | DL-21 | keep |  |
| CAC-026 | [`RequestResolver.fromEffect`](../migration/exports/effect/RequestResolver.md#fromEffect) | `batch` + `run(allSettled(...))` in the loader | merged | 4 | all constructor variants collapse into `batch` | DL-21 | keep |  |
| CAC-027 | [`RequestResolver.fromEffectTagged`](../migration/exports/effect/RequestResolver.md#fromEffectTagged) | `batch` + `Object.groupBy` by `kind` + `switch` | shape-change | 1 | discriminated keys are grouped with the platform `Object.groupBy` | DL-21 | keep |  |
| CAC-028 | [`RequestResolver.setDelay`](../migration/exports/effect/RequestResolver.md#setDelay) | option `windowMs` of `batch` | shape-change | 4 | setter becomes an option; `windowMs` (collection window) because `delay` means wait-before-retry in schedule | Q-C11-02 | keep |  |
| CAC-029 | [`RequestResolver.batchN`](../migration/exports/effect/RequestResolver.md#batchN) | option `maxBatch` of `batch` | shape-change | 4 | setter becomes an option | Q-C11-02 | keep |  |
| CAC-030 | [`RequestResolver.grouped`](../migration/exports/effect/RequestResolver.md#grouped) | `Object.groupBy` inside the loader | shape-change | 1 | platform grouping |  | keep |  |
| CAC-031 | [`RequestResolver.race`](../migration/exports/effect/RequestResolver.md#race) | core `race([...])` inside the loader | shape-change | 1 | race applies to ops inside the loader; `race` = `Promise.race` meaning | DL-59 | keep |  |
| CAC-032 | [`RequestResolver.withSpan`](../migration/exports/effect/RequestResolver.md#withSpan) | `withSpan(name, op)` inside the loader | shape-change | 4 | owner Q53: Effect name kept, readable OpenTelemetry wording with the same meaning | DL-68, PC-103, Q53 | **revert (decided Q53)** | use `withSpan` (decided Q53) |
| CAC-033 | [`RequestResolver.asCache`](../migration/exports/effect/RequestResolver.md#asCache) | `memo(batch(loader), { key, ttl, capacity })` | shape-change | 4 | two wrappers compose; no resolver-to-cache converter |  | keep |  |
| CAC-034 | [`RequestResolver.withCache`](../migration/exports/effect/RequestResolver.md#withCache) | `memo(batch(loader), { key, ttl: () => Infinity, capacity })` | shape-change | 4 | two wrappers compose |  | keep |  |

## effect/ScopedCache

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CAC-035 | [`ScopedCache.ScopedCache`](../migration/exports/effect/ScopedCache.md#ScopedCache) | `LeaseMap<K, V, E>` from `leaseMap(…)` (`@better-effect/wire`) | rename | 4 | owner Q68: one resource per key, opened once, shared through leases; closes when the last lease ends and the idle time passes; RcMap, ScopedCache and LayerMap differ only in options | N-C09-04, V-35, PC-103, Q68 | **leaseMap / lease(key) (decided Q68)** | rename `keyed` → `leaseMap`, `get` → `lease`, no alias (Q23); follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| CAC-036 | [`ScopedCache.make`](../migration/exports/effect/ScopedCache.md#make) | `leaseMap(factory, { idleTtl, capacity })` | shape-change | 4 | owner Q68: one resource per key, opened once, shared through leases; closes when the last lease ends and the idle time passes; RcMap, ScopedCache and LayerMap differ only in options | N-C09-04, V-35, PC-118, Q68 | **leaseMap / lease(key) (decided Q68)** | rename `keyed` → `leaseMap`, `get` → `lease`, no alias (Q23); follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| CAC-037 | [`ScopedCache.get`](../migration/exports/effect/ScopedCache.md#get) | `pools.lease(key)` | rename | 4 | owner Q68: one resource per key, opened once, shared through leases; closes when the last lease ends and the idle time passes; the caller takes a lease, so the method is `lease` | N-C09-04, Q68 | **leaseMap / lease(key) (decided Q68)** | rename `keyed` → `leaseMap`, `get` → `lease`, no alias (Q23); follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| CAC-038 | [`ScopedCache.invalidate`](../migration/exports/effect/ScopedCache.md#invalidate) | `pools.invalidate(key)` | same-name | 2 | same name and meaning | N-C09-04, Q68 | **keep on leaseMap (decided Q68)** | member of the `leaseMap` handle; follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| CAC-039 | [`ScopedCache.invalidateWhen`](../migration/exports/effect/ScopedCache.md#invalidateWhen) | `peek` + `if` + `invalidate` | shape-change | 4 | a predicate is an `if` around two handle calls | N-C09-04, Q68 | **keep on leaseMap (decided Q68)** | member of the `leaseMap` handle; follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| CAC-040 | [`ScopedCache.refresh`](../migration/exports/effect/ScopedCache.md#refresh) | `pools.refresh(key)` | same-name | 2 | spec has `refresh(key)`; migration text predates it | N-C09-04, Q68 | **keep on leaseMap (decided Q68)** | member of the `leaseMap` handle; follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| CAC-041 | [`ScopedCache.invalidateAll`](../migration/exports/effect/ScopedCache.md#invalidateAll) | `pools.clear()` | rename | 1 | `Map.prototype.clear` meaning; but `Memoised` spells the same act `invalidateAll` (see issues) | N-C09-04, Q68 | **keep on leaseMap (decided Q68)** | member of the `leaseMap` handle; follow-up [#718](https://github.com/better-effect/effect/issues/718) |

## effect/sql/SqlResolver

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CAC-042 | [`SqlResolver.request`](../migration/exports/effect/sql/SqlResolver.md#request) | call the batched loader: `use(loadUser(id))` | shape-change | 4 | calling the batched function is the request |  | keep |  |
| CAC-043 | [`SqlResolver.ordered`](../migration/exports/effect/sql/SqlResolver.md#ordered) | `batch` with positional results | merged | 4 | all SQL resolver kinds collapse into `batch` | DL-21 | keep |  |
| CAC-044 | [`SqlResolver.grouped`](../migration/exports/effect/sql/SqlResolver.md#grouped) | `batch` + `Map.groupBy` | merged | 1 | grouping is the platform `Map.groupBy` | DL-21 | keep |  |
| CAC-045 | [`SqlResolver.findById`](../migration/exports/effect/sql/SqlResolver.md#findById) | `batch` with keyed matching | merged | 4 | all SQL resolver kinds collapse into `batch` | Q-C11-02, DL-21 | keep |  |
| CAC-046 | [`SqlResolver.void`](../migration/exports/effect/sql/SqlResolver.md#void) | `batch` returning `ok(undefined)` per key | merged | 4 | all SQL resolver kinds collapse into `batch` | DL-21 | keep |  |

Inconsistencies found while auditing this group: 9, listed under "cache" in the [inconsistency files](README.md#inconsistencies).
