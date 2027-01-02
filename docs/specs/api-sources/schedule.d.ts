/**
 * @better-effect/schedule — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended
 * answer from R5 (reconcile/R5-decision-list.md) or a batch assumption that is NOT decided.
 * Clean room (ST-46): written from the better-effect design docs and behaviour spec only.
 * Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 15 (no export limit, DL-356). Type-only exports: 20.
 *
 * Propagation pass, 29 Nov 2026 evening (DL-33, retry defaults match Effect): `times` counts
 * extra tries; there is no wait between tries unless `delay` or `policy` is given (PT-20
 * backoff is opt-in); a `Retry-After` hint on the failure is honoured; every wait is a whole
 * number of milliseconds. Lint `no-instant-network-retry` (warning) flags a retry with no
 * wait around a network call.
 *
 * Pass 4, 30 Nov 2026: `retry` and `fallback` check the `Idempotent` marker of core (DL-48):
 * an op that can fail with `TimeoutLimitError` and is not marked `idempotent(…)` is a compile error.
 * Failures are matched by `name` (DL-58).
 * Not shipped (D-22): cron policies (platform scheduler plus a cron library).
 * Decided 30 Nov (DL-73, DL-81): a small clean-room circuit breaker and a rate limiter ship in this
 * package. Their API was decided 1 Dec (DL-101, Q-API-schedule-11), with breaker defaults (DL-89)
 * and a flat limiter error (DL-86); they are declared in section 9 below.
 */
import type { AnyOp, Deps, ErrorOf, Op, Intersect, NameOf, NamedError, ValueOf, Idempotent } from "./core.js";
import type { KeyValueStore } from "./cache.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Policies: plain functions of the decision info
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What a policy is told at each decision ("should there be another run, and after how long?").
 *
 * - `attempt`: runs made so far, so 1 at the first decision (⚑ D-12 / Q-C08-13).
 * - `elapsed`: ms since the first run started, on the run's clock (`monotonic()` when present).
 * - `startedAt`: epoch ms (`clock.now()`) when the first run started; `startedAt + elapsed`
 *   is "now" for calendar-aligned recipes (⚑ D-52 / Q-U-P02-40).
 * - `error`: the typed failure of the run just finished (`retry`, `fallback`), else absent.
 * - `value`: the value of the run just finished when it succeeded (`repeat`, or `retry` with
 *   `retryIf`), else absent.
 * - `random()`: the run's random source, a number in [0, 1) (⚑ D-09 / Q-C10-05; D-52 / Q-B-coreconc03-11).
 *
 * Generic in the op's failure and value types, inferred from the op (⚑ D-52 / Q-P03-06).
 */
export interface PolicyInfo<E = unknown, A = unknown> {
  readonly attempt: number;
  readonly elapsed: number;
  readonly startedAt: number;
  readonly error?: E;
  readonly value?: A;
  random(): number;
}

/**
 * A policy: returns the delay in ms before the next run, or `undefined` to stop.
 * Integer-millisecond timing (DL-33): a fractional delay is rounded up to the next whole ms
 * before the wait; `0` means "no wait" for `retry`.
 * Synchronous, no deps, cannot fail; a throw is a defect of the op that uses it (DL-27).
 * A negative or `NaN` delay is a defect (`RangeError`); `Infinity` is a defect too (use `undefined`).
 */
export type Policy<E = unknown, A = unknown> = (info: PolicyInfo<E, A>) => number | undefined;

/** Options of `exponential`. All in ms except `factor`. */
export interface ExponentialOptions {
  /** Delay before the first retry (attempt 1). Positive finite number. */
  readonly base: number;
  /** Growth per attempt. Default 2. Must be ≥ 1. */
  readonly factor?: number;
  /** Upper bound of a single delay. Default `Infinity` (no cap). */
  readonly maxDelay?: number;
}

/** Default growth factor of `exponential`: each wait is twice the one before. */
export declare const DEFAULT_EXPONENTIAL_FACTOR: 2;

