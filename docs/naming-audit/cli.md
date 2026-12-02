# Naming audit: CLI

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

56 rows: keep 55, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 1, other owner decision 0, unclear 0. Kinds: same-name 0, rename 0, shape-change 55, merged 1, split 0.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/cli/Argument

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLI-001 | [`Argument.Int`](../migration/exports/effect/cli/Argument.md#Int) | `decode(schema)(arg)` with a zod number + `z.int()` schema | shape-change | 2 | argv is strings; conversion is a schema, read with Effect Schema's `decode`; validator used directly | DL-106, DL-104, DL-05 | keep |  |
| CLI-002 | [`Argument.Finite`](../migration/exports/effect/cli/Argument.md#Finite) | `decode(schema)(arg)` with a zod number schema | shape-change | 2 | same as `Int` without the integer check | DL-106, DL-104, DL-05 | keep |  |
| CLI-003 | [`Argument.Date`](../migration/exports/effect/cli/Argument.md#Date) | `decode(schema)(arg)` with a zod `z.date()` schema | shape-change | 2 | schema converts the string to a `Date` (no native Temporal on the Node 24 floor) | DL-106, DL-104, DL-36 | keep |  |
| CLI-004 | [`Argument.Literals`](../migration/exports/effect/cli/Argument.md#Literals) | `decode(z.enum([...]))(arg)` | shape-change | 2 | a positional choice is a schema enum, read with `decode` | DL-106, DL-104 | keep |  |
| CLI-005 | [`Argument.Redacted`](../migration/exports/effect/cli/Argument.md#Redacted) | `redacted(value)` (`@better-effect/config`) | shape-change | 2 | Effect's `Redacted` name kept as a bare-noun factory (C1) | DL-58, D-50 | keep |  |
| CLI-006 | [`Argument.FileSchema`](../migration/exports/effect/cli/Argument.md#FileSchema) | `readFile` + `JSON.parse` + `decode(schema)(…)` | shape-change | 1 | platform file read and `JSON.parse`, then Effect's `decode` | DL-106, DL-34 | keep |  |
| CLI-007 | [`Argument.withFallbackConfig`](../migration/exports/effect/cli/Argument.md#withFallbackConfig) | `args.x ?? (await use(loadConfig)).x` with `config(schema, source)` | shape-change | 1 | fallback is the platform `??` operator over a config op | DL-34 | keep |  |
| CLI-008 | [`Argument.mapEffect`](../migration/exports/effect/cli/Argument.md#mapEffect) | `await use(op)` at the top of the handler op | shape-change | 4 | no `Effect` type to map over: plain `await use(...)` in the body (different semantics) | DL-21, CC-08 | keep |  |
| CLI-009 | [`Argument.mapTryCatch`](../migration/exports/effect/cli/Argument.md#mapTryCatch) | native `try`/`catch` + `fail(new X(…))` | shape-change | 1 | platform `try`/`catch`; typed failure through `fail` | DL-21 | keep |  |
| CLI-010 | [`Argument.atLeast`](../migration/exports/effect/cli/Argument.md#atLeast) | `z.array(…).check(z.minLength(n))` in the schema | shape-change | 4 | repeat bounds become a schema rule; the validator's own names are used directly | DL-05, DL-104 | keep |  |
| CLI-011 | [`Argument.atMost`](../migration/exports/effect/cli/Argument.md#atMost) | `z.array(…).check(z.maxLength(n))` in the schema | shape-change | 4 | repeat bounds become a schema rule; the validator's own names are used directly | DL-05, DL-104 | keep |  |
| CLI-012 | [`Argument.between`](../migration/exports/effect/cli/Argument.md#between) | `z.array(…).check(z.minLength(a), z.maxLength(b))` | shape-change | 4 | repeat bounds become a schema rule; the validator's own names are used directly | DL-05, DL-104 | keep |  |
| CLI-013 | [`Argument.withSchema`](../migration/exports/effect/cli/Argument.md#withSchema) | `decode(schema)(input)` (`@better-effect/schema`) | shape-change | 2 | parameter-level schema becomes a `decode` call in the handler; Effect Schema's verb | DL-106, Q-RB-01 | keep |  |
| CLI-014 | [`Argument.filter`](../migration/exports/effect/cli/Argument.md#filter) | `if (…) return fail(new X(…))` or `z.refine()` | shape-change | 1 | a plain `if` in the handler; no combinator | DL-21 | keep |  |
| CLI-015 | [`Argument.filterMap`](../migration/exports/effect/cli/Argument.md#filterMap) | function returning `undefined` + `if` + `fail` | shape-change | 1 | plain `if` on `undefined`; `filterMap` is FP vocabulary | DL-21, CC-08 | keep |  |

## effect/cli/CliError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLI-016 | [`CliError.InvalidValue`](../migration/exports/effect/cli/CliError.md#InvalidValue) | `ParseError` (`@better-effect/schema`) | merged | 2 | every conversion failure is the schema's `ParseError`, Effect Schema's own name | DL-132 | keep |  |
| CLI-017 | [`CliError.ValidationError`](../migration/exports/effect/cli/CliError.md#ValidationError) | app-declared `BadInput` NamedError | shape-change | 4 | app-owned class is fine, but the snippet swapped a readable Effect name for a synonym | CC-01, DL-58 | **revert (decided Q51)** | name the snippet class `ValidationError` (app-declared `NamedError`) |

## effect/cli/Command

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLI-018 | [`Command.Error`](../migration/exports/effect/cli/Command.md#Error) | `ErrorOf<typeof op>` | shape-change | 4 | handler errors are the op's declared `E`; `ErrorOf` avoids the global `Error` name | N-C08-03 | keep |  |
| CLI-019 | [`Command.Services`](../migration/exports/effect/cli/Command.md#Services) | app-written deps type (`DeployDeps`) | shape-change | 4 | deps are a plain declared object passed to `run`, not services found by tag (different semantics) | DL-02, DV-12, DL-58 | keep |  |
| CLI-020 | [`Command.validate`](../migration/exports/effect/cli/Command.md#validate) | `if (…) return fail(new X(…))` at the top of the op | shape-change | 1 | cross-field rule is a plain `if` (or one object schema refine) | DL-21 | keep |  |
| CLI-021 | [`Command.provide`](../migration/exports/effect/cli/Command.md#provide) | `wire({...})` at the entry + `runMain(op, deps)` | shape-change | 4 | layers/provide (FP vocabulary) become one deps-building function; nothing attached to a command | DV-19, DL-05 | keep |  |
| CLI-022 | [`Command.provideEffect`](../migration/exports/effect/cli/Command.md#provideEffect) | acquire in the handler op, release with `await using` | shape-change | 1 | platform `await using` for args-dependent deps | CC-05, DV-21 | keep |  |
| CLI-023 | [`Command.provideEffectDiscard`](../migration/exports/effect/cli/Command.md#provideEffectDiscard) | `await use(step)` before the main step | shape-change | 4 | two sequential awaits, no combinator | DL-21 | keep |  |

## effect/cli/Flag

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLI-024 | [`Flag.Int`](../migration/exports/effect/cli/Flag.md#Int) | `decode(schema)(arg)` with a zod number + `z.int()` schema | shape-change | 2 | argv is strings; conversion is a schema, read with Effect Schema's `decode`; validator used directly | DL-106, DL-104, DL-05 | keep |  |
| CLI-025 | [`Flag.Finite`](../migration/exports/effect/cli/Flag.md#Finite) | `decode(schema)(arg)` with a zod number schema | shape-change | 2 | same as `Int` without the integer check | DL-106, DL-104, DL-05 | keep |  |
| CLI-026 | [`Flag.Date`](../migration/exports/effect/cli/Flag.md#Date) | `decode(schema)(arg)` with a zod `z.date()` schema | shape-change | 2 | schema converts the string to a `Date` (no native Temporal on the Node 24 floor) | DL-106, DL-104, DL-36 | keep |  |
| CLI-027 | [`Flag.Redacted`](../migration/exports/effect/cli/Flag.md#Redacted) | `redacted(value)` (`@better-effect/config`) | shape-change | 2 | Effect's `Redacted` name kept as a bare-noun factory (C1) | DL-58, D-50 | keep |  |
| CLI-028 | [`Flag.FileSchema`](../migration/exports/effect/cli/Flag.md#FileSchema) | `readFile` + `JSON.parse` + `decode(schema)(…)` | shape-change | 1 | platform file read and `JSON.parse`, then Effect's `decode` | DL-106, DL-34 | keep |  |
| CLI-029 | [`Flag.withFallbackConfig`](../migration/exports/effect/cli/Flag.md#withFallbackConfig) | `args.x ?? (await use(loadConfig)).x` with `config(schema, source)` | shape-change | 1 | fallback is the platform `??` operator over a config op | DL-34 | keep |  |
| CLI-030 | [`Flag.mapEffect`](../migration/exports/effect/cli/Flag.md#mapEffect) | `await use(op)` at the top of the handler op | shape-change | 4 | no `Effect` type to map over: plain `await use(...)` in the body (different semantics) | DL-21, CC-08 | keep |  |
| CLI-031 | [`Flag.mapTryCatch`](../migration/exports/effect/cli/Flag.md#mapTryCatch) | native `try`/`catch` + `fail(new X(…))` | shape-change | 1 | platform `try`/`catch`; typed failure through `fail` | DL-21 | keep |  |
| CLI-032 | [`Flag.atLeast`](../migration/exports/effect/cli/Flag.md#atLeast) | `z.array(…).check(z.minLength(n))` in the schema | shape-change | 4 | repeat bounds become a schema rule; the validator's own names are used directly | DL-05, DL-104 | keep |  |
| CLI-033 | [`Flag.atMost`](../migration/exports/effect/cli/Flag.md#atMost) | `z.array(…).check(z.maxLength(n))` in the schema | shape-change | 4 | repeat bounds become a schema rule; the validator's own names are used directly | DL-05, DL-104 | keep |  |
| CLI-034 | [`Flag.between`](../migration/exports/effect/cli/Flag.md#between) | `z.array(…).check(z.minLength(a), z.maxLength(b))` | shape-change | 4 | repeat bounds become a schema rule; the validator's own names are used directly | DL-05, DL-104 | keep |  |
| CLI-035 | [`Flag.filterMap`](../migration/exports/effect/cli/Flag.md#filterMap) | function returning `undefined` + `if` + `fail` | shape-change | 1 | plain `if` on `undefined`; `filterMap` is FP vocabulary | DL-21, CC-08 | keep |  |
| CLI-036 | [`Flag.filter`](../migration/exports/effect/cli/Flag.md#filter) | `if (…) return fail(new X(…))` or `z.refine()` | shape-change | 1 | a plain `if` in the handler; no combinator | DL-21 | keep |  |
| CLI-037 | [`Flag.withSchema`](../migration/exports/effect/cli/Flag.md#withSchema) | `decode(schema)(input)` (`@better-effect/schema`) | shape-change | 2 | parameter-level schema becomes a `decode` call in the handler; Effect Schema's verb | DL-106, Q-RB-01 | keep |  |

## effect/cli/GlobalFlag

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLI-038 | [`GlobalFlag.Setting`](../migration/exports/effect/cli/GlobalFlag.md#Setting) | a field of deps (`settings`) | shape-change | 4 | a setting flag is plain data passed in deps, no global-flag service | DL-02, DV-19 | keep |  |

## effect/cli/Param

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLI-039 | [`Param.Int`](../migration/exports/effect/cli/Param.md#Int) | `decode(schema)(arg)` with a zod number + `z.int()` schema | shape-change | 2 | argv is strings; conversion is a schema, read with Effect Schema's `decode`; validator used directly | DL-106, DL-104, DL-05 | keep |  |
| CLI-040 | [`Param.Finite`](../migration/exports/effect/cli/Param.md#Finite) | `decode(schema)(arg)` with a zod number schema | shape-change | 2 | same as `Int` without the integer check | DL-106, DL-104, DL-05 | keep |  |
| CLI-041 | [`Param.Date`](../migration/exports/effect/cli/Param.md#Date) | `decode(schema)(arg)` with a zod `z.date()` schema | shape-change | 2 | schema converts the string to a `Date` (no native Temporal on the Node 24 floor) | DL-106, DL-104, DL-36 | keep |  |
| CLI-042 | [`Param.Redacted`](../migration/exports/effect/cli/Param.md#Redacted) | `redacted(value)` (`@better-effect/config`) | shape-change | 2 | Effect's `Redacted` name kept as a bare-noun factory (C1) | DL-58, D-50 | keep |  |
| CLI-043 | [`Param.FileSchema`](../migration/exports/effect/cli/Param.md#FileSchema) | `readFile` + `JSON.parse` + `decode(schema)(…)` | shape-change | 1 | platform file read and `JSON.parse`, then Effect's `decode` | DL-106, DL-34 | keep |  |
| CLI-044 | [`Param.mapEffect`](../migration/exports/effect/cli/Param.md#mapEffect) | `await use(op)` at the top of the handler op | shape-change | 4 | no `Effect` type to map over: plain `await use(...)` in the body (different semantics) | DL-21, CC-08 | keep |  |
| CLI-045 | [`Param.mapTryCatch`](../migration/exports/effect/cli/Param.md#mapTryCatch) | native `try`/`catch` + `fail(new X(…))` | shape-change | 1 | platform `try`/`catch`; typed failure through `fail` | DL-21 | keep |  |
| CLI-046 | [`Param.withFallbackConfig`](../migration/exports/effect/cli/Param.md#withFallbackConfig) | `args.x ?? (await use(loadConfig)).x` with `config(schema, source)` | shape-change | 1 | fallback is the platform `??` operator over a config op | DL-34 | keep |  |
| CLI-047 | [`Param.VariadicParamOptions`](../migration/exports/effect/cli/Param.md#VariadicParamOptions) | no type; bounds in the schema | shape-change | 4 | variadic bounds are array-length schema rules | DL-104 | keep |  |
| CLI-048 | [`Param.between`](../migration/exports/effect/cli/Param.md#between) | `z.array(…).check(z.minLength(a), z.maxLength(b))` | shape-change | 4 | repeat bounds become a schema rule; the validator's own names are used directly | DL-05, DL-104 | keep |  |
| CLI-049 | [`Param.atMost`](../migration/exports/effect/cli/Param.md#atMost) | `z.array(…).check(z.maxLength(n))` in the schema | shape-change | 4 | repeat bounds become a schema rule; the validator's own names are used directly | DL-05, DL-104 | keep |  |
| CLI-050 | [`Param.atLeast`](../migration/exports/effect/cli/Param.md#atLeast) | `z.array(…).check(z.minLength(n))` in the schema | shape-change | 4 | repeat bounds become a schema rule; the validator's own names are used directly | DL-05, DL-104 | keep |  |
| CLI-051 | [`Param.filterMap`](../migration/exports/effect/cli/Param.md#filterMap) | function returning `undefined` + `if` + `fail` | shape-change | 1 | plain `if` on `undefined`; `filterMap` is FP vocabulary | DL-21, CC-08 | keep |  |
| CLI-052 | [`Param.filter`](../migration/exports/effect/cli/Param.md#filter) | `if (…) return fail(new X(…))` or `z.refine()` | shape-change | 1 | a plain `if` in the handler; no combinator | DL-21 | keep |  |
| CLI-053 | [`Param.withSchema`](../migration/exports/effect/cli/Param.md#withSchema) | `decode(schema)(input)` (`@better-effect/schema`) | shape-change | 2 | parameter-level schema becomes a `decode` call in the handler; Effect Schema's verb | DL-106, Q-RB-01 | keep |  |

## effect/cli/Primitive

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLI-054 | [`Primitive.Redacted`](../migration/exports/effect/cli/Primitive.md#Redacted) | `redacted(value)` (`@better-effect/config`) | shape-change | 2 | Effect's `Redacted` name kept as a bare-noun factory (C1) | DL-58, D-50 | keep |  |
| CLI-055 | [`Primitive.FileSchema`](../migration/exports/effect/cli/Primitive.md#FileSchema) | `readFile` + `JSON.parse` + `decode(schema)(…)` | shape-change | 1 | platform file read and `JSON.parse`, then Effect's `decode` | DL-106, DL-34 | keep |  |

## effect/cli/Prompt

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLI-056 | [`Prompt.run`](../migration/exports/effect/cli/Prompt.md#run) | `airlock({ classify })((signal) => text({ … }))` over clack | shape-change | 4 | prompt library used directly; `airlock` is the one way to bring a promise in | DL-05, DL-29, DV-14 | keep |  |

Inconsistencies found while auditing this group: 3, listed under "cli" in the [inconsistency files](README.md#inconsistencies).
