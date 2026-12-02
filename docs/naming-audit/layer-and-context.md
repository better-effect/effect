# Naming audit: Layer, Context and Config

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

37 rows: keep 34, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 0, other owner decision 3, unclear 0. Kinds: same-name 1, rename 3, shape-change 18, merged 15, split 0.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/Config

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAY-001 | [`Config.ConfigError`](../migration/exports/effect/Config.md#ConfigError) | `ConfigError` (`@better-effect/config`) | same-name | 2 | same name and meaning (discriminated by `name`) | DL-58 | keep |  |
| LAY-002 | [`Config.Config`](../migration/exports/effect/Config.md#Config) | `config(schema, source)` → `Op<T, ConfigError>` | shape-change | 2 | the op is the config; the factory keeps Effect's noun | DL-58 | keep |  |
| LAY-003 | [`Config.mapEffect`](../migration/exports/effect/Config.md#mapEffect) | `use` the config op in a body, then plain code | shape-change | 4 | FP combinator with the Effect type in its name; sequencing is async/await | DV-13, DL-21 | keep |  |
| LAY-004 | [`Config.schema`](../migration/exports/effect/Config.md#schema) | `config(schema, source)` | merged | 2 | the only constructor; keeps Effect's word |  | keep |  |
| LAY-005 | [`Config.fail`](../migration/exports/effect/Config.md#fail) | `fail(new ConfigError(…))` in an op body | merged | 2 | the body verb keeps Effect's `fail` |  | keep |  |

## effect/ConfigProvider

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAY-006 | [`ConfigProvider.SourceError`](../migration/exports/effect/ConfigProvider.md#SourceError) | `ConfigError` with `cause` | merged | 2 | one error for read and parse failures | D-51 | keep |  |
| LAY-007 | [`ConfigProvider.ConfigProvider`](../migration/exports/effect/ConfigProvider.md#ConfigProvider) | `ConfigSource` type: a record or a `SourceFunction` | rename | 4 | a provider service with lookups became plain data or one function (shape change) | N-C08-04, D-51 | keep |  |
| LAY-008 | [`ConfigProvider.make`](../migration/exports/effect/ConfigProvider.md#make) | a `SourceFunction` `(signal) => record` | shape-change | 4 | a constructor became a plain function the user writes | D-51 | keep |  |
| LAY-009 | [`ConfigProvider.constantCase`](../migration/exports/effect/ConfigProvider.md#constantCase) | `envSource(env, { constantCase: true })` | shape-change | 2 | combinator became an option keeping Effect's name | Q-API-config-01 | keep |  |
| LAY-010 | [`ConfigProvider.nested`](../migration/exports/effect/ConfigProvider.md#nested) | `prefix` option of `envSource` | shape-change | 4 | combinator became an option; `prefix` says what it does to variable names | D-51 | keep |  |
| LAY-011 | [`ConfigProvider.fromEnvRecord`](../migration/exports/effect/ConfigProvider.md#fromEnvRecord) | `envSource(record)` | merged | 4 | bare-noun source factories (C1), `from` prefix dropped; one source for any env record | DL-58, PC-064 | keep |  |
| LAY-012 | [`ConfigProvider.fromEnv`](../migration/exports/effect/ConfigProvider.md#fromEnv) | `envSource()` (default `process.env`) | merged | 4 | bare-noun source factories (C1), `from` prefix dropped | DL-58, PC-064 | keep |  |
| LAY-013 | [`ConfigProvider.fromDir`](../migration/exports/effect/ConfigProvider.md#fromDir) | `dirSource(path)` | shape-change | 4 | bare-noun source factory (C1), `from` prefix dropped | N-C08-04, DL-58 | keep |  |

## effect/Context

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAY-014 | [`Context.Context`](../migration/exports/effect/Context.md#Context) | plain deps object `R` of `Op<A, E, R>`; `Deps<O>` type | shape-change | 4 | no service container (Context and Tag are FP machinery); `deps` is an allowed abbreviation | DV-19, DL-58, CC-03 | keep |  |

## effect/Layer

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAY-015 | [`Layer.Layer`](../migration/exports/effect/Layer.md#Layer) | `wire` factory entry `(deps, ctx) => service` | shape-change | 4 | `Layer` is banned; a factory map is the composition root | DV-18, DV-19, CC-08, CC-03 | keep |  |
| LAY-016 | [`Layer.Services`](../migration/exports/effect/Layer.md#Services) | `Parameters<F>[0]` (or `InputOf<F>` in wire) | shape-change | 1 | TypeScript utility type |  | keep |  |
| LAY-017 | [`Layer.Success`](../migration/exports/effect/Layer.md#Success) | `Awaited<ReturnType<F>>` (or `Wired<F>` in wire) | shape-change | 1 | TypeScript utility type |  | keep |  |
| LAY-018 | [`Layer.build`](../migration/exports/effect/Layer.md#build) | `wire({…})` wiring: an op plus `AsyncDisposable` | shape-change | 4 | building is running the wiring; `await using` disposes | DL-32, DV-18 | keep |  |
| LAY-019 | [`Layer.buildWithScope`](../migration/exports/effect/Layer.md#buildWithScope) | `await using app = wire({…})` in a block or scope | shape-change | 1 | platform `using` ties disposal to the block (LIFO) | DV-21, CC-05 | keep |  |
| LAY-020 | [`Layer.succeed`](../migration/exports/effect/Layer.md#succeed) | `wire({ name: () => value })` | merged | 4 | `succeed` is FP vocabulary; a constant factory | DV-19, CC-08 | keep |  |
| LAY-021 | [`Layer.succeedContext`](../migration/exports/effect/Layer.md#succeedContext) | `wire({ a: () => a, b: () => b })` | merged | 4 | no context bundle; one key per dep | DV-19 | keep |  |
| LAY-022 | [`Layer.sync`](../migration/exports/effect/Layer.md#sync) | `wire({ name: () => make() })` | merged | 4 | no sync/async twins; factories are lazy anyway | DL-21, DV-19 | keep |  |
| LAY-023 | [`Layer.syncContext`](../migration/exports/effect/Layer.md#syncContext) | `wire({ ...infra(), ...repos() })` | merged | 4 | no sync/async twins; one key per dep | DL-21, DV-19 | keep |  |
| LAY-024 | [`Layer.effect`](../migration/exports/effect/Layer.md#effect) | async factory in `wire`; `fail(e)` from the factory context | merged | 4 | the Effect type word means nothing here; factories may be async and fail with typed errors | DL-32, DL-21 | keep |  |
| LAY-025 | [`Layer.effectContext`](../migration/exports/effect/Layer.md#effectContext) | `wire({ ...factories, users: ({ db }) => … })` | merged | 4 | no context bundle; one key per dep | DV-19 | keep |  |
| LAY-026 | [`Layer.effectDiscard`](../migration/exports/effect/Layer.md#effectDiscard) | named `wire` entry whose factory returns nothing | merged | 4 | nothing is anonymous in the map; give the step a key | DV-19 | keep |  |
| LAY-027 | [`Layer.unwrap`](../migration/exports/effect/Layer.md#unwrap) | plain code inside a factory | shape-change | 4 | no nested layer to flatten | DV-19 | keep |  |
| LAY-028 | [`Layer.flatMap`](../migration/exports/effect/Layer.md#flatMap) | plain code inside a factory | merged | 4 | `flatMap` is banned (CC-08); a dynamic choice is ordinary code | CC-08, DL-23 | keep |  |
| LAY-029 | [`Layer.updateService`](../migration/exports/effect/Layer.md#updateService) | override the key with a later spread | shape-change | 4 | the factory map is a plain object; later keys win | DV-19 | keep |  |
| LAY-030 | [`Layer.launch`](../migration/exports/effect/Layer.md#launch) | run the wiring, then wait on the process signal (or `runMain`) | shape-change | 4 | keep-alive is waiting on a signal; no launch helper | DV-19 | keep |  |
| LAY-031 | [`Layer.PartialEffectful`](../migration/exports/effect/Layer.md#PartialEffectful) | `Partial<Port>` input of `fakeDeps` | shape-change | 1 | TypeScript `Partial` | DV-32 | keep |  |
| LAY-032 | [`Layer.mock`](../migration/exports/effect/Layer.md#mock) | `fakeDeps(…)` (`@better-effect/test`) | rename | 4 | 'mock' reads as call-recording to JS testers (vi.fn); this builds a partial stub, named with `fakeClock` | DV-32 | keep |  |

## effect/LayerMap

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAY-033 | [`LayerMap.LayerMap`](../migration/exports/effect/LayerMap.md#LayerMap) | `LeaseMap<K, V, E>` from `leaseMap(…)` | merged | 4 | owner Q68: one resource per key, opened once, shared through leases; closes when the last lease ends and the idle time passes; RcMap, ScopedCache and LayerMap differ only in options | N-C09-04, CC-08, Q68 | **leaseMap / lease(key) (decided Q68)** | rename `keyed` → `leaseMap`, `get` → `lease`, no alias (Q23); follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| LAY-034 | [`LayerMap.make`](../migration/exports/effect/LayerMap.md#make) | `leaseMap((key) => wire({…}), { idleTtl, capacity })` | shape-change | 4 | owner Q68: one resource per key, opened once, shared through leases; closes when the last lease ends and the idle time passes; RcMap, ScopedCache and LayerMap differ only in options | N-C09-04, DL-58, Q68 | **leaseMap / lease(key) (decided Q68)** | rename `keyed` → `leaseMap`, `get` → `lease`, no alias (Q23); follow-up [#718](https://github.com/better-effect/effect/issues/718) |
| LAY-035 | [`LayerMap.fromRecord`](../migration/exports/effect/LayerMap.md#fromRecord) | `leaseMap((key) => table[key]())` | merged | 4 | owner Q68: one resource per key, opened once, shared through leases; closes when the last lease ends and the idle time passes; RcMap, ScopedCache and LayerMap differ only in options | N-C09-04, Q68 | **leaseMap / lease(key) (decided Q68)** | rename `keyed` → `leaseMap`, `get` → `lease`, no alias (Q23); follow-up [#718](https://github.com/better-effect/effect/issues/718) |

## effect/LayerRef

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAY-036 | [`LayerRef.LayerRef`](../migration/exports/effect/LayerRef.md#LayerRef) | `Lazy<T, E>` handle from `lazy(…)` | rename | 4 | `Layer` is banned and `Ref` is FP vocabulary; a lazy handle with refresh and invalidate | N-C09-05, CC-08 | keep |  |
| LAY-037 | [`LayerRef.make`](../migration/exports/effect/LayerRef.md#make) | `lazy(…)` with `refresh` / `invalidate` / `lease` on the handle | shape-change | 4 | bare factory (C1) instead of `make` | N-C09-05 | keep |  |

Inconsistencies found while auditing this group: 5, listed under "layer-and-context" in the [inconsistency files](README.md#inconsistencies).