/** Default longest wait of `exponential`: `Infinity`, so there is no cap. */
export declare const DEFAULT_EXPONENTIAL_MAX_DELAY: number;

/** A band of multipliers for `jitter`: deprecated, kept for Effect behaviour in migrated code. */
export interface JitterRange {
  readonly min: number;
  readonly max: number;
}

/**
 * `base * factor ** (attempt - 1)`, capped at `maxDelay`. Never stops by itself: the number of
 * runs is bounded by `times` (⚑ Q-API-schedule-02: `max` in old snippets meant a count).
 * Invalid options throw `RangeError` when `exponential(…)` is called (misuse, DL-27).
 */
export declare function exponential(options: ExponentialOptions): Policy<unknown, unknown>;

/**
 * Full jitter: each valid delay `d` of the wrapped policy becomes `Math.floor(d * info.random())`,
 * a value in [0, d). A stop or unusable delay passes through unchanged. A supplied range keeps
 * Effect's multiplier band for migrated code (DL-371, Q285 A).
 */
export declare function jitter<E, A>(policy: Policy<E, A>, range?: JitterRange): Policy<E, A>;

/**
 * Stops once `info.elapsed` is greater than `ms`; at `elapsed === ms` the wrapped policy still
 * decides (inclusive limit). Otherwise returns the wrapped policy's answer unchanged.
 */
export declare function maxElapsed<E, A>(policy: Policy<E, A>, ms: number): Policy<E, A>;

// ─────────────────────────────────────────────────────────────────────────────
// 2. Attempt events (observability hook shared by retry, repeat and fallback)
// ─────────────────────────────────────────────────────────────────────────────

/** Position of a run. All counters start at 1 except `step`, which is an index (DL-375). */
export interface AttemptPosition {
  /** Run number across the whole call (1 for the first run). */
  readonly attempt: number;
  /** Index of the `fallback` step (0 for `retry` and `repeat`). */
  readonly step: number;
  /** Run number inside the current step (equals `attempt` for `retry` and `repeat`). */
  readonly stepAttempt: number;
}

/**
 * One event per run start and exactly one end event per started run, in order.
 * A data union, so the discriminant is `kind` (D-29). End kinds mirror `Result` (D-01).
 * `duration`: ms that the run took. `delay`: ms until the next run, or `undefined` when no run follows (DL-375).
 * An abort is its own event, never a failure (DL-375).
 */
export type AttemptEvent<A, E> =
  | { readonly kind: "start"; readonly position: AttemptPosition }
  | { readonly kind: "ok"; readonly position: AttemptPosition; readonly value: A; readonly duration: number; readonly delay: number | undefined }
  | { readonly kind: "failure"; readonly position: AttemptPosition; readonly error: E; readonly duration: number; readonly delay: number | undefined }
  | { readonly kind: "defect"; readonly position: AttemptPosition; readonly defect: unknown; readonly duration: number }
  | { readonly kind: "aborted"; readonly position: AttemptPosition; readonly reason: unknown; readonly duration: number };

// ─────────────────────────────────────────────────────────────────────────────
// 3. retry
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Compile-time guard of `retry` and `fallback` (DL-48; G6 QS-45). When the op's failures include
 * core's `TimeoutLimitError`, a run that timed out may still be in progress on the other side, so running
 * it again is only safe for an op marked with `idempotent(…)`. The guard then requires the
 * marker: without it the call needs one more argument, named `markTheOpIdempotent`, that no
 * value can fill (the pattern `recover` uses for unknown keys), so the compiler reports
 * "Expected 3 arguments" and names it.
 * Fixes: wrap the op that is retried, `retry(idempotent(timeout(x, ms)))`, when the call is safe
 * to repeat (a read, or a write with an idempotency key, PT-34); or take `TimeoutLimitError` out of the
 * failures first, `retry(recover(timeout(x, ms), { TimeoutLimitError: … }))`; or put the `timeout` outside
 * the `retry`.
 */
