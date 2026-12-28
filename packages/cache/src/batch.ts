import { DEFAULT_CLOCK, ok, panic, settle, yieldNow } from '@better-effect/core';
import type { Clock, Op, Result, RunContext } from '@better-effect/core';
import { cancellation, onAborted } from '@better-effect/kernel/internal';
import type { Cancellation } from '@better-effect/kernel/internal';
import { deliver, loadContext } from './memo-call.ts';
import { usableCapacity } from './memo-options.ts';
import { waitOrAbort } from './memo-persist.ts';
import type { MemoKey } from './memo.ts';

/**
 * The most keys that one loader call of `batch` gets when `maxBatch` is not given.
 * @see https://better-effect.dev/api/cache/DEFAULT_MAX_BATCH
 */
export const DEFAULT_MAX_BATCH = Number.POSITIVE_INFINITY;

/**
 * The `window` of `batch` in ms when none is given: one macrotask turn.
 * @see https://better-effect.dev/api/cache/DEFAULT_BATCH_WINDOW
 */
export const DEFAULT_BATCH_WINDOW = 0;

/**
 * What a batch loader gets next to its keys: the shared signal, and the clock and random source of the first caller.
 * @see https://better-effect.dev/api/cache/BatchLoaderContext
 */
export interface BatchLoaderContext {
  readonly signal: AbortSignal;
  readonly clock?: Clock;
  readonly random?: () => number;
}

/**
 * What a batch loader returns: one result for each key in key order, or one result that wraps that array.
 * @see https://better-effect.dev/api/cache/BatchLoaderResult
 */
export type BatchLoaderResult<V, E> = readonly Result<V, E>[] | Result<readonly Result<V, E>[], E>;

/**
 * The function that loads the values of many keys in one call.
 * @see https://better-effect.dev/api/cache/BatchLoader
 */
export type BatchLoader<K, V, E> = (
  keys: readonly K[],
  context: BatchLoaderContext,
) => PromiseLike<BatchLoaderResult<V, E>>;

/**
 * The options of `batch`: how keys are compared, how many go into one call, and how long a window stays open.
 * @see https://better-effect.dev/api/cache/BatchOptions
 */
export interface BatchOptions<K> {
  readonly key?: (key: K) => MemoKey;
  readonly maxBatch?: number;
  readonly window?: number;
}

interface Chunk<V, E> {
  readonly stop: Cancellation;
  readonly answer: Promise<Result<readonly Result<V, E>[], E>>;
  live: number;
}

interface Entry<K, V, E> {
  readonly id: unknown;
  readonly key: K;
  waiters: number;
  place?: { readonly chunk: Chunk<V, E>; readonly index: number };
}

interface Gathering<K, V, E> {
  readonly entries: Map<unknown, Entry<K, V, E>>;
  readonly timer: Cancellation;
  readonly closed: Promise<void>;
}

interface Lookup<K, V, E> {
  readonly loader: BatchLoader<K, V, E>;
  readonly maxBatch: number;
  readonly wait: number;
  open?: Gathering<K, V, E> | undefined;
}

function isRows<V, E>(whole: BatchLoaderResult<V, E>): whole is readonly Result<V, E>[] {
  return Array.isArray(whole);
}

function checkedRows<V, E>(
  whole: BatchLoaderResult<V, E>,
  count: number,
): Result<readonly Result<V, E>[], E> {
  const answered = isRows(whole) ? ok(whole) : deliver(whole);
  if (answered.kind === 'failure') return answered;
  const got = answered.value.length;
  if (got === count) return answered;
  return panic(
    new RangeError(
      `batch: the loader got ${String(count)} keys and returned ${String(got)} results`,
    ),
  );
}

async function load<K, V, E>(
  loader: BatchLoader<K, V, E>,
  keys: readonly K[],
  signal: AbortSignal,
  ctx: RunContext | undefined,
): Promise<Result<readonly Result<V, E>[], E>> {
  const asked = await settle(async () => {
    await Promise.resolve();
    if (signal.aborted) return panic(signal.reason);
    const count = keys.length;
    return checkedRows(await loader(keys, { ...loadContext(ctx), signal }), count);
  })({});
  return asked.kind === 'ok' ? asked.value : asked;
}

function dispatch<K, V, E>(
  lookup: Lookup<K, V, E>,
  entries: readonly Entry<K, V, E>[],
  ctx: RunContext | undefined,
): void {
  for (let start = 0; start < entries.length; start += lookup.maxBatch) {
    const members = entries.slice(start, start + lookup.maxBatch);
    const stop = cancellation();
    const keys = members.map((entry) => entry.key);
    const answer = load(lookup.loader, keys, stop.signal, ctx);
    const chunk: Chunk<V, E> = { stop, answer, live: members.length };
    for (const [index, entry] of members.entries()) entry.place = { chunk, index };
  }
}

