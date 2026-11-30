/**
 * @better-effect/core — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a
 * recommended answer from R5 (reconcile/R5-decision-list.md) that is NOT decided.
 * Clean room (ST-46): written from the better-effect design docs and behaviour spec only.
 * Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 26 (budget QG-01: 60). Type-only exports do not count (⚑ D-36).
 *
 * Propagation pass, 29 Nov 2026 evening: `run` never rejects and resolves to one of four kinds
 * (DL-27); the throwing runner and the promise-lifting helper of the earlier draft are removed
 * (DL-27, DL-29); `airlock` is the one way to bring a promise-returning call in (DL-16, DL-29);
 * `scope` takes `{ onExit: 'abort' | 'join' }`, default `'abort'` (DL-28), and `abandonAfter` (DL-17).
 * Count: 26 − 2 removed + `airlock` + `AbandonedWork` = 26.
 */

// ─────────────────────────────────────────────────────────────────────────────
// 1. Result
// ─────────────────────────────────────────────────────────────────────────────

/** Success branch of a `Result`. Plain data: no prototype, no hidden fields, no `toJSON`. */
export type Ok<A> = { readonly ok: true; readonly value: A };

/** Typed-failure branch of a `Result`. Plain data. */
export type Err<E> = { readonly ok: false; readonly error: E };

/**
 * What an op resolves to: a value or an expected (typed) failure.
 * Defects and aborts are never inside a `Result`: inside an op they travel as a rejection of the
 * op's promise, and `run` captures them as the `defect` and `aborted` kinds (DL-27, supersedes DL-07).
 */
export type Result<A, E> = Ok<A> | Err<E>;

/** Builds `{ ok: true, value }`. `value` is stored by reference. `ok(undefined)` is the empty success. */
export declare function ok<A>(value: A): Ok<A>;

/** Builds `{ ok: false, error }`. `error` is stored by reference; any value is allowed. */
export declare function err<E>(error: E): Err<E>;

// ─────────────────────────────────────────────────────────────────────────────
// 2. Outcome (what `run` resolves to and `settle` reports)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The four ways an op can end. A data union, so the discriminant is `kind` (never `_tag`).
 *
 * - `ok`: the value.
 * - `failure`: the typed failure, same object that was passed to `fail`.
 * - `defect`: the thrown value, same object, never re-wrapped.
 * - `aborted`: `signal.reason` of the signal that stopped the op.
 *
 * `suppressed` lists the endings that lost to the reported one when several happened
 * together (order: as they were observed). It is absent when nothing was suppressed.
 *
 * ⚑ D-01 / Q-U-P02-03 (shape, recommended, not decided).
 * ⚑ D-04 / Q-P01-06 (`suppressed` and precedence defect > failure > aborted; recommended, not decided).
 */
export type Outcome<A, E> =
  | { readonly kind: "ok"; readonly value: A }
  | { readonly kind: "failure"; readonly error: E; readonly suppressed?: readonly unknown[] }
  | { readonly kind: "defect"; readonly defect: unknown; readonly suppressed?: readonly unknown[] }
  | { readonly kind: "aborted"; readonly reason: unknown; readonly suppressed?: readonly unknown[] };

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
 * (for example the active span of `@better-effect/otel`, D-42). Unknown fields are passed down unchanged.
 *
 * Core creates no async context: a body, its sub-ops, its spawned children and its callbacks run in
 * the async context of the code that started them (⚑ D-38 / Q-P06-01; recommended, not decided).
 *
 * ⚑ D-36 / Q-U-P02-12 (call shape `(deps, ctx?)`; recommended, not decided). R5 writes the
 *   fields once as `{ signal, now, sleep, random }` (D-36) and once as a `clock` object
 *   (D-11, G2 §3.2); this spec uses the `clock` object. See core.md §8, Q-API-core-02.
 * ⚑ D-09 / Q-C10-05 (`random`; recommended, not decided).
 */
export interface RunContext {
  readonly signal?: AbortSignal;
  readonly clock?: Clock;
  readonly random?: () => number;
}

/**
 * A lazy, typed async operation: a plain async function with no brand and no hidden state.
 *
 * - `A`: value on success. `E`: union of declared typed failures. `R`: object type of required deps.
 * - Calling it runs the body once; calling it again runs it again.
 * - Resolves to `Result<A, E>`. Rejects with the thrown value on a defect, and with
 *   `signal.reason` when it stopped because its signal aborted.
 * - Never throws synchronously.
 *
 * ⚑ D-36 (no brand; two copies of `@better-effect/core` interoperate; recommended, not decided).
 */
