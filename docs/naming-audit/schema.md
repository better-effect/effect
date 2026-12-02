# Naming audit: Schema and related modules

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

44 rows: keep 44, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 0, other owner decision 0, unclear 0. Kinds: same-name 0, rename 3, shape-change 22, merged 19, split 0.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/Schema

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-001 | [`Schema.SchemaError`](../migration/exports/effect/Schema.md#SchemaError) | `ParseError` (`NamedError` with `{ issues, message }`) | rename | 2 | Effect 3's own name for this failure; `SchemaError` also misreads as a broken schema, which is a defect here (DV-47) | D-32, DL-132, Q-RB-01 | keep |  |
| SCM-002 | [`Schema.isSchemaError`](../migration/exports/effect/Schema.md#isSchemaError) | `error.name === "ParseError"` | shape-change | 4 | guards become a `name` check like every error | CC-01, DL-58 | keep |  |
| SCM-003 | [`Schema.decodeUnknownEffect`](../migration/exports/effect/Schema.md#decodeUnknownEffect) | `decode(schema)(input)` → `Op<A, ParseError>` | merged | 2 | all decode variants collapse into one curried `decode`; keeps Effect's verb | D-10, DL-106, DL-21 | keep |  |
| SCM-004 | [`Schema.decodeEffect`](../migration/exports/effect/Schema.md#decodeEffect) | `decode(schema)(input)` → `Op<A, ParseError>` | merged | 2 | all decode variants collapse into one curried `decode`; keeps Effect's verb | D-10, DL-106, DL-21 | keep |  |
| SCM-005 | [`Schema.decodeUnknownExit`](../migration/exports/effect/Schema.md#decodeUnknownExit) | `run(decode(schema)(input), {})` → `Result` | merged | 2 | `Exit` is banned FP vocabulary; `run` gives a `Result`; survivor keeps Effect's `decode` | D-10, DL-27, DL-21 | keep |  |
| SCM-006 | [`Schema.decodeExit`](../migration/exports/effect/Schema.md#decodeExit) | `run(decode(schema)(input), {})` → `Result` | merged | 2 | `Exit` is banned FP vocabulary; `run` gives a `Result`; survivor keeps Effect's `decode` | D-10, DL-27, DL-21 | keep |  |
| SCM-007 | [`Schema.decodeUnknownOption`](../migration/exports/effect/Schema.md#decodeUnknownOption) | `run(decode(…))` then `r.kind === "ok" ? r.value : undefined` | merged | 2 | `Option` is banned; absent is `undefined`; survivor keeps Effect's `decode` | D-10, DL-21 | keep |  |
| SCM-008 | [`Schema.decodeOption`](../migration/exports/effect/Schema.md#decodeOption) | `run(decode(…))` then `r.kind === "ok" ? r.value : undefined` | merged | 2 | `Option` is banned; absent is `undefined`; survivor keeps Effect's `decode` | D-10, DL-21 | keep |  |
| SCM-009 | [`Schema.decodeUnknownPromise`](../migration/exports/effect/Schema.md#decodeUnknownPromise) | `unwrap(await run(decode(schema)(input), {}))` | merged | 2 | no Promise twin (one way per task); survivor keeps Effect's `decode` | D-10, DL-21, DL-27 | keep |  |
| SCM-010 | [`Schema.decodePromise`](../migration/exports/effect/Schema.md#decodePromise) | `unwrap(await run(decode(schema)(input), {}))` | merged | 2 | no Promise twin (one way per task); survivor keeps Effect's `decode` | D-10, DL-21, DL-27 | keep |  |
| SCM-011 | [`Schema.middlewareDecoding`](../migration/exports/effect/Schema.md#middlewareDecoding) | core combinators on the decode op (`recover`, `mapError`, …) | shape-change | 4 | no decode middleware: the decode op is wrapped like any other op | DL-21 | keep |  |
| SCM-012 | [`Schema.ErrorOptions`](../migration/exports/effect/Schema.md#ErrorOptions) | `ParseError` fields `{ issues, message }` + `formatIssues(issues, options)` | shape-change | 4 | options object becomes the error's fields; formatting is `formatIssues` (migration text formats by hand) | D-32, DL-132 | keep |  |
| SCM-013 | [`Schema.Redacted`](../migration/exports/effect/Schema.md#Redacted) | `redacted(s)` from `@better-effect/config` inside a validator transform | shape-change | 2 | no schema of its own: the config factory keeps Effect's word `Redacted` (bare-noun factory) | PC-118 | keep |  |
| SCM-014 | [`Schema.RedactedFromValue`](../migration/exports/effect/Schema.md#RedactedFromValue) | `redacted(s)` from `@better-effect/config` inside a validator transform | shape-change | 2 | no schema of its own: the config factory keeps Effect's word `Redacted` (bare-noun factory) | PC-118 | keep |  |

## effect/SchemaAST

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-015 | [`SchemaAST.middlewareDecoding`](../migration/exports/effect/SchemaAST.md#middlewareDecoding) | core combinators on the decode op (`recover`, `mapError`, …) | shape-change | 4 | no decode middleware: the decode op is wrapped like any other op | DL-21 | keep |  |

## effect/SchemaParser

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-016 | [`SchemaParser.makeEffect`](../migration/exports/effect/SchemaParser.md#makeEffect) | `decode(schema)(input)` | merged | 2 | constructing a value through its schema is decoding it; survivor keeps Effect's `decode` | D-10, DL-21 | keep |  |
| SCM-017 | [`SchemaParser.makeOption`](../migration/exports/effect/SchemaParser.md#makeOption) | `run(decode(…))` then `r.kind === "ok" ? r.value : undefined` | merged | 2 | `Option` is banned; absent is `undefined`; survivor keeps Effect's `decode` | D-10, DL-21 | keep |  |
| SCM-018 | [`SchemaParser.decodeUnknownEffect`](../migration/exports/effect/SchemaParser.md#decodeUnknownEffect) | `decode(schema)(input)` → `Op<A, ParseError>` | merged | 2 | all decode variants collapse into one curried `decode`; keeps Effect's verb | D-10, DL-106, DL-21 | keep |  |
| SCM-019 | [`SchemaParser.decodeEffect`](../migration/exports/effect/SchemaParser.md#decodeEffect) | `decode(schema)(input)` → `Op<A, ParseError>` | merged | 2 | all decode variants collapse into one curried `decode`; keeps Effect's verb | D-10, DL-106, DL-21 | keep |  |
| SCM-020 | [`SchemaParser.decodeUnknownPromise`](../migration/exports/effect/SchemaParser.md#decodeUnknownPromise) | `unwrap(await run(decode(schema)(input), {}))` | merged | 2 | no Promise twin (one way per task); survivor keeps Effect's `decode` | D-10, DL-21, DL-27 | keep |  |
| SCM-021 | [`SchemaParser.decodePromise`](../migration/exports/effect/SchemaParser.md#decodePromise) | `unwrap(await run(decode(schema)(input), {}))` | merged | 2 | no Promise twin (one way per task); survivor keeps Effect's `decode` | D-10, DL-21, DL-27 | keep |  |
| SCM-022 | [`SchemaParser.decodeUnknownExit`](../migration/exports/effect/SchemaParser.md#decodeUnknownExit) | `run(decode(schema)(input), {})` → `Result` | merged | 2 | `Exit` is banned FP vocabulary; `run` gives a `Result`; survivor keeps Effect's `decode` | D-10, DL-27, DL-21 | keep |  |
| SCM-023 | [`SchemaParser.decodeExit`](../migration/exports/effect/SchemaParser.md#decodeExit) | `run(decode(schema)(input), {})` → `Result` | merged | 2 | `Exit` is banned FP vocabulary; `run` gives a `Result`; survivor keeps Effect's `decode` | D-10, DL-27, DL-21 | keep |  |
| SCM-024 | [`SchemaParser.decodeUnknownOption`](../migration/exports/effect/SchemaParser.md#decodeUnknownOption) | `run(decode(…))` then `r.kind === "ok" ? r.value : undefined` | merged | 2 | `Option` is banned; absent is `undefined`; survivor keeps Effect's `decode` | D-10, DL-21 | keep |  |
| SCM-025 | [`SchemaParser.decodeOption`](../migration/exports/effect/SchemaParser.md#decodeOption) | `run(decode(…))` then `r.kind === "ok" ? r.value : undefined` | merged | 2 | `Option` is banned; absent is `undefined`; survivor keeps Effect's `decode` | D-10, DL-21 | keep |  |
| SCM-026 | [`SchemaParser.Parser`](../migration/exports/effect/SchemaParser.md#Parser) | `Decoder<Out>` type: `(input: unknown) => Op<Out, ParseError>` | rename | 2 | named after Effect's verb `decode` that returns it, pairs with `encode`; type-only | D-10 | keep |  |

## effect/SchemaRepresentation

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-027 | [`SchemaRepresentation.RedactedReviver`](../migration/exports/effect/SchemaRepresentation.md#RedactedReviver) | `redacted(s)` from `@better-effect/config` inside a validator transform | shape-change | 2 | no schema of its own: the config factory keeps Effect's word `Redacted` (bare-noun factory) | PC-118 | keep |  |

## effect/SchemaTransformation

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-028 | [`SchemaTransformation.Middleware`](../migration/exports/effect/SchemaTransformation.md#Middleware) | core combinators on the decode op (`recover`, `mapError`, …) | shape-change | 4 | no decode middleware: the decode op is wrapped like any other op | DL-21 | keep |  |
| SCM-029 | [`SchemaTransformation.Middleware`](../migration/exports/effect/SchemaTransformation.md#Middleware) | core combinators on the decode op (`recover`, `mapError`, …) | shape-change | 4 | no decode middleware: the decode op is wrapped like any other op | DL-21 | keep |  |

## effect/encoding/SchemaBinary

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-030 | [`SchemaBinary.encode`](../migration/exports/effect/encoding/SchemaBinary.md#encode) | `map(values, pack)` from `@better-effect/stream` | shape-change | 2 | binary encoding is a stream `map` with a codec library; `map` is Effect's name | N-C08-05 | keep |  |
| SCM-031 | [`SchemaBinary.decode`](../migration/exports/effect/encoding/SchemaBinary.md#decode) | `mapOp(stream, decode(Msg))` | shape-change | 4 | frames decoded by `mapOp` (Effect→Op type name; `mapEffect` row decides the name) | N-C08-05, Q-C08-10 | keep |  |

## effect/schema/Model

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-032 | [`Model.DateWithNow`](../migration/exports/effect/schema/Model.md#DateWithNow) | one line in the op with `now()` from the op context | shape-change | 1 | an effectful default is plain code; `now()` is the `Date.now` word and follows `fakeClock` | CC-04 | keep |  |
| SCM-033 | [`Model.DateTimeWithNow`](../migration/exports/effect/schema/Model.md#DateTimeWithNow) | one line in the op with `now()` from the op context | shape-change | 1 | an effectful default is plain code; `now()` is the `Date.now` word and follows `fakeClock` | CC-04 | keep |  |
| SCM-034 | [`Model.DateTimeFromDateWithNow`](../migration/exports/effect/schema/Model.md#DateTimeFromDateWithNow) | one line in the op with `now()` from the op context | shape-change | 1 | an effectful default is plain code; `now()` is the `Date.now` word and follows `fakeClock` | CC-04 | keep |  |
| SCM-035 | [`Model.DateTimeFromNumberWithNow`](../migration/exports/effect/schema/Model.md#DateTimeFromNumberWithNow) | one line in the op with `now()` from the op context | shape-change | 1 | an effectful default is plain code; `now()` is the `Date.now` word and follows `fakeClock` | CC-04 | keep |  |

## effect/schema/SchemaCompiler

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-036 | [`SchemaCompiler.DecodeEffect`](../migration/exports/effect/schema/SchemaCompiler.md#DecodeEffect) | `decode(User)` → `Decoder<User>` | rename | 4 | Effect's type name embeds `Effect`; our op type is `Op` | D-10 | keep |  |
| SCM-037 | [`SchemaCompiler.MakeEffect`](../migration/exports/effect/schema/SchemaCompiler.md#MakeEffect) | `decode(User)(fields)` | merged | 2 | construction with full issue reporting is a decode | D-10, DL-21 | keep |  |

## effect/schema/VariantSchema

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-038 | [`VariantSchema.Overrideable`](../migration/exports/effect/schema/VariantSchema.md#Overrideable) | one line in the op with `now()` from the op context | shape-change | 1 | an effectful default is plain code; `now()` is the `Date.now` word and follows `fakeClock` | CC-04 | keep |  |

## effect/sql/SqlModel

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-039 | [`SqlModel.makeResolvers`](../migration/exports/effect/sql/SqlModel.md#makeResolvers) | `batch` over the same queries (`@better-effect/cache`) | shape-change | 4 | resolver factory becomes `batch` loaders written by hand | Q-C28-01 | keep |  |

## effect/sql/SqlSchema

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SCM-040 | [`SqlSchema.findAll`](../migration/exports/effect/sql/SqlSchema.md#findAll) | `query(...)` then `decode(z.array(User))(rows)` | shape-change | 4 | no SQL schema helper: query plus decode, two lines | Q-C08-11 | keep |  |
| SCM-041 | [`SqlSchema.findNonEmpty`](../migration/exports/effect/sql/SqlSchema.md#findNonEmpty) | `decode` + length check returning `fail(new NotFound(...))` | shape-change | 4 | helper becomes plain code; a named `NotFound` replaces the generic error |  | keep |  |
| SCM-042 | [`SqlSchema.void`](../migration/exports/effect/sql/SqlSchema.md#void) | `query(...)` returning `void` | shape-change | 4 | nothing to decode; the op returns `void` |  | keep |  |
| SCM-043 | [`SqlSchema.findOne`](../migration/exports/effect/sql/SqlSchema.md#findOne) | `query(...)` + `undefined` check + `decode(User)(row)` | shape-change | 4 | helper becomes plain code with a typed `NotFound` |  | keep |  |
| SCM-044 | [`SqlSchema.findOneOption`](../migration/exports/effect/sql/SqlSchema.md#findOneOption) | `query(...)` → `User \| undefined` | shape-change | 4 | `Option` is banned; optional is `T \| undefined` |  | keep |  |

Inconsistencies found while auditing this group: 2, listed under "schema" in the [inconsistency files](README.md#inconsistencies).
