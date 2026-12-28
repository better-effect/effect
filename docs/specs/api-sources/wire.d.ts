/**
 * @better-effect/wire — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended
 * answer from R5 (reconcile/R5-decision-list.md) or a behaviour-batch assumption that is
 * NOT decided. Clean room (ST-46): written from the better-effect design docs and the
 * behaviour spec only. Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 5 (`wire`, `lazy`, `keyed`, `KeyedAtCapacity`, `WIRE_DEFAULTS`); unchanged in pass 4.
 * Budget: G2 §5.1 names 2 (`wire`, `lazy`); N-C09-04 adds `keyed` and N-C10-03 its failure;
 * CC-15 requires the named defaults. Type-only exports do not count (⚑ D-36).
 *
 * Propagation pass, 29 Nov 2026 evening (DL-32): `wire` is lazy (built on first use), builds
 * independent deps in parallel, reports typed build failures (Q-C09-04 closed: yes) and closes in
 * reverse order. A failed build is never cached. `lazy(() => wire(…))` is no longer needed for a
 * warm container.
 *
 * Pass 4, 30 Nov 2026 (DL-61):
 * - `wire(map, { eager: true })` starts the build at once, for long-running servers (Q-P3-24 closed).
 * - A failed build is not kept: the next run builds again. Option `onBuildFailure`, default
 *   `'retry'`; `'keep'` keeps the failed result, which is what Effect does and what the migration
 *   writes; another value is a `TypeError` at the call (Q-P3-30 closed; deviation DV-34).
 * - `lazy` and `keyed` factories have typed build failures too, declared like a `wire` factory's,
 *   through `FactoryContext<E>` (Q-P3-35 closed). A `lazy` handle is therefore an op, as a wiring is.
 * - Core scopes register no cleanup (Q-P3-29 closed): resources use `await using`.
 */

import type { Clock, Op, Resource, Task, NamedError } from "./core.js";
// Pass 4: `lazy` and `keyed` take `FactoryContext<E>` (declared below) instead of a bare signal.

// ─────────────────────────────────────────────────────────────────────────────
// 0. Named defaults (CC-15)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Every default of this package, by name; durations are in ms. Values marked "proposed" are not decided.
 * - `backgroundCapacity`: running background tasks at most (⚑ D-05; 1 000 proposed).
 * - `backgroundDeadline`: how long disposal waits for background tasks before aborting them (⚑ D-05; 30 000 proposed).
 * - `leaseDrainDeadline`: how long handle disposal waits for outstanding leases (⚑ D-40 / Q-B-coreconc02-09; 30 000 proposed).
 * - `keyedCapacity`: entries of a `keyed` handle (⚑ Q-API-wire-04; 1 000 proposed).
 * - `keyedIdleTtl`: 0, an entry is disposed when its last lease ends (⚑ D-40 / Q-B-coreconc03-05).
 * - `lazyIdleTtl`: `Infinity`, a `lazy` value lives as long as the handle (B-05).
 * - `eager`: `false`, a wiring builds on first use (DL-32; `true` for servers, DL-61).
 * - `onBuildFailure`: `'retry'`, a failed build is not kept (DL-61).
 */
export declare const WIRE_DEFAULTS: {
  readonly backgroundCapacity: 1000;
  readonly backgroundDeadline: 30000;
  readonly leaseDrainDeadline: 30000;
  readonly keyedCapacity: 1000;
  readonly keyedIdleTtl: 0;
  readonly lazyIdleTtl: number;
  readonly eager: false;
  readonly onBuildFailure: 'retry';
};

/** Where errors of background work go: disposal of idle values, abandoned builds, background tasks. */
export type ErrorReporter = (error: unknown) => void;

