/**
 * @better-effect/schema — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a
 * recommended answer from R5 (reconcile/R5-decision-list.md) or a question added
 * by this spec (Q-API-schema-nn, schema.md §8). Nothing marked ⚑ is decided.
 * Clean room (ST-46): written from the better-effect design docs, the conversion
 * ledgers and the behaviour spec only.
 * Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 4 (proposed budget ≤ 5, Q-API-schema-05). Type-only exports
 * do not count (⚑ D-36).
 *
 * The package adapts a standard (DL-03): it consumes any Standard Schema v1
 * validator and never builds, compiles, introspects or encodes schemas.
 */

import type { Op, NamedError } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. The Standard Schema contract, as far as this package reads it
// ─────────────────────────────────────────────────────────────────────────────
//
// Own structural declarations (zero dependencies, C-04). They are a subset of the
// published Standard Schema v1 and Standard JSON Schema v1 interfaces
// (`@standard-schema/spec`, MIT), so every compliant validator is assignable.
// ⚑ Q-API-schema-04 (own declarations vs a types-only dependency; recommended here, not decided).

/** A path segment as a validator may report it: a plain key, or an object holding the key. */
export type StandardPathSegment = PropertyKey | { readonly key: PropertyKey };

/** One problem as a validator reports it. Validators may add fields; this package reads only these two. */
export interface StandardIssue {
  readonly message: string;
  readonly path?: readonly StandardPathSegment[] | undefined;
}

/** What `validate` returns: the output value, or a non-empty list of issues. */
export type StandardResult<Out> =
  | { readonly value: Out; readonly issues?: undefined }
  | { readonly issues: readonly StandardIssue[] };

/**
 * Any Standard Schema v1 validator (valibot, Zod 4, ArkType, …).
 * Recognised at run time by the marker only: `schema['~standard'].validate` is a function
 * (never by class, constructor, vendor or package copy).
 */
export interface StandardSchema<In = unknown, Out = In> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardResult<Out> | Promise<StandardResult<Out>>;
    readonly types?: { readonly input: In; readonly output: Out } | undefined;
  };
}

/** Options a Standard JSON Schema converter receives. `libraryOptions` is passed through untouched. */
export interface StandardJsonSchemaOptions {
  readonly target: string;
  readonly libraryOptions?: Record<string, unknown> | undefined;
}

/**
 * A validator that also implements the Standard JSON Schema v1 interface
 * (for valibot: `toStandardJsonSchema(schema)` from `@valibot/to-json-schema`; Zod 4.2+ and
 * ArkType 2.1.28+ natively). The same object works with `decode` and `jsonSchema`.
 */
export interface StandardJsonSchema<In = unknown, Out = In> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly types?: { readonly input: In; readonly output: Out } | undefined;
    readonly jsonSchema: {
      readonly input: (options: StandardJsonSchemaOptions) => Record<string, unknown>;
      readonly output: (options: StandardJsonSchemaOptions) => Record<string, unknown>;
    };
  };
}

/** Input type of a validator (what it accepts before transforms). */
export type InferInput<S extends StandardSchema | StandardJsonSchema> = NonNullable<S["~standard"]["types"]>["input"];

/** Output type of a validator (what `decode` resolves to). */
export type InferOutput<S extends StandardSchema | StandardJsonSchema> = NonNullable<S["~standard"]["types"]>["output"];

// ─────────────────────────────────────────────────────────────────────────────
// 2. ParseError and its issues
// ─────────────────────────────────────────────────────────────────────────────

/**
 * One problem in a `ParseError`: the validator's message and the key path from the root.
 *
 * - `message` is the validator's text, unchanged (custom messages set in the schema win).
 * - `path` is a fresh array of plain keys: property names as strings, array positions as
 *   numbers, symbols as symbols. Segments of the `{ key }` form are unwrapped. `[]` is the root
 *   (the validator gave no path or an empty one).
 * - No other field: the rejected input, `received`, `expected` and vendor fields are never copied.
 *
 * ⚑ D-32 / Q-RB-01, Q-B-schema01-03 (recommended, not decided). Path always present: Q-API-schema-06.
 */
export interface Issue {
  readonly message: string;
  readonly path: readonly PropertyKey[];
}