export interface Op<A, E = never, R = {}> {
  (deps: R, ctx?: RunContext): Promise<Result<A, E>>;
}

/** Any op, for constraints. */
export type AnyOp = Op<any, any, any>;

/** Value type of an op (N-C08-03). */
export type ValueOf<O> = O extends Op<infer A, any, any> ? A : never;

/** Typed-failure union of an op (N-C08-03). */
export type ErrorOf<O> = O extends Op<any, infer E, any> ? E : never;

/** Deps object type of an op (G2 §5.2). */
export type Deps<O> = O extends Op<any, any, infer R> ? R : never;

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
   *   enclosing op resolves to `{ ok: false, error }` with the same error object.
   *   `finally` blocks and `using` disposals between here and the op boundary run.
   * - Defect or abort of the sub-op: rethrown unchanged.
   * - If this run's signal is already aborted, the sub-op is not started and `use`
   *   rejects with `signal.reason`.
   *
   * `use` takes an op only, never a `Result` (⚑ D-02 / Q-U-P02-05).
   */
  use<A>(sub: Op<A, E, R>): Promise<A>;

  /**
   * Ends the body with a typed failure. Never returns; write `return fail(e)` so that
   * control flow is visible. The op resolves to `{ ok: false, error }` with the same object.
   * Not callable when the spec declares no errors (`E` is `never`).
   * ⚑ D-30 (errors are always declared; recommended, not decided).
   */
  fail(error: E): never;

  /** Wall-clock epoch milliseconds from the run's clock. */
  now(): number;

  /** Waits `ms` on the run's clock. Rejects with the signal's reason when it aborts. */
  sleep(ms: number, options?: SleepOptions): Promise<void>;

  /**
   * A number in [0, 1) from the run's random source.
   * ⚑ D-09 / Q-C10-05 (recommended, not decided).
   */
  random(): number;
}

/**
 * Declares an op. Two calls: the first fixes the spec (type argument only), the second takes the body.
 *
 *     const loadUser = (id: string) =>
 *       op<{ errors: NotFound | DbError; deps: { db: Db } }>()(async ({ deps, fail, signal }) => { … });
 *
 * - `op()` with no type argument declares no failures and no deps.
 * - The body is a native async function: breakpoints, stacks and `await` are the platform's (DL-01).
 * - The body's return value becomes `{ ok: true, value }`. A value thrown by the body is a
 *   defect: the op's promise rejects with that same value, and `run` reports it as
 *   `{ kind: 'defect', defect }` with the same object (DL-27).
 * - Building an op runs nothing and allocates no `Error` (⚑ Q-B-coreother04-13, not in R5).
 */
export declare function op<Spec extends OpSpec = {}>(): <A>(
  body: (ctx: OpContext<SpecErrors<Spec>, SpecDeps<Spec>>) => Promise<A>,
) => Op<A, SpecErrors<Spec>, SpecDeps<Spec>>;

// ─────────────────────────────────────────────────────────────────────────────
// 4. Running
// ─────────────────────────────────────────────────────────────────────────────

/** Arguments of `run` after the op: deps may be omitted when none are required. */
export type RunArgs<R> = {} extends R ? [deps?: R, ctx?: RunContext] : [deps: R, ctx?: RunContext];

/**
 * Runs an op: `run(op, deps, { signal })`. The only runner (DL-27, one way per task).
 *
 * - Never rejects and never throws synchronously. Always resolves to an `Outcome<A, E>`:
 *   - `{ kind: 'ok', value }`;
 *   - `{ kind: 'failure', error }`: the typed failure, same object that was passed to `fail`;
 *   - `{ kind: 'defect', defect }`: the value the code threw, the original object with its own
 *     stack, never wrapped or copied;
 *   - `{ kind: 'aborted', reason }`: `signal.reason` of the run's signal. If the signal is already
 *     aborted on entry, the body is never called.
 * - At an edge: `const r = await run(x, deps); if (r.kind !== 'ok') …`. In tests:
 *   `expectOk(await run(x, deps))` from `@better-effect/test`.
 * - An edge that wants the platform's error channel to see a defect (a Lambda log, Sentry)
 *   reports or rethrows `r.defect` itself; `run` does not.
 * - Extra keys in `deps` are accepted (structural typing).
 *
 * ⚑ D-36 / Q-U-P02-11 (`run(op)` without deps when `R` is `{}`; recommended, not decided).
 * ⚑ D-01 (open): `run` and `settle` now report the same four kinds (premise changed by DL-27).
 * ⚑ Q-P3-31 (open): the field names of the run result (`value`, `error`, `defect`, `reason` here, as in `Outcome`).
 */