// ─────────────────────────────────────────────────────────────────────────────
// 1. wire: the composition root (lazy by default, DL-32; eager on request, DL-61)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Second argument of every factory of this package: `wire` factories, the `lazy` build function
 * and the `keyed` factory (one rule, DL-61). `E` is the union of typed failures this factory can
 * end the build with; annotate it (`ctx: FactoryContext<DbUnavailable>`) to use `fail` or `use`.
 * A factory that names no context, or the default `FactoryContext`, declares no typed failure.
 */
export interface FactoryContext<E = never> {
  /** Aborts when the build is abandoned: every waiting caller left, the handle was disposed, or a sibling factory failed. */
  readonly signal: AbortSignal;
  /**
   * Ends this factory, and the build, with a typed failure (DL-32, Q-C09-04 closed: yes).
   * Write `return fail(e)`. The wiring op resolves to `{ kind: "failure", error }` with the same object.
   */
  fail(error: E): never;
  /**
   * Runs an op that needs no deps inside the factory, with the build's signal, and returns its
   * value; its typed failure ends the build as in `fail`. For example
   * `settings: (_: {}, { use }: FactoryContext<ConfigError>) => use(config(Settings, envSource()))`.
   */
  use<A>(sub: Op<A, E, {}>): Promise<A>;
}

/**
 * A map of factories, one per dep key. A factory reads the deps it needs from its first
 * argument and returns the dep (or a promise of it). Its input type must be declared: by an
 * annotation (`({ db }: { db: Db }) => …`), by being a typed function (`users: usersRepo`), or
 * for the whole map with `satisfies Factories<AppDeps>`. An unannotated read is a type error.
 * ⚑ Q-API-wire-01 (new): the compiler cannot infer chains of unannotated factories.
 */
export type FactoryRecord = { readonly [key: string]: (deps: never, ctx: FactoryContext<any>) => unknown };

/** The deps a factory map builds: each key holds its factory's awaited return value. */
export type Wired<F> = { readonly [K in keyof F]: F[K] extends (...args: any) => infer V ? Awaited<V> : never };

/** The input type a factory declares. */
export type InputOf<Fn> = Fn extends (deps: infer In, ...rest: any) => unknown ? In : never;

/** Keys of factories whose declared input is not satisfied by the built map (missing key or wrong type). */
export type BadInputs<F> = { [K in keyof F]: Wired<F> extends InputOf<F[K]> ? never : K }[keyof F];

/** The typed failures one factory declares through its `FactoryContext<E>` annotation. */
export type FactoryError<Fn> = Fn extends (deps: any, ctx: infer C, ...rest: any) => unknown
  ? unknown extends C
    ? never
    : C extends FactoryContext<infer E>
      ? 0 extends 1 & E
        ? never // an unannotated context (typed from the map's constraint) declares nothing
        : E
      : never
  : never;

/** Union of the typed failures the factories of a map declare: the `E` of the wiring op. */
export type BuildError<F> = { [K in keyof F]: FactoryError<F[K]> }[keyof F];

/**
 * Typing aid for a whole map: `wire({ … } satisfies Factories<AppDeps>)` types every factory's
 * input as `AppDeps` and checks every return value against its key. `E` types the context of
 * every factory (`Factories<AppDeps, ConfigError | DbUnavailable>`).
 */
export type Factories<D, E = never> = {
  readonly [K in keyof D]: (deps: D, ctx: FactoryContext<E>) => D[K] | PromiseLike<D[K]>;
};