/**
 * The typed failure of `decode`: `{ name: 'ParseError', issues, message }`.
 *
 * - A `NamedError` failure like any other (core): an `Error`, `name === 'ParseError'`,
 *   `String(e) === 'ParseError: ' + e.message`, stack captured like every `NamedError`
 *   (⚑ D-61 / Q-B-coreother02-04; differs from the batch assumption of Q-B-schema03-02).
 * - `issues`: every issue the validator reported, in its order, never empty when made by `decode`.
 * - `message`: `formatIssues(issues)` — one line per issue, `path: message`.
 * - Wire form (`toJSON`, core): `{ name: 'ParseError', issues, message }` (⚑ D-24).
 * - Recognise it by `e.name === 'ParseError'`, never by `instanceof` (two installed copies, B-Schema-schema01-01).
 * - Applications may build one (tests, recipes): `new ParseError({ issues, message: formatIssues(issues) })`.
 *
 * ⚑ D-32 / Q-RB-01 (name and fields; decided 1 Dec late, DL-132; rejected input never appears in issues or messages by default, `formatIssues(issues, { includeInput: true })` opts in; a validator that throws is a defect).
 */
export declare class ParseError extends Error implements NamedError<"ParseError"> {
  constructor(fields: { readonly issues: readonly Issue[]; readonly message: string });
  readonly name: "ParseError";
  readonly issues: readonly Issue[];
  readonly message: string;
  toJSON(): { readonly name: "ParseError"; readonly [field: string]: unknown };
}

/** Options of `formatIssues`. Showing input needs the input: `includeInput: true` requires `input`. */
export type FormatIssuesOptions =
  | { readonly includeInput?: false }
  | {
      /** Append `, got <value>` to each issue whose path leads to a value in `input`. */
      readonly includeInput: true;
      /** The value that was decoded (issues never carry it). */
      readonly input: unknown;
    };

/**
 * Formats issues as text, one line per issue joined with `\n`.
 *
 * - Line: `<path>: <message>`; the path joins keys with `.`, symbols as `Symbol(desc)`;
 *   no prefix and no colon for a root issue. An empty list gives `''`.
 * - Default: the rejected input is never printed (secrets, D-50).
 * - `includeInput: true`: walks each path into `input` through own properties only; when the
 *   last key is present, appends `, got <value>` (a bounded, never-throwing rendering; a
 *   `redacted` value prints its placeholder); when it is absent, nothing is appended.
 * - Never throws (getters that throw print as `<unreadable>`); reads each path once.
 * - Text written by the validator into `message` is passed through as is (caveat: some
 *   validators echo the input there; see schema.md §9 BP-02).
 *
 * ⚑ D-32 / Q-B-coreother02-13, Q-B-schema05-02 (recommended / batch assumption, not decided).
 */
export declare function formatIssues(issues: readonly Issue[], options?: FormatIssuesOptions): string;

// ─────────────────────────────────────────────────────────────────────────────
// 3. decode
// ─────────────────────────────────────────────────────────────────────────────

/** What `decode(schema)` returns: a reusable function from untrusted input to an op. */
export type Decoder<Out> = (input: unknown) => Op<Out, ParseError, {}>;

/**
 * Adapts a Standard Schema validator to an op (G1 "Schema", G2 §5.1).
 *
 *     const user = await use(decode(User)(await req.json()));
 *
 * Call shape: curried (⚑ D-10 / Q-P03-03, recommended, not decided).
 * - `decode(schema)` checks the marker and throws `TypeError` at once if `schema` is not a
 *   Standard Schema validator. It calls nothing else and keeps no cache.
 * - `decode(schema)(input)` builds the op; it reads nothing from `input` and never throws.
 * - Running the op calls `schema['~standard'].validate(input)` exactly once (looked up at run
 *   time), awaits it if it returns a promise, and:
 *   - value → `ok` with the validator's output, the same reference, nothing added or removed;
 *   - issues → typed failure `ParseError` (all issues, validator order, copied as `Issue`);
 *   - a synchronous throw or a rejection → defect with that same value (⚑ D-32 / Q-U-P03-04).
 * - Cancellation: if the run's signal is already aborted, `validate` is not called; while an
 *   async `validate` is pending the op races the signal and ends `aborted` at once; the late
 *   result is ignored (⚑ D-32 / Q-B-schema01-04).
 * - No per-call options: abort-early, unknown-key policy and concurrency of async children are
 *   chosen in the schema (⚑ D-32 / Q-B-coreother01-13).
 * - Never generates code (no `eval`, no `new Function`).
 * - Deps: none (`{}`); the op runs under any parent.
 */
