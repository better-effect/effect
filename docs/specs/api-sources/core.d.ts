/**
 * @better-effect/core — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a
 * recommended answer from R5 (reconcile/R5-decision-list.md) that is NOT decided.
 * Clean room (ST-46): written from the better-effect design docs and behaviour spec only.
 * Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 34 (budget QG-01: 60; DL-79: development-only exports such as `liveOps` do not count).
 * Cap rule decided 1 Dec (DL-90, Q-P3-47): the cap counts runtime exports plus hand-written types
 * (about 52 together); the inferred helper types move to the subpath `@better-effect/core/types`
 * (re-exported by `core-types.d.ts`; 26 helper types, 21 hand-written types stay on the main entry).
 *
 * Voice decisions of 1 Dec 2026 (D1 DL-84 to DL-125), applied in this file:
 * - `Tagged` is renamed `NamedError` (DL-123); the instance type is `NamedError<'X'>`.
 * - `asResult` is kept (DL-153 reverses DL-91); `settle` reports all four kinds (D-01 / DL-113).
 * - The op context carries `attempt` (DL-108) and `waitUntil(op)` (DL-102); `random()` is
 *   decided (DL-105).
 * - A bare `timeout` adds `TimeoutLimitError { ms }` (DL-114).
 * - Leases hand back the resource itself: `scope()` gives a `Lease`, `lease.adopt(resource(…))`
 *   gives the value; there is no `.value` (DL-110).
 * - `unreachable()` for impossible branches (DL-122, lint `no-throw-in-op`).
 * - Wire form of failures: `{ name, ...fields }`, no stack, no cause (DL-115).
 *
 * Propagation pass, 29 Nov 2026 evening: `run` never rejects and resolves to one of four kinds
 * (DL-27); the throwing runner and the promise-lifting helper of the earlier draft are removed
 * (DL-27, DL-29); `airlock` is the one way to bring a promise-returning call in (DL-16, DL-29);
 * `scope` takes `{ onExit: 'abort' | 'join' }`, default `'abort'` (DL-28), and `abandonAfter` (DL-17).
 * Count: 26 − 2 removed + `airlock` + `AbandonedWork` = 26.
 *
 * Pass 4, 30 Nov 2026 (voice decisions DL-41 to DL-62):
 * - One result type, `Result`, with four kinds told apart by `kind`; the earlier two-shape
 *   result (`ok: true | false`) and the error class that carried a typed failure are removed (DL-62).
 * - The list of secondary endings is the field `errors` (DL-46).
 * - Typed failures are told apart by the platform field `name` (DL-58 C4); `recover` keys by it.
 * - `unwrap(result)`: value or throw, for edges only (DL-62, lint `unwrap-at-edges`).
 * - Ops are named at definition, `op<Spec>('loadUser')(…)` (DL-50, lint `name-your-ops`).
 * - `all` runs in parallel by default; `race` (first to settle) and `any` (first success) are both
 *   exports (DL-59; D-61 and D-04 closed for these points).
 * - `idempotent(op)`: the marker `timeout` keeps and `retry` checks (DL-48).
 * - `airlock` retries the classes listed in `transient` by default, with the named constants
 *   `AIRLOCK_RETRY_*`; `retry: false` opts out; only classes carrying `transient: true` may be
 *   listed (DL-54).
 * - Separate entry `@better-effect/core/shim` (core-shim.d.ts) and a platform-feature check on
 *   first use (DL-62).
 * Count: 26 − the removed error class + `unwrap` + `idempotent` + 4 airlock constants = 31.
 * Voice decisions of 30 Nov afternoon: + `yieldNow` (DL-19, listed in G2, missing here until now) = 32 (DL-79).
 * Decisions of 2 Dec: + `asResult` (DL-153) + `isTransient` (DL-169) = 34.
 */

// ─────────────────────────────────────────────────────────────────────────────
// 1. Result: one type, four kinds (DL-62)
// ─────────────────────────────────────────────────────────────────────────────

/** The `ok` kind of a `Result`. Plain data: no prototype, no hidden fields, no `toJSON`. */
export type Ok<A> = { readonly kind: "ok"; readonly value: A };

/** The `failure` kind of a `Result`: an expected (typed) failure. Plain data. */
export type Err<E> = { readonly kind: "failure"; readonly error: E; readonly errors?: readonly unknown[] };

/**
 * The one result type (DL-62, Q-P3-31 closed): the four ways an op can end, told apart by
 * `kind`. A data union, so the discriminant is `kind`; failure classes are told apart by `name`.
 *
 *     const r = await run(loadUser(id), deps, { signal });
 *     if (r.kind === 'ok') return r.value;
 *     switch (r.kind) { case 'failure': …; case 'defect': …; case 'aborted': … }
 *
 * - `ok`: the value.
 * - `failure`: the typed failure, same object that was passed to `fail`.
 * - `defect`: the thrown value, same object, never re-wrapped.
 * - `aborted`: `signal.reason` of the signal that stopped the op.
 *
 * `errors` (DL-46) lists the endings that lost to the reported one when several happened
 * together (order: as they were observed). It is absent when there were none. Handed to a
 * logger or an error tracker it maps to the platform's own shapes: endings of siblings are an
 * `AggregateError`, an earlier ending replaced by a cleanup error is a `SuppressedError`
 * (⚑ Q-API-core-15, new, open: which function does that conversion).
 *
 * Who produces which kinds:
 * - `run` and `settle` report all four.
 * - An op called directly as a function and `allSettled` only ever produce `ok` and
 *   `failure`: there a defect or an abort travels as a rejection (⚑ Q-API-core-14, new, open:
 *   whether their types should say so with `Ok<A> | Err<E>`).
 *
 * Precedence when several endings happen together: defect > failure > aborted (D-04 / Q-P01-06,
 * confirmed with CC-01 on 29 Nov).
 * ⚑ D-01 / Q-U-P02-03 (field names `value`, `error`, `defect`, `reason`; recommended, not decided).
 */
export type Result<A, E> =
  | Ok<A>
  | Err<E>
  | { readonly kind: "defect"; readonly defect: unknown; readonly errors?: readonly unknown[] }
  | { readonly kind: "aborted"; readonly reason: unknown; readonly errors?: readonly unknown[] };

/** Builds `{ kind: 'ok', value }`. `value` is stored by reference. `ok(undefined)` is the empty success. */
export declare function ok<A>(value: A): Ok<A>;

/** Builds `{ kind: 'failure', error }`. `error` is stored by reference; any value is allowed. */
export declare function err<E>(error: E): Err<E>;