export type RetrySafe<O> = 0 extends 1 & ErrorOf<O>
  ? [] // failure type `any` (also the state of an inline generic op during inference): no check
  : [Extract<ErrorOf<O>, { readonly name: "TimeoutLimitError" }>] extends [never]
    ? []
    : O extends Idempotent
      ? []
      : [markTheOpIdempotent: never];

/** Which typed failures may be retried: one failure name, a list of names, or a predicate. Default: every typed failure. */
export type RetryOnError<E> =
  | (unknown extends E ? string : NameOf<E>)
  | readonly (unknown extends E ? string : NameOf<E>)[]
  | ((error: unknown extends E ? never : E) => boolean | PromiseLike<boolean>);

/** `delay` (constant ms) or `policy`, never both. */
export type Spacing<E, A> =
  | { readonly delay?: number; readonly policy?: never }
  | { readonly delay?: never; readonly policy?: Policy<E, A> };

/**
 * The default reader of the `retryAfter` option of `retry` (CC-15: a named default): the failure's
 * own `retryAfter` field, in ms, when it is a non-negative finite number, else `undefined`.
 */
export declare const DEFAULT_RETRY_AFTER: (failure: unknown) => number | undefined;

/** Options of `retry` (the `RetryOptions` type of the conversion ledger). */
export type RetryOptions<A, E> = Spacing<E, A> & {
  /**
   * Number of extra tries after the first run, so at most `times + 1` runs (DL-33: decided,
   * like Effect; was ⚑ D-52 / Q-B-coreconc01-08).
   * Default 3 (⚑ Q-API-schedule-01: the number is proposed, not decided). A non-negative safe
   * integer or `Infinity`; anything else throws `RangeError` when `retry(…)` is called.
   * `Infinity` is for migrated code (DL-463): `no-unbounded-retry` reports it outside
   * `@deprecated` code (CC-06).
   */
  readonly times?: number;
  /** Failures that may be retried. A predicate that throws or rejects is a defect. */
  readonly retryOnError?: RetryOnError<E>;
  /**
   * Treat a successful value as a failed run (R3 B-01: "failures in disguise", for example a
   * 503 `Response`). When the retries are used up, the last value is returned as `ok`.
   * A predicate that throws or rejects is a defect.
   */
  readonly retryIf?: (value: A) => boolean | PromiseLike<boolean>;
  /**
   * Reads a "do not try again before" hint, in ms, from the failure of the run just finished
   * (DL-33: `Retry-After` is honoured). The wait before the next try is the larger of this hint
   * and the delay from `delay` / `policy` (or 0 when neither is given), so a hint applies even
   * to a retry with no policy. Default: `DEFAULT_RETRY_AFTER`, which reads the failure's own
   * `retryAfter` field when it is a non-negative finite number, else gives no hint.
   * `false` turns the hint off.
   * ⚑ Q-API-schedule-08: DL-168 decided the field name `retryAfter`; whether a hint is capped is open.
   */
  readonly retryAfter?: false | ((error: E) => number | undefined);
  /** Called synchronously for every event. A throw is ignored (⚑ Q-API-schedule-05). */
  readonly onAttempt?: (event: AttemptEvent<A, E>) => void;
};