async function close<K, V, E>(
  lookup: Lookup<K, V, E>,
  entries: Map<unknown, Entry<K, V, E>>,
  signal: AbortSignal,
  ctx: RunContext | undefined,
): Promise<void> {
  await Promise.resolve();
  try {
    await (lookup.wait === 0
      ? yieldNow()
      : (ctx?.clock ?? DEFAULT_CLOCK).sleep(lookup.wait, { signal }));
  } finally {
    if (lookup.open?.entries === entries) lookup.open = undefined;
  }
  dispatch(lookup, [...entries.values()], ctx);
}

function openWindow<K, V, E>(
  lookup: Lookup<K, V, E>,
  ctx: RunContext | undefined,
): Gathering<K, V, E> {
  const entries = new Map<unknown, Entry<K, V, E>>();
  const timer = cancellation();
  const closed = close(lookup, entries, timer.signal, ctx);
  const opened: Gathering<K, V, E> = { entries, timer, closed };
  lookup.open = opened;
  return opened;
}

function join<K, V, E>(gathering: Gathering<K, V, E>, id: unknown, key: K): Entry<K, V, E> {
  const entry = gathering.entries.get(id) ?? { id, key, waiters: 0 };
  entry.waiters += 1;
  gathering.entries.set(id, entry);
  return entry;
}

function leave<K, V, E>(
  lookup: Lookup<K, V, E>,
  gathering: Gathering<K, V, E>,
  entry: Entry<K, V, E>,
  reason: unknown,
): void {
  entry.waiters -= 1;
  if (entry.waiters > 0) return;
  if (entry.place !== undefined) {
    const { chunk } = entry.place;
    chunk.live -= 1;
    if (chunk.live === 0) chunk.stop.abort(reason);
    return;
  }
  gathering.entries.delete(entry.id);
  if (gathering.entries.size > 0) return;
  if (lookup.open === gathering) lookup.open = undefined;
  gathering.timer.abort(reason);
}

async function answerOf<K, V, E>(
  closed: Promise<void>,
  entry: Entry<K, V, E>,
  signal: AbortSignal | undefined,
): Promise<Result<V, E>> {
  await closed;
  const { place } = entry;
  if (place === undefined) return panic(signal?.reason);
  const rows = deliver(await place.chunk.answer);
  if (rows.kind === 'failure') return rows;
  const row = rows.value[place.index];
  if (row === undefined)
    return panic(new TypeError('batch: the loader left a hole in its results'));
  return deliver(row);
}

function checkedLookup<K, V, E>(
  loader: BatchLoader<K, V, E>,
  maxBatch: number,
  wait: number,
): Lookup<K, V, E> {
  if (!usableCapacity(maxBatch)) {
    return panic(
      new RangeError(`batch: maxBatch must be a positive integer, got ${String(maxBatch)}`),
    );
  }
  if (!(Number.isFinite(wait) && wait >= 0)) {
    return panic(
      new RangeError(`batch: window must be a finite number of 0 or more, got ${String(wait)}`),
    );
  }
  return { loader, maxBatch, wait };
}

/**
 * Collects single-key calls into one loader call and keeps the abort signal and the typed failure of each caller.
 * @see https://better-effect.dev/api/cache/batch
 */
export function batch<K, V, E = never>(
  loader: BatchLoader<K, V, E>,
  options?: BatchOptions<K>,
): (key: K) => Op<V, E> {
  const keyOf = options?.key;
  const lookup = checkedLookup(
    loader,
    options?.maxBatch ?? DEFAULT_MAX_BATCH,
    options?.window ?? DEFAULT_BATCH_WINDOW,
  );

  return (key) => async (_deps: unknown, ctx?: RunContext) => {
    const signal = ctx?.signal;
    if (signal?.aborted === true) return panic(signal.reason);
    const id = keyOf === undefined ? key : keyOf(key);
    const gathering = lookup.open ?? openWindow(lookup, ctx);
    const entry = join(gathering, id, key);
    const answered = answerOf(gathering.closed, entry, signal);
    const stopListening = onAborted(signal, () => {
      leave(lookup, gathering, entry, signal?.reason);
    });
    try {
      return await waitOrAbort(answered, signal);
    } finally {
      stopListening();
    }
  };
}