/**
 * Edge helper (DL-62, Q-P3-36 closed): returns the value of an `ok` result and throws for the
 * other three kinds, for a callback that has to reject (a TanStack Query fetch function, a
 * platform handler, a test runner).
 *
 *     queryFn: async ({ signal }) => unwrap(await run(loadUser(id), deps, { signal }))
 *
 * - `failure`: throws the failure itself when it is an `Error` (every `NamedError` instance is one);
 *   any other value is thrown as an `UnwrapError` with message `unwrap: typed failure` and the
 *   failure as its `cause`.
 * - `defect`: throws the defect, same object. `aborted`: throws `reason`, same object.
 * - The thrown object is never modified; a result's `errors` list is not attached to it.
 * - Edges only: lint `unwrap-at-edges` (error) rejects it inside an op body, where `use` is the
 *   way to take a value.
 */
export declare function unwrap<A, E>(result: Result<A, E>): A;

// ─────────────────────────────────────────────────────────────────────────────
// 3. Op, contexts, clock
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Time source of a run (DL-08, CC-04 Time). All durations are milliseconds (⚑ D-21).
 *
 * - `now()`: wall-clock epoch milliseconds.
 * - `sleep(ms, signal?)`: resolves after `ms`; rejects with `signal.reason` as soon as
 *   the signal aborts and releases its timer.
 * - `monotonic()`: a reading that never goes backwards; the library uses it for its own
 *   durations (timeouts, elapsed time). Falls back to `now()` when absent.
 *
 * ⚑ D-11 / Q-P03-04, Q-C08-05 (timeouts wait on this clock; `monotonic` on the override; recommended, not decided).
 */
export interface Clock {
  now(): number;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  monotonic?(): number;
}

/**
 * Second argument of an op call and third argument of `run`. Every field has a default:
 * `signal` = a signal that never aborts, `clock` = the real clock (`Date.now`, timers,
 * `performance.now`), `random` = `Math.random`.
 *
 * An interface so that other `@better-effect/*` packages can add fields by declaration merging
 * (for example the active span of `@better-effect/opentelemetry`, D-42). Unknown fields are passed down unchanged.
 *
 * Core creates no async context: a body, its sub-ops, its spawned children and its callbacks run in
 * the async context of the code that started them (⚑ D-38 / Q-P06-01; decided 1 Dec late, DL-139).
 *
 * ⚑ D-36 / Q-U-P02-12 (call shape: one options object, decided 1 Dec late, DL-136). R5 wrote the
 *   fields once as `{ signal, now, sleep, random }` (D-36) and once as a `clock` object
 *   (D-11, G2 §3.2); this spec uses the `clock` object. See core.md §8, Q-API-core-02.
 * ⚑ D-09 / Q-C10-05 (`random`; recommended, not decided).
 */
export interface RunOptions {
  readonly signal?: AbortSignal;
  readonly clock?: Clock;
  readonly random?: () => number;
  /**
   * The host's sink for detached work: `waitUntil(op)` of the op context hands it the promise of the
   * work. `Wiring.waitUntil` of `@better-effect/wire` is one. Without a sink, `run` waits for the work.
   */
  readonly waitUntil?: (work: Promise<Result<unknown, unknown>>) => void;
  /** The signal of detached work that a host sink takes (`Wiring.shutdown`): it aborts when the host stops. */
  readonly shutdown?: AbortSignal;
}

/**
 * A lazy, typed async operation: a plain async function with no brand and no hidden state.
 *
 * - `A`: value on success. `E`: union of declared typed failures. `R`: object type of required deps.
 * - Calling it runs the body once; calling it again runs it again.
 * - Called directly it resolves to `{ kind: 'ok' }` or `{ kind: 'failure' }`, rejects with the
 *   thrown value on a defect, and with `signal.reason` when it stopped because its signal
 *   aborted. `run` turns those two rejections into the `defect` and `aborted` kinds.
 * - `name` (the platform's `Function.name`) is the name given at definition (DL-50); spans,
 *   stack frames and `AbandonedWork` use it.
 * - Never throws synchronously.
 *
 * ⚑ D-36 (no brand; two copies of `@better-effect/core` interoperate; decided 1 Dec late, DL-136).
 */
/**
 * Options of one call, a single object (1 Dec late decision, DL-136 / D-36): `op({ deps, signal })`.
 * `deps` is required exactly when the op declares dependencies. `now`, `sleep` and `random` of the
 * D-36 text live in `clock` / `random` here (see Q-P3-54: does `run` follow the same shape).
 */
export interface CallOptions<R> extends RunOptions {
  readonly deps?: R;
}

/** Shipped today: `(deps, ctx?)`. This section is the DL-136 target; #454 builds it. */
export interface Op<A, E = never, R = {}> {
  (...args: {} extends R ? [options?: CallOptions<R>] : [options: CallOptions<R> & { deps: R }]): Promise<Result<A, E>>;
}

/** Any op, for constraints. */
export type AnyOp = Op<unknown, unknown, never>;

/** Value type of an op (N-C08-03). */
export type ValueOf<O> = O extends Op<infer A, unknown, never> ? A : never;

/** Typed-failure union of an op (N-C08-03). */
export type ErrorOf<O> = O extends Op<unknown, infer E, never> ? E : never;

/** Deps object type of an op (G2 §5.2). */
export type Deps<O> = O extends Op<unknown, unknown, infer R> ? R : never;

/** The declared spec of an op: its typed failures and its deps (G4 "Spec"). */
export interface OpSpec {
  readonly errors?: unknown;
  readonly deps?: object;
}

/** `errors` of a spec, `never` when the spec declares none. */
export type SpecErrors<S> = S extends { readonly errors: infer E } ? E : never;

/** `deps` of a spec, `{}` when the spec declares none. */
export type SpecDeps<S> = S extends { readonly deps: infer R } ? R : {};

/** Options of the body-level `sleep`. */
export interface SleepOptions {
  /**
   * Signal that can cut the sleep short. Default: the op's own signal.
   * `null` = not tied to any signal, for cleanup code that must wait after an abort.
   * ⚑ Q-B-coreconc05-01 (not in R5; batch assumption (a), spelled with `null` here; not decided).
   */
  readonly signal?: AbortSignal | null;
}

/**
 * What an op body receives. Destructure it: `async ({ use, fail, deps, signal, now, sleep, random }) => …`.
 */
export interface OpContext<E, R> {
  /** The deps this run was called with (after any `provide`). Never copied or frozen by the library. */
  readonly deps: R;

  /** The signal of this run. Pass it to every I/O call (CC-02 Cancellation). */
  readonly signal: AbortSignal;

