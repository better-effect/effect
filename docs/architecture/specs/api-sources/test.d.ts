/**
 * @better-effect/test — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended
 * answer from R5 (reconcile/R5-decision-list.md) or a behaviour-batch assumption that is
 * NOT decided. Clean room (ST-46): written from the better-effect design docs and the
 * behaviour spec only. Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 6 (`fakeClock`, `seeded`, `fakeDeps`, `Unimplemented`, `expectOk`, `expectFailure`).
 * Budget: G2 §5.1 names 4 (`fakeClock`, deterministic scheduler, `fakeDeps`, `expectFailure`);
 * R5 fix 31 / D-53 adds `expectOk` and the seeded generator; the deterministic scheduler is
 * folded into `fakeClock.advance` (Q-API-test-01); `Unimplemented` is new (Q-API-test-04).
 * Type-only exports: 4 (do not count, ⚑ D-36).
 *
 * Runner-neutral (⚑ D-53 / Q-C40-05): no import of vitest, jest, node:test or node:assert;
 * works in Node, Bun, Deno and browser test runners. Not shipped: suite-shared deps helper,
 * test-timeout helper, fake logger, `expectDefect` / `expectAborted`, property-test helpers
 * (S-test-18 to S-test-22 give the documented patterns).
 *
 * In the published package the core import below reads `"@better-effect/core"`.
 */
import type { Clock, Outcome, Result, TagOf } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. fakeClock
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `fakeClock`. */
export interface FakeClockOptions {
  /**
   * Wall time the clock starts at: a `Date` or epoch milliseconds. Default `0` (1970-01-01T00:00:00Z),
   * so snapshots and formatted dates are the same on every machine.
   * ⚑ D-53 / Q-B-coreother02-05 (recommended, not decided).
   */
  readonly now?: Date | number;
}

/**
 * A clock that moves only when the test moves it. Pass it per run: `run(op, deps, { clock })`.
 * It implements core's `Clock` (`now`, `sleep`, `monotonic`), so every ambient `now()` / `sleep()`
 * of the run, every `timeout` deadline and every `@better-effect/schedule` delay waits on it
 * (⚑ D-11 / Q-P03-04). Timers that code starts by itself (`setTimeout`, `AbortSignal.timeout`,
 * third-party libraries) are not affected.
 *
 * Every member is an own property and none uses `this`: destructuring, spreading or inheriting
 * the object keeps working (`pending` on a spread copy is the value at the time of the spread).
 *
 * ⚑ D-53 / Q-P03-05 (`advance`, `set`, `pending`; no stall warning; recommended, not decided).
 */
export interface FakeClock extends Clock {
  /** Current wall time in epoch ms. Starts at `options.now`; moved by `advance` and `set`. */
  now(): number;
  /**
   * Monotonic reading in ms. Starts at `0` when the clock is created; moved forward by `advance`
   * and by a forward `set`; never moved back (⚑ D-11 / Q-C08-05).
   */
  monotonic(): number;
  /**
   * Registers a sleeper with deadline `monotonic() + ms`. Resolves when a move of the clock
   * reaches the deadline. `ms <= 0` (or `NaN`) resolves on its own at the next microtask, without
   * a move. Rejects at once with `signal.reason` when `signal` is already aborted or aborts
   * later; an aborted sleeper is removed and never stops a later move.
   */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  /**
   * Moves the clock forward by `ms`, stepping through each due deadline in order: at each step
   * `now()` and `monotonic()` read the deadline, the sleepers due then are resolved in the order
   * they were registered, and woken code runs until it next waits (microtasks drained, one host
   * macrotask turn). Sleepers registered by woken code during the move are honoured if their
   * deadline falls inside it. Resolves when the clock reads the target.
   *
   * Throws `RangeError` synchronously, changing nothing, when `ms` is negative, `NaN` or not finite.
   * Concurrent calls (and calls of `set`) are queued and run one after the other.
   */
  advance(ms: number): Promise<void>;
  /**
   * Sets the wall time. Forward: the same as `advance(target - now())`, ending exactly at
   * `target`. Backward: `now()` jumps back, `monotonic()` and pending deadlines stay where they
   * are, nothing wakes. Throws `RangeError` synchronously for an invalid `Date` or a non-finite number.
   */
  set(time: Date | number): Promise<void>;
  /**
   * Deadlines of the sleepers still waiting, as `monotonic()` readings (offsets from the clock's
   * creation), soonest first; ties in registration order. A fresh snapshot on each read.
   */
  readonly pending: readonly number[];
}

/**
 * Creates a fake clock (S-test-01 to S-test-11). Nothing to dispose: a clock owns no timer
 * while no move is in progress.
 */
export declare function fakeClock(options?: FakeClockOptions): FakeClock;