/**
 * Runs `op`, and again after a retryable typed failure (or a value matched by `retryIf`)
 * while the budget and the policy allow. Same deps and context for every run.
 *
 * - Default spacing when neither `delay` nor `policy` is given: none. The next try starts at
 *   once (DL-33, like Effect). Backoff is opt-in: `policy: jitter(exponential({ base: 100 }))`
 *   is the PT-20 spelling. Lint `no-instant-network-retry` (warning) flags a `retry` without
 *   `delay` or `policy` around an op that calls the network.
 * - A `Retry-After` hint on the failure is honoured (`retryAfter` option).
 * - Ends with the outcome of the last run. Defects are never retried; an abort ends at once.
 * - Idempotency (DL-48): an op whose failures include `TimeoutLimitError` must carry the `Idempotent`
 *   marker (`RetrySafe`), otherwise the call does not compile.
 * - Waits on the run's clock (`sleep`) and its signal (⚑ D-11).
 * - Options are checked against the op: the type parameter is the op itself (`O`), and the
 *   options are typed from `ValueOf<O>` / `ErrorOf<O>`, so the op alone fixes the types. A
 *   policy typed for fewer failures than the op can produce is a compile error on the policy,
 *   not on the op. This form also infers when the op is built inline by a generic factory,
 *   `retry(transaction(body), { retryOnError: ["Deadlock", "SerializationFailure"] })` (DL-92) (consistency pass, 29 Nov: the
 *   earlier `<A, E, R>` + `NoInfer` form failed there on tsc 5.9.3 and 7.0.2, Q-API-sql-14,
 *   Q-API-ai-12; typetest fixture "inline generic op").
 */
export declare function retry<O extends AnyOp>(
  op: O,
  options?: RetryOptions<ValueOf<O>, ErrorOf<O>>,
  ...idempotency: RetrySafe<O>
): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;

// ─────────────────────────────────────────────────────────────────────────────
// 4. repeat
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `repeat` (the `RepeatOptions` type of the conversion ledger). */
export type RepeatOptions<A> = Spacing<never, A> & {
  /**
   * Number of repeats after the first run, so at most `times + 1` runs.
   * Default `Infinity`: the loop ends by `until`, the policy, a failure or the signal
   * (⚑ D-52 / Q-U-P02-41). Otherwise a non-negative safe integer, or `RangeError`.
   */
  readonly times?: number;
  /** Stop when this returns true for the latest value; that value is the result (⚑ D-52 / Q-P03-07). */
  readonly until?: (value: A) => boolean | PromiseLike<boolean>;
  /** As in `retry`. */
  readonly onAttempt?: (event: AttemptEvent<A, never>) => void;
};

/**
 * Runs `op`, then again after each success, until a limit says stop; ends `ok` with the last
 * value. The first typed failure ends the loop with that failure. Default spacing: none
 * (the next run starts after a yield to the event loop).
 */
export declare function repeat<O extends AnyOp>(op: O, options?: RepeatOptions<ValueOf<O>>): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;

// ─────────────────────────────────────────────────────────────────────────────
// 5. fallback (N-C09-01)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The failure a step reports when its deps factory rejected and no later step succeeded.
 * `step` is the step index; `cause` is the rejection value (same reference).
 * ⚑ D-52 / Q-B-coreother02-08 (a failed factory is a failed attempt), Q-API-schedule-06 (this tag).
 */
export declare class StepUnavailable extends Error implements NamedError<"StepUnavailable"> {
  constructor(fields: { readonly step: number; readonly cause: unknown });
  readonly name: "StepUnavailable";
  readonly step: number;
  readonly cause: unknown;
  toJSON(): { readonly name: "StepUnavailable"; readonly [field: string]: unknown };
}

/** Deps of a step: a partial deps object, or a factory that builds it for this step's first run. */
export type StepDeps<R> = Partial<R> | ((signal: AbortSignal) => PromiseLike<Partial<R>>);

/** One step of a `fallback`: deps to put in front of the caller's, and the retry rules of that step. */
export type FallbackStep<A, E, R> = Spacing<E, A> & {
  readonly deps?: [R] extends [never] ? object : StepDeps<R>;
  /** Retries inside this step (⚑ D-52 / Q-B-coreother02-06). Default 0: one run. */
  readonly times?: number;
  readonly retryOnError?: RetryOnError<E>;
  readonly retryIf?: (value: A) => boolean | PromiseLike<boolean>;
};

/** Options of `fallback`. */
export interface FallbackOptions<A, E> {
  readonly onAttempt?: (event: AttemptEvent<A, E | StepUnavailable>) => void;
}