  /**
   * Runs a sub-op with this run's deps and context and returns its value.
   *
   * - Compile time: the sub-op's failures must be a subset of `E` and its deps must be
   *   satisfied by `R` (DL-02). Anything else is a type error on the argument.
   * - Typed failure of the sub-op: the enclosing body stops at this `await` and the
   *   enclosing op resolves to `{ kind: "failure", error }` with the same error object.
   *   `finally` blocks and `using` disposals between here and the op boundary run.
   * - Defect or abort of the sub-op: rethrown unchanged.
   * - If this run's signal is already aborted, the sub-op is not started and `use`
   *   rejects with `signal.reason`.
   *
   * `use` takes an op only, never a `Result` (D-02 closed 1 Dec by DL-91).
   */
  use<A>(sub: Op<A, E, R>): Promise<A>;

  /**
   * Ends the body with a typed failure. Never returns; write `return fail(e)` so that
   * control flow is visible. The op resolves to `{ kind: "failure", error }` with the same object.
   * Not callable when the spec declares no errors (`E` is `never`).
   * D-30 decided 1 Dec (DL-119): errors are always declared; a quick-fix adds missing ones.
   */
  fail(error: E): never;

  /** Wall-clock epoch milliseconds from the run's clock. */
  now(): number;

  /** Waits `ms` on the run's clock. Rejects with the signal's reason when it aborts. */
  sleep(ms: number, options?: SleepOptions): Promise<void>;

  /**
   * A number in [0, 1) from the run's random source. Seedable per run in `@better-effect/test`;
   * the built-in jitter uses it. Not for secrets: use `crypto`.
   * D-09 decided 1 Dec (DL-105): matches Effect's Random service.
   */
  random(): number;

  /**
   * Which try this is, counted from 1 (tries made so far). The same number appears in spans.
   * Under `retry({ times: n })` the body sees 1 to n + 1 (`times` = extra tries).
   * Nested work keeps it: an op started with `use` or `waitUntil` sees the attempt of its caller,
   * and an inner `retry` counts its own tries from 1 (DL-210).
   * D-12 decided 1 Dec (DL-108), like p-retry's `attemptNumber`.
   */
  readonly attempt: number;

  /**
   * Hands detached work to the app's long-lived scope (from `wire`): it outlives this run,
   * its errors go to spans, and shutdown gives it a deadline (`WIRE_DEFAULTS.backgroundDeadline`).
   * Takes an op only; passing a promise is a compile error ("wrap it in an op"). On Workers and
   * Lambda the recipes hand it to the platform's own `waitUntil`.
   * D-05 decided 1 Dec (DL-102); replaces `deps.background.spawn`; lint `no-detached-work` points here.
   */
  waitUntil<A, F>(op: Op<A, F, R>): void;
}

/**
 * Declares an op. Two calls: the first fixes the spec (type argument) and the op's name, the
 * second takes the body (DL-50: an op is named at definition).
 *
 *     const loadUser = (id: string) =>
 *       op<{ errors: NotFound | DbError; deps: { db: Db } }>("loadUser")(async ({ deps, fail, signal }) => { … });
 *
 * - The name is required. It becomes the `name` of the returned function and feeds the span
 *   (`@better-effect/opentelemetry`), the stack frame and the list of live ops; lint `name-your-ops`
 *   (error) rejects an empty or computed name. `withSpan('name', x)` is only for extra spans.
 * - `op('ping')` with no type argument declares no failures and no deps.
 * - The body is a native async function: breakpoints, stacks and `await` are the platform's (DL-01).
 * - The body's return value becomes `{ kind: "ok", value }`. A value thrown by the body is a
 *   defect: the op's promise rejects with that same value, and `run` reports it as
 *   `{ kind: 'defect', defect }` with the same object (DL-27).
 * - Building an op runs nothing and allocates no `Error` (⚑ Q-B-coreother04-13, not in R5).
 */
export declare function op<Spec extends OpSpec = {}>(name: string): <A>(
  body: (ctx: OpContext<SpecErrors<Spec>, SpecDeps<Spec>>) => Promise<A>,
) => Op<A, SpecErrors<Spec>, SpecDeps<Spec>>;

// ─────────────────────────────────────────────────────────────────────────────
// 4. Running
// ─────────────────────────────────────────────────────────────────────────────

/** Arguments of `run` after the op: deps may be omitted when none are required. */
export type RunArgs<R> = {} extends R ? [deps?: R, ctx?: RunOptions] : [deps: R, ctx?: RunOptions];

/**
 * Runs an op: `run(op, deps, { signal })`. The only runner (DL-27, one way per task).
 *
 * - Never rejects and never throws synchronously. Always resolves to a `Result<A, E>`:
 *   - `{ kind: 'ok', value }`;
 *   - `{ kind: 'failure', error }`: the typed failure, same object that was passed to `fail`;
 *   - `{ kind: 'defect', defect }`: the value the code threw, the original object with its own
 *     stack, never wrapped or copied;
 *   - `{ kind: 'aborted', reason }`: `signal.reason` of the run's signal. If the signal is already
 *     aborted on entry, the body is never called.
 * - At an edge: `const r = await run(x, deps); if (r.kind !== 'ok') …`, or
 *   `unwrap(await run(x, deps))` when the edge has to throw. In tests:
 *   `assertOk(await run(x, deps))` from `@better-effect/test`.
 * - An edge that wants the platform's error channel to see a defect (a Lambda log, Sentry)
 *   reports or rethrows `r.defect` itself; `run` does not.
 * - Extra keys in `deps` are accepted (structural typing).
 *
 * ⚑ D-36 / Q-U-P02-11 (`run(op)` without deps when `R` is `{}`; decided 1 Dec late, DL-136).
 * D-01 decided 1 Dec (DL-113): `settle` is a combinator; `run` and `settle` report the same four kinds.
 * Q-P3-31 decided 30 Nov (DL-62): one result type; field names as in `Result`.
 */
export declare function run<A, E>(op: Op<A, E>, deps?: object, ctx?: RunOptions): Promise<Result<A, E>>;
export declare function run<A, E, R>(op: Op<A, E, R>, deps: R, ctx?: RunOptions): Promise<Result<A, E>>;

/** A class whose instances an airlock can classify into (any `NamedError` class qualifies). */
export type FailureClass = abstract new (...args: any[]) => unknown;

/**
 * A failure class that is safe to repeat: its instances carry `transient: true` (DL-54, Q-P3-09
 * closed). Only such classes may be listed in an airlock's `transient`; the ready classifiers of
 * the recipes pre-mark theirs.
 *
 *     class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> { readonly transient = true as const; }
 *
 * ⚑ Q-API-core-17 (new, open): the flag is an instance field here; a second argument of
 *   `NamedError` is the alternative.
 */
