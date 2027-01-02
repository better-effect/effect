/**
 * @better-effect/config — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended answer
 * from R5 (reconcile/R5-decision-list.md) or a question added by this spec (Q-API-config-nn,
 * config.md §8). Nothing marked ⚑ is decided.
 * Clean room (ST-46): written from the better-effect design docs, the conversion ledgers and the
 * behaviour spec only. Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 9 — `config`, `ConfigError`, `envSource` (root); `dirSource`, `jsonSource`
 * (subpath `@better-effect/config/fs`, they read files); `redacted`, `reveal`, `isRedacted`,
 * `secret` (⚑ D-50). Type-only exports do not count (⚑ D-36).
 *
 * The package adds no parsing rules of its own (DL-03): value shapes, coercions and defaults are
 * the validator's. It reads a source, makes a safe copy, validates it, and reports problems.
 *
 * In the spec the imports below read `from "@better-effect/core"` and `from "@better-effect/schema"`.
 */

import type { Op, NamedError } from "./core.js";
import type { InferInput, InferOutput, Issue, StandardSchema } from "./schema.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Sources
// ─────────────────────────────────────────────────────────────────────────────

/** A loaded configuration record: string keys, any values (nested objects and arrays allowed). */
export type ConfigRecord = { readonly [key: string]: unknown };

/**
 * A source that is read when the config op runs. Called exactly once per run with the run's
 * signal; may return the record or a promise of it.
 *
 * - Returning or throwing a `ConfigError` fails the run with that same error.
 * - Throwing or rejecting with anything else fails the run with a `ConfigError` whose `cause`
 *   is that value (same reference) (⚑ D-51 / Q-B-coreother01-02).
 * - `keyOf(path)` (optional) names what the source looked up for a logical path (an environment
 *   variable, a file); `config` copies it into `issue.key` (⚑ D-51 / Q-B-coreother01-08).
 */
export interface SourceFunction {
  (signal: AbortSignal): ConfigRecord | ConfigError | PromiseLike<ConfigRecord | ConfigError>;
  readonly keyOf?: (path: readonly PropertyKey[]) => string | undefined;
}

/**
 * The second argument of `config`: a plain record (a literal, a parsed file, `process.env`) or a
 * `SourceFunction`. A plain record is passed through as is: `undefined` is absence; `""`, `null`,
 * numbers, booleans and bigints reach the validator unchanged (no conversion to text).
 */
export type ConfigSource = ConfigRecord | SourceFunction;

/** An environment-like record: variable names to text (unset variables may read `undefined`). */
export type EnvRecord = { readonly [name: string]: string | undefined };

/**
 * Options of `envSource` (⚑ D-51 / Q-B-coreother01-06..09, recommended, not decided).
 * Default: flat (each variable name is one key, verbatim).
 */
export interface EnvSourceOptions {
  /**
   * Only variables whose name starts with `prefix` followed by the separator (or `_` in flat mode)
   * are visible, with that part removed. Several levels are one prefix: `"APP_DATABASE"`.
   */
  readonly prefix?: string;
  /**
   * Nesting: each `separator`-delimited segment is one object level, to any depth. Sibling names
   * whose last segment is a canonical array index (`A_0`, `A_1`) form a list. Conflicts (`A` and
   * `A_B` both set), empty segments and index gaps fail with a `ConfigError` naming the variables.
   */
  readonly separator?: string;
  /**
   * Maps `CONSTANT_CASE` names to camelCase keys (`DATABASE_HOST` → `databaseHost`), per segment
   * in separator mode. ⚑ Q-API-config-01 (direction of the mapping; not decided).
   */
  readonly constantCase?: boolean;
  /** Keep empty strings (`""`) as values. Default `false`: an empty variable is absent (⚑ D-51 / Q-B-coreother01-01). */
  readonly keepEmpty?: boolean;
}

/**
 * Reads an environment record. The record is read once at the start of each run (one consistent
 * snapshot per run, ⚑ D-51 / Q-B-coreother01-09). Default record: `process.env` where it exists,
 * else an empty record (Workers: pass the `env` bindings; Deno: `Deno.env.toObject()`).
 * Keys whose value is `undefined` are absent; the text `"undefined"` is never produced.
 * A `.env` file is read by the platform: `envSource(util.parseEnv(text))` (Node ≥ 20.12).
 */
export declare function envSource(env?: EnvRecord, options?: EnvSourceOptions): SourceFunction;

/** Options of `dirSource`. */
export interface DirSourceOptions {
  /** Only these entries (file or directory names, relative) are read. Default: every entry (⚑ D-51 / Q-B-coreother01-12). */
  readonly include?: readonly string[];
  /** Keep empty file contents as `""`. Default `false`: an empty file is absent. */
  readonly keepEmpty?: boolean;
}

/**
 * One file per value (mounted secrets, Kubernetes config maps) (N-C08-04). File name → key,
 * subdirectory → nested object, trailing whitespace and line breaks trimmed. A path that does not
 * exist is absence; any other read error fails the run with a `ConfigError` naming the file, with
 * `cause`. Reads with the run's signal. Exported from `@better-effect/config/fs` (⚑ D-26).
 */
export declare function dirSource(path: string | URL, options?: DirSourceOptions): SourceFunction;

/**
 * A JSON file whose top level is an object. A missing file is an empty record (absence); a file
 * that is not valid JSON, or whose top level is not an object, fails the run with a `ConfigError`
 * (with `cause` for a parse error). Exported from `@better-effect/config/fs` (⚑ D-26, D-51).
 */
export declare function jsonSource(path: string | URL): SourceFunction;

// ─────────────────────────────────────────────────────────────────────────────
// 2. config and ConfigError
// ─────────────────────────────────────────────────────────────────────────────

