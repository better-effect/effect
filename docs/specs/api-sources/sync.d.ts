/**
 * @better-effect/sync — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended
 * answer from R5 (reconcile/R5-decision-list.md) or a behaviour-batch assumption that is
 * NOT decided. Clean room (ST-46): written from the better-effect design docs and the
 * behaviour spec only. Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 6 (`channel`, `topic`, `semaphore`, `gate`, `taskSlot`, `taskMap`).
 * The one-shot cell of the earlier draft is removed (DL-34: use `Promise.withResolvers()`).
 * Budget: G2 §5.1 names `semaphore` and `channel`; accepted proposals add 4
 * (N-C10-02 `topic`, N-C09-03 `gate`, N-C09-02 `taskSlot`/`taskMap`). Type-only exports do not count (⚑ D-36).
 *
 * Conventions used throughout:
 * - Every wait takes an optional `AbortSignal`. When it aborts, the wait rejects with
 *   `signal.reason`, its waiter slot and listener are removed, and nothing it was about to
 *   take or give is lost (CC-02 Cancellation).
 * - Ends are values, not errors: an ended channel or subscription reads `undefined`; a send or
 *   publish that was not accepted resolves `false` (DL-103: no typed failure on channels).
 * - Misuse (bad sizes and counts) throws `RangeError` synchronously: a defect (⚑ D-48 / Q-B-coreconc03-01, DL-27).
 * - Waiters are served first come, first served (FIFO) unless a rule says otherwise.
 * - Nothing here is owned by the op that created it: a primitive created inside a child that is
 *   later aborted stays usable by everyone holding it.
 */

import type { Op, Result, Scope, Task } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. channel: a work queue (each item goes to exactly one receiver)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What a full buffer does with one more item.
 * - `wait`: the sender waits for room (backpressure). Default.
 * - `drop`: the new item is refused (`send`/`trySend` give `false` at once).
 * - `slide`: the oldest buffered item is evicted to make room; the send is accepted.
 */
export type Overflow = "wait" | "drop" | "slide";

/** Which send reaches a waiting reader. "newest" is for migrated Effect code only (DL-603). */
export type HandOff = "first" | "newest";

/**
 * Options of `channel`. The capacity is the required first argument, not an option
 * (DL-204), so every queue size is visible at the call.
 */
export interface ChannelOptions {
  readonly overflow?: Overflow;
  /** Default "first". "newest" is for migrated Effect code only, with capacity 0 and slide. */
  readonly handOff?: HandOff;
}

/** Options of `send`. */
export interface SendOptions {
  /** Aborts the wait for room. */
  readonly signal?: AbortSignal;
}

/** Options of `receive` on a channel or a subscription. */
export interface ReceiveOptions {
  /** Aborts the wait for an item. */
  readonly signal?: AbortSignal;
}

/** Options of `tryReceiveAll`. */
export interface TryReceiveAllOptions {
  /** The most items to take: an integer ≥ 0 (else `RangeError`). Default: all of them. */
  readonly max?: number;
}

/** Options of `close` on a channel or a topic. */
export interface CloseOptions {
  /** Why it closed; read back as `closeReason`. Only the first close sets it (DL-204). */
  readonly reason?: unknown;
  /**
   * `false` (default): graceful. Buffered items and items already handed to a waiting send stay
   * deliverable; new sends resolve `false`.
   * `true`: immediate. Buffered items are dropped, waiting receivers read `undefined`, waiting
   * senders resolve `false`, all in the same synchronous step.
   */
  readonly discard?: boolean;
}

/** The write side of a channel. A `Channel<T>` is assignable to it. */
export interface Sender<T> {
  /**
   * Offers one item. Resolves `true` when the item was accepted (buffered, handed to a
   * receiver, or accepted under slide) and `false` when closed or refused under drop.
   * At capacity 0, slide accepts and discards an unmatched item. A waiting receiver gets
   * the first matching send by default (DL-395).
   * Under `overflow: 'wait'` it waits for room. If `signal` aborts while waiting, the call
   * rejects with `signal.reason` and the item is withdrawn: it is never delivered later.
   * The item is stored by reference at the moment of the call.
   */
  send(value: T, options?: SendOptions): Promise<boolean>;
  /** Offers one item without waiting. `true` when accepted, `false` when it would have to wait, was refused, or the channel is closed. */
  trySend(value: T): boolean;
  /**
   * Closes the channel. Returns `true` the first time and `false` on every later call. A later
   * `close({ discard: true })` still drops what is buffered (DL-204). See `CloseOptions`.
   */
  close(options?: CloseOptions): boolean;
  /** `true` once `close` has been called (graceful or not). */
  readonly closed: boolean;
  /** The `reason` of the first `close`; `undefined` while open, or when it gave none (DL-204, DL-394). */
  readonly closeReason: unknown;
}

