# Naming audit: Fibers, scopes, resources and runtimes

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

64 rows: keep 53, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 0, other owner decision 11, unclear 0. Kinds: same-name 12, rename 15, shape-change 24, merged 12, split 1.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/Fiber

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-001 | [`Fiber.Fiber`](../migration/exports/effect/Fiber.md#Fiber) | `Task<A, E>` handle returned by `group.spawn` (`done`, `abort`) | rename | 4 | `Fiber` is banned and there is no fiber runtime; a child task handle | DL-139, DL-01, CC-08, Q-C09-01 | keep |  |
| FIB-002 | [`Fiber.await`](../migration/exports/effect/Fiber.md#await) | `await task.done` (resolves a `Result`, never rejects) | shape-change | 4 | the wait function became a promise property; `await` is the language keyword | DL-139 | keep |  |
| FIB-003 | [`Fiber.awaitAll`](../migration/exports/effect/Fiber.md#awaitAll) | `Promise.all(tasks.map((t) => t.done))`, or a scope with `onExit: 'join'` | shape-change | 1 | platform Promise.all over the done promises; a join scope waits for all children | DL-28, DL-139 | keep |  |
| FIB-004 | [`Fiber.join`](../migration/exports/effect/Fiber.md#join) | child failure fails the owning `scope`; read it with `await task.done` | shape-change | 4 | structured concurrency: a child failure propagates to its scope, no join call (different semantics) | RT-02, DL-139 | keep |  |
| FIB-005 | [`Fiber.joinAll`](../migration/exports/effect/Fiber.md#joinAll) | `all(ops)` | merged | 1 | Promise.all meaning; values in input order | DL-59 | keep |  |
| FIB-006 | [`Fiber.runIn`](../migration/exports/effect/Fiber.md#runIn) | `group.spawn(op)` | shape-change | 3 | a child is born inside its scope, never attached later; Rust's spawn | RT-02, DL-139 | keep |  |

## effect/FiberHandle

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-007 | [`FiberHandle.FiberHandle`](../migration/exports/effect/FiberHandle.md#FiberHandle) | `TaskSlot<E, R>` (`@better-effect/sync`) | rename | 4 | `Fiber` is banned; `Task` matches the spawn handle, a slot holds at most one child | N-C09-02, CC-08 | keep |  |
| FIB-008 | [`FiberHandle.make`](../migration/exports/effect/FiberHandle.md#make) | `taskSlot(group)` | shape-change | 4 | bare-noun factory over a scope (C1) instead of `make` | N-C09-02, DL-58 | keep |  |
| FIB-009 | [`FiberHandle.getUnsafe`](../migration/exports/effect/FiberHandle.md#getUnsafe) | `slot.current` property | merged | 4 | one synchronous accessor (no safe/unsafe pair); a read-only property like a ref's `current` | N-C09-02, DL-21 | keep |  |
| FIB-010 | [`FiberHandle.get`](../migration/exports/effect/FiberHandle.md#get) | `slot.current` property | merged | 4 | one synchronous accessor (no safe/unsafe pair) | N-C09-02, DL-21 | keep |  |
| FIB-011 | [`FiberHandle.clear`](../migration/exports/effect/FiberHandle.md#clear) | `slot.abort(reason)` | rename | 1 | interrupt became a cooperative AbortSignal abort (different semantics); platform verb | N-C09-02, DV-06 | keep |  |
| FIB-012 | [`FiberHandle.run`](../migration/exports/effect/FiberHandle.md#run) | `slot.run(op, { ifBusy })` | same-name | 2 | same name and meaning; `ifBusy: 'skip'` replaces the only-if-missing flag | N-C09-02 | keep |  |
| FIB-013 | [`FiberHandle.join`](../migration/exports/effect/FiberHandle.md#join) | child failure fails the owning `scope` | shape-change | 4 | structured concurrency propagates the failure; no join | RT-02 | keep |  |
| FIB-014 | [`FiberHandle.awaitEmpty`](../migration/exports/effect/FiberHandle.md#awaitEmpty) | `slot.whenEmpty(signal)` | rename | 4 | owner Q66: live emptiness (resolves when zero tasks run, including ones spawned later), as customElements.whenDefined() | N-C09-02, Q66 | **rename to whenEmpty (decided Q66)** | rename `idle()` → `whenEmpty()`, no alias (Q23); follow-up [#716](https://github.com/better-effect/effect/issues/716) |

## effect/FiberMap

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-015 | [`FiberMap.FiberMap`](../migration/exports/effect/FiberMap.md#FiberMap) | `TaskMap<E, R>` (`@better-effect/sync`) | rename | 4 | `Fiber` is banned; one running task per key | N-C09-02, CC-08 | keep |  |
| FIB-016 | [`FiberMap.make`](../migration/exports/effect/FiberMap.md#make) | `taskMap(group)` | shape-change | 4 | bare-noun factory over a scope (C1) instead of `make` | N-C09-02, DL-58 | keep |  |
| FIB-017 | [`FiberMap.getUnsafe`](../migration/exports/effect/FiberMap.md#getUnsafe) | `tasks.get(key)` | merged | 1 | one synchronous accessor; Map.get name | N-C09-02, DL-21 | keep |  |
| FIB-018 | [`FiberMap.get`](../migration/exports/effect/FiberMap.md#get) | `tasks.get(key)` | same-name | 1 | same name and meaning; also Map.get | N-C09-02 | keep |  |
| FIB-019 | [`FiberMap.hasUnsafe`](../migration/exports/effect/FiberMap.md#hasUnsafe) | `tasks.has(key)` | merged | 1 | one synchronous accessor; Map.has name | N-C09-02, DL-21 | keep |  |
| FIB-020 | [`FiberMap.has`](../migration/exports/effect/FiberMap.md#has) | `tasks.has(key)` | same-name | 1 | same name and meaning; also Map.has | N-C09-02 | keep |  |
| FIB-021 | [`FiberMap.remove`](../migration/exports/effect/FiberMap.md#remove) | `tasks.delete(key, reason?)` → `boolean`, synchronous | rename | 1 | owner Q67: Map naming (`Map.prototype.delete`); aborts the task signal with `reason`, returns whether the key existed | N-C09-02, Q67 | **rename to delete(key, reason?) (decided Q67)** | add `delete(key, reason?)` to TaskMap, no alias (Q23); follow-up [#717](https://github.com/better-effect/effect/issues/717) |
| FIB-022 | [`FiberMap.clear`](../migration/exports/effect/FiberMap.md#clear) | `tasks.abort(reason)` (aborts every child) | rename | 1 | interrupt became a cooperative AbortSignal abort (different semantics); platform verb | N-C09-02, DV-06 | keep |  |
| FIB-023 | [`FiberMap.run`](../migration/exports/effect/FiberMap.md#run) | `tasks.run(key, op, { ifBusy: 'replace' \| 'skip' })` | same-name | 2 | same name and meaning | N-C09-02 | keep |  |
| FIB-024 | [`FiberMap.size`](../migration/exports/effect/FiberMap.md#size) | `tasks.size` | same-name | 1 | same name and meaning; also Map.size | N-C09-02 | keep |  |
| FIB-025 | [`FiberMap.join`](../migration/exports/effect/FiberMap.md#join) | child failure fails the owning `scope` | shape-change | 4 | structured concurrency propagates the first failure; no join | RT-02 | keep |  |
| FIB-026 | [`FiberMap.awaitEmpty`](../migration/exports/effect/FiberMap.md#awaitEmpty) | `tasks.whenEmpty(signal)` | rename | 4 | owner Q66: live emptiness (resolves when zero tasks run, including ones spawned later), as customElements.whenDefined() | N-C09-02, Q66 | **rename to whenEmpty (decided Q66)** | rename `idle()` → `whenEmpty()`, no alias (Q23); follow-up [#716](https://github.com/better-effect/effect/issues/716) |

## effect/FiberSet

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-027 | [`FiberSet.FiberSet`](../migration/exports/effect/FiberSet.md#FiberSet) | `Scope<E, R>` handle (`group`) of `scope(…)` | merged | 2 | a set of children is the scope itself; `Scope` is Effect's word | RT-02, DL-139 | keep |  |
| FIB-028 | [`FiberSet.make`](../migration/exports/effect/FiberSet.md#make) | `scope(body, { onExit: 'abort' })` | merged | 2 | lifetime is the callback; keeps Effect's scope word | CC-05, DL-28, DV-05 | keep |  |
| FIB-029 | [`FiberSet.run`](../migration/exports/effect/FiberSet.md#run) | `group.spawn(op)` | rename | 3 | `run` is the one runner (`run(op, deps)`); Rust's spawn starts a child | DL-27, DL-139 | keep |  |
| FIB-030 | [`FiberSet.size`](../migration/exports/effect/FiberSet.md#size) | `group.size` | same-name | 2 | same name and meaning |  | keep |  |
| FIB-031 | [`FiberSet.join`](../migration/exports/effect/FiberSet.md#join) | `scope(body, { onExit: 'join' })` | shape-change | 2 | method became an option value keeping Effect's word 'join' | DL-28, RT-02 | keep |  |
| FIB-032 | [`FiberSet.awaitEmpty`](../migration/exports/effect/FiberSet.md#awaitEmpty) | leaving a `scope` with `onExit: 'join'` | shape-change | 4 | the scope waits for its children on exit; no separate wait | RT-02, DL-28 | keep |  |

## effect/ManagedRuntime

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-033 | [`ManagedRuntime.ManagedRuntime`](../migration/exports/effect/ManagedRuntime.md#ManagedRuntime) | `wire({…})` wiring (lazy) whose deps are passed to `run` | shape-change | 4 | no runtime object (no fibers); deps are a plain object built by wire | DL-04, DL-32, DV-19 | keep |  |
| FIB-034 | [`ManagedRuntime.make`](../migration/exports/effect/ManagedRuntime.md#make) | `wire({…})` (lazy by default) | shape-change | 4 | built on first use, shared, rebuilt after a failed build | DL-32, DL-61, RT-04 | keep |  |

## effect/RcMap

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-035 | [`RcMap.RcMap`](../migration/exports/effect/RcMap.md#RcMap) | `LeaseMap<K, V, E>` from `leaseMap(…)` (`@better-effect/wire`) | merged | 4 | owner Q68: one resource per key, opened once, shared through leases; closes when the last lease ends and the idle time passes; RcMap, ScopedCache and LayerMap differ only in options | N-C09-04, DL-58, Q68 | **leaseMap / lease(key) (decided Q68)** | rename `keyed` → `leaseMap`, `get` → `lease`, no alias (Q23); follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| FIB-036 | [`RcMap.make`](../migration/exports/effect/RcMap.md#make) | `leaseMap(factory, { idleTtl, capacity })` | shape-change | 4 | owner Q68: one resource per key, opened once, shared through leases; closes when the last lease ends and the idle time passes; RcMap, ScopedCache and LayerMap differ only in options | N-C09-04, DL-58, Q68 | **leaseMap / lease(key) (decided Q68)** | rename `keyed` → `leaseMap`, `get` → `lease`, no alias (Q23); follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| FIB-037 | [`RcMap.get`](../migration/exports/effect/RcMap.md#get) | `conns.lease(key)` | rename | 4 | owner Q68: one resource per key, opened once, shared through leases; closes when the last lease ends and the idle time passes; the caller takes a lease, so the method is `lease` | N-C09-04, DL-110, Q68 | **leaseMap / lease(key) (decided Q68)** | rename `keyed` → `leaseMap`, `get` → `lease`, no alias (Q23); follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| FIB-038 | [`RcMap.getOption`](../migration/exports/effect/RcMap.md#getOption) | `conns.peek(key)` | rename | 4 | `Option` is banned FP vocabulary; `peek` never builds (same word as memo's `peek`) | N-C10-03, CC-08, Q68 | **keep on leaseMap (decided Q68)** | member of the `leaseMap` handle; follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| FIB-039 | [`RcMap.keys`](../migration/exports/effect/RcMap.md#keys) | `conns.keys()` | same-name | 1 | same name and meaning; also Map.keys | N-C10-03, Q68 | **keep on leaseMap (decided Q68)** | member of the `leaseMap` handle; follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| FIB-040 | [`RcMap.invalidate`](../migration/exports/effect/RcMap.md#invalidate) | `conns.invalidate(key)` | same-name | 2 | same name and meaning | N-C09-04, Q68 | **keep on leaseMap (decided Q68)** | member of the `leaseMap` handle; follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| FIB-041 | [`RcMap.has`](../migration/exports/effect/RcMap.md#has) | `conns.has(key)` | same-name | 1 | same name and meaning; also Map.has | N-C10-03, Q68 | **keep on leaseMap (decided Q68)** | member of the `leaseMap` handle; follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| FIB-042 | [`RcMap.touch`](../migration/exports/effect/RcMap.md#touch) | `conns.touch(key)` | same-name | 2 | same name and meaning | N-C10-03, Q68 | **keep on leaseMap (decided Q68)** | member of the `leaseMap` handle; follow-up [#718](https://github.com/better-effect/effect/issues/718) |

## effect/RcRef

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-043 | [`RcRef.RcRef`](../migration/exports/effect/RcRef.md#RcRef) | `Lazy<T, E>` handle from `lazy(…)` (`@better-effect/wire`) | rename | 4 | `Rc` is an abbreviation and `Ref` is FP cell vocabulary; a lazily built shared value | N-C09-05, N-C10-04, DL-58 | keep |  |
| FIB-044 | [`RcRef.make`](../migration/exports/effect/RcRef.md#make) | `lazy(build, { idleTtl })` | shape-change | 4 | bare factory (C1) instead of `make` | N-C09-05, N-C10-04 | keep |  |
| FIB-045 | [`RcRef.get`](../migration/exports/effect/RcRef.md#get) | `handle.lease` (op giving a lease to adopt) | rename | 4 | taking the counted reference is an explicit lease (shape change, DL-110) | N-C09-05, DL-110 | keep |  |
| FIB-046 | [`RcRef.invalidate`](../migration/exports/effect/RcRef.md#invalidate) | `handle.invalidate()` | same-name | 2 | same name and meaning | N-C09-05 | keep |  |

## effect/Resource

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-047 | [`Resource.Resource`](../migration/exports/effect/Resource.md#Resource) | `Lazy<T, E>` handle from `lazy(…)` | rename | 4 | core `Resource<T>` already means value plus release; the auto-refreshing value is a lazy handle | N-C09-05, DL-110 | keep |  |
| FIB-048 | [`Resource.manual`](../migration/exports/effect/Resource.md#manual) | `lazy(build)` | merged | 4 | built on first use, refreshed by hand | N-C09-05 | keep |  |
| FIB-049 | [`Resource.auto`](../migration/exports/effect/Resource.md#auto) | `lazy(build)` plus `repeat(handle.refresh, { delay })` spawned in a scope | shape-change | 4 | the schedule argument became a repeat loop owned by a scope | N-C09-05 | keep |  |
| FIB-050 | [`Resource.get`](../migration/exports/effect/Resource.md#get) | `await use(handle)` (the handle is an op) | shape-change | 4 | the handle is an op and runs like any op | N-C09-05, DL-61 | keep |  |
| FIB-051 | [`Resource.refresh`](../migration/exports/effect/Resource.md#refresh) | `handle.refresh` (op) | same-name | 2 | same name and meaning | N-C09-05 | keep |  |

## effect/Runtime

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-052 | [`Runtime.Teardown`](../migration/exports/effect/Runtime.md#Teardown) | `exitCode` option of `runMain` | shape-change | 1 | a service became an option named like process.exitCode | DV-49, D-25 | keep |  |
| FIB-053 | [`Runtime.InterruptExitCode`](../migration/exports/effect/Runtime.md#InterruptExitCode) | `exitCode` callback of `runMain` (aborted → 130) | shape-change | 1 | an option, not a service; named like process.exitCode | DV-49, D-25 | keep |  |
| FIB-054 | [`Runtime.defaultTeardown`](../migration/exports/effect/Runtime.md#defaultTeardown) | built-in default of `runMain` (`RUN_MAIN_DEFAULTS`) | shape-change | 4 | a named default constant (CC-15) instead of an exported function | CC-15, D-25 | keep |  |

## effect/Scope

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-055 | [`Scope.Scope`](../migration/exports/effect/Scope.md#Scope) | `Scope<E, R>` (concurrency) and `Lease` from `scope()` (resources) | split | 2 | Effect's word kept for the concurrency handle; resources use a DisposableStack-style lease | DL-110, Q-P3-50 | keep |  |
| FIB-056 | [`Scope.addFinalizerExit`](../migration/exports/effect/Scope.md#addFinalizerExit) | `await use(settle(body))`, then cleanup by kind; or `resource` release | shape-change | 4 | outcome-aware cleanup is ordinary code over `settle` | DL-113, B-04 | keep |  |
| FIB-057 | [`Scope.fork`](../migration/exports/effect/Scope.md#fork) | nested `scope(…)` | shape-change | 4 | `fork` is FP vocabulary; child scopes link signals with AbortSignal.any | CC-02, CC-08 | keep |  |
| FIB-058 | [`Scope.forkUnsafe`](../migration/exports/effect/Scope.md#forkUnsafe) | nested `scope(…)` | merged | 4 | `fork` is FP vocabulary; no unsafe variant | DL-21, CC-08 | keep |  |
| FIB-059 | [`Scope.use`](../migration/exports/effect/Scope.md#use) | `scope(body)`, or a block with `await using` | shape-change | 1 | platform `using` gives the block its scope | DV-21 | keep |  |

## effect/ScopedRef

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FIB-060 | [`ScopedRef.ScopedRef`](../migration/exports/effect/ScopedRef.md#ScopedRef) | `Lazy<T, E>` handle from `lazy(…)` | rename | 4 | `Ref` is FP cell vocabulary; a scoped value is a lazy handle | N-C09-05 | keep |  |
| FIB-061 | [`ScopedRef.fromAcquire`](../migration/exports/effect/ScopedRef.md#fromAcquire) | `lazy(build)` | merged | 4 | bare factory (C1); no `from` prefix | N-C09-05, PC-064, DL-58 | keep |  |
| FIB-062 | [`ScopedRef.get`](../migration/exports/effect/ScopedRef.md#get) | `await use(handle)` | shape-change | 4 | the handle is an op and runs like any op | N-C09-05 | keep |  |
| FIB-063 | [`ScopedRef.make`](../migration/exports/effect/ScopedRef.md#make) | `lazy(() => value)` | merged | 4 | bare factory (C1); one constructor | N-C09-05 | keep |  |
| FIB-064 | [`ScopedRef.set`](../migration/exports/effect/ScopedRef.md#set) | change what the factory reads, then `handle.refresh` | shape-change | 4 | no setter; refresh rebuilds and disposes the old value after the swap | N-C09-05 | keep |  |

Inconsistencies found while auditing this group: 12, listed under "fibers-and-resources" in the [inconsistency files](README.md#inconsistencies).