export declare function decode<S extends StandardSchema>(schema: S): Decoder<InferOutput<S>>;

/**
 * The other direction: `encode(schema)(value)` turns a domain value into its wire form with the
 * schema's own encoder (D-07 decided 1 Dec, DL-104). Curried like `decode`. One schema serves
 * both directions through a `z.codec`; a Valibot project (only when Valibot is already installed)
 * passes a small `codec(schema, encodeFn)` pair. Returns an op: the encoded value, or a typed
 * `ParseError` when the value does not satisfy the schema.
 */
export declare function encode<I, O>(schema: EncodableSchema<I, O>): (value: O) => Op<I, ParseError, {}>;

/** A schema that can encode: a Zod 4 codec, or a pair made with `codec`. */
export interface EncodableSchema<I, O> extends StandardSchema<I, O> {
  readonly "~encode"?: (value: O) => I;
}

/** Pairs a decode-only Standard Schema with an encode function (Valibot projects, DL-104). */
export declare function codec<S extends StandardSchema, I>(schema: S, encode: (value: InferOutput<S>) => I): EncodableSchema<I, InferOutput<S>>;

// ─────────────────────────────────────────────────────────────────────────────
// 4. jsonSchema
// ─────────────────────────────────────────────────────────────────────────────

/** JSON Schema dialects this package promises (⚑ D-33 / Q-B-coreother03-03, decided 1 Dec late, DL-133). */
export type JsonSchemaTarget = "draft-2020-12" | "draft-07";

/** Options of `jsonSchema`. */
export interface JsonSchemaOptions {
  /** Dialect. Default `'draft-2020-12'`. */
  readonly target?: JsonSchemaTarget;
  /**
   * Which side of a transforming schema to describe. Default `'input'`: the wire form a client
   * sends (⚑ Q-B-schema02-02, Q-B-http03-04; option name `io` is a batch assumption, Q-API-schema-07).
   */
  readonly io?: "input" | "output";
  /**
   * `false` (default): permissive. The result never rejects a value the validator accepts; if the
   * converter cannot express the schema, the result degrades to the permissive document and
   * `onDegrade` is told why. `true`: converter errors propagate unchanged, and every object
   * schema without an explicit unknown-key rule is closed (`additionalProperties: false`).
   * ⚑ D-33 / Q-B-schema01-05, Q-B-coreother03-04 (decided 1 Dec late, DL-133).
   */
  readonly strict?: boolean;
  /** Passed through to the converter as Standard JSON Schema `libraryOptions` (vendor-specific). */
  readonly libraryOptions?: Record<string, unknown>;
  /** Called once, synchronously, with the converter's error when the default mode degrades. */
  readonly onDegrade?: (cause: unknown) => void;
}

/** A JSON Schema document: plain JSON data with `$schema` naming the dialect. */
export type JsonSchemaDocument = { readonly $schema: string; readonly [keyword: string]: unknown };

/**
 * Reads the JSON Schema a validator provides through the Standard JSON Schema v1 interface
 * (a thin reader, ⚑ D-33 option a: no converter of our own). For OpenAPI documents, AI tool
 * inputs and MCP tools.
 *
 * - Calls `schema['~standard'].jsonSchema[io]({ target, libraryOptions })` once.
 * - No `jsonSchema` interface on the object: `TypeError` naming the vendor, in both modes
 *   (never a silent `{}`). An unsupported `target` at run time: `TypeError`.
 * - The converter throws: default → returns `{ $schema }` (accepts every value) and calls
 *   `onDegrade(error)`; `strict: true` → rethrows the same error object.
 * - Result: a fresh, JSON-safe copy (own enumerable keys only; `__proto__` kept as a data key;
 *   functions, `undefined`, symbols, bigints and cyclic references dropped key by key); `$schema`
 *   set to the dialect URI when the converter left it out. Neither the schema nor the
 *   converter's returned object is modified.
 * - Synchronous; build-time call: failures are thrown (defects), never typed failures.
 */
export declare function jsonSchema(schema: StandardJsonSchema, options?: JsonSchemaOptions): JsonSchemaDocument;