/**
 * The read side of a channel. A `Channel<T>` is assignable to it. Iterating with
 * `for await` receives until the channel is closed and drained; leaving the loop early does
 * not close the channel (other receivers may still be reading).
 */
export interface Receiver<T> extends AsyncIterable<T> {
  /**
   * Takes the oldest item, waiting while the channel is empty and open. Resolves `undefined`
   * once the channel is closed and drained. If `signal` aborts, rejects with `signal.reason`
   * and takes nothing (an item already reserved for this call goes back to the head).
   */
  receive(options?: ReceiveOptions): Promise<T | undefined>;
  /**
   * Takes the oldest item without waiting; `undefined` when no item is ready. With capacity 0
   * it takes the item of the oldest waiting sender.
   */
  tryReceive(): T | undefined;
  /**
   * Takes up to `max` items (default: all that are ready) without waiting, oldest first: the
   * buffered items or, with capacity 0, the items of waiting senders. Admits waiting senders into
   * the freed room. `max` must be an integer ≥ 0 (else `RangeError`). Does not close the channel.
   */
  tryReceiveAll(options?: TryReceiveAllOptions): T[];
  /** Number of buffered items. Items of waiting senders are not counted, so 0 does not mean done. */
  readonly size: number;
  /** `true` once `close` has been called. */
  readonly closed: boolean;
  /** As `Sender.closeReason`. */
  readonly closeReason: unknown;
  /**
   * Resolves when the channel is closed and no item is left to deliver: each buffered item and
   * each waiting send was taken, withdrawn by an abort or discarded. Never rejects.
   */
  readonly done: Promise<void>;
}

/** A bounded multi-producer, multi-consumer work queue. */
export interface Channel<T> extends Sender<T>, Receiver<T> {
  /** The capacity given at creation. */
  readonly capacity: number;
}

/**
 * Creates a channel (G1 parity row "Queue"; DL-204). `capacity` is required: an integer ≥ 0.
 * `0` is a direct hand-off: an item passes only from a sender to a receiver that meet (DL-172).
 * `T` excludes `undefined`, which marks the end of the channel (⚑ D-48 / Q-B-coreconc03-02).
 * Throws `RangeError` for a capacity that is negative, fractional, NaN or `Infinity`: a channel
 * is always bounded (DL-109). Invalid overflow or handOff modes also throw `RangeError`,
 * including "newest" without both capacity 0 and slide.
 */
export declare function channel<T extends {} | null>(capacity: number, options?: ChannelOptions): Channel<T>;

// ─────────────────────────────────────────────────────────────────────────────
// 2. topic: broadcast (every subscription sees every message from its own cursor)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Options of `topic` (N-C10-02; DL-204). The capacity is the required first argument.
 * - `overflow`: what a full subscription does with one more message (default `'wait'`: the
 *   publisher waits until every subscription has room).
 * - `replay`: how many of the last accepted messages a new subscription receives first
 *   (integer ≥ 0, default 0 = none) (⚑ D-15 / Q-C01-02).
 */
export interface TopicOptions {
  readonly overflow?: Overflow;
  readonly replay?: number;
}

/** Options of `publish`. */
export interface PublishOptions {
  /** Aborts the wait for room. */
  readonly signal?: AbortSignal;
}

/**
 * One subscriber's cursor. Dispose it (`using sub = t.subscribe()`) to leave the topic; a
 * disposed subscription reads `undefined` and frees its slot at once. Iterating with
 * `for await` reads until the topic is closed and this subscription is drained; leaving the
 * loop early disposes the subscription.
 */
export interface Subscription<T> extends Disposable, AsyncIterable<T> {
  /** As `Receiver.receive`: oldest unread message, `undefined` at the end. Abort rejects and loses nothing. */
  receive(options?: ReceiveOptions): Promise<T | undefined>;
  /** As `Receiver.tryReceive`. */
  tryReceive(): T | undefined;
  /**
   * Takes up to `max` unread messages (default: all) without waiting, oldest first. `max` must
   * be an integer ≥ 0; a negative, fractional or NaN count throws `RangeError` at once.
   */
  tryReceiveAll(options?: TryReceiveAllOptions): T[];
  /** Unread messages of this subscription (replayed ones included). */
  readonly size: number;
  /** The `closeReason` of the topic (DL-204). */
  readonly closeReason: unknown;
}

