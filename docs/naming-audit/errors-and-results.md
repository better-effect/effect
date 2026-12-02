# Naming audit: Cause, Exit, Result and other error and data modules

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

55 rows: keep 53, revert-candidate 1, revert (decided by the owner) 0, unclear 1. Kinds: same-name 2, rename 12, shape-change 19, merged 19, split 3.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/Brand

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ERR-001 | [`Brand.BrandError`](../migration/exports/effect/Brand.md#BrandError) | `ParseError` from `@better-effect/schema` | merged | 2 | one error for every boundary decode; ParseError is Effect's own schema error name | DV-25 | keep |  |
| ERR-002 | [`Brand.make`](../migration/exports/effect/Brand.md#make) | `decode(schema)` with the validator's brand feature | shape-change | 2 | brands come from the Standard Schema validator; `decode` keeps Effect Schema's verb | DV-25 | keep |  |

## effect/Cause

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ERR-003 | [`Cause.isFailReason`](../migration/exports/effect/Cause.md#isFailReason) | `r.kind === 'failure'` on a `settle` Result | shape-change | 4 | Cause is banned; a flat Result kind replaces the predicate, 'failure' keeps the meaning | DV-02, DL-62, CC-08 | keep |  |
| ERR-004 | [`Cause.isDieReason`](../migration/exports/effect/Cause.md#isDieReason) | `r.kind === 'defect'` on a `settle` Result | shape-change | 2 | predicate becomes a kind check; 'defect' is Effect's own word for a die | DV-02, DL-62 | keep |  |
| ERR-005 | [`Cause.isInterruptReason`](../migration/exports/effect/Cause.md#isInterruptReason) | `r.kind === 'aborted'` on a `settle` Result | shape-change | 1 | interrupt became a cooperative AbortSignal abort (different semantics); platform word | DV-06, DL-27 | keep |  |
| ERR-006 | [`Cause.Fail`](../migration/exports/effect/Cause.md#Fail) | `Err<E>` type (`kind: 'failure'`) | rename | 3 | Cause reasons are banned vocabulary; the failure branch is Rust's Err of Result | DL-62, CC-08 | keep |  |
| ERR-007 | [`Cause.fail`](../migration/exports/effect/Cause.md#fail) | `fail(error)` in an op body; `err(error)` for a bare Result | split | 2 | the body verb keeps Effect's `fail`; building a Result value uses `err` (Rust) | DL-62, DL-27 | keep |  |
| ERR-008 | [`Cause.hasInterruptsOnly`](../migration/exports/effect/Cause.md#hasInterruptsOnly) | `r.kind === 'aborted'` | shape-change | 1 | one kind per result, nothing to search; abort is the platform word | DV-02, DV-04 | keep |  |
| ERR-009 | [`Cause.map`](../migration/exports/effect/Cause.md#map) | `mapError(op, f)` | merged | 2 | maps the one typed error at op level; `mapError` is Effect's own name |  | keep |  |
| ERR-010 | [`Cause.squash`](../migration/exports/effect/Cause.md#squash) | fields of the `settle` Result (`error` / `defect` / `reason`) | shape-change | 4 | the result already holds one main ending chosen by precedence, so no squash function | DV-04, DL-46, DL-113 | keep |  |
| ERR-011 | [`Cause.hasFails`](../migration/exports/effect/Cause.md#hasFails) | `r.kind === 'failure'` then `r.error` | merged | 4 | no cause tree to search and no Option (banned FP words); a kind check narrows to the one error | DV-02, DL-62, CC-08 | keep |  |
| ERR-012 | [`Cause.findFail`](../migration/exports/effect/Cause.md#findFail) | `r.kind === 'failure'` then `r.error` | merged | 4 | no cause tree to search and no Option (banned FP words); a kind check narrows to the one error | DV-02, DL-62, CC-08 | keep |  |
| ERR-013 | [`Cause.findError`](../migration/exports/effect/Cause.md#findError) | `r.kind === 'failure'` then `r.error` | merged | 4 | no cause tree to search and no Option (banned FP words); a kind check narrows to the one error | DV-02, DL-62, CC-08 | keep |  |
| ERR-014 | [`Cause.findErrorOption`](../migration/exports/effect/Cause.md#findErrorOption) | `r.kind === 'failure'` then `r.error` | merged | 4 | no cause tree to search and no Option (banned FP words); a kind check narrows to the one error | DV-02, DL-62, CC-08 | keep |  |
| ERR-015 | [`Cause.hasDies`](../migration/exports/effect/Cause.md#hasDies) | `r.kind === 'defect'` then `r.defect` | merged | 2 | no tree to search; the field keeps Effect's own word 'defect' | DV-02, DV-03, DL-27 | keep |  |
| ERR-016 | [`Cause.findDie`](../migration/exports/effect/Cause.md#findDie) | `r.kind === 'defect'` then `r.defect` | merged | 2 | no tree to search; the field keeps Effect's own word 'defect' | DV-02, DV-03, DL-27 | keep |  |
| ERR-017 | [`Cause.findDefect`](../migration/exports/effect/Cause.md#findDefect) | `r.kind === 'defect'` then `r.defect` | merged | 2 | no tree to search; the field keeps Effect's own word 'defect' | DV-02, DV-03, DL-27 | keep |  |
| ERR-018 | [`Cause.hasInterrupts`](../migration/exports/effect/Cause.md#hasInterrupts) | `r.kind === 'aborted'` then `r.reason` | merged | 1 | interruption became an AbortSignal abort (cooperative); `reason` is signal.reason | DV-06, DL-27 | keep |  |
| ERR-019 | [`Cause.findInterrupt`](../migration/exports/effect/Cause.md#findInterrupt) | `r.kind === 'aborted'` then `r.reason` | merged | 1 | interruption became an AbortSignal abort (cooperative); `reason` is signal.reason | DV-06, DL-27 | keep |  |
| ERR-020 | [`Cause.YieldableError`](../migration/exports/effect/Cause.md#YieldableError) | `NamedError('X')<{…}>` classes passed to `fail` | rename | 4 | errors are returned through `fail`, never yielded (no generators); the name says `name` is the discriminant | DL-123, DL-58, DV-13 | keep |  |
| ERR-021 | [`Cause.isExceededCapacityError`](../migration/exports/effect/Cause.md#isExceededCapacityError) | `channel` `send` / `trySend` give `false` (no error class) | shape-change | 4 | a refused send is a boolean return value, not an error; channels are always bounded | DV-44, DL-109 | keep |  |
| ERR-022 | [`Cause.ExceededCapacityErrorTypeId`](../migration/exports/effect/Cause.md#ExceededCapacityErrorTypeId) | `channel` `send` / `trySend` give `false` (no error class) | shape-change | 4 | no error class, so no type id | DV-44, DL-109 | keep |  |
| ERR-023 | [`Cause.ExceededCapacityError`](../migration/exports/effect/Cause.md#ExceededCapacityError) | `channel` `send` / `trySend` give `false` (no error class) | shape-change | 4 | a refused send is a boolean return value, not an error; channels are always bounded | DV-44, DL-109 | keep |  |

## effect/Data

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ERR-024 | [`Data.TaggedError`](../migration/exports/effect/Data.md#TaggedError) | `NamedError('X')<{…}>` | rename | 4 | `Tag` is banned (CC-08) and the discriminant moved from `_tag` to the platform `name` (C4) | DL-123, DL-58, DV-35, CC-08 | keep |  |

## effect/ErrorReporter

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ERR-025 | [`ErrorReporter.report`](../migration/exports/effect/ErrorReporter.md#report) | `traced(name, op)` span record, or a direct call to your tracker | shape-change | 4 | no reporter registry; reporting policy sits at the edge (spans, process-main) | DV-49, DL-135 | keep |  |

## effect/Exit

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ERR-026 | [`Exit.Exit`](../migration/exports/effect/Exit.md#Exit) | `Result<A, E>` type (four kinds) | rename | 3 | `Exit` is banned (CC-08); Rust's Result names the outcome union | DL-62, DV-02, CC-08 | keep |  |
| ERR-027 | [`Exit.Success`](../migration/exports/effect/Exit.md#Success) | `Ok<A>` type (`kind: 'ok'`) | rename | 3 | Exit family is banned; `Ok` pairs with `ok()` and the `ok` kind (Rust) | DL-62 | keep |  |
| ERR-028 | [`Exit.Failure`](../migration/exports/effect/Exit.md#Failure) | `Err<E>` plus the `defect` / `aborted` kinds of `Result` | split | 3 | a Cause-carrying failure splits into typed failure, defect and abort kinds (no Cause inside) | DL-27, DL-62 | keep |  |
| ERR-029 | [`Exit.succeed`](../migration/exports/effect/Exit.md#succeed) | `ok(value)` | rename | 3 | `succeed` is FP vocabulary; Rust's Ok | DL-62, DL-91 | keep |  |
| ERR-030 | [`Exit.fail`](../migration/exports/effect/Exit.md#fail) | `err(error)`; `fail(error)` inside an op body | split | 3 | body `fail` ends the run (never returns); building a value needs another name, Rust's Err | DL-62, DL-91 | keep |  |
| ERR-031 | [`Exit.void`](../migration/exports/effect/Exit.md#void) | `ok(undefined)` | merged | 3 | no separate constant (one way per task) | DL-21, DL-62 | keep |  |
| ERR-032 | [`Exit.isSuccess`](../migration/exports/effect/Exit.md#isSuccess) | `r.kind === 'ok'` | shape-change | 4 | predicate replaced by a discriminant check on plain data (one way per task) | DL-62, DL-21 | keep |  |
| ERR-033 | [`Exit.isFailure`](../migration/exports/effect/Exit.md#isFailure) | `r.kind !== 'ok'` | shape-change | 4 | predicate replaced by a discriminant check on plain data (one way per task) | DL-62, DL-21 | keep |  |
| ERR-034 | [`Exit.hasFails`](../migration/exports/effect/Exit.md#hasFails) | `r.kind === 'failure'` | merged | 4 | one kind per result, no tree to search | DV-02, DL-62 | keep |  |
| ERR-035 | [`Exit.hasDies`](../migration/exports/effect/Exit.md#hasDies) | `r.kind === 'defect'` | merged | 2 | one kind per result; keeps Effect's word 'defect' | DV-02, DL-62 | keep |  |
| ERR-036 | [`Exit.hasInterrupts`](../migration/exports/effect/Exit.md#hasInterrupts) | `r.kind === 'aborted'` | merged | 1 | interruption became an AbortSignal abort; platform word | DV-06, DL-27 | keep |  |
| ERR-037 | [`Exit.findDefect`](../migration/exports/effect/Exit.md#findDefect) | `r.defect` when `r.kind === 'defect'` | shape-change | 2 | a field read replaces the finder; keeps Effect's word | DV-02 | keep |  |

## effect/Filter

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ERR-038 | [`Filter.FilterEffect`](../migration/exports/effect/Filter.md#FilterEffect) | plain `(x) => Op<B, E, R>` function type | shape-change | 4 | no separate effectful-filter type; a function returning an op |  | keep |  |
| ERR-039 | [`Filter.tagged`](../migration/exports/effect/Filter.md#tagged) | `recover(op, { Name: handler })` or `x.name === 'Name'` | shape-change | 4 | `Tag` is banned; failures are matched by the platform `name` field | DL-58, DV-35, CC-08 | keep |  |
| ERR-040 | [`Filter.toResult`](../migration/exports/effect/Filter.md#toResult) | `ok(value)` / `err(input)` built by hand | shape-change | 3 | Result is the one two-way carrier, built with the Rust-named constructors | DL-62 | keep |  |

## effect/PlatformError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ERR-041 | [`PlatformError.PlatformError`](../migration/exports/effect/PlatformError.md#PlatformError) | app-defined `NamedError` class (e.g. `FsError`) made in `airlock` classify | shape-change | 4 | no platform package; one flat class per failure instead of a wrapper holding a reason | DV-30, DL-05, DL-58 | keep |  |

## effect/Redacted

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ERR-042 | [`Redacted.Redacted`](../migration/exports/effect/Redacted.md#Redacted) | `Redacted<T>` type (`@better-effect/config`) | same-name | 2 | same name and meaning | D-50 | keep |  |
| ERR-043 | [`Redacted.make`](../migration/exports/effect/Redacted.md#make) | `redacted(value, { label })` | shape-change | 4 | flat factory named after what it returns (C1) instead of a namespaced `make` | DL-58, PC-118, D-50 | keep |  |
| ERR-044 | [`Redacted.value`](../migration/exports/effect/Redacted.md#value) | `reveal(secret)` | rename | 4 | flat exports lose the `Redacted.` prefix and a bare `value()` says nothing; a verb marks the one greppable leak point | D-50, PC-103 | keep |  |

## effect/Result

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ERR-045 | [`Result.Result`](../migration/exports/effect/Result.md#Result) | `Result<A, E>` from `@better-effect/core` | same-name | 2 | same name (also Rust); adds defect and aborted kinds | DL-62 | keep |  |
| ERR-046 | [`Result.Failure`](../migration/exports/effect/Result.md#Failure) | `Err<E>` type (`kind: 'failure'`) | rename | 3 | chosen to pair with `err()` (Rust), but the kind literal stays 'failure', Effect's word | DL-62 | _unclear_ | Pick one word: `Err<E>` (Rust, matches `err()`) or `Failure<E>` (Effect, matches `kind: 'failure'`); today type and kind disagree |
| ERR-047 | [`Result.Success`](../migration/exports/effect/Result.md#Success) | `Ok<A>` type (`kind: 'ok'`) | rename | 3 | pairs with `ok()` and the `ok` kind (Rust family) | DL-62 | keep |  |
| ERR-048 | [`Result.succeed`](../migration/exports/effect/Result.md#succeed) | `ok(value)` | rename | 3 | `succeed` is FP vocabulary; Rust's Ok | DL-62, DL-91 | keep |  |
| ERR-049 | [`Result.fail`](../migration/exports/effect/Result.md#fail) | `err(error)` | rename | 3 | `fail` already names the body verb that ends a run; Rust's Err builds the value | DL-62, DL-91 | keep |  |
| ERR-050 | [`Result.void`](../migration/exports/effect/Result.md#void) | `ok(undefined)` | merged | 3 | no separate constant (one way per task) | DL-21, DL-62 | keep |  |
| ERR-051 | [`Result.failVoid`](../migration/exports/effect/Result.md#failVoid) | `err(undefined)` | merged | 3 | no separate constant (one way per task) | DL-21, DL-62 | keep |  |
| ERR-052 | [`Result.getOrThrow`](../migration/exports/effect/Result.md#getOrThrow) | `unwrap(result)` | rename | 3 | Rust name chosen, but Effect's `getOrThrow` is readable and means the same (value or throw); no rule-4 reason recorded | DL-62, DV-36 | **revert-candidate** | use `getOrThrow(result)` (rule 2 comes before rule 3); keep lint `unwrap-at-edges` under the new name |
| ERR-053 | [`Result.succeedNone`](../migration/exports/effect/Result.md#succeedNone) | `ok(undefined)` | merged | 3 | `Option` is banned; the empty success is `ok(undefined)` | DL-62, CC-08 | keep |  |
| ERR-054 | [`Result.succeedSome`](../migration/exports/effect/Result.md#succeedSome) | `ok(value)` | merged | 3 | `Option` is banned; a present value is a plain `ok(value)` | DL-62, CC-08 | keep |  |

## effect/Types

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ERR-055 | [`Types.Concurrency`](../migration/exports/effect/Types.md#Concurrency) | option `concurrency` of `all` / `allSettled` | shape-change | 2 | type becomes an option keeping Effect's word and `'unbounded'`; no `'inherit'` | DL-59, DV-10 | keep |  |

Inconsistencies found while auditing this group: 10, listed under "errors-and-results" in the [inconsistency files](README.md#inconsistencies).