export declare function run<A, E, R>(op: Op<A, E, R>, ...args: RunArgs<R>): Promise<Outcome<A, E>>;

/**
 * An `Error` that carries a typed failure, for an edge that has to hand a failure to a channel
 * that only takes errors (a platform handler that must reject, a test runner).
 * Core never throws it (DL-27): an inbound airlock recipe constructs it when it needs one.
 * `error` and `cause` are the original failure object (same reference).
 * `message` names the failure's `_tag` when it has one.
 * ⚑ Q-B-coreother04-09 (fields `error` and `cause`; not in R5, batch assumption; not decided).
 * ⚑ Q-API-core-12 (new, open): does `OpFailure` stay a core export now that no core function throws it?
 *   The behaviour pass raised the same point as Q-P3-31, together with the field names of the run result.
 */
export declare class OpFailure<E = unknown> extends Error {
  constructor(error: E);
  readonly name: "OpFailure";
  readonly error: E;
  readonly cause: E;
}

/** A class whose instances an airlock may list as transient (any `Tagged` class qualifies). */
export type FailureClass = abstract new (...args: any[]) => unknown;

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
export interface TransientAirlockOptions<C, T extends readonly FailureClass[]> extends AirlockOptions<C> {
  /**
   * Classes of classified errors that are safe to repeat. A call that ends in one of them is
   * tried again, and these classes are removed from the returned op's failure type (DL-16).
   * ⚑ Q-API-core-13 (new, open): DL-16 does not say how the op ends when the tries are used up.
   *   The classes are gone from `E`, so this spec reports the last transient error as a defect
   *   (the original classified object); a typed "exhausted" failure is the alternative.
   *
   * ⚑ DV-14 / DL-16 (open, re-check Q-P3-23): whether listing a class turns retry on by default
   *   (DL-16, jittered backoff) or only marks it, with retry given explicitly, is NOT decided
   *   after DL-33. The retry count and delays are open as well (Q-P3-08). This spec keeps the
   *   DL-16 reading and does not fix numbers.
   */
  readonly transient: T;
}

/**
 * What `airlock` returns: a wrapper that turns one outside call into an op.
 * `call` receives the run's own signal (no new `AbortController` is allocated); pass it on when
 * the library accepts one.
 */
export interface Airlock<E> {
  <A>(call: (signal: AbortSignal) => PromiseLike<A> | A): Op<A, E, {}>;
}

/**
 * The one way to bring a promise-returning or throwing call into an op (DL-16, DL-29; CC-17).
 *
 *     // airlocks/pg.ts: one per library, user-owned, copied from a recipe (DL-05)
 *     export const pg = airlock({ classify, transient: [ConnectionLost] });
 *     const rows = await use(pg((signal) => deps.db.query(sql, { signal })));
 *
 *     // a one-off call: an inline airlock with a classifier and no transient list (no retry)
 *     const body = await use(airlock({ classify: (e) => new FetchFailed({ cause: e }) })((signal) => fetch(url, { signal })));
 *
 * - Resolution → `ok`. A rejection, or a synchronous throw inside `call`, → `classify(thrown)`
 *   becomes the typed failure.
 * - Without `transient` nothing is retried: one call, one result (the behaviour Effect users
 *   know from its promise-wrapping helper, DL-29).
 * - When the signal aborts while `call` is pending, the op rejects with `signal.reason` at once
 *   and `classify` is not called; the abandoned promise's later result or rejection is ignored
 *   (⚑ D-61 / Q-B-coreconc01-10; recommended, not decided).
 * - The module that owns an airlock exports an explicit failure union; the compiler checks it
 *   against `classify` through the returned `Airlock<E>` type (DL-16).
 * - Outbound only. Inbound airlocks (platform → op) are recipes written with `run`; whether
 *   `airlock` gets an inbound form is open (Q-P3-14).
 */
export declare function airlock<C>(options: AirlockOptions<C>): Airlock<C>;
export declare function airlock<C, const T extends readonly FailureClass[]>(
  options: TransientAirlockOptions<C, T>,
): Airlock<Exclude<C, InstanceType<T[number]>>>;