/**
 * One problem in a `ConfigError`: the issue of `@better-effect/schema` (validator message and key
 * path from the root, ⚑ D-32) plus `key`, the name the source looked up when it knows it
 * (for example `APP_DATABASE_HOST`). The path is always the logical schema path.
 */
export interface ConfigIssue extends Issue {
  readonly key?: string;
}

/**
 * The one typed failure of `@better-effect/config` (G1 parity row "Config").
 *
 * - `issues`: what the validator reported (in its order), or one issue at path `[]` for a
 *   source failure.
 * - `message`: built once at construction from the issues (`formatIssues` of
 *   `@better-effect/schema`: path and validator message, never the rejected input by default,
 *   ⚑ D-32 / Q-B-coreother02-13); not an own enumerable key; does not change if `cause` is
 *   replaced later. `String(e)` starts with `ConfigError: `.
 * - `cause`: the value a source threw, same reference; absent for validation problems.
 * - Wire form (`toJSON`): `{ name, issues }` (⚑ D-24). Recognise it by `e.name === 'ConfigError'`,
 *   never by `instanceof` (two installed copies).
 */
export declare class ConfigError extends Error implements NamedError<"ConfigError"> {
  constructor(fields: { readonly issues: readonly ConfigIssue[]; readonly cause?: unknown; readonly message?: string });
  readonly name: "ConfigError";
  readonly issues: readonly ConfigIssue[];
  readonly cause?: unknown;
  toJSON(): { readonly name: "ConfigError"; readonly [field: string]: unknown };
}

/**
 * Loads configuration: `config(schema, source)` is an op that reads `source`, validates it with
 * any Standard Schema validator and resolves to the validator's output.
 *
 * Per run, in this order: the source is read once (a function is called with the run's signal);
 * a safe copy is made (own enumerable string keys only, null-prototype objects, `__proto__` and
 * `constructor` are plain data; ⚑ D-51 / Q-B-coreother01-05); absent values are left out; the copy
 * is validated; issues become one `ConfigError`.
 *
 * - Typed failure: `ConfigError` only (missing key, invalid value, wrong container shape,
 *   source failure).
 * - Defect: a validator that throws (⚑ D-32 / Q-U-P03-04).
 * - Abort: rejects with the signal's reason, also while the source or an async validator is
 *   pending; their late results are ignored (⚑ D-32 / Q-B-schema01-04).
 * - Building the op reads nothing; each run reads again (no caching: load once inside a `wire` factory of
 *   `@better-effect/wire`, which is lazy and shared, DL-32).
 */
export declare function config<S extends StandardSchema>(schema: S, source: ConfigSource, options?: ConfigOptions): Op<InferOutput<S>, ConfigError, {}>;

/** Options of `config`. */
export interface ConfigOptions {
  /**
   * Paths of secret fields (logical schema paths, for example `[['database', 'url']]`). Every issue
   * at or under one of these paths gets a fixed message (`invalid secret`, plus the label-free
   * path) instead of the validator's text, which may echo the input. The value itself is wrapped by
   * the schema (`v.transform((s) => redacted(s))`) or by `secret(schema)` where the validator
   * accepts it. ⚑ Q-API-config-02 (new; recommended here, not decided).
   */
  readonly secrets?: readonly (readonly PropertyKey[])[];
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Secrets (⚑ D-50 / Q-C11-01, Q-U-P05-03, recommended, not decided)
// ─────────────────────────────────────────────────────────────────────────────

declare const secretType: unique symbol;

/**
 * A wrapped secret. Every automatic route to text shows a placeholder and never the value:
 * `String(x)`, template literals, `JSON.stringify` (`"<redacted>"`), `util.inspect` and
 * `console.log` (`<redacted>`, or `<redacted:label>`). The value is kept outside every own
 * property, so spreading, `Object.keys` and deep-equality helpers see nothing (two wrappers are
 * deep-equal whatever they hold; compare secrets with `crypto.timingSafeEqual` on revealed bytes).
 * No disposal or wipe (⚑ D-50: strings cannot be zeroed).
 */
export interface Redacted<T = string> {
  /** The label given at wrapping, shown in the placeholder. */
  readonly label: string | undefined;
  toString(): string;
  toJSON(): string;
  /** Type-only marker of the wrapped value's type; never present at run time. */
  readonly [secretType]?: T;
}

/** Wraps a value (any type, stored by reference). */
export declare function redacted<T>(value: T, options?: { readonly label?: string }): Redacted<T>;

/** Returns the wrapped value: the very same reference that was wrapped. */
export declare function reveal<T>(secret: Redacted<T>): T;

/** `true` for a wrapper made by `redacted` or `secret` (of this or another installed copy). */
export declare function isRedacted(value: unknown): value is Redacted<unknown>;

/**
 * Wraps a Standard Schema so that its output is `Redacted` and its issues' messages cannot contain
 * the input (path kept, message replaced by `invalid secret`). Put a default inside:
 * `secret(v.optional(v.string(), 'dev'))` wraps the default too. A missing secret fails at its path.
 *
 * Limit found by type-checking against valibot 1.5.0: the result is a plain Standard Schema, so a
 * validator whose object schemas accept only its own schema kinds (valibot, Zod) cannot nest it as
 * a field. For a nested field, wrap with the validator's transform and list the path in
 * `config(…, { secrets })`. ⚑ D-50 / Q-U-P05-03 and Q-API-config-02 (not decided).
 */
export declare function secret<S extends StandardSchema>(
  schema: S,
  options?: { readonly label?: string },
): StandardSchema<InferInput<S>, Redacted<InferOutput<S>>>;
