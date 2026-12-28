/**
 * @better-effect/cache — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended
 * answer from R5 (reconcile/R5-decision-list.md) or a batch assumption that is NOT decided.
 * Clean room (ST-46): written from the better-effect design docs and behaviour spec only.
 * Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 4 (proposed budget 12, Q-API-schedule-04). Type-only exports: 12.
 * Keyed resources with leases (upstream ScopedCache) live in `@better-effect/wire` `keyed` (N-C09-04).
 */
import type { Clock, Op, Result, RunOptions } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Key-value port (type only, ⚑ D-23 / Q-C25-01)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The one key-value port of better-effect: three methods, no listing, no clearing.
 * Structurally satisfied by a `Map<string, V>`, a Keyv instance, or a ten-line wrapper over
 * Redis, `localStorage` or a SQL table. `@better-effect/cache` ships no implementation.
 *
 * - `get` returns `undefined` for a missing key. It may answer synchronously.
 * - `set` replaces the value; `ttl`, in ms, is a hint the store may honour (expiry is also checked
 *   by `memo` itself from the stored `expiresAt`).
 * - `delete` of a missing key is not an error.
 * - Values are returned unchanged; the store decides which values it can hold
 *   (⚑ Q-B-misc01-05: generic value type; `memo` writes JSON-compatible values only).
 */
export interface KeyValueStore<V = unknown> {
  readonly get: (key: string) => V | undefined | PromiseLike<V | undefined>;
  readonly set: (key: string, value: V, ttl?: number) => unknown;
  readonly delete: (key: string) => unknown;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. memo
// ─────────────────────────────────────────────────────────────────────────────

/** Entry identity. Primitive only: there is no equality or hashing protocol (CC-08, DL-03). */
export type MemoKey = string | number | bigint | boolean | null | undefined;

/** Key used when `key` is not given: the first argument, or `undefined` for a zero-argument factory. */
export type DefaultKey<Args extends readonly unknown[]> = Args extends readonly [] ? undefined : Args[0];

/**
 * A validator for what the store gives back: any Standard Schema v1 object (ST: Standard
 * Schema), structurally. `@better-effect/cache` reads only the `~standard` member.
 */
export interface StandardSchemaLike<Out> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) =>
      | { readonly value: Out; readonly issues?: undefined }
      | { readonly issues: readonly unknown[] }
      | Promise<{ readonly value: Out; readonly issues?: undefined } | { readonly issues: readonly unknown[] }>;
    readonly types?: { readonly input: unknown; readonly output: Out } | undefined;
  };
}

/**
 * What `memo` writes to a `KeyValueStore`: the `ok` or `failure` result as plain data plus its expiry
 * (epoch ms, `null` = never). Same `kind` field as `Result` (DL-62); defects and aborts are never stored.
 */
export type StoredEntry =
  | { readonly kind: "ok"; readonly value: unknown; readonly expiresAt: number | null }
  | { readonly kind: "failure"; readonly error: unknown; readonly expiresAt: number | null };

/**
 * Persistent second tier of a memo. Beta until D-24 settles the wire form of failures
 * (⚑ D-23 / Q-C11-03; object form with `namespace` and validators: ⚑ Q-B-misc01-04, Q-B-misc01-06, Q-API-cache-04).
 */
export interface MemoPersistOptions<A, E> {
  readonly store: KeyValueStore<StoredEntry>;
  /** Store key is `JSON.stringify([namespace, typeof key, String(key)])`: two memos never alias. */
  readonly namespace: string;
  /** Checks a stored value on read; a value that does not pass is a miss and is overwritten. */
  readonly value: StandardSchemaLike<A>;
  /** Checks a stored typed failure on read. Without it, typed failures are not written to the store. */
  readonly failure?: StandardSchemaLike<E>;
}

/** Most entries one `memo` keeps when `capacity` is not given (CC-15: a named default). */
export declare const DEFAULT_MEMO_CAPACITY: 1000;

/** The `inFlight` value of `memo` when none is given: calls for one key share one load (CC-15). */
export declare const DEFAULT_MEMO_IN_FLIGHT: "share";

/** Options of `memo`. */
export interface MemoOptions<Args extends readonly unknown[], A, E, K extends MemoKey> {
  /** Entry identity from the call's arguments. Default: the first argument (or `undefined` with no arguments). */
  readonly key?: (...args: Args) => K;
  /**
   * Lifetime in ms of a completed load, called once per completed load (never on a hit,
   * never for an aborted or defect ending) with the `Result` (kind `ok` or `failure`) and the key.
   * Default: `Infinity`. Usual spelling: `ttl: (r) => (r.kind === 'ok' ? long : short)`.
   * `0`, a negative number or `NaN`: delivered to the waiting callers, not kept.
   */
  readonly ttl?: (result: Result<A, E>, key: K) => number;
  /** Concurrent calls for one key share one load (default `'share'`, ⚑ Q-API-cache-03). */
  readonly inFlight?: 'share' | 'separate';
  /** Most entries kept; least recently used leaves first. Positive integer or `Infinity`. Default 1 000 (⚑ Q-API-cache-03). */
  readonly capacity?: number;
  /** The clock that dates entries and checks their expiry. Default: the real clock (⚑ Q-API-cache-06). */
  readonly clock?: Clock;
  /** Beta. Second tier in a `KeyValueStore` (⚑ D-23). */
  readonly persist?: MemoPersistOptions<A, E>;
}

/** Arguments of a handle method that takes a key, optional when the key can be `undefined`. */
export type KeyArg<K> = undefined extends K ? [key?: K] : [key: K];