/** Options of `wire`. */
export interface WireOptions {
  /**
   * `true`: the build starts when `wire(…)` is called instead of on the first run (DL-61, Q-P3-24
   * closed). For long-running servers, so a broken configuration stops the process at start
   * and not on the first request; the process-main recipe uses it. The wiring is still returned
   * at once: the first run waits for that build and reports its result, typed failures included.
   * Default `false` (`WIRE_DEFAULTS.eager`): lazy, the right choice for Lambda and edge workers.
   */
  readonly eager?: boolean;
  /**
   * What happens after a failed build (typed failure or defect). `'retry'` (default,
   * `WIRE_DEFAULTS.onBuildFailure`): nothing is kept and the next run builds again. `'keep'`:
   * the failed result is kept and every later run gets the same failure or defect, without
   * running a factory, until the wiring is disposed. Effect keeps a failed build, so code
   * migrated from Effect is written with `onBuildFailure: 'keep'` (DL-56, DV-34).
   * A build that was abandoned (every caller left) is never kept. Any other value is a
   * `TypeError` at the call to `wire` (DL-388).
   */
  readonly onBuildFailure?: 'retry' | 'keep';
  /**
   * One span per factory build: the build runs as `withSpan('wire.build <key>', …)` from
   * `@better-effect/opentelemetry` (optional peer, loaded only when this is true) (⚑ D-40 / Q-C09-05: opt-in;
   * ⚑ D-42). Default `false`.
   */
  readonly trace?: boolean;
  /** The background scope (⚑ D-05). */
  readonly background?: BackgroundOptions;
  /** Errors from background tasks and late disposals. Default: `reportError` where present, else `console.error`. */
  readonly onError?: ErrorReporter;
}

/** Options of the background scope (⚑ D-05 / Q-C08-04). */
export interface BackgroundOptions {
  /** Running tasks at most. Default `WIRE_DEFAULTS.backgroundCapacity`. */
  readonly capacity?: number;
  /** Ms that disposal waits before aborting the tasks still running. Default `WIRE_DEFAULTS.backgroundDeadline`. */
  readonly deadline?: number;
}

/**
 * Application-lifetime scope owned by the composition root: work that must outlive the op that
 * starts it ("respond now, finish later"). Internal since 1 Dec (DL-102): user code reaches it
 * only through `waitUntil(op)` on the op context; its capacity and shutdown deadline are the
 * named defaults below.
 *
 * - `spawn` runs the op with the wired deps and the background scope's own signal; aborting
 *   the op that called `spawn` does not abort the task.
 * - A task's typed failure or defect goes to `onError` and to its `done`; it never aborts
 *   other tasks (the background scope is not fail-fast).
 * - At capacity, `spawn` starts nothing and `done` resolves `aborted` with a `DOMException`
 *   named `QuotaExceededError` (⚑ Q-API-wire-05).
 * - An inbound airlock recipe hands `task.done` to the host's `waitUntil`.
 */
export interface Background<R = {}> {
  spawn<A, E>(op: Op<A, E, R>, options?: { readonly key?: PropertyKey }): Task<A, E>;
  /** Tasks still running. */
  readonly size: number;
}

/** The deps object a wiring builds: the built values. Disposal is on the `Wiring` handle.
 * D-05 decided 1 Dec (DL-102): detached work goes through `waitUntil(op)` on the op context, not
 * through a `background` dep; the key `background` stays reserved for the wiring's own scope. */
export type WiredDeps<F> = Wired<F>;

/**
 * What `wire` returns: a lazy, shared build of the deps, and their disposal.
 *
 * It is an op: `const built = await run(app, {}, { signal })` at an edge, or `await use(app)`
 * inside an op. The first run builds; runs made while that build is in flight share it; later
 * runs get the same deps object without building. `E` is the union of the factories' typed
 * failures (`BuildError<F>`).
 *
 * Q-P3-30 decided 30 Nov (DL-61): a failed build is not kept (`onBuildFailure`, default `'retry'`).
 * ⚑ Q-API-wire-10 (open): the call form. The handle is an op plus `AsyncDisposable` here; DL-32
 *   and DL-61 fix the behaviour (lazy or eager, shared, parallel, typed failures, reverse close),
 *   not this shape.
 */
export interface Wiring<F> extends Op<WiredDeps<F>, BuildError<F>, {}>, AsyncDisposable {
  /** `true` once a build has completed and its deps are current. Never builds. */
  readonly built: boolean;
}