/** A broadcast hub. */
export interface Topic<T> {
  /**
   * Publishes one message to every live subscription. Resolves `true` when the topic accepted
   * it (also when nobody is subscribed: it is then stored only in the replay window, if any),
   * `false` when the topic is closed or, under `overflow: 'drop'`, when no subscription had room.
   * Under `'wait'` it waits until every subscription has room; if `signal` aborts meanwhile,
   * it rejects with `signal.reason` and the message reaches nobody.
   * ⚑ Q-B-coreconc05-02 (meaning of the boolean with no subscribers; batch assumption, not in R5).
   */
  publish(value: T, options?: PublishOptions): Promise<boolean>;
  /** Publishes without waiting; `false` if it would have to wait, was dropped, or the topic is closed. */
  tryPublish(value: T): boolean;
  /**
   * Starts a cursor at the current end of the topic, preceded by the replay window. After
   * `close` it returns a subscription that has already ended (DL-204).
   */
  subscribe(): Subscription<T>;
  /** Number of live (not disposed) subscriptions. */
  readonly subscribers: number;
  readonly capacity: number;
  readonly closed: boolean;
  /** As `Sender.closeReason`. */
  readonly closeReason: unknown;
  /** Resolves once the topic is closed. Never rejects. */
  readonly done: Promise<void>;
  /** Closes the topic; same rule as `channel` (⚑ D-48 / Q-B-coreconc03-04). `true` the first time. */
  close(options?: CloseOptions): boolean;
}

/**
 * Creates a topic (upstream PubSub; N-C10-02; DL-204). `capacity` is the required buffer size of
 * each subscription. Throws `RangeError` for a capacity that is not an integer ≥ 1 (a topic is
 * always bounded, DL-109), or a replay that is not an integer ≥ 0.
 */
export declare function topic<T extends {} | null>(capacity: number, options?: TopicOptions): Topic<T>;

// ─────────────────────────────────────────────────────────────────────────────
// 3. semaphore (with optional partitions, N-C10-01)
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `acquire`. */
export interface AcquireOptions {
  /** Permits to take as one unit. Integer ≥ 0, at most `capacity` (else `RangeError`). Default 1. */
  readonly permits?: number;
  /** Abort the wait. */
  readonly signal?: AbortSignal;
  /**
   * Fairness group (N-C10-01). Waiters of different partitions are served round-robin;
   * within a partition, in arrival order. All partitions share the one pool of permits.
   */
  readonly partition?: PropertyKey;
}

/**
 * Permits held as one unit. Synchronous `Disposable`: `using p = await sem.acquire()`
 * (⚑ D-48 / Q-RB-05). Disposing twice releases once. Released as a whole (⚑ Q-B-coreconc05-05,
 * batch assumption, not in R5). Not tied to the task that acquired it.
 */
export interface Permit extends Disposable {
  readonly permits: number;
}

/** A counting semaphore. `resize` changes its capacity (DL-172). */
export interface Semaphore {
  /**
   * Waits until `permits` are free and no earlier waiter is still queued, then takes them.
   * `permits: 0` resolves at once with an empty permit (⚑ Q-API-sync-01). More than
   * `capacity` throws `RangeError` at once (⚑ D-48 / Q-B-coreconc04-02).
   * Abort: rejects with `signal.reason`; permits reserved for this call go to the next waiter.
   */
  acquire(options?: AcquireOptions): Promise<Permit>;
  /** Takes permits only if they are free and nobody is queued; never waits. `undefined` otherwise. */
  tryAcquire(options?: Omit<AcquireOptions, "signal">): Permit | undefined;
  /** Free permits now. Never above `capacity`, never below 0. */
  readonly available: number;
  /** The capacity now: the one given at creation, or the one of the last `resize`. */
  readonly capacity: number;
  /** Changes the capacity. Takes the same numbers as `semaphore`, else `RangeError` (DL-172). */
  resize(capacity: number): void;
}

/**
 * Creates a semaphore. `capacity` is an integer ≥ 0 or `Infinity` (else `RangeError`)
 * (⚑ Q-B-coreother04-01, batch assumption, not in R5).
 */
export declare function semaphore(capacity: number): Semaphore;

// ─────────────────────────────────────────────────────────────────────────────
// 4. (removed) one-shot result cell
// ─────────────────────────────────────────────────────────────────────────────

// Removed 29 Nov 2026 evening (DL-34, Native first, PT-31): the platform has it.
// Use `const { promise, resolve, reject } = Promise.withResolvers<A>()`. A wait that must end
// when the op's signal aborts is `await use(airlock({ classify })(() => promise))` from core:
// an airlock rejects with `signal.reason` at once on abort and leaves the promise untouched.
// A typed failure is a resolved `Result`: `Promise.withResolvers<Result<A, E>>()`.