export type TransientClass = abstract new (...args: any[]) => { readonly transient: true };

/** Extra tries an airlock makes after a transient failure (DL-54; CC-15: a named default). */
export declare const AIRLOCK_RETRY_TIMES: 3;
/** Wait before the first extra try, in ms; later waits grow by `AIRLOCK_RETRY_FACTOR` (DL-54). */
export declare const AIRLOCK_RETRY_BASE_MS: 100;
/** Growth of the wait per extra try (DL-54). */
export declare const AIRLOCK_RETRY_FACTOR: 2;
/** Upper bound of one wait, in ms (DL-54). */
export declare const AIRLOCK_RETRY_MAX_DELAY_MS: 2000;

/** Tells whether a failure carries the flag `transient: true` (DL-169). */
export declare const isTransient: (failure: unknown) => boolean;

/**
 * How an airlock retries its transient failures. Every field has a named default. Each wait is
 * `min(maxDelay, base * factor ** (try - 1))` with full jitter (a random value below it, PT-20),
 * on the run's clock and random source.
 * One shared, user-owned `policies` module holds these objects (DL-42): the airlock says WHICH
 * errors are transient, the policy says HOW to retry, for example
 * `export const network = { times: 3, base: 100, maxDelay: 2_000 } satisfies AirlockRetry`.
 */
export interface AirlockRetry {
  /** Extra tries after the first call. Default `AIRLOCK_RETRY_TIMES`. A non-negative safe integer. */
  readonly times?: number;
  /** Default `AIRLOCK_RETRY_BASE_MS`. */
  readonly base?: number;
  /** Default `AIRLOCK_RETRY_FACTOR`. */
  readonly factor?: number;
  /** Default `AIRLOCK_RETRY_MAX_DELAY_MS`. */
  readonly maxDelay?: number;
}

/** Options of `airlock` without a transient list: every classified error is a typed failure. */
export interface AirlockOptions<C> {
  /**
   * Turns whatever the outside call threw or rejected with into a typed failure. Required, so
   * every failure is typed. Called once per failed attempt. If `classify` itself throws, that
   * is a defect.
   */
  readonly classify: (thrown: unknown) => C;
}

/** Options of `airlock` with a transient list. */
export interface TransientAirlockOptions<C, T extends readonly TransientClass[]> extends AirlockOptions<C> {
  /**
   * Classes of classified errors that are safe to repeat. A call that ends in one of them is
   * tried again (DL-16). These classes stay in the returned op's failure type.
   * Only classes whose instances carry `transient: true` are accepted (compile error otherwise);
   * lint `no-unsafe-transient` (error) checks the call sites. A SQL deadlock or serialization
   * failure is transient only on the airlock that wraps the whole transaction, never on a
   * statement-level one (DL-54, Q-P3-19 closed).
   * When the retries run out, the op returns the last classified failure as a typed failure
   * (`err(last)`), exactly like `retry()`: no defect and no wrapper.
   * Decided: DL-201 (Q-API-core-13 closed).
   */
  readonly transient: T;
  /**
   * How the transient classes are retried. Default: on, with the `AIRLOCK_RETRY_*` constants
   * (3 extra tries, 100 ms base, ×2 with jitter, cap 2 s; DL-54, Q-P3-08 closed).
   * `false` turns retry off: the first classified failure is the result, as if no list
   * were given. Code migrated from Effect is written with `retry: false` (DL-56), because
   * Effect's promise wrapper does not retry.
   */
  readonly retry?: AirlockRetry;
}

/** The same list with retry switched off: nothing is repeated. */
export interface NoRetryAirlockOptions<C, T extends readonly TransientClass[]> extends AirlockOptions<C> {
  readonly transient: T;
  readonly retry: false;
}

/**
 * What `airlock` returns: a wrapper that turns one outside call into an op.
 * `call` receives the run's own signal (no new `AbortController` is allocated); pass it on when
 * the library accepts one. The op it builds has no name of its own: spans and stack frames
 * show the enclosing op (⚑ Q-API-core-18, new, open: should an airlock call take a name?).
 */
export interface Airlock<E> {
  <A>(call: (signal: AbortSignal) => PromiseLike<A> | A): Op<A, E, {}>;
}

/**
 * The one way to bring a promise-returning or throwing call into an op (DL-16, DL-29; CC-17).
 *
 *     // airlocks/pg.ts: one per library, user-owned, copied from a recipe (DL-05).
 *     // Placement (DL-43): a workspace library in a monorepo, `airlocks/` in a single app.
 *     export const pg = airlock({ classify, transient: [ConnectionLost], retry: policies.network });
 *     const rows = await use(pg((signal) => deps.db.query(sql, { signal })));
 *
 *     // a one-off call: an inline airlock with a classifier and no transient list (no retry)
 *     const res = await use(airlock({ classify: (e) => new FetchFailed({ cause: e }) })((signal) => fetch(url, { signal })));
 *
 * - Resolution → `ok`. A rejection, or a synchronous throw inside `call`, → `classify(thrown)`
 *   becomes the typed failure.
 * - Without `transient` nothing is retried: one call, one result.
 * - With `transient` the listed classes are retried by default (DL-54); `retry: false` opts out.
 * - When the signal aborts while `call` is pending, or during a wait between tries, the op
 *   rejects with `signal.reason` at once and `classify` is not called; the abandoned promise's
 *   later result or rejection is ignored (⚑ D-61 / Q-B-coreconc01-10; recommended, not decided).
 * - The module that owns an airlock exports an explicit failure union; the compiler checks it
 *   against `classify` through the returned `Airlock<E>` type (DL-16).
 * - Outbound only. Inbound airlocks (platform → op) are recipes written with `run`; whether
 *   `airlock` gets an inbound form is open (Q-P3-14).
 */
export declare function airlock<C>(options: AirlockOptions<C>): Airlock<C>;
export declare function airlock<C, const T extends readonly TransientClass[]>(
  options: NoRetryAirlockOptions<C, T>,
): Airlock<C>;
export declare function airlock<C, const T extends readonly TransientClass[]>(
  options: TransientAirlockOptions<C, T>,
): Airlock<C>;

// ─────────────────────────────────────────────────────────────────────────────
// 5. NamedError failures
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Instance shape shared by every `NamedError` class: an `Error` whose `name` is a literal (DL-58 C4:
 * failures are told apart by the platform field `name`; there is no second discriminant field).
 * `stack` is captured at construction (⚑ D-61 / Q-B-coreother02-04; recommended, not decided).
 */
