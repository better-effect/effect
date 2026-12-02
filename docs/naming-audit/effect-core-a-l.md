# Naming audit: Effect module, exports a–l

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

42 rows: keep 39, revert-candidate 3, revert (decided by the owner) 0, unclear 0. Kinds: same-name 2, rename 4, shape-change 28, merged 8, split 0.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/Effect

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EFA-001 | [`Effect.Effect`](../migration/exports/effect/Effect.md#Effect) | `Op<A, E, R>` type | rename | 4 | different semantics: an op is a plain async function with declared errors and deps, not a lazy fiber program; `op` is an allowed abbreviation (C2) | DL-01, DL-02, PC-118 | keep |  |
| EFA-002 | [`Effect.Error`](../migration/exports/effect/Effect.md#Error) | `ErrorOf<typeof op>` type | rename | 4 | platform clash: a bare `Error` export would shadow the global `Error` class | N-C08-03 | keep |  |
| EFA-003 | [`Effect.all`](../migration/exports/effect/Effect.md#all) | `all` | same-name | 1 | same name; matches `Promise.all` (parallel by default, migration writes `concurrency: 1`) | DL-59, DV-10 | keep |  |
| EFA-004 | [`Effect.forEach`](../migration/exports/effect/Effect.md#forEach) | `all(xs.map(f))` | merged | 1 | collapses into `all` over a mapped array, like `Promise.all`; one way per task | DL-59, DL-21 | keep |  |
| EFA-005 | [`Effect.gen`](../migration/exports/effect/Effect.md#gen) | `op<Spec>('name')(async (ctx) => …)` | shape-change | 4 | FP vocabulary (generators); bodies are native async functions named at definition | DV-13, DL-50 | keep |  |
| EFA-006 | [`Effect.fail`](../migration/exports/effect/Effect.md#fail) | `fail` on the op context | same-name | 2 | same name and meaning; now a context function, returned by the body |  | keep |  |
| EFA-007 | [`Effect.failSync`](../migration/exports/effect/Effect.md#failSync) | `fail` (merged) | merged | 2 | no sync/async twins; the surviving name is Effect's `fail` | DL-21 | keep |  |
| EFA-008 | [`Effect.fromResult`](../migration/exports/effect/Effect.md#fromResult) | `if (r.kind !== 'ok') return fail(r.error)` | shape-change | 2 | no lifting helper needed with async/await; surviving name is Effect's `fail` | DL-62 | keep |  |
| EFA-009 | [`Effect.flatMap`](../migration/exports/effect/Effect.md#flatMap) | `await use(sub)` sequencing | shape-change | 4 | banned FP word; native `await` replaces chaining | CC-08, DV-13 | keep |  |
| EFA-010 | [`Effect.flatten`](../migration/exports/effect/Effect.md#flatten) | `await use(await use(outer))` | shape-change | 4 | FP vocabulary; nested ops are unwrapped with `await use` | DV-13 | keep |  |
| EFA-011 | [`Effect.andThen`](../migration/exports/effect/Effect.md#andThen) | `await use(sub)` sequencing | shape-change | 4 | different semantics: native `await` replaces the chaining combinator; no export | DV-13, CC-08 | keep |  |
| EFA-012 | [`Effect.exit`](../migration/exports/effect/Effect.md#exit) | `settle(sub)` | rename | 1 | `Exit` is banned (CC-08); `settle` uses the platform's promise-settled vocabulary (`Promise.allSettled`) | CC-08, DL-91, DL-113 | keep |  |
| EFA-013 | [`Effect.catch`](../migration/exports/effect/Effect.md#catch) | `orElse(sub, handler)` | rename | 3 | `catch` is a reserved word and cannot be imported as a bare binding; Rust's `or_else` has the same meaning |  | keep |  |
| EFA-014 | [`Effect.catchTag`](../migration/exports/effect/Effect.md#catchTag) | `recover(sub, { Name: handler })` | merged | 4 | `Tag` is banned and the discriminant is the platform `name`, not `_tag` (C4); one handler-object form for one or many | CC-08, DL-58, DV-35 | keep |  |
| EFA-015 | [`Effect.catchTags`](../migration/exports/effect/Effect.md#catchTags) | `recover(sub, { Name: handler })` | merged | 4 | `Tag` is banned and the discriminant is `name` (C4); `catchTag`/`catchTags` collapse into one function | CC-08, DL-58, DV-35, DL-21 | keep |  |
| EFA-016 | [`Effect.catchCause`](../migration/exports/effect/Effect.md#catchCause) | `settle(sub)` then branch on `kind` | shape-change | 1 | `Cause` is banned; outcome observed through `settle` (platform settled vocabulary) | CC-08, DL-113, B-04 | keep |  |
| EFA-017 | [`Effect.catchIf`](../migration/exports/effect/Effect.md#catchIf) | `orElse` with a conditional re-fail | merged | 3 | predicate variant folds into `orElse` (Rust `or_else`); one way per task | DL-21 | keep |  |
| EFA-018 | [`Effect.catchFilter`](../migration/exports/effect/Effect.md#catchFilter) | `orElse` with a conditional re-fail | merged | 3 | filter variant folds into `orElse`; one way per task | DL-21 | keep |  |
| EFA-019 | [`Effect.catchCauseIf`](../migration/exports/effect/Effect.md#catchCauseIf) | `settle(sub)` then branch | shape-change | 1 | `Cause` is banned; observed through `settle` | CC-08, DL-113 | keep |  |
| EFA-020 | [`Effect.catchCauseFilter`](../migration/exports/effect/Effect.md#catchCauseFilter) | `settle(sub)` then branch | shape-change | 1 | `Cause` is banned; observed through `settle` | CC-08, DL-113 | keep |  |
| EFA-021 | [`Effect.ignore`](../migration/exports/effect/Effect.md#ignore) | `orElse(sub, () => undefined)` | shape-change | 3 | no separate export: written with `orElse`, one way per task | DL-21 | keep |  |
| EFA-022 | [`Effect.ignoreCause`](../migration/exports/effect/Effect.md#ignoreCause) | `settle(sub)` and drop the outcome | shape-change | 1 | `Cause` is banned; swallowing defects is written out on purpose with `settle` | CC-08, DL-113 | keep |  |
| EFA-023 | [`Effect.firstSuccessOf`](../migration/exports/effect/Effect.md#firstSuccessOf) | nested `orElse` or a loop | shape-change | 3 | no export; sequential fallback written with `orElse` (concurrent first success is `any`) | DL-21, DL-59 | keep |  |
| EFA-024 | [`Effect.delay`](../migration/exports/effect/Effect.md#delay) | `await sleep(ms)` before `use(sub)` | shape-change | 2 | combinator becomes a plain statement with the ambient `sleep` (Effect's own word) | CC-04, DL-08 | keep |  |
| EFA-025 | [`Effect.filter`](../migration/exports/effect/Effect.md#filter) | `Array.prototype.filter` after `all` | shape-change | 1 | platform array method plus `all`; no op-level filter | DL-59 | keep |  |
| EFA-026 | [`Effect.filterMap`](../migration/exports/effect/Effect.md#filterMap) | `all(...)` then `.filter` | shape-change | 1 | platform array methods; no op-level helper |  | keep |  |
| EFA-027 | [`Effect.filterMapEffect`](../migration/exports/effect/Effect.md#filterMapEffect) | `all(...)` then `.filter` | shape-change | 1 | platform array methods; no op-level helper |  | keep |  |
| EFA-028 | [`Effect.isFailure`](../migration/exports/effect/Effect.md#isFailure) | `result.kind !== 'ok'` | shape-change | 4 | shape change: one `Result` type told apart by `kind`; no predicate export | DL-62 | keep |  |
| EFA-029 | [`Effect.isSuccess`](../migration/exports/effect/Effect.md#isSuccess) | `result.kind === 'ok'` | shape-change | 4 | shape change: one `Result` type told apart by `kind`; no predicate export | DL-62 | keep |  |
| EFA-030 | [`Effect.context`](../migration/exports/effect/Effect.md#context) | `deps` on the op context | shape-change | 4 | FP/Effect service-context concept replaced by a declared plain deps object | CC-03, DV-19 | keep |  |
| EFA-031 | [`Effect.contextWith`](../migration/exports/effect/Effect.md#contextWith) | `deps` on the op context | shape-change | 4 | service-context accessor replaced by the declared deps object | CC-03, DV-19 | keep |  |
| EFA-032 | [`Effect.acquireRelease`](../migration/exports/effect/Effect.md#acquireRelease) | `resource(acquire, release)` + `await using` | shape-change | 4 | bare-noun factory (C1) feeding platform `using`; an acquire/release pair is not a noun | PC-118, DV-21, CC-05 | keep |  |
| EFA-033 | [`Effect.cached`](../migration/exports/effect/Effect.md#cached) | `@better-effect/cache` `memo(() => sub)` | shape-change | 4 | memoised handle with invalidate/peek; no written reason why `memo` instead of Effect's readable `cached` | B-02, N-C08-01 | **revert-candidate** | use `cached(op, options)` (participle wrapper like `traced`, PC-103) or record why `memo` |
| EFA-034 | [`Effect.cachedWithTTL`](../migration/exports/effect/Effect.md#cachedWithTTL) | `memo(() => sub, { ttl })` | merged | 4 | TTL variant becomes an option (fine); surviving name `memo` lacks a rule-4 reason over `cached` | B-02 | **revert-candidate** | keep the `ttl` option, name the function `cached` |
| EFA-035 | [`Effect.cachedInvalidateWithTTL`](../migration/exports/effect/Effect.md#cachedInvalidateWithTTL) | `memo(...)` handle `.invalidate()` | merged | 4 | invalidation is a handle method (fine); surviving name `memo` vs readable `cached` unexplained | N-C08-01 | **revert-candidate** | keep `.invalidate()`, name the function `cached` |
| EFA-036 | [`Effect.abortSignal`](../migration/exports/effect/Effect.md#abortSignal) | `signal` on the op context | shape-change | 1 | platform `AbortSignal`, under the platform option name `signal`; a field, not an accessor | CC-02 | keep |  |
| EFA-037 | [`Effect.forkChild`](../migration/exports/effect/Effect.md#forkChild) | `group.spawn(sub)` inside `scope` | shape-change | 3 | `fork` is FP/fiber vocabulary; Rust/tokio `spawn`; children owned by the scope | RT-02, DL-139 | keep |  |
| EFA-038 | [`Effect.forkIn`](../migration/exports/effect/Effect.md#forkIn) | `group.spawn(sub)` on a passed scope handle | shape-change | 3 | `fork` replaced by Rust's `spawn` on an explicit scope handle | RT-02, DL-139 | keep |  |
| EFA-039 | [`Effect.forkScoped`](../migration/exports/effect/Effect.md#forkScoped) | `group.spawn(sub)` inside `scope` | shape-change | 3 | `fork` replaced by `spawn`; no ambient scope | RT-02, DL-139 | keep |  |
| EFA-040 | [`Effect.fnUntraced`](../migration/exports/effect/Effect.md#fnUntraced) | function returning `op('name')(…)` | shape-change | 4 | `fn` is an abbreviation (C2); ops are named at definition and spans come from the name | DL-50, DV-37, PC-118 | keep |  |
| EFA-041 | [`Effect.fn`](../migration/exports/effect/Effect.md#fn) | function returning `op('name')(…)`, `traced` for groups | shape-change | 4 | `fn` is an abbreviation (C2); ops are named at definition, which already gives a span | DL-50, DV-37, DL-68 | keep |  |
| EFA-042 | [`Effect.clockWith`](../migration/exports/effect/Effect.md#clockWith) | `now` / `sleep` on the op context | shape-change | 4 | clock is ambient on the context, overridable per `run`; no accessor combinator | DL-08, CC-04 | keep |  |

Inconsistencies found while auditing this group: 5, listed under "effect-core-a-l" in the [inconsistency files](README.md#inconsistencies).