// ─────────────────────────────────────────────────────────────────────────────
// 5. gate: open / closed latch (N-C09-03)
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `gate`. */
export interface GateOptions {
  /** Initial state. Default `false` (closed). */
  readonly open?: boolean;
}

/** A latch that waiters pass while it is open. */
export interface Gate {
  /** Opens it: every current waiter is released; later waits pass at once until `close`. Synchronous. */
  open(): void;
  /** Closes it: waits started from now on wait. Waiters already released stay released. */
  close(): void;
  /** Releases exactly the waiters present now and leaves the gate closed. */
  pulse(): void;
  /** Resolves when the gate is open (at once if it already is). Abort rejects with `signal.reason`. */
  wait(signal?: AbortSignal): Promise<void>;
  readonly isOpen: boolean;
}

/** Creates a gate (upstream Latch; N-C09-03). */
export declare function gate(options?: GateOptions): Gate;

// ─────────────────────────────────────────────────────────────────────────────
// 6. taskSlot / taskMap: keyed children of a scope (N-C09-02)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Options of `run` on a slot or a task map. Upstream's `startImmediately` and
 * `propagateInterruption` are not adopted (DL-139): a child always starts at once, up to its
 * first `await`, and a child aborted on its own never fails the scope.
 */
export interface TaskRunOptions {
  /**
   * When the slot (or key) already holds a running child:
   * `'replace'` (default) aborts it and starts the new op; `'skip'` keeps it and returns a
   * handle whose `done` resolves `aborted` without the new op ever starting.
   */
  readonly ifBusy?: "replace" | "skip";
  /** An extra signal that aborts only this child (passed to `spawn`). */
  readonly signal?: AbortSignal;
}

/**
 * At most one running child, spawned on the scope it was created from.
 * The scope owns the child (G2 RT-02). Q-API-core-04 re-decided 29 Nov evening: abort (DL-28):
 * when the scope body returns, a child still running is aborted and then awaited; under
 * `scope(fn, { onExit: 'join' })` the scope waits for it instead. A slot declared with `using`
 * also aborts its child when its own block exits (⚑ Q-API-sync-03).
 */
export interface TaskSlot<E, R> extends Disposable {
  /** Starts `op` as a child of the scope, applying `ifBusy`. Synchronous; returns the child's handle. */
  run<A>(op: Op<A, E, R>, options?: TaskRunOptions): Task<A, E>;
  /** The running child's handle (same object `run` returned), or `undefined`. */
  readonly current: Task<unknown, E> | undefined;
  /** Aborts the current child; resolves when that child has ended (a newer child is not affected). */
  abort(reason?: unknown): Promise<void>;
  /** Resolves once no child is running, children started after the call included. Abort rejects only this wait. */
  whenEmpty(signal?: AbortSignal): Promise<void>;
  /** Aborts the current child without waiting (the scope still awaits its cleanup before it ends). */
  [Symbol.dispose](): void;
}

/** Creates a slot over a scope's `spawn` (upstream FiberHandle; N-C09-02). */
export declare function taskSlot<E, R>(s: Scope<E, R>): TaskSlot<E, R>;

/** One running child per key, spawned on the scope it was created from. Keys compare like `Map` keys. */
export interface TaskMap<E, R> extends Disposable {
  /** Starts `op` under `key`, applying `ifBusy` to a child already running there. */
  run<A>(key: PropertyKey, op: Op<A, E, R>, options?: TaskRunOptions): Task<A, E>;
  /** Handle of the child running under `key`, or `undefined`. Synchronous. */
  get(key: PropertyKey): Task<unknown, E> | undefined;
  has(key: PropertyKey): boolean;
  /** Aborts the child under the key and returns at once whether it was present. Save its handle to await cleanup, or use whenEmpty() for all tasks. */
  delete(key: PropertyKey, reason?: unknown): boolean;
  /** Number of running children; an ended child removes its own entry. */
  readonly size: number;
  /** Aborts every running child; resolves when they have all ended. */
  abort(reason?: unknown): Promise<void>;
  /** Resolves once no child is running, children started after the call included. Abort rejects only this wait. */
  whenEmpty(signal?: AbortSignal): Promise<void>;
  /** Aborts every running child without waiting (the scope still awaits their cleanup before it ends). */
  [Symbol.dispose](): void;
}

/** Creates a task map over a scope's `spawn` (upstream FiberMap; N-C09-02). */
export declare function taskMap<E, R>(s: Scope<E, R>): TaskMap<E, R>;