// ─────────────────────────────────────────────────────────────────────────────
// 5. Tagged failures
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Instance shape shared by every `Tagged` class: an `Error` with a literal `_tag`.
 * `name` equals `_tag`. `stack` is captured at construction
 * (⚑ D-61 / Q-B-coreother02-04; recommended, not decided).
 */
export interface TaggedError<Tag extends string> extends Error {
  readonly _tag: Tag;
  readonly name: Tag;
  /**
   * Wire form: `{ _tag, ...fields }`. No `stack`, no `cause` unless `cause` is a declared field.
   * ⚑ D-24 / Q-C11-09 (recommended, not decided).
   */
  toJSON(): { readonly _tag: Tag; readonly [field: string]: unknown };
}

/** Constructor returned by `Tagged(tag)`. The type argument is the fields object. */
export interface TaggedConstructor<Tag extends string> {
  new <Fields extends object = {}>(
    ...args: {} extends Fields ? [fields?: Fields] : [fields: Fields]
  ): TaggedError<Tag> & Readonly<Fields>;
}

/**
 * Base for typed failures: `class NotFound extends Tagged('NotFound')<{ id: string }> {}`.
 *
 * - The instance is an `Error` with `_tag`, `name` and the given fields as own enumerable
 *   read-only properties. Only own enumerable keys of the fields object are copied; a key
 *   named `__proto__` is stored as data and never changes the prototype.
 * - A `message` field, when given, is the error message; otherwise the message is the tag.
 * - No fields type argument: the constructor takes no argument.
 * - For failures only: data unions use `kind` (⚑ D-29 / Q-P01-01). No metadata such as
 *   exit codes or telemetry levels (⚑ D-35).
 */
export declare function Tagged<Tag extends string>(tag: Tag): TaggedConstructor<Tag>;

/**
 * The failure `timeout(op, ms)` adds when no `orElse` is given. `ms` is the configured
 * limit; the message names it.
 * ⚑ D-03 / Q-C08-01 (recommended, not decided).
 */