/**
 * The memoised function plus its handle (N-C08-01, extended by ⚑ D-23 with `has` and `size`).
 * Calling it returns an op; running that op returns the cached outcome or loads it.
 */
export interface Memoised<Args extends readonly unknown[], A, E, R, K extends MemoKey> {
  (...args: Args): Op<A, E, R>;
  /** Removes the entry (memory and store). A load in flight keeps serving its own callers only. No-op for an unknown key. */
  invalidate(...key: KeyArg<K>): void;
  /** Removes every in-memory entry; store entries are left to expire (⚑ Q-B-misc01-04). */
  clear(): void;
  /** An op that always runs a fresh load for these arguments, replaces the entry and returns the new outcome. Never shared. */
  refresh(...args: Args): Op<A, E, R>;
  /** The live stored `Result`, or `undefined` (missing, expired, cleared or still loading). Synchronous; starts nothing (⚑ D-49 / Q-B-coreconc01-02). */
  peek(...key: KeyArg<K>): Result<A, E> | undefined;
  /** Stores `ok(value)` with the memo's TTL, without running the loader; latest write wins. */
  set(key: K, value: A): void;
  /** True for a live completed entry (D-23, DL-112). */
  has(...key: KeyArg<K>): boolean;
  /** Number of live completed entries; expired entries are never counted (D-23, DL-112). */
  readonly size: number;
  /**
   * Removes every entry whose key and stored outcome pass `predicate` (like Rust moka's
   * `invalidate_entries_if`). There is no general key listing (D-23 decided 1 Dec, DL-112).
   */
  invalidateIf(predicate: (key: K, result: Result<A, E>) => boolean): void;
  /** Removes every entry in memory and deletes the store key of each; an entry that only the store holds (evicted by `capacity`, or written by another process) stays until it expires or `invalidate(key)` deletes it (DL-112). */
  invalidateAll(): void;
}

/**
 * Caches the outcomes of `make(...args)` by key (G2 §5.1, R3 B-02).
 *
 * - `make` builds the op for the arguments; the op runs with the deps and context of the call
 *   that started the load. Later hits ignore their own deps (⚑ Q-API-cache-05).
 * - Values and typed failures are cached; aborted endings and defects never are (⚑ D-49 / Q-B-coreconc01-03).
 * - A single op is written `memo(() => op)`; its key is `undefined`.
 */
export declare function memo<Args extends readonly unknown[], A, E, R, K extends MemoKey>(
  make: (...args: Args) => Op<A, E, R>,
  options: MemoOptions<Args, NoInfer<A>, NoInfer<E>, K> & { readonly key: (...args: Args) => K },
): Memoised<Args, A, E, R, K>;
export declare function memo<Args extends readonly [] | readonly [key: MemoKey], A, E, R>(
  make: (...args: Args) => Op<A, E, R>,
  options?: MemoOptions<Args, NoInfer<A>, NoInfer<E>, DefaultKey<Args>> & { readonly key?: undefined },
): Memoised<Args, A, E, R, DefaultKey<Args>>;

// ─────────────────────────────────────────────────────────────────────────────
// 3. batch
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What a loader returns: one `Result` per key, in key order; or one `Result` that wraps that
 * array (a whole-batch typed failure is `err(e)`), which is also what `run` resolves to for an
 * op that yields that array, so that `run(loadOp(keys), deps, { signal })` is a loader as it
 * stands (DL-27, DL-62: one result type). For the wrapped form: `failure` is the whole-batch
 * typed failure; `defect` ends every waiting call with that defect (same object); `aborted` is
 * treated as the loader's abort. A per-key result of kind `defect` or `aborted` ends that
 * key's callers the same way (⚑ D-49 / Q-C11-02; the wrapped form is ⚑ Q-API-cache-01).
 */
export type BatchResult<V, E> =
  | readonly Result<V, E>[]
  | Result<readonly Result<V, E>[], E>;

/**
 * What a loader is told about the call that opened its window: that call's run context without
 * its signal (the loader gets the shared signal separately). Fields that other packages add to
 * `RunOptions` travel with it, such as `otelContext` from `@better-effect/opentelemetry`, so
 * `run(withSpan('users.batch', load(keys)), deps, { ...ctx, signal })` parents the loader's span under
 * the first caller's span on every runtime. Later callers in the same window do not change it.
 * ⚑ Q-API-cache-10 (new, consistency pass 29 Nov; recommended, not decided).
 */
export type LoaderContext = Omit<RunOptions, "signal">;

/**
 * The loader: a plain function of the keys, one shared signal and the opening call's context,
 * built where its deps are known (inside a `wire` factory) (⚑ D-49 / Q-C11-02, Q-C20-02).
 * A loader written with two parameters fits as well.
 */
export type BatchLoader<K, V, E> = (keys: readonly K[], signal: AbortSignal, ctx: LoaderContext) => PromiseLike<BatchResult<V, E>>;

/** Options of `batch`. */
export interface BatchOptions<K> {
  /** Equality of keys inside one window. Default: the key itself (strings and numbers by value, objects by reference). */
  readonly key?: (key: K) => MemoKey;
  /** Most keys per loader call. Positive integer or `Infinity` (default). Otherwise `RangeError`. */
  readonly maxBatch?: number;
  /** How long a window stays open after its first key, in ms. Default 0: one macrotask turn. */
  readonly window?: number;
}

/**
 * Coalesces single-key calls made close together into one loader call (G2 §5.1 `batch(loader)`).
 * The returned function needs no deps: `await use(getUser(id))`.
 */
export declare function batch<K, V, E = never>(loader: BatchLoader<K, V, E>, options?: BatchOptions<K>): (key: K) => Op<V, E, {}>;