export interface NamedError<Name extends string> extends Error {
  readonly name: Name;
  /**
   * Wire form: `{ name, ...fields }`. No `stack` and no `cause` unless `cause` is a declared field;
   * the W3C trace id travels instead (a dev-mode opt-in may add the stack locally, never in
   * production). Migrated apps keep `_tag` on the wire through a `@deprecated` mapping.
   * D-24 decided 1 Dec (DL-115, Q-MIG-21 / DL-96).
   */
  toJSON(): { readonly name: Name; readonly [field: string]: unknown };
}

/**
 * Constructor returned by `NamedError(name)`. The type argument is the fields object. It cannot
 * declare a field called `name` (that is the discriminant): such a class cannot be constructed.
 */
export interface NamedErrorConstructor<Name extends string> {
  new <Fields extends object = {}>(
    ...args: "name" extends keyof Fields
      ? [fieldsCannotDeclareName: never]
      : {} extends Fields ? [fields?: Fields] : [fields: Fields]
  ): NamedError<Name> & Readonly<Fields>;
}

/**
 * Base for typed failures: `class NotFound extends NamedError('NotFound')<{ id: string }> {}`.
 *
 * - The instance is an `Error` with `name === 'NotFound'` and the given fields as own enumerable
 *   read-only properties: `e.name === 'NotFound'`, `switch (e.name)`, `recover(op, { NotFound: … })`.
 *   Only own enumerable keys of the fields object are copied; a key named `__proto__` is stored
 *   as data and never changes the prototype.
 * - A `message` field, when given, is the error message; otherwise the message is the name.
 * - No fields type argument: the constructor takes no argument.
 * - For failures only: data unions use `kind`; matching is `switch` + `satisfies never` (D-29, DL-118). No metadata such as
 *   exit codes or telemetry levels (⚑ D-35). The one flag core reads is `transient` (DL-54).
 */
export declare function NamedError<Name extends string>(name: Name): NamedErrorConstructor<Name>;

/**
 * The failure `timeout(op, ms)` adds when no `orElse` is given. `ms` is the configured
 * limit; the message names it. The name is not the platform's: `AbortSignal.timeout` aborts with a
 * `DOMException` named `TimeoutError`. `timeout` returns at the deadline after aborting the
 * signal; it does not wait for code that ignores the signal (like `tokio::time::timeout`).
 * D-03 decided 1 Dec (DL-114); migration maps Effect's timeout failure to this class.
 */
export declare class TimeoutLimitError extends Error implements NamedError<"TimeoutLimitError"> {
  constructor(fields: { readonly ms: number });
  readonly name: "TimeoutLimitError";
  readonly ms: number;
  toJSON(): { readonly name: "TimeoutLimitError"; readonly [field: string]: unknown };
}

/**
 * Marks a branch that cannot happen, like Rust's `panic!`: throws an `UnreachableError` defect
 * with the message.
 * The lint `no-throw-in-op` (DL-122) bans `throw` in op bodies; this is the one sanctioned way.
 */
export declare function unreachable(message?: string): never;

// ─────────────────────────────────────────────────────────────────────────────
// 6. Combinators (op in, op out; nothing runs until the returned op is called)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What an `orElse` handler or a `timeout` `orElse` option returned: an op, run next with the same
 * deps and context. This reads the value of that op, or the awaited value of any other type.
 * To end in a new typed failure, use `mapError`, or return an op that fails.
 * ⚑ Q-API-core-01 (new; recommended here, not decided).
 */
export type ReturnedValue<X> = X extends AnyOp ? ValueOf<X> : Awaited<X>;
/** Typed failures an `orElse` handler can introduce (through the op it returns). */
export type ReturnedError<X> = X extends AnyOp ? ErrorOf<X> : never;
/** Deps an `orElse` handler can introduce (through the op it returns). */
export type ReturnedDeps<X> = Intersect<X extends AnyOp ? Deps<X> : {}>;

/**
 * Transforms the value. `f` is called only for `ok`, with exactly one argument and
 * `this === undefined`; its return value is used as is (not awaited, not run).
 * A throw inside `f` is a defect. To chain another op, write a body (CC-08: no `flatMap`).
 */
export declare function map<A, E, R, B>(op: Op<A, E, R>, f: (value: A) => B): Op<B, E, R>;

/**
 * Transforms the typed failure. `f` is called only for a typed failure; never for a
 * defect or an abort, which pass through unchanged. A throw inside `f` is a defect.
 */
export declare function mapError<A, E, R, E2>(op: Op<A, E, R>, f: (error: E) => E2): Op<A, E2, R>;

/**
 * Observes the value. `f` is called once for `ok`; its result is awaited and then
 * discarded; the original value passes on. Not called on failure. A throw or rejection is a defect.
 */
export declare function tap<A, E, R>(op: Op<A, E, R>, f: (value: A) => unknown): Op<A, E, R>;

/**
 * Replaces any typed failure. `handler` is called only for a typed failure. It returns an op
 * (run next; its value, failures and deps join the result type); a plain value is a compile
 * error (DL-337). Never called for a defect or an abort.
 */
export declare function orElse<A, E, R, X extends AnyOp>(
  op: Op<A, E, R>,
  handler: (error: E) => X,
): Op<A | ReturnedValue<X>, ReturnedError<X>, R & ReturnedDeps<X>>;

/**
 * `name` literals found in a failure union (DL-58: the platform field `name` tells failures apart).
 * A member whose `name` is only `string` (a plain `Error` in `E`) widens this to `string`, and
 * the key check of `recover` is then lost for that op: keep failure unions to `NamedError` classes
 * (⚑ Q-API-core-20, new, open: a stricter form broke inference for inline generic ops).
 */
export type NameOf<E> = E extends { readonly name: infer T extends string } ? T : never;

/** One optional handler per failure name of `E`. */
export type Handlers<E> = { readonly [T in NameOf<E>]?: (error: Extract<E, { readonly name: T }>) => unknown };

/**
 * Empty when every handler key is a failure name of `E`, or while `E` is still `unknown` (an op built
 * inline, not inferred yet); otherwise one required extra argument that names the unknown keys, so that
 * a typo or a failure that cannot occur is a compile error.
 */
export type UnknownTags<E, H> = unknown extends E
  ? []
  : [Exclude<keyof H, NameOf<E>>] extends [never]
    ? []
    : [unknownTag: Exclude<keyof H, NameOf<E>>];

/**
 * Maps a handler whose result is an op (or a promise of one) to a message literal type, so that
 * the handler is a compile error. `recover` handlers return values only (DL-337).
 */