/** What a call with a bad map returns instead of a wiring; running or disposing it is a type error naming the keys. */
export interface WireInputError<K> {
  readonly "wire: these factories read a missing dep, a dep of the wrong type, or the reserved key 'background'": K;
}

/** Result type of `wire`: the wiring, or `WireInputError` when the map does not type-check. */
export type WireResult<F> = [BadInputs<F> | Extract<keyof F, "background">] extends [never]
  ? Wiring<F>
  : WireInputError<BadInputs<F> | Extract<keyof F, "background">>;

/**
 * Describes deps as a factory map and returns their lazy wiring (G2 §5.1; DL-32; ⚑ D-40 option a).
 *
 *     await using app = wire({ db: () => openDb(url), users: usersRepo });   // builds nothing
 *     const built = await run(app, {}, { signal });                            // first use builds
 *     if (built.kind !== "ok") return report(built);
 *     const r = await run(handler(request), built.value, { signal });
 *
 * - Lazy (DL-32): `wire(…)` runs no factory. The first run of the wiring builds; the build is
 *   shared by every run that arrives while it is in flight; the built deps are reused by every
 *   later run, so one `wire(…)` per warm container needs no `lazy(…)` around it.
 * - Parallel: every factory runs once per build; independent factories run concurrently; a
 *   factory reading a key that is not built yet is resumed after that key is built. Order is
 *   discovered at run time from the keys each factory reads (⚑ D-40 / Q-U-P02-29, -30).
 * - Shared by key: every reader of a key receives the same instance (ST-09).
 * - Typed build failures (DL-32, Q-C09-04 closed: yes): a factory that calls `fail(e)`, or whose
 *   `use(op)` fails, ends the build with that typed failure: the wiring op resolves to
 *   `{ kind: "failure", error }`. A factory that throws ends the build with a defect (the thrown value).
 *   Either way the other builds are aborted through their signal and not awaited, values already
 *   built are disposed before the build ends, values that arrive later are disposed when they
 *   arrive, and nothing is cached: the next run builds again (B-05; DL-61 `onBuildFailure`,
 *   default `'retry'`; with `'keep'` the failed result is kept instead).
 * - Cleanup: a value that is `AsyncDisposable` or `Disposable` is disposed when the wiring is
 *   disposed, each once, in reverse order of build completion (⚑ D-40 / Q-U-P02-34). Background
 *   tasks are drained first. Disposing a wiring that never built disposes nothing.
 * - A cycle, or a read of an unbuilt key after the factory's first `await`, is a defect
 *   (`TypeError` naming the keys).
 * - Fail-fast boot of a long-running server: `wire(map, { eager: true })` and one
 *   `await run(app)` at start (DL-61, Q-P3-24 closed). Lambda and edge workers stay lazy.
 */
export declare function wire<const F extends FactoryRecord>(factories: F, options?: WireOptions): WireResult<F>;

// ─────────────────────────────────────────────────────────────────────────────
// 2. Leases
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A counted reference to a shared value, handed out as an acquisition: adopt it into a lease
 * and you get the value itself, `await using lease = scope(); const db = await use(lease.adopt(h.lease))`.
 * D-16 decided 1 Dec, revised (DL-110): no `.value`. Disposing the lease ends the reference once;
 * ending the last reference to a value may dispose it (per `idleTtl`), and disposal waits for that.
 */
export type Lease<T> = Resource<T>;