export declare class Timeout extends Error implements TaggedError<"Timeout"> {
  constructor(fields: { readonly ms: number });
  readonly _tag: "Timeout";
  readonly name: "Timeout";
  readonly ms: number;
  toJSON(): { readonly _tag: "Timeout"; readonly [field: string]: unknown };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Combinators (op in, op out; nothing runs until the returned op is called)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What a recovery callback returned, read as "a plain value, or an op to run next".
 * The callback's result is awaited. A function is then run as an op with the same deps and
 * context; anything else is the value. To end in a new typed failure, return an op that fails.
 * ⚑ Q-API-core-01 (new; recommended here, not decided).
 */
export type ReturnedValue<X> = X extends AnyOp ? ValueOf<X> : Awaited<X>;
/** Typed failures a recovery callback can introduce (through the op it returns). */
export type ReturnedError<X> = X extends AnyOp ? ErrorOf<X> : never;
/** Deps a recovery callback can introduce (through the op it returns). */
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
 * Replaces any typed failure. `handler` is called only for a typed failure. It returns a
 * plain value (the op then ends `ok` with it) or an op (run next; its value, failures and
 * deps join the result type). Never called for a defect or an abort.
 */
export declare function orElse<A, E, R, X>(
  op: Op<A, E, R>,
  handler: (error: E) => X,
): Op<A | ReturnedValue<X>, ReturnedError<X>, R & ReturnedDeps<X>>;

/** `_tag` literals found in a failure union. */
export type TagOf<E> = E extends { readonly _tag: infer T extends string } ? T : never;

/** One optional handler per tag of `E`. */
export type Handlers<E> = { readonly [T in TagOf<E>]?: (error: Extract<E, { readonly _tag: T }>) => unknown };

/**
 * Empty when every handler key is a tag of `E`; otherwise one required extra argument that
 * names the unknown keys, so that a typo or a failure that cannot occur is a compile error.
 */
export type UnknownTags<E, H> = [Exclude<keyof H, TagOf<E>>] extends [never]
  ? []
  : [unknownTag: Exclude<keyof H, TagOf<E>>];

/** Union of what the given handlers return. */
export type HandlerReturn<H> = { [K in keyof H]: H[K] extends (error: never) => infer X ? X : never }[keyof H];

/**
 * Handles failures by `_tag` and removes the handled tags from `E` (G4 "recover").
 * When every tag is handled, `E` becomes `never`.
 *
 * - Only the handler whose key equals the failure's `_tag` runs, with that failure.
 * - A failure with another tag, or with no `_tag`, passes through unchanged.
 * - A handler returns a plain value or an op, as in `orElse`.
 * - A key that is not a tag of `E` is a type error (reported as a missing argument named `unknownTag`).
 * - Never called for a defect or an abort.
 */
export declare function recover<O extends AnyOp, H extends Handlers<ErrorOf<O>>>(
  op: O,
  handlers: H,
  ...unknownTags: UnknownTags<ErrorOf<O>, H>
): Recovered<O, H>;

/**
 * Result of `recover`: the op with the handled tags removed from its failures, plus whatever
 * the handlers return. Written over the op type `O` so that inference stays stable when
 * `recover` wraps another generic call inside `use(…)`.
 */
export type Recovered<O, H> = Op<
  ValueOf<O> | ReturnedValue<HandlerReturn<H>>,
  Exclude<ErrorOf<O>, { readonly _tag: keyof H }> | ReturnedError<HandlerReturn<H>>,
  Deps<O> & ReturnedDeps<HandlerReturn<H>>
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
 * with an `Outcome`; it has no typed failures and does not reject for a defect or an abort
 * of the wrapped op.
 *
 * In a body: `const o = await use(settle(sub))`. At the edge `run` already reports the same
 * four kinds, so no `settle` is needed there (DL-27).
 * After observing an `aborted` outcome the caller should stop or re-check `signal.aborted`.
 *
 * ⚑ D-01 / Q-C08-12 (combinator form; recommended, not decided).
 */
export declare function settle<A, E, R>(op: Op<A, E, R>): Op<Outcome<A, E>, never, R>;

/**
 * Turns the typed failure into a value: resolves `ok` with the op's `Result<A, E>`.
 * Defects and aborts still reject.
 * In a body: `const r = await use(asResult(sub)); if (!r.ok) …`.
 *
 * ⚑ D-02 / Q-C08-02 (recommended, not decided).
 */
export declare function asResult<A, E, R>(op: Op<A, E, R>): Op<Result<A, E>, never, R>;

/**
 * Lets an op finish even if the caller is aborted (N-C08-02). Inside, `signal` never aborts.
 *
 * When the caller's signal aborts while the shielded op runs: the op runs to completion,
 * the caller waits for it, and then the shielded op rejects with the caller's
 * `signal.reason`. Its value or typed failure is dropped; a defect raised inside wins.
 *
 * ⚑ D-38 / Q-B-coreconc01-06 (recommended, not decided).
 */
export declare function shield<A, E, R>(op: Op<A, E, R>): Op<A, E, R>;

// ─────────────────────────────────────────────────────────────────────────────
// 7. Structured concurrency
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `s.spawn`. */
export interface SpawnOptions {
  /** Spawning with a key that a running child already holds aborts that child first. */
  readonly key?: PropertyKey;
  /** An extra signal that aborts only this child (⚑ D-38 / Q-U-P02-22). */
  readonly signal?: AbortSignal;
}

/**
 * Handle of a spawned child. The scope still owns the child and waits for it to end; the handle only
 * reads its outcome and aborts it.
 * ⚑ D-38 / Q-C09-01 (recommended, not decided).
 */
export interface Task<A, E> {
  /** Resolves (never rejects) when the child has ended, cleanup included. */
  readonly done: Promise<Outcome<A, E>>;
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
   * `require-abandon-after` asks for it only at hard-deadline edges.
   */
  readonly abandonAfter?: number;
}

/**
 * The defect a scope reports when `abandonAfter` passes while a child has still not ended
 * (DL-17). A defect class, not a `Tagged` failure: it never appears in an op's `E`.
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
 *     const total = await use(scope(async (s) => { s.spawn(a); s.spawn(b); return 1; }, { onExit: 'join' }));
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
   * How many ops run at once. Default `'unbounded'`: all start immediately, like `Promise.all`.
   * `1` is sequential. ⚑ D-61 / Q-B-coreconc01-11 (recommended, not decided).
   */
  readonly concurrency?: number | "unbounded";
}

/**
 * Runs every op and returns their values in the input's shape and order (tuple, array, or
 * record with string and symbol keys in key order). `all([])` is `ok([])`.
 *
 * - Fail-fast: the first typed failure or defect aborts the ops still running; ops not yet
 *   started never start; `all` waits for the aborted ops' cleanup, then ends with that ending.
 * - Several endings at once: defect > typed failure > aborted; two or more defects reject
 *   as one `AggregateError` (⚑ D-04 / Q-P01-06).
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

/**
 * First to settle wins, success or typed failure, like `Promise.race`. The losers are
 * aborted and awaited before `race` ends. Ops are started in order; once the race is
 * decided, ops not yet started never start. An empty input is a defect (`RangeError`).
 * ⚑ D-04 / Q-C08-03 (recommended, not decided).
 */
