/**
 * @better-effect/stream — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended answer
 * from R5 (reconcile/R5-decision-list.md) or a question added by this spec (Q-API-stream-nn,
 * stream.md §8). Nothing marked ⚑ is decided.
 * Clean room (ST-46): written from the better-effect design docs, the conversion ledgers and the
 * behaviour spec only. Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 22 = the 19 functions of the frozen operator set (N-C08-05, N-C12-01, N-C18-01,
 * plus `idleTimeout`; ⚑ D-45 / Q-P03-01), the typed failure `LineTooLong` (N-C18-01) and two named
 * defaults (CC-15). Type-only exports do not count (⚑ D-36).
 *
 * Streams carry no typed failure (⚑ D-06 / Q-C08-10, option c). A stream is a plain
 * `AsyncIterable<T>`; typed failures enter only through the enclosing op body's own `use` or `fail`,
 * handed to the operator that needs them (`mapOp(…, { use })`, `splitLines(…, { fail })`), or through
 * the terminal ops, which are ops.
 *
 * In the spec the import below reads `from "@better-effect/core"`.
 */

import type { Op, OpContext, ReturnedDeps, ReturnedError, SleepOptions, NamedError } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Shared types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What every operator accepts as input: an async iterable, a sync iterable (an array, a `Set`,
 * a generator) or a WHATWG `ReadableStream`. Nothing is converted up front; the operator opens
 * the source when its own output is iterated, and opens it again for each new iteration.
 */
export type Source<T> = AsyncIterable<T> | Iterable<T> | ReadableStream<T>;

/** Element type of a source. */
export type ItemOf<S> = S extends AsyncIterable<infer T> ? T : S extends Iterable<infer T> ? T : S extends ReadableStream<infer T> ? T : never;

/**
 * The body's own `use`, passed to an operator that runs one op per element.
 * It supplies the deps, the clock and the typed-failure channel of the enclosing op; the
 * operator adds a per-element signal (⚑ Q-API-stream-01).
 */
export type UseFn<E, R> = OpContext<E, R>["use"];

/**
 * Where timed operators read time. Pass the body's own `now` and `sleep`
 * (`{ time: { now, sleep } }`) so that the run's clock, and `fakeClock` in tests, drive the
 * operator. Default: the platform clock (`Date.now`, timers, `performance.now`).
 * `monotonic` is used for pacing when present (⚑ D-11 / Q-C08-05; the body context has no
 * `monotonic`, ⚑ Q-API-stream-02).
 */
export interface TimeSource {
  now(): number;
  sleep(ms: number, options?: SleepOptions): Promise<void>;
  monotonic?(): number;
}

/** Concurrency limit: a positive integer, `Infinity` or `'unbounded'` (the last two mean the same). */
export type Concurrency = number | "unbounded";

// ─────────────────────────────────────────────────────────────────────────────
// 2. Named defaults (CC-15 Defaults)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Default `concurrency` of `mapOp`: one element at a time, in order.
 * ⚑ Q-API-stream-03 (differs on purpose from `all`, which is unbounded by default, D-61; not decided).
 */
export declare const DEFAULT_MAP_CONCURRENCY: 1;

/**
 * Default `maxLength` of `splitLines`, in UTF-16 code units (string `length`): 1 MiB of text.
 * ⚑ Q-API-stream-04 (value proposed here; not decided).
 */
export declare const DEFAULT_MAX_LINE_LENGTH: 1048576;

// ─────────────────────────────────────────────────────────────────────────────
// 3. Element-wise operators (no time, no ops)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Transforms each element. `f(value, index)` is called once per element, in order, with
 * `this === undefined`; its return value is yielded as is (not awaited: use `mapOp` for async work).
 * `index` is 0-based, counts every source element and restarts at 0 for each iteration
 * (⚑ D-45 / Q-B-coreconc04-04). A throw inside `f` ends the iteration with that value.
 */