/** Options shared by `lazy` and `keyed`. */
export interface HandleOptions {
  /**
   * After a failed build: `'retry'` (default) builds again on the next use; `'keep'` keeps the
   * failure. Decided 1 Dec on `lazy` and `keyed` too (DL-93, Q-P3-43, Q-API-wire-13); code
   * migrated from Effect is written with `'keep'`, marked `@deprecated` (DL-121).
   */
  readonly onBuildFailure?: 'retry' | 'keep';
  /** Clock for idle and TTL timers (a `fakeClock` in tests). Default: the real clock (⚑ Q-P03-05). */
  readonly clock?: Clock;
  /** Reporter for errors of background disposal (⚑ D-40 / Q-B-coreconc03-06). */
  readonly onError?: ErrorReporter;
  /** Ms that disposing the handle waits for outstanding leases. Default `WIRE_DEFAULTS.leaseDrainDeadline`. */
  readonly leaseDrainDeadline?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. lazy: one value per warm container (N-C09-05, N-C10-04)
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `lazy`. */
export interface LazyOptions extends HandleOptions {
  /**
   * Ms a value with no lease is kept before it is disposed. Default `Infinity`
   * (`WIRE_DEFAULTS.lazyIdleTtl`): kept until the handle is disposed (RT-04) (N-C10-04).
   */
  readonly idleTtl?: number;
}

/**
 * A handle that builds its value on first use, shares one build among concurrent callers,
 * and builds again after a failed build (B-05).
 *
 * It is an op, like a wiring (DL-61: its build can end in a typed failure, and a typed failure
 * travels in a `Result`, never as a rejection): `const flags = await use(handle)` inside an op,
 * `unwrap(await run(handle, {}, { signal }))` at an edge. `E` is the build function's declared
 * failure union, `never` when it declares none.
 * ⚑ Q-API-wire-12 (new, open): the earlier draft was a promise-returning getter
 *   (`await handle(signal)`); typed build failures made it an op. Confirm the shape.
 */
export interface Lazy<T, E = never> extends Op<T, E, {}>, AsyncDisposable {
  /**
   * An op that resolves to a lease on the current value, building it if needed. Running the
   * handle itself holds no lease: for a value with an `idleTtl`, use `lease`. A caller's abort
   * ends only its own wait (⚑ D-40 / Q-B-coreconc02-07).
   */
  readonly lease: Op<Lease<T>, E, {}>;
  /**
   * An op that builds a replacement now. On success the replacement becomes current and the old
   * value is disposed once its leases have ended; on failure the old value stays current and
   * `refresh` ends with the build's typed failure (or defect). If disposing the old value
   * throws, `refresh` ends with that defect and the replacement stays current
   * (⚑ D-40 / Q-B-coreconc04-01).
   */
  readonly refresh: Op<void, E, {}>;
  /** Forgets the current value: the next run builds again; the old value is disposed once unleased. */
  invalidate(): void;
}

/**
 * Creates a lazy handle (G2 B-05; N-C09-05). `build` receives a `FactoryContext`: its `signal`
 * aborts when every caller waiting for this build has left, or when the handle is disposed;
 * `fail(e)` and `use(op)` end the build with a typed failure (DL-61), which every waiting
 * caller receives and which is not kept. A throw is a defect, not kept either.
 * A run on a disposed handle ends in a defect, a `DOMException` named `AbortError` (⚑ D-40 / Q-B-coreconc03-07; Q-API-wire-06).
 */
export declare function lazy<T, E = never>(
  build: (ctx: FactoryContext<E>) => T | PromiseLike<T>,
  options?: LazyOptions,
): Lazy<T, E>;

// ─────────────────────────────────────────────────────────────────────────────
// 4. keyed: one value per key, leased (N-C09-04, N-C10-03)
// ─────────────────────────────────────────────────────────────────────────────

/** Fields of `KeyedAtCapacity`. */
export interface KeyedAtCapacityFields {
  /** The handle's capacity. */
  readonly capacity: number;
}

/**
 * Typed failure of `get` and `refresh` when a new key needs a slot and every entry is leased
 * (N-C10-03; ⚑ D-40 / Q-B-coreconc03-08).
 */
export declare class KeyedAtCapacity extends Error implements NamedError<"KeyedAtCapacity"> {
  constructor(fields: KeyedAtCapacityFields);
  readonly name: "KeyedAtCapacity";
  readonly capacity: number;
  toJSON(): { readonly name: "KeyedAtCapacity"; readonly [field: string]: unknown };
}

/** Options of `keyed`. */
export interface KeyedOptions<K, V> extends HandleOptions {
  /** Entries at most. Default `WIRE_DEFAULTS.keyedCapacity` (⚑ Q-API-wire-04). */
  readonly capacity?: number;
  /** Ms an unleased entry is kept. Default 0: disposed when its last lease ends (⚑ D-40 / Q-B-coreconc03-05). */
  readonly idleTtl?: number;
  /**
   * Absolute lifetime of a built value, in ms from build completion, or a function of the value
   * and key (for credentials that expire). Default: none (⚑ D-40 / Q-C11-05).
   * A throwing `ttl` function counts as 0 and is reported through `onError`.
   */
  readonly ttl?: number | ((value: V, key: K) => number);
  /**
   * Keys built at startup, for example `{ eager: ['eu', 'us'] }` (DL-67, Q-P3-40 closed 30 Nov):
   * the same word as `wire`'s `eager: true`; there is no `preload`. The builds start when the
   * handle is created; a failed eager build is not kept and is retried on the first `get`.
   * Default: none (every key is built on first use).
   */
  readonly eager?: readonly NoInfer<K>[];
}

/**
 * A map of shared, leased values built on demand. Keys compare like `Map` keys (SameValueZero).
 * `E` is the factory's declared failure union (DL-61), `never` when it declares none.
 */
export interface Keyed<K, V, E = never> extends AsyncDisposable {
  /**
   * An op that leases the value of `key`, building it if needed; concurrent callers share one
   * build. Fails with `KeyedAtCapacity` when a new entry is needed and every entry is leased
   * (the least recently used idle entry is evicted otherwise). A typed failure of the factory
   * (`fail(e)`, or a failing `use`) is the failure of every waiting caller's op (same object); a
   * factory throw is their defect. Neither is cached. A caller's abort ends only its own wait.
   * ⚑ Q-API-wire-02 (op rather than promise).
   */
  get(key: K): Op<Lease<V>, KeyedAtCapacity | E, {}>;
  /**
   * An op that builds a replacement for `key` and makes it current on success; the old value is
   * disposed once unleased and stays current if the build fails (⚑ D-40 / Q-B-coreconc03-13).
   * Concurrent refreshes do not share a build.
   */
  refresh(key: K): Op<void, KeyedAtCapacity | E, {}>;
  /** A lease on a ready entry, or `undefined` (missing, building, expired, failed). Never builds or waits. Counts as use. */
  peek(key: K): Lease<V> | undefined;
  /** Whether a ready entry exists. Does not count as use. */
  has(key: K): boolean;
  /** Keys of ready entries, in first-insertion order (a snapshot). */
  keys(): K[];
  /** Restarts the idle timer of a ready entry; `false` if there is none. */
  touch(key: K): boolean;
  /** Forgets `key`: the next `get` builds again; the old value is disposed once unleased. No-op for an unknown key. */
  invalidate(key: K): void;
  /** Forgets every entry (all removed before any disposer runs); resolves when the unleased ones are disposed. ⚑ Q-API-wire-07. */
  clear(): Promise<void>;
  /** Ready entries. */
  readonly size: number;
  readonly capacity: number;
}

/**
 * Creates a keyed handle (upstream RcMap, ScopedCache, LayerMap; N-C09-04, N-C10-03).
 * The factory closes over what it needs; a call passes only the key and a `FactoryContext`
 * (`signal`, and `fail` / `use` for typed build failures, DL-61)
 * (⚑ D-40 / Q-B-coreconc03-12). No `preload` option (⚑ D-40 / Q-B-coreconc02-08).
 */
export declare function keyed<K, V, E = never>(
  factory: (key: K, ctx: FactoryContext<E>) => V | PromiseLike<V>,
  options?: KeyedOptions<K, V>,
): Keyed<K, V, E>;