export type ValueHandlers<H> = {
  readonly [K in keyof H]: H[K] extends (error: never) => infer X
    ? [Extract<Awaited<X>, AnyOp>] extends [never]
      ? H[K]
      : "recover handler returns an op; use orElse for an op or mapError for a new failure"
    : H[K];
};

/** Union of the awaited values the given handlers return. */
export type HandlerReturn<H> = { [K in keyof H]: H[K] extends (error: never) => infer X ? Awaited<X> : never }[keyof H];

/**
 * Handles failures by `name` and removes the handled classes from `E` (G4 "recover"; DL-58).
 * When every name is handled, `E` becomes `never`.
 *
 * - Only the handler whose key equals the failure's `name` runs, with that failure.
 * - A failure with another name, or with none, passes through unchanged.
 * - A handler returns a value (or a promise of one). A function it returns is the value and is never run.
 * - A handler that returns an op is a compile error: use `orElse` for an op, `mapError` for a new failure.
 * - A key that is not a failure name of `E` is a type error (reported as a missing argument named `unknownTag`).
 * - Never called for a defect or an abort.
 */
export declare function recover<A, E, R, H extends Handlers<E>>(
  op: Op<A, E, R>,
  handlers: H & ValueHandlers<H>,
  ...unknownTags: UnknownTags<E, H>
): NoInfer<Recovered<Op<A, E, R>, H>>;

/**
 * Result of `recover`: the op with the handled tags removed from its failures, plus the values
 * the handlers return. Written over the op type `O` so that inference stays stable when
 * `recover` wraps another generic call inside `use(…)`.
 */
export type Recovered<O, H> = Op<
  ValueOf<O> | HandlerReturn<H>,
  Exclude<ErrorOf<O>, { readonly name: keyof H }>,
  Deps<O>
>;

/**
 * Supplies some deps now; the returned op requires only the rest (G2 "narrows R").
 *
 * - The inner op sees `{ ...callerDeps, ...deps }`: the provider nearest to the op wins
 *   (⚑ D-36 / Q-B-coreother02-01). The caller's object is never mutated.
 * - The override lasts exactly as long as the inner op's run.
 * - Extra keys are accepted (⚑ D-36 / Q-U-P02-32).
 */
export declare function provide<A, E, R, P extends Partial<R>>(op: Op<A, E, R>, deps: P): Op<A, E, Omit<R, keyof P>>;

/**
 * Reports how an op ended instead of ending that way. The returned op always resolves `ok`
 * with a `Result`; it has no typed failures and does not reject for a defect or an abort
 * of the wrapped op.
 *
 * In a body: `const o = await use(settle(sub))`. At the edge `run` already reports the same
 * four kinds, so no `settle` is needed there (DL-27).
 * After observing an `aborted` outcome the caller should stop or re-check `signal.aborted`.
 *
 * D-01 decided 1 Dec (DL-113): combinator form, `await use(settle(sub))`. When only the typed
 * failure matters, use `asResult` (DL-153).
 */
export declare function settle<A, E, R>(op: Op<A, E, R>): Op<Result<A, E>, never, R>;

/**
 * Turns the typed failure of an op into a value. The returned op resolves `ok` with a `Result` of
 * kind `ok` or `failure`; a defect or an abort of the wrapped op still rejects.
 *
 * In a body: `const r = await use(asResult(sub))`. Use `settle` to get all four kinds (DL-153).
 */
export declare function asResult<A, E, R>(op: Op<A, E, R>): Op<Result<A, E>, never, R>;

/**
 * Lets an op finish even if the caller is aborted (N-C08-02). Inside, `signal` never aborts.
 *
 * When the caller's signal aborts while the shielded op runs: the op runs to completion,
 * the caller waits for it, and then the shielded op rejects with the caller's
 * `signal.reason`. Its value or typed failure is dropped; a defect raised inside wins.
 *
 * ⚑ D-38 / Q-B-coreconc01-06 (decided 1 Dec late, DL-139).
 */
export declare function shield<A, E, R>(op: Op<A, E, R>): Op<A, E, R>;

// ─────────────────────────────────────────────────────────────────────────────
// 7. Structured concurrency
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `group.spawn`. */
export interface SpawnOptions {
  /** Spawning with a key that a running child already holds aborts that child first. */
  readonly key?: PropertyKey;
  /** An extra signal that aborts only this child (⚑ D-38 / Q-U-P02-22). */
  readonly signal?: AbortSignal;
}

/**
 * Handle of a spawned child. The scope still owns the child and waits for it to end; the handle only
 * reads its outcome and aborts it.
 * ⚑ D-38 / Q-C09-01 (decided 1 Dec late, DL-139).
 */
export interface Task<A, E> {
  /** Resolves (never rejects) when the child has ended, cleanup included. */
  readonly done: Promise<Result<A, E>>;
  /** Aborts this child only. The scope does not fail because of it. */
  abort(reason?: unknown): void;
}

/** Options of `scope` (options last, DL-25). */
export interface ScopeOptions {
  /**
   * What happens to children still running when the body returns.
   * - `'abort'` (default, DL-28, like Effect): they are aborted, then awaited (cleanup included).
   * - `'join'`: the scope waits for them; they are aborted only when the scope fails or the
   *   outer signal aborts.
   *
   * Lint `explicit-scope-exit` (error) requires every `scope` call to state it, so nobody
   * relies on a silent default.
   * Q-API-core-04 re-decided 29 Nov evening: abort (DL-28).
   */
  readonly onExit?: "abort" | "join";
  /**
   * Upper bound, in ms, for the wait on children that do not stop after an abort (code that
   * ignores its signal). Default: none, the scope waits forever. When it passes, the scope ends
   * with the defect `AbandonedWork` naming the work that did not stop (DL-17). Lint
   * `bound-hard-deadlines` asks for it only at hard-deadline edges.
   */
  readonly abandonAfter?: number;
}

/**
 * The defect a scope reports when `abandonAfter` passes while a child has still not ended
 * (DL-17). A defect class, not a `NamedError` failure: it never appears in an op's `E`.
 * `names` lists the abandoned children (span or op names where known, else their spawn index).
 */
export declare class AbandonedWork extends Error {
  constructor(fields: { readonly names: readonly string[]; readonly ms: number });
  readonly name: "AbandonedWork";
  readonly names: readonly string[];
  readonly ms: number;
}