/** Deps object a step provides (the factory's resolved type for a factory). */
export type ProvidedBy<S> = S extends { readonly deps: infer D }
  ? D extends (signal: AbortSignal) => PromiseLike<infer P> ? P : D
  : {};

/** Keys that every step provides; the caller no longer has to. */
export type ProvidedByAll<S extends readonly unknown[]> = Intersect<
  { [I in keyof S]: { readonly k: keyof ProvidedBy<S[I]> } }[number]
> extends { readonly k: infer K extends PropertyKey } ? K : never;

/** `StepUnavailable` when any step uses a deps factory, else `never`. */
export type FactoryFailure<S extends readonly unknown[]> = true extends {
  [I in keyof S]: S[I] extends { readonly deps: (signal: AbortSignal) => PromiseLike<unknown> } ? true : false;
}[number]
  ? StepUnavailable
  : never;

/**
 * Tries `op` under each step in order: the step's deps are spread over the caller's
 * (`{ ...callerDeps, ...stepDeps }`), runs are retried inside the step by its own rules, and
 * the next step starts only after the step's retries are used up (failover follows exhaustion).
 *
 * - A failure the step does not retry (`retryOnError` false) is final: no further step
 *   (⚑ D-52 / Q-B-coreother02-10).
 * - A defect or an abort is final at once.
 * - Ends with the first success, or with the last step's last outcome.
 * - The same idempotency guard as `retry` (DL-48, `RetrySafe`).
 * - `steps` must be non-empty; an empty list or an invalid `times` throws `RangeError` when
 *   `fallback(…)` is called.
 */
export declare function fallback<
  O extends AnyOp,
  const S extends readonly [FallbackStep<ValueOf<O>, ErrorOf<O>, Deps<O>>, ...FallbackStep<ValueOf<O>, ErrorOf<O>, Deps<O>>[]],
>(
  op: O,
  steps: S,
  options?: FallbackOptions<ValueOf<O>, ErrorOf<O>>,
  ...idempotency: RetrySafe<O>
): Op<ValueOf<O>, ErrorOf<O> | FactoryFailure<S>, Omit<Deps<O>, ProvidedByAll<S>>>;

// ─────────────────────────────────────────────────────────────────────────────
// 9. Circuit breaker and rate limiter (DL-73, DL-81; API DL-101, defaults DL-89, error DL-86)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The state of one breaker as plain JSON, as a store holds it under `key`. The store is the one port
 * `KeyValueStore` (`get` / `set` / `delete`, DL-171): a `Map` or a Keyv instance fits.
 * A stored value that is no such record counts as a closed breaker with no failures.
 */
export interface BreakerRecord {
  readonly state: "closed" | "open" | "half-open";
  /** Grows with each change of state, so a late call of an older period changes nothing. */
  readonly period: number;
  /** Failures in a row while closed. */
  readonly failures: number;
  /** Clock time in ms of the last opening. */
  readonly openedAt: number;
  /** Trials that succeeded while half-open. */
  readonly successes: number;
  /** Clock time in ms at which the slot of each running trial is free again. */
  readonly trials: readonly number[];
}

/** Named defaults of the breaker (CC-15). Decided 1 Dec (DL-89, Q-CB-02); migration writes Effect's explicit values. */
export declare const BREAKER_DEFAULTS: {
  /** Consecutive failures that open the breaker. */
  readonly failureThreshold: 5;
  /** Ms the breaker stays open before a half-open trial. */
  readonly open: 30000;
  /** Trials that must all succeed to close the breaker. */
  readonly halfOpenTrials: 1;
};

/**
 * Options of `breaker` (DL-101, DL-171). The three limits have named defaults; durations are ms numbers (DL-111).
 * Without a store, each `breaker(…)` value owns its state and takes no `key`.
 * With a `store`, `key` is required, and the breakers over one store and key share one state. The Redis recipe
 * package (`@better-effect/redis`, node-redis on Node, DL-86) provides a shared store (DL-82).
 * When the store fails, the breaker counts in memory until the store answers again (DL-171).
 */