/**
 * Curried form (DL-131, Q-API-stream-01 decided 1 Dec late): `map(fn, { concurrency })` returns a stream
 * transformer that is applied to a stream later: `map(fn, { concurrency: 4 })(src)`. `concurrency` defaults to
 * `DEFAULT_MAP_CONCURRENCY` (1), like JavaScript and Effect's `mapEffect`. A typed failure inside `fn` or a nested op
 * passes straight through and ends the enclosing op with the same typed failure (Q-API-stream-05, DL-131).
 * The other operators of this file are not yet rewritten to the curried form: see the open item in H12.
 */
export declare function map<T, B>(f: (value: T, index: number) => B, options?: { readonly concurrency?: Concurrency }): (src: Source<T>) => AsyncIterable<B>;
export declare function map<T, B>(src: Source<T>, f: (value: T, index: number) => B): AsyncIterable<B>;

/**
 * Keeps the elements for which `pred(value, index)` is truthy, in order. A type guard narrows
 * the element type. The predicate is not awaited (an async check is `mapOp` then `filter`).
 */
export declare function filter<T, S extends T>(src: Source<T>, pred: (value: T, index: number) => value is S): AsyncIterable<S>;
export declare function filter<T>(src: Source<T>, pred: (value: T, index: number) => unknown): AsyncIterable<T>;

/**
 * Calls `f(value, index)` for each element, awaits what it returns, then yields the element
 * unchanged. Never reads ahead of its consumer. A throw or rejection ends the iteration with it.
 */
export declare function tap<T>(src: Source<T>, f: (value: T, index: number) => unknown): AsyncIterable<T>;

/**
 * Running state: yields `initial` first, then the state after each element.
 * `f(state, value, index)` may return a promise; each step is awaited before the next pull.
 */
export declare function scan<T, S>(src: Source<T>, f: (state: S, value: T, index: number) => S | PromiseLike<S>, initial: S): AsyncIterable<S>;

/**
 * The first `n` elements, then the source is closed (its `return()` runs and is awaited) without
 * pulling an extra element. `n` is floored; `0`, a negative number or `NaN` gives an empty stream
 * and the source is never opened.
 */
export declare function take<T>(src: Source<T>, n: number): AsyncIterable<T>;

/**
 * Elements while `pred(value, index)` is truthy. The first element that fails the predicate is
 * not yielded, and the source is closed at once. A type guard narrows the element type.
 */
export declare function takeWhile<T, S extends T>(src: Source<T>, pred: (value: T, index: number) => value is S): AsyncIterable<S>;
export declare function takeWhile<T>(src: Source<T>, pred: (value: T, index: number) => unknown): AsyncIterable<T>;

/**
 * Elements until `signal` aborts; then the stream ends cleanly (the consumer sees `done`, not an
 * error) (⚑ D-45 / Q-B-coreconc01-04). An element already pulled is delivered; the next one is
 * never pulled; a pull in flight when the signal aborts is cancelled (the source's `return()` is
 * called, which for operators of this package aborts their in-flight work). The abort reason is
 * never turned into a failure. A signal already aborted gives an empty stream.
 */
export declare function takeUntil<T>(src: Source<T>, signal: AbortSignal): AsyncIterable<T>;

// ─────────────────────────────────────────────────────────────────────────────
// 4. Concurrent operators
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `mapOp`. */
export interface MapOpOptions {
  /** How many elements are worked on at once. Default `DEFAULT_MAP_CONCURRENCY` (1). ⚑ Q-API-stream-03. */
  readonly concurrency?: Concurrency;
  /**
   * `false` (default): results in source order; a slow element holds back later ones, bounded by
   * `concurrency`. `true`: results in completion order. ⚑ D-45 / Q-B-coreconc04-05.
   */
  readonly unordered?: boolean;
}

/** Options of `mapOp` when the callback returns an op: the body's `use` runs it. */
export interface MapOpUseOptions<E, R> extends MapOpOptions {
  readonly use: UseFn<E, R>;
}