// ─────────────────────────────────────────────────────────────────────────────
// 2. Seeded random
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A deterministic source of numbers in [0, 1) for the `random` run option:
 * `run(op, deps, { random: seeded("checkout") })`.
 *
 * - The same seed gives the same sequence, on every runtime and in every release of the same
 *   major version (the algorithm is part of the contract; ⚑ Q-API-test-03).
 * - Every UTF-16 code unit of a string seed counts (trailing characters and astral characters
 *   included). A number seed is used through `String(seed)`, so `seeded(1)` equals `seeded("1")`.
 * - Each call returns a new generator that starts at the beginning; one generator object
 *   continues its own sequence. Create one per run for repeatable runs.
 * - Throws `RangeError` for a non-finite number seed.
 *
 * ⚑ D-09 / Q-C10-05, Q-B-coreother04-08 (shipped here, not in core; recommended, not decided).
 */
export declare function seeded(seed: string | number): () => number;

// ─────────────────────────────────────────────────────────────────────────────
// 3. fakeDeps
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What `fakeDeps` accepts for deps type `D`: any subset of the deps, and for each port only the
 * members the test needs. Functions and primitives are given whole.
 */
export type FakeDepsInput<D> = {
  readonly [K in keyof D]?: D[K] extends (...args: never) => unknown
    ? D[K]
    : D[K] extends object
      ? Partial<D[K]>
      : D[K];
};

/**
 * Builds a full deps object of type `D` from the parts a test scripts (CONVENTIONS: "fakeDeps
 * throws on an unscripted member").
 *
 * - A scripted member is returned as given (same reference, never wrapped).
 * - A plain object port (prototype `Object.prototype` or `null`) is wrapped so that reading a
 *   member it lacks gives a stand-in. Class instances, functions and primitives pass through as given.
 * - A dep key that was not scripted at all reads as a stand-in too.
 * - A stand-in named by its path (`"svc.two"`, `"log.info"`): calling it throws `Unimplemented`;
 *   reading a member of it gives a deeper stand-in; iterating it with `for await` rejects with
 *   `Unimplemented` on the first pull. Reading `then` or a symbol key gives `undefined`, so
 *   awaiting, printing and spreading a fake never throws.
 * - Through `use` or `run`, the throw surfaces as a defect (DL-27), not as a typed failure.
 *
 * Write `fakeDeps<Deps>({ … })`, or let the type come from the call site (`run(op, fakeDeps({ … }))`).
 */
export declare function fakeDeps<D extends object>(scripted?: FakeDepsInput<D>): D;

/**
 * The defect thrown when code touches a dep member that the test did not script.
 * `path` names it (`"svc.two"`); the message says it was called but not scripted.
 * A defect class, not a `Tagged` failure: it never appears in an op's `E`.
 * ⚑ Q-API-test-04 (name from B-Layer-coreconc02-10; runtime export; new).
 */
export declare class Unimplemented extends Error {
  constructor(path: string);
  readonly name: "Unimplemented";
  readonly path: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Narrowing assertions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Shape of the error the assertions throw. An `Error` named `AssertionError` with `actual`,
 * `expected` and `operator`, the fields test runners read to print a diff. Not a class export:
 * check `error.name`, not `instanceof`.
 */
export interface TestAssertionError extends Error {
  readonly name: "AssertionError";
  readonly actual: unknown;
  readonly expected: unknown;
  readonly operator: "expectOk" | "expectFailure";
}

/**
 * Returns the value of an `ok` result: `const user = expectOk(await run(loadUser(id), deps))`.
 * This is the test spelling of "run and unwrap" since `run` never rejects (DL-27).
 *
 * Accepts what `run` resolves to (an `Outcome`, four kinds) and also a plain `Result`
 * (the value of `asResult`). Throws a `TestAssertionError` when the argument is:
 * - a typed failure: the message names its `_tag` and message; `actual` is the argument;
 * - a defect: the message names the thrown value, and `cause` is that original object, so the
 *   test runner prints the real stack;
 * - aborted: the message names the reason; `cause` is the reason;
 * - neither shape: the message points at a missing `await` when it is a promise.
 * ⚑ D-53 / Q-C40-03 (recommended, not decided).
 */
export declare function expectOk<A>(result: Outcome<A, unknown> | Result<A, unknown>): A;

/**
 * Returns the typed failure of a failed result, narrowed to `tag` when one is given.
 * Accepts what `run` resolves to (an `Outcome`) and a plain `Result`.
 * Throws a `TestAssertionError` when the result is `ok`, when it is a defect or aborted (with
 * the thrown value or the reason as `cause`), when its failure has another `_tag` (the message
 * names both tags), or when the argument has neither shape.
 * `tag` must be a tag of the result's failure union (compile-time check).
 * ⚑ D-53 / Q-C40-03 (recommended, not decided).
 */
export declare function expectFailure<E>(result: Outcome<unknown, E> | Result<unknown, E>): E;
export declare function expectFailure<E, T extends TagOf<E>>(
  result: Outcome<unknown, E> | Result<unknown, E>,
  tag: T,
): Extract<E, { readonly _tag: T }>;