export declare function race<const T extends readonly AnyOp[]>(
  ops: T,
): Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>;
export declare function race<A, E, R>(ops: Iterable<Op<A, E, R>>): Op<A, E, R>;

/**
 * First success wins, like `Promise.any`; a typed failure does not end the race. The losers
 * are aborted and awaited. If every op fails, `any` fails with the failure that arrived
 * last and lists the earlier ones as `suppressed` on the outcome (⚑ Q-API-core-03, new).
 * A defect ends the race at once. An empty input is a defect (`RangeError`).
 * ⚑ D-04 / Q-C08-03 (recommended, not decided).
 */
export declare function any<const T extends readonly AnyOp[]>(
  ops: T,
): Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>;
export declare function any<A, E, R>(ops: Iterable<Op<A, E, R>>): Op<A, E, R>;

/** Options of `timeout`. */
export interface TimeoutOptions<X> {
  /**
   * Called once, after the deadline, with the op already aborted. Returns the fallback:
   * a plain value or an op (run with the caller's deps and signal). A throw is a defect.
   */
  readonly orElse: () => X;
}

/**
 * Gives an op a deadline of `ms` milliseconds on the run's clock.
 *
 * - The op finishes first: its result passes through and the timer is cleared.
 * - The deadline passes first: the op's signal is aborted (reason: a `Timeout`), and
 *   `timeout` ends at once with the typed failure `Timeout { ms }`, or with `orElse()` when
 *   given. A late result is discarded (⚑ D-03 / Q-U-P02-02: it does not wait for a body
 *   that ignores its signal).
 * - An op that can complete without waiting wins over a deadline of `0`.
 * - Caller abort: op (or running fallback) is aborted; rejects with the caller's reason.
 *
 * ⚑ D-03 / Q-C08-01 (`Timeout` in `E`), D-11 / Q-P03-04 (context clock); recommended, not decided.
 */
export declare function timeout<A, E, R>(op: Op<A, E, R>, ms: number): Op<A, E | Timeout, R>;
export declare function timeout<A, E, R, X>(
  op: Op<A, E, R>,
  ms: number,
  options: TimeoutOptions<X>,
): Op<A | ReturnedValue<X>, E | ReturnedError<X>, R & ReturnedDeps<X>>;

// ─────────────────────────────────────────────────────────────────────────────
// 8. Resources
// ─────────────────────────────────────────────────────────────────────────────

/**
 * An acquired value with its disposal: `await using db = await use(resource(open, close)); db.value`.
 * Same field name as leases in `@better-effect/wire` (⚑ D-16, D-39 / Q-U-P02-37).
 */
export interface Resource<T> extends AsyncDisposable {
  readonly value: T;
}

/** Options of `resource`. */
export interface ResourceOptions {
  /** Upper bound for `release`, in ms. Default `DEFAULT_RELEASE_DEADLINE_MS`. */
  readonly releaseDeadline?: number;
}

/**
 * Default upper bound for a `release` call, in milliseconds (CC-15 Defaults).
 * ⚑ D-39 / Q-U-P02-36 (a named default exists; the value 30 000 is proposed here, not decided).
 */
export declare const DEFAULT_RELEASE_DEADLINE_MS: 30000;

/**
 * Pairs acquisition with release (CC-05 Resources).
 *
 * - `acquire` is an op; its typed failure is the failure of the resource op, and then
 *   `release` does not run.
 * - `release(value)` runs exactly once, when the `Resource` is disposed (`await using`,
 *   LIFO with its neighbours), on success, failure, defect and abort alike. It receives
 *   only the value (⚑ D-39 / Q-U-P02-38). A throw or rejection from `release` is a defect.
 * - `acquire` and `release` are shielded from the caller's abort: an acquisition in
 *   flight finishes and is then released; the using code does not run (⚑ D-39 / Q-B-coreconc01-05).
 * - `release` is bounded by `releaseDeadline`; exceeding it is a defect.
 */
export declare function resource<T, E, R>(
  acquire: Op<T, E, R>,
  release: (value: T) => void | PromiseLike<void>,
  options?: ResourceOptions,
): Op<Resource<T>, E, R>;