/**
 * Async work per element, with bounded concurrency.
 *
 * Two forms:
 * - Op form: `mapOp(src, (x, i) => enrich(x), { concurrency: 4, use })`. The callback returns an op;
 *   `mapOp` runs it through the body's `use` with a per-element signal (linked to the body's
 *   signal). Its typed failures and deps are checked against the enclosing op exactly as `use`
 *   checks them (DL-02). A typed failure ends the enclosing body with that failure (⚑ D-06).
 * - Plain form: `mapOp(src, async (x, i, signal) => …)`. The callback returns a value or a promise;
 *   `signal` is the per-element signal. Without `use` a returned op is only a value (yielded, never run).
 *
 * Rules: at most `concurrency` callbacks run at once; the source is pulled only when a slot is
 * free. The first element that ends in a throw, a rejection or a typed failure aborts the per-element
 * signals of all others still running, waits for them to finish, closes the source, and then ends
 * the iteration with that first value (fail-fast). When the consumer stops early (`return()`,
 * `break`, `take`), the same abort-and-wait happens and the stream ends `done`. The stream ends
 * after the source has ended and every started element has finished.
 */
export declare function mapOp<T, B>(
  src: Source<T>,
  f: (value: T, index: number, signal: AbortSignal) => B | PromiseLike<B>,
  options?: MapOpOptions,
): AsyncIterable<B>;
export declare function mapOp<T, B, E, R>(
  src: Source<T>,
  f: (value: T, index: number) => Op<B, NoInfer<E>, NoInfer<R>>,
  options: MapOpUseOptions<E, R>,
): AsyncIterable<B>;

/** Options of `merge`. */
export interface MergeOptions {
  /**
   * How many sources are read at once. Default `'unbounded'`: every source given is opened when
   * the merged stream is first pulled. With a stream of streams, the next inner source is opened
   * only when a slot frees.
   */
  readonly concurrency?: Concurrency;
  /**
   * `'all'` (default): ends when every source has ended. `'first'`: ends as soon as any source
   * ends; the others are closed and their in-flight pulls cancelled. A side-specific rule is
   * `takeUntil` on the merged stream with that side's end signal.
   */
  readonly until?: "all" | "first";
}

/**
 * Interleaves several sources in arrival order. Accepts a list (tuple types are kept) or an
 * iterable / async iterable of sources (a stream of streams). Fail-fast: the first source that
 * throws closes all others (cancelling their in-flight pulls) and the merged stream ends with
 * that value, without waiting for other sources to produce. When the consumer stops early,
 * every open source is closed and awaited.
 */
export declare function merge<const S extends readonly Source<unknown>[]>(sources: S, options?: MergeOptions): AsyncIterable<ItemOf<S[number]>>;
export declare function merge<T>(sources: Iterable<Source<T>> | AsyncIterable<Source<T>>, options?: MergeOptions): AsyncIterable<T>;

/**
 * For each outer element, switches to the inner source `f(value, index, signal)`. A new outer
 * element closes the current inner source first (its `return()` runs and is awaited, and
 * `signal` aborts), also when that inner was never pulled (⚑ D-45 / Q-B-coreconc04-06). The
 * stream ends when the outer source and the last inner source have both ended. A throw from a
 * replaced inner's cleanup is not dropped: it ends the stream as a defect (D-04 / Q-P01-06 (decided 30 Nov, DL-59)).
 */
export declare function switchMap<T, B>(src: Source<T>, f: (value: T, index: number, signal: AbortSignal) => Source<B>): AsyncIterable<B>;

/** What `buffer` does when full. Same three words as `Overflow` of `@better-effect/sync`. */
export type BufferOverflow = "wait" | "drop" | "slide";