/** The handle a `scope` body receives. */
export interface Scope<E, R> {
  /**
   * Starts a child with the scope's deps and a signal linked to the scope
   * (`AbortSignal.any` of scope and `options.signal`). The child body runs synchronously
   * up to its first `await` before `spawn` returns (⚑ D-38 / Q-B-coreconc02-04).
   * Its failures must be declared by the scope and its deps satisfied by the scope's deps.
   * After the scope has closed, nothing runs and `done` resolves `aborted`.
   */
  spawn<A>(op: Op<A, E, R>, options?: SpawnOptions): Task<A, E>;
  /** Aborts every running child; resolves when all of them have ended (⚑ D-38 / Q-C09-01). */
  abort(reason?: unknown): Promise<void>;
  /** Number of children that have not ended yet. */
  readonly size: number;
  /** The scope's own signal: aborts when the caller aborts, when a child fails, or on `abort()`. */
  readonly signal: AbortSignal;
}

/**
 * A region that owns concurrent children (G2 RT-02). Returns an op; run it with `use`.
 *
 *     const total = await use(scope(async (group) => { group.spawn(a); group.spawn(b); return 1; }, { onExit: 'join' }));
 *
 * - The op ends only after the body has returned and every child has ended (or `abandonAfter` passed).
 * - Body returns while children run: `onExit: 'abort'` (default) aborts them and waits for their
 *   cleanup; `onExit: 'join'` waits for them to finish (DL-28).
 * - Fail-fast: the first child that ends in a typed failure or a defect aborts the other
 *   children and the scope ends with that failure or defect (⚑ RT-02 as confirmed by D-38).
 * - A child aborted through its own handle or `options.signal` does not fail the scope.
 * - Caller abort: all children are aborted; the scope waits for their cleanup, then rejects
 *   with the reason.
 * - `E` and `R` are inferred from the enclosing `use`; standalone, pass them:
 *   `scope<number, NotFound, { db: Db }>(…)`.
 */
export declare function scope<A, E = never, R = {}>(
  body: (s: Scope<E, R>) => Promise<A>,
  options?: ScopeOptions,
): Op<A, E, R>;
/**
 * With no arguments: a lease that ties releases to the enclosing block (DL-110):
 * `await using lease = scope(); const conn = await use(lease.adopt(pool.acquire()))`.
 * ⚑ Q-P3-50 (new, open): one name for the concurrency scope and the lease holder, as written in the decision.
 */
export declare function scope(): Lease;

/** A list or a record of ops. */
export type OpCollection = readonly AnyOp[] | { readonly [key: string | symbol]: AnyOp };

/** Member ops of a collection. */
export type MemberOf<T> = T extends readonly AnyOp[] ? T[number] : T[keyof T];

/** Turns `A | B` into `A & B` (deps of several ops are all required). */
export type Intersect<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never;

/** Deps required to run every op of a collection. */
export type DepsOfAll<T> = Intersect<Deps<MemberOf<T>>>;

/** Same shape as the collection, each op replaced by its value. */
export type ValuesOf<T> = { -readonly [K in keyof T]: ValueOf<T[K]> };

/** Same shape as the collection, each op replaced by its `Result`. */
export type ResultsOf<T> = { -readonly [K in keyof T]: Result<ValueOf<T[K]>, ErrorOf<T[K]>> };

/** Options of `all` and `allSettled`. */
export interface AllOptions {
  /**
   * How many ops run at once. Default `'unbounded'`: all start immediately, like `Promise.all`
   * (decided 30 Nov, DL-59; was ⚑ D-61 / Q-B-coreconc01-11). `1` is sequential.
   * Code migrated from Effect is written with `concurrency: 1`, Effect's default (DL-56).
   */
  readonly concurrency?: number | "unbounded";
}

/**
 * Runs every op and returns their values in the input's shape and order (tuple, array, or
 * record with string and symbol keys in key order). `all([])` is `ok([])`.
 *
 * - Fail-fast: the first typed failure or defect aborts the ops still running; ops not yet
 *   started never start; `all` waits for the aborted ops' cleanup, then ends with that ending.
 * - Several endings at once: defect > typed failure > aborted; the ones that lost are listed
 *   in `errors`; two or more defects reject as one `AggregateError` (D-04 / Q-P01-06, CC-01).
 * - Any iterable is accepted; under bounded concurrency the next op is pulled only when a
 *   slot frees (⚑ D-61 / Q-B-coreconc01-07).
 */
export declare function all<const T extends OpCollection>(
  ops: T,
  options?: AllOptions,
): Op<ValuesOf<T>, ErrorOf<MemberOf<T>>, DepsOfAll<T>>;
export declare function all<A, E, R>(ops: Iterable<Op<A, E, R>>, options?: AllOptions): Op<A[], E, R>;

/**
 * Runs every op to its end and returns one `Result` per op in the input's shape and order.
 * A typed failure does not stop the others. A defect or a caller abort still does, as in `all`.
 */
export declare function allSettled<const T extends OpCollection>(
  ops: T,
  options?: AllOptions,
): Op<ResultsOf<T>, never, DepsOfAll<T>>;
export declare function allSettled<A, E, R>(
  ops: Iterable<Op<A, E, R>>,
  options?: AllOptions,
): Op<Result<A, E>[], never, R>;

export interface RaceOptions {
  readonly startLazily?: boolean;
}

/**
 * First to settle wins, success or typed failure, like `Promise.race` (decided 30 Nov, DL-59:
 * `race` keeps the JavaScript meaning and `any` is exported next to it). The losers are
 * aborted and awaited before `race` ends. Ops are started in order, an array in one
 * synchronous pass; a race that the caller aborts during the start pass starts no further
 * op. An empty input is a defect (`RangeError`).
 * Effect's `race` waits for the first success: the migration writes `any` for it (DL-56).
 */
export declare function race<const T extends readonly AnyOp[]>(
  ops: T,
  options?: RaceOptions,
): Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>;
export declare function race<A, E, R>(
  ops: Iterable<Op<A, E, R>>,
  options?: RaceOptions,
): Op<A, E, R>;

/**
 * First success wins, like `Promise.any`; a typed failure does not end the race. The losers
 * are aborted and awaited. If every op fails, `any` fails with the failure that arrived
 * last and lists the earlier ones as `errors` on the result (⚑ Q-API-core-03).
 * A defect ends the race at once. An empty input is a defect (`RangeError`).
 * Decided 30 Nov (DL-59): exported next to `race`; this is what Effect's `race` maps to.
 */
export declare function any<const T extends readonly AnyOp[]>(
  ops: T,
): Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>;
export declare function any<A, E, R>(ops: Iterable<Op<A, E, R>>): Op<A, E, R>;

/**
 * The marker of an op that is safe to run more than once (DL-48: idempotency is a type).
 * A plain read-only property on the op function; nothing else about the op changes.
 */