export type BreakerOptions = {
  readonly failureThreshold?: number;
  readonly open?: number;
  readonly halfOpenTrials?: number;
} & (
  | { readonly store?: undefined; readonly key?: undefined }
  | { readonly store: KeyValueStore<BreakerRecord>; readonly key: string }
);

/**
 * The failure of a call that the breaker rejects: flat, `name` `CircuitOpen` (DL-101). `retryAfter` is in ms:
 * the time left while open, rounded up, and `0` while half-open with every trial slot taken (DL-171).
 * `key` is there only when the breaker has a store.
 */
export declare class CircuitOpen extends Error implements NamedError<"CircuitOpen"> {
  constructor(fields: { readonly retryAfter: number; readonly key?: string; readonly message?: string });
  readonly name: "CircuitOpen";
  readonly key?: string;
  readonly retryAfter: number;
  toJSON(): { readonly name: "CircuitOpen"; readonly [field: string]: unknown };
}

/**
 * Wraps an op in a circuit breaker: `breaker({ failureThreshold, open, halfOpenTrials, key, store })(op)`.
 * Closed → open after `failureThreshold` typed failures or defects in a row; open → fails at once with
 * `CircuitOpen` until the `open` period passed; half-open → all `halfOpenTrials` trials must succeed to
 * close it, and one failed trial reopens it for a fresh `open` period (DL-171).
 * An abort does not count and frees its trial slot. Ops wrapped by one `breaker(…)` value share its state;
 * there is no module-level state. One breaker library per project: lint `no-mixed-breakers` (DL-95).
 */
export declare function breaker(options?: BreakerOptions): <O extends AnyOp>(target: O) => Op<ValueOf<O>, ErrorOf<O> | CircuitOpen, Deps<O>>;

/** Options of `limiter` (DL-101). Token bucket by default (DL-81). */
export interface LimiterOptions {
  /** Calls allowed per window. */
  readonly limit: number;
  /** Window length in ms. */
  readonly window: number;
  /** One budget per key; default: one shared budget. */
  readonly key?: string;
  /** Default: in memory. */
  readonly store?: KeyValueStore<string>;
  /**
   * Counting algorithm. Default `"token-bucket"` (DL-81). Code migrated from Effect is written
   * with `"fixed-window"`, Effect's default, marked `@deprecated` (DL-121, DV-40).
   */
  readonly algorithm?: "token-bucket" | "fixed-window";
  /** Opt-in: wait for a slot (stopped by the signal) instead of failing at once. */
  readonly wait?: boolean;
}

/**
 * The failure a limiter adds when a key is over its limit: flat, no outer wrapper
 * (DL-86, Q-RL-02, DV-41). The codemod rewrites reads of Effect's inner fields. `retryAfter` is in ms.
 */
export declare class RateLimitExceeded extends Error implements NamedError<"RateLimitExceeded"> {
  constructor(fields: { readonly key: string; readonly retryAfter: number; readonly limit: number; readonly remaining: number });
  readonly name: "RateLimitExceeded";
  readonly key: string;
  readonly retryAfter: number;
  readonly limit: number;
  readonly remaining: number;
  toJSON(): { readonly name: "RateLimitExceeded"; readonly [field: string]: unknown };
}

/**
 * Wraps an op in a rate limiter: `limiter({ limit, window })(op)`. Over the limit it fails at
 * once with `RateLimitExceeded` (DL-81); `wait: true` waits instead. Adaptive limiting from
 * HTTP 429 + `Retry-After` is a recipe, not this function (DL-86, Q-RL-03).
 * One limiter library per project: lint `no-mixed-rate-limiters` (DL-88).
 */
export declare function limiter(options: LimiterOptions): <O extends AnyOp>(op: O) => Op<ValueOf<O>, ErrorOf<O> | RateLimitExceeded, Deps<O>>;