/** Options of `buffer`. */
export interface BufferOptions {
  /**
   * How many elements may be read ahead of the consumer. Required (CC-15): a positive integer, or
   * `Infinity` written by hand (⚑ D-15 / Q-P01-04). Anything else is a `RangeError` at the call.
   */
  readonly capacity: number;
  /**
   * `'wait'` (default): the source is not pulled while full (backpressure). `'drop'`: new
   * elements are discarded while full. `'slide'`: the oldest buffered element is discarded.
   * A source failure or end is never discarded.
   */
  readonly overflow?: BufferOverflow;
}

/**
 * Reads the source ahead of the consumer, at the source's own pace, up to `capacity` elements.
 * Order is kept. A source failure is delivered after the elements buffered before it, and
 * nothing after it. When the consumer stops, the reader is aborted and the source closed.
 */
export declare function buffer<T>(src: Source<T>, options: BufferOptions): AsyncIterable<T>;

// ─────────────────────────────────────────────────────────────────────────────
// 5. Timed operators (read time from `time`, default the platform clock)
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `chunk`. */
export interface ChunkOptions {
  /** Elements per array. Required. Floored; `NaN` or a value below 1 is treated as 1. */
  readonly size: number;
  /**
   * Longest wait, in ms, from the first element of an array to its emission. Absent: arrays are
   * emitted only when full or when the source ends. The timer starts at the first element of each
   * array, never while the source is idle. Negative or `NaN`: `RangeError` at the call.
   */
  readonly maxWait?: number;
  /** Time source for `maxWait`. */
  readonly time?: TimeSource;
}

/**
 * Groups elements into arrays of `size` (the last one may be shorter, never empty). With
 * `maxWait`, a partial array is emitted once it has waited that long. A source failure is raised
 * after the partial array held at that moment has been emitted.
 * Renamed from the stream `batch` of N-C08-05 so that `batch` means only the loader of
 * `@better-effect/cache` (⚑ D-45 / Q-RB-02).
 */
export declare function chunk<T>(src: Source<T>, options: ChunkOptions): AsyncIterable<T[]>;

/** Options of `throttle`. */
export interface ThrottleOptions<T> {
  /** Cost allowed per window. Non-negative (else `RangeError` at the call, as for a negative `per`). */
  readonly limit: number;
  /** Window length in ms. `0` means no window: nothing is ever delayed or dropped. */
  readonly per: number;
  /** Cost of one element; default 1. A cost of 0 always passes at once. */
  readonly cost?: (value: T, index: number) => number;
  /**
   * `'delay'` (default): an over-budget element waits until the budget allows it (never dropped).
   * `'drop'`: an over-budget element is discarded. ⚑ D-45 / Q-B-coreconc04-08 (no `burst` in 1.0).
   */
  readonly onExcess?: "delay" | "drop";
  /** Time source; pacing uses `monotonic` when present, else `now` (⚑ Q-API-stream-02). */
  readonly time?: TimeSource;
}

/** Limits the rate of elements by a cost budget per time window (a token bucket refilled over `per`). */
export declare function throttle<T>(src: Source<T>, options: ThrottleOptions<T>): AsyncIterable<T>;

/** Options of `debounce` and `idleTimeout` that only need time. */
export interface TimeOptions {
  readonly time?: TimeSource;
}

/**
 * Emits an element only after `ms` have passed with no newer element; the latest element stands
 * for its burst. When the source ends with an element pending, that element is emitted at once
 * and the stream ends. A source failure is raised at once, without waiting for a timer.
 */
export declare function debounce<T>(src: Source<T>, ms: number, options?: TimeOptions): AsyncIterable<T>;

/** Options of `idleTimeout`. */
export interface IdleTimeoutOptions<T> extends TimeOptions {
  /**
   * Called once when the limit is hit; its source continues the stream, and the limit no longer
   * applies. To fail the consuming op instead, call the body's `fail` here:
   * `orElse: () => fail(new Idle({ ms }))`.
   */
  readonly orElse?: () => Source<T>;
}