export interface Idempotent {
  readonly idempotent: true;
}

/**
 * Marks an op as safe to repeat: `idempotent(charge(order))` when the call carries an
 * idempotency key (PT-34), or for any read. Returns the same behaviour with the marker set.
 *
 * - `timeout` keeps the marker; `retry` and `fallback` (`@better-effect/schedule`) require it
 *   when the op can fail with `TimeoutLimitError`: retrying a timed-out call that is not idempotent does
 *   not compile.
 * - Other combinators return an unmarked op. Mark the op that is retried:
 *   `retry(idempotent(timeout(map(x, f), 2_000)))`.
 * - The marker is a promise by the author; nothing checks it at run time.
 * ⚑ Q-API-core-16 (new, open): should `map`, `tap`, `provide`, `withSpan` and the other
 *   pass-through combinators keep the marker?
 */
export declare function idempotent<O extends AnyOp>(op: O): O & Idempotent;

/** Options of `timeout`. */
export interface TimeoutOptions<X extends AnyOp> {
  /**
   * Called once, after the deadline, with the op already aborted. Returns the fallback op
   * (run with the caller's deps and signal). A plain value is a compile error. A throw is a defect.
   */
  readonly orElse: () => X;
}

/**
 * Gives an op a deadline of `ms` milliseconds on the run's clock.
 *
 * - The op finishes first: its result passes through and the timer is cleared.
 * - The deadline passes first: the op's signal is aborted (reason: a `TimeoutLimitError`), and
 *   `timeout` ends at once with the typed failure `TimeoutLimitError { ms }`, or with `orElse()` when
 *   given. A late result is discarded (⚑ D-03 / Q-U-P02-02: it does not wait for a body
 *   that ignores its signal).
 * - An op that can complete without waiting wins over a deadline of `0`.
 * - Caller abort: op (or running fallback) is aborted; rejects with the caller's reason.
 *
 * - Idempotency (DL-48): a timed-out call may still be running on the other side. The result
 *   keeps the `Idempotent` marker only when the op had it; `retry` and `fallback` of
 *   `@better-effect/schedule` do not compile around an op that can fail with `TimeoutLimitError` and has
 *   no marker.
 *
 * D-03 decided 1 Dec (DL-114): `TimeoutLimitError` in `E`. D-11 decided 1 Dec (DL-107): `timeout` uses the
 * op clock; in production that is real timers / native `AbortSignal.timeout`; it follows `fakeClock`
 * only when a test passes one to `run`.
 */
export declare function timeout<A, E, R>(op: Op<A, E, R> & Idempotent, ms: number): NoInfer<Op<A, E | TimeoutLimitError, R> & Idempotent>;
export declare function timeout<A, E, R>(op: Op<A, E, R>, ms: number): NoInfer<Op<A, E | TimeoutLimitError, R>>;
export declare function timeout<A, E, R, X extends AnyOp>(
  op: Op<A, E, R>,
  ms: number,
  options: TimeoutOptions<X>,
): NoInfer<Op<A | ReturnedValue<X>, E | ReturnedError<X>, R & ReturnedDeps<X>>>;

// ─────────────────────────────────────────────────────────────────────────────
// 8. Resources
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A value paired with its release, not yet owned by anyone. Opaque: there is no `.value`.
 * Hand it to a lease: `await using lease = scope(); const db = await use(lease.adopt(resource(open, close)))`.
 * Wire handles (`lazy(…).lease`, `keyed(…).get(key)`) produce the same type.
 * D-16 decided 1 Dec, revised (DL-110): leases hand back the resource itself.
 */
export interface Resource<T> {
  readonly [resourceBrand]: T;
}
declare const resourceBrand: unique symbol;

/**
 * Ties releases to a block, `DisposableStack.adopt`-style. Create it with `scope()`; disposing it
 * (`await using`) runs every adopted release once, last adopted first.
 * A guard-only lease (a semaphore permit) has no inner value: `adopt` returns `void`.
 * D-16 decided 1 Dec, revised (DL-110); the same shape as native `DisposableStack.adopt`,
 * Effect's acquire/release (the value directly) and Rust guards (`Deref`).
 */
export interface Lease extends AsyncDisposable {
  /** Takes ownership of an acquisition and returns the resource itself; its release runs when the lease is disposed. */
  adopt<T, E, R>(acquisition: Op<Resource<T>, E, R>): Op<T, E, R>;
  /** Same, for an already acquired value (for example `keyed(…).peek(key)`). */
  adopt<T>(acquired: Resource<T>): T;
}

/** Options of `resource`. */
export interface ResourceOptions {
  /** Upper bound for `release`, in ms. Default `DEFAULT_RELEASE_DEADLINE_MS`. */
  readonly releaseDeadline?: number;
}

/**
 * Default upper bound for a `release` call, in milliseconds (CC-15 Defaults).
 * ⚑ D-39 / Q-U-P02-36 (a named default exists; DL-140 decided the named release deadline, the value 30 000 is still proposed: Q-P3-51..53).
 */
export declare const DEFAULT_RELEASE_DEADLINE_MS: 30000;

/**
 * Pairs acquisition with release (CC-05 Resources).
 *
 * - `acquire` is an op; its typed failure is the failure of the resource op, and then
 *   `release` does not run.
 * - `release(value)` runs exactly once, when the lease that adopted it is disposed (`await using`,
 *   LIFO with its neighbours), on success, failure, defect and abort alike. It receives
 *   only the value (⚑ D-39 / Q-U-P02-38). A throw or rejection from `release` is a defect.
 * - `acquire` and `release` are shielded from the caller's abort: an acquisition in
 *   flight finishes and is then released; the using code does not run (⚑ D-39 / Q-B-coreconc01-05).
 * - `release` is bounded by `releaseDeadline`; exceeding it is a defect named
 *   `ResourceReleaseTimeoutError`.
 */
export declare function resource<T, E, R>(
  acquire: Op<T, E, R>,
  release: (value: T) => void | PromiseLike<void>,
  options?: ResourceOptions,
): Op<Resource<T>, E, R>;

/**
 * Gives the event loop a turn inside a long CPU loop (DL-19; D-61 closed 30 Nov, DL-66, DL-76).
 * Ops never yield on their own (JavaScript behaviour); the lint `check-signal-in-loops` points here.
 * Uses `scheduler.yield()` where the platform has it, else a macrotask fallback (R1 RISK-03).
 * Resolves after the turn; it does not check the signal (call `signal.throwIfAborted()` for that).
 * Added to this declaration file 30 Nov (pass "voice3"): G2 listed it since DL-19.
 */
export declare function yieldNow(): Promise<void>;