/**
 * Ends the stream (or switches to `orElse()`) when no element arrives within `ms` of the previous
 * pull. The pull that timed out is cancelled (the source's `return()` is called). `Infinity`
 * disables the limit. ⚑ D-45 / Q-P03-02 (new operator, recommended, not decided).
 */
export declare function idleTimeout<T>(src: Source<T>, ms: number, options?: IdleTimeoutOptions<T>): AsyncIterable<T>;

// ─────────────────────────────────────────────────────────────────────────────
// 6. Text
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The typed failure of `splitLines` when a line is longer than `maxLength` (N-C18-01).
 * `maxLength` is the configured limit; `line` is the 0-based index of the offending line.
 * The message names the limit, never the text.
 */
export declare class LineTooLong extends Error implements NamedError<"LineTooLong"> {
  constructor(fields: { readonly maxLength: number; readonly line: number });
  readonly name: "LineTooLong";
  readonly maxLength: number;
  readonly line: number;
  toJSON(): { readonly name: "LineTooLong"; readonly [field: string]: unknown };
}

/** Options of `splitLines`. */
export interface SplitLinesOptions {
  /** Longest line accepted, in UTF-16 code units. Default `DEFAULT_MAX_LINE_LENGTH`. `Infinity` disables the limit. */
  readonly maxLength?: number;
  /**
   * The body's own `fail`. When given, a line over the limit ends the enclosing op with the typed
   * failure `LineTooLong` (which the op must declare). When absent, the `LineTooLong` instance is
   * thrown and the consuming op ends as a defect. ⚑ Q-API-stream-04.
   */
  readonly fail?: (error: LineTooLong) => never;
}

/**
 * Splits text chunks into lines. Terminators are LF, CRLF and a lone CR, also when split across
 * chunks; terminators are not part of the line. An empty line between two terminators is kept;
 * a trailing terminator adds no empty last line; a final line without terminator is emitted.
 * Empty chunks are ignored. A line is emitted as soon as its terminator is seen; the source is
 * pulled only when more text is needed, and never again after it has ended.
 * A string is accepted as one chunk. Bytes are decoded first: `body.pipeThrough(new TextDecoderStream())`.
 */
export declare function splitLines(src: Source<string> | string, options?: SplitLinesOptions): AsyncIterable<string>;

// ─────────────────────────────────────────────────────────────────────────────
// 7. Terminal ops (each returns an op: run it with `use`)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Reads the whole source into an array, in order. Linear in time and memory (no copying per
 * element); safe for hundreds of thousands of elements. Outside an op, `Array.fromAsync(src)`.
 *
 * Abort: closes the source (awaiting its cleanup) and rejects with the signal's reason.
 * A value thrown by the source passes through unchanged: a defect, or the enclosing body's typed
 * failure when it came from that body's `use` or `fail` (⚑ Q-API-stream-05).
 */
export declare function collect<T>(src: Source<T>): Op<T[], never, {}>;

/** Reads the source to its end and discards the elements. Same abort and failure rules as `collect`. */
export declare function drain(src: Source<unknown>): Op<void, never, {}>;

/**
 * Runs `f(value, index, signal)` for each element, one at a time, in order.
 *
 * - The callback returns an op (op form): it runs with this op's deps, clock and signal, and its
 *   typed failures and deps become those of `forEach` (checked by the enclosing `use`).
 *   A typed failure stops the iteration, closes the source and ends `forEach` with it.
 * - The callback returns anything else (plain form): a returned promise is awaited; `signal` is
 *   the run's signal. `forEach` then has no typed failures.
 *
 * One signature, typed like the recovery callbacks of core (`ReturnedError`, `ReturnedDeps`).
 * For concurrent work per element, `drain(mapOp(src, f, { concurrency, use }))`.
 */
export declare function forEach<T, X>(
  src: Source<T>,
  f: (value: T, index: number, signal: AbortSignal) => X,
): Op<void, ReturnedError<X>, ReturnedDeps<X>>;
