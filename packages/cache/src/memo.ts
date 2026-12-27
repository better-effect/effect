import { causeOf, DEFAULT_CLOCK, panic, scope, settle } from '@better-effect/core';
import type { Clock, Op, Result, RunContext } from '@better-effect/core';
import { deliver, isMemoKey, loadContext, rejectedKind } from './memo-call.ts';
import { withHandle } from './memo-handle.ts';
import { sharesInFlight, usableCapacity } from './memo-options.ts';
import { persistAtCall, readStored, waitOrAbort } from './memo-persist.ts';
import type { MemoPersistOptions } from './memo-persist.ts';
import { committing, consulting, newLoad, readClock, slotTable } from './memo-slots.ts';
import type { Done, Load, PendingSlot } from './memo-slots.ts';
import { storeQueue } from './memo-store-queue.ts';
import type { StoreQueue } from './memo-store-queue.ts';
import { deliverInTurn, turnTable } from './memo-turns.ts';

export const INVALID_MEMO_KEY_MESSAGE =
  'memo: a key must be a string, number, bigint, boolean, null or undefined; got ';

/**
 * The number of keys that one `memo` keeps when `capacity` is not given.
 * @see https://better-effect.dev/api/cache/DEFAULT_MEMO_CAPACITY
 */
export const DEFAULT_MEMO_CAPACITY = 1000;

/**
 * The `inFlight` value of `memo` when none is given: callers of one key share one load.
 * @see https://better-effect.dev/api/cache/DEFAULT_MEMO_IN_FLIGHT
 */
export const DEFAULT_MEMO_IN_FLIGHT = 'share';

/**
 * A value that can name one entry of a `memo`.
 * @see https://better-effect.dev/api/cache/MemoKey
 */
export type MemoKey = string | number | bigint | boolean | null | undefined;

/**
 * The key type of a `memo` without a `key` function: the first argument of the factory.
 * @see https://better-effect.dev/api/cache/DefaultKey
 */
export type DefaultKey<Args extends readonly unknown[]> = Args extends readonly []
  ? undefined
  : Args[0];

/**
 * The argument list for a key, which is optional when the key can be `undefined`.
 * @see https://better-effect.dev/api/cache/KeyArg
 */
export type KeyArg<K> = undefined extends K ? [key?: K] : [key: K];

/**
 * The options of `memo` that do not depend on the arguments of the factory.
 * @see https://better-effect.dev/api/cache/BaseMemoOptions
 */
export interface BaseMemoOptions<A, E, K extends MemoKey = MemoKey> {
  readonly ttl?: number | ((result: Result<A, E>, key: K) => number);
  readonly capacity?: number;
  readonly inFlight?: 'share' | 'separate';
  readonly clock?: Clock;
  readonly persist?: MemoPersistOptions<A, E>;
}

/**
 * The options of `memo`, which require `key` when the factory takes arguments.
 * @see https://better-effect.dev/api/cache/MemoOptions
 */
export type MemoOptions<
  Args extends readonly unknown[],
  A,
  E,
  K extends MemoKey = MemoKey,
> = BaseMemoOptions<A, E, K> &
  (Args extends readonly []
    ? { readonly key?: undefined }
    : { readonly key: (...args: Args) => K });

/**
 * A memoized factory: the same arguments as the factory, and the same op type.
 * @see https://better-effect.dev/api/cache/Memoized
 */
export interface Memoized<
  Args extends readonly unknown[],
  A,
  E,
  R,
  K extends MemoKey = Extract<DefaultKey<Args>, MemoKey>,
> {
  (...args: Args): Op<A, E, R>;
  readonly invalidate: (...key: KeyArg<K>) => void;
  readonly invalidateIf: (predicate: (key: K, result: Result<A, E>) => boolean) => void;
  readonly invalidateAll: () => void;
  readonly refresh: (...args: Args) => Op<A, E, R>;
  readonly peek: (...key: KeyArg<K>) => Result<A, E> | undefined;
  readonly set: (key: K, value: A) => void;
  readonly has: (...key: KeyArg<K>) => boolean;
  readonly size: number;
}

function clockOf(options: { readonly clock?: Clock | undefined } | undefined): Clock {
  return options?.clock ?? DEFAULT_CLOCK;
}

function callerSignal<A, E>(
  load: Load<A, E>,
  ctx: RunContext | undefined,
): AbortSignal | undefined {
  return load.kind === 'separate' ? ctx?.signal : undefined;
}

function refuseAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) panic(signal.reason);
}

function checkKey(key: unknown): MemoKey {
  return isMemoKey(key)
    ? key
    : panic(new TypeError(`${INVALID_MEMO_KEY_MESSAGE}${rejectedKind(key)}`));
}

function storeOf<A, E>(
  persist: MemoPersistOptions<A, E> | undefined,
  capacity: number,
): StoreQueue<A, E> | undefined {
  return persist === undefined ? undefined : storeQueue(persist, capacity);
}

/**
 * Caches the outcomes of an op factory under the key that `key` makes from its arguments.
 * @see https://better-effect.dev/api/cache/memo
 */
export function memo<Args extends readonly unknown[], A, E, R, K extends MemoKey>(
  factory: (...args: Args) => Op<A, E, R>,
  options: BaseMemoOptions<NoInfer<A>, NoInfer<E>, K> & { readonly key: (...args: Args) => K },
): Memoized<Args, A, E, R, K>;
/**
 * Caches the outcomes of an op factory with no argument or one key argument.
 * @see https://better-effect.dev/api/cache/memo
 */
export function memo<Args extends readonly [] | readonly [key: MemoKey], A, E, R>(
  factory: (...args: Args) => Op<A, E, R>,
  options?: BaseMemoOptions<NoInfer<A>, NoInfer<E>, DefaultKey<Args>> & {
    readonly key?: undefined;
  },
): Memoized<Args, A, E, R, DefaultKey<Args>>;
export function memo<Args extends readonly unknown[], A, E, R>(
  factory: (...args: Args) => Op<A, E, R>,
  options?: BaseMemoOptions<A, E> & { readonly key?: ((...args: Args) => MemoKey) | undefined },
): Memoized<Args, A, E, R, MemoKey> {
  const keyOf = options?.key;
  const capacity = options?.capacity ?? DEFAULT_MEMO_CAPACITY;
  if (!usableCapacity(capacity)) {
    return panic(
      new RangeError(`memo: capacity must be a positive integer, got ${String(capacity)}`),
    );
  }
  const share = sharesInFlight(options?.inFlight);
  const ttl = options?.ttl ?? Number.POSITIVE_INFINITY;
  const persist = persistAtCall(options?.persist);
  const clock = clockOf(options);
  const table = slotTable<A, E>(capacity);
  const store = storeOf(persist, capacity);
  const takeTurn = turnTable();

  const { readBoth, consult } = consulting(clock, ttl, persist);
  const commit = committing(table, store, persist);

  const keyFor = (args: Args): MemoKey => checkKey(keyOf === undefined ? args[0] : keyOf(...args));

  const finish = async (
    outcome: Result<A, E>,
    load: Load<A, E>,
    ctx: RunContext | undefined,
  ): Promise<Result<A, E>> => {
    if (table.isCancelled(load)) return outcome;
    const consulted = await consult(outcome, load.key);
    if (!table.isCurrent(load)) return consulted.settled;
    const written = commit(load, consulted);
    if (written !== undefined) await waitOrAbort(written, callerSignal(load, ctx));
    return consulted.settled;
  };

  const delayed =
    (args: Args): Op<A, E, R> =>
    async (deps: R, ctx?: RunContext) =>
      factory(...args)(deps, ctx);

  const execute = async (
    args: Args,
    deps: R,
    runCtx: RunContext | undefined,
  ): Promise<Result<A, E>> => {
    const done = await settle(delayed(args))(deps, runCtx);
    return done.kind === 'ok' ? done.value : done;
  };

  const hitAfterClock = (key: MemoKey): Done<A, E> | undefined => {
    if (table.slots.get(key)?.kind !== 'stored') return undefined;
    const now = readClock(clock);
    const current = table.slots.get(key);
    if (current?.kind !== 'stored') return undefined;
    if (current.expiresAt > now) {
      table.put(key, current);
      return current.result;
    }
    table.slots.delete(key);
    return undefined;
  };

  const lookup = (
    key: MemoKey,
    signal: AbortSignal | undefined,
  ): Promise<Done<A, E>> | undefined => {
    table.sweep(key);
    const hit = hitAfterClock(key);
    if (hit !== undefined) return Promise.resolve(hit);
    if (!share) return undefined;
    const found = table.slots.get(key);
    const pending = found?.kind === 'pending' ? found : undefined;
    const waiting = table.refreshing.get(key) ?? pending;
    return waiting === undefined ? undefined : table.join(waiting, signal);
  };

  const recall = async (
    stored: MemoPersistOptions<A, E>,
    load: Load<A, E>,
    ctx: RunContext | undefined,
  ): Promise<Done<A, E> | undefined> => {
    const { key } = load;
    const at = readBoth();
    if (at.kind !== 'ok') {
      if (load.slot !== undefined && table.slots.get(key) === load.slot) table.slots.delete(key);
      return panic(causeOf(at));
    }
    if (store?.mustSkipRead(key) === true) return undefined;
    const { reading, wall } = at.value;
    load.reading = true;
    const found = await waitOrAbort(readStored(stored, key, wall), callerSignal(load, ctx));
    load.reading = false;
    if (table.isCancelled(load)) return panic(load.reason);
    if (found === undefined) return undefined;
    const stays = found.expiresAt === null ? Number.POSITIVE_INFINITY : found.expiresAt - wall;
    table.putRead(load, { kind: 'stored', result: found.result, expiresAt: reading + stays });
    return found.result;
  };

  const runShared = async (
    load: Load<A, E>,
    args: Args,
    deps: R,
    ctx: RunContext | undefined,
  ): Promise<Result<A, E>> => {
    if (table.isCancelled(load)) return panic(load.reason);
    const loading = scope<Result<A, E>, never, R>(
      async (s) => {
        const task = s.spawn(settle(delayed(args)));
        load.stop = (reason): void => {
          task.abort(reason);
        };
        if (table.isCancelled(load)) task.abort(load.reason);
        const done = await task.done;
        return done.kind === 'ok' ? done.value : done;
      },
      { onExit: 'abort' },
    );
    const ended = await loading(deps, loadContext(ctx));
    return ended.kind === 'ok' ? ended.value : ended;
  };

  const retire = (load: Load<A, E>): void => {
    table.untrack(load);
    if (table.refreshing.get(load.key) === load.slot) table.refreshing.delete(load.key);
  };

  const launch = (
    load: Load<A, E>,
    args: Args,
    deps: R,
    ctx: RunContext | undefined,
  ): PendingSlot<A, E> => {
    const settled = (async (): Promise<Done<A, E>> => {
      await Promise.resolve();
      try {
        if (table.isCancelled(load)) return panic(load.reason);
        if (persist !== undefined && load.kind === 'shared') {
          const hit = await recall(persist, load, ctx);
          if (hit !== undefined) return hit;
        }
        const outcome = await runShared(load, args, deps, ctx);
        return deliver(await finish(outcome, load, ctx));
      } finally {
        retire(load);
      }
    })();
    const pending: PendingSlot<A, E> = { kind: 'pending', load, settled };
    load.slot = pending;
    return pending;
  };

  const startShared = async (
    key: MemoKey,
    args: Args,
    deps: R,
    ctx: RunContext | undefined,
  ): Promise<Done<A, E>> => {
    refuseAborted(ctx?.signal);
    const load = newLoad<A, E>(key, 'shared');
    table.track(load);
    const pending = launch(load, args, deps, ctx);
    table.put(key, pending);
    return await table.join(pending, ctx?.signal);
  };

  const runAlone = async (
    key: MemoKey,
    args: Args,
    deps: R,
    ctx: RunContext | undefined,
  ): Promise<Done<A, E>> => {
    const load = newLoad<A, E>(key, 'separate');
    table.track(load);
    try {
      if (persist !== undefined) {
        const hit = await recall(persist, load, ctx);
        if (hit !== undefined) return hit;
      }
      const outcome = await execute(args, deps, ctx);
      return deliver(await finish(outcome, load, ctx));
    } finally {
      table.untrack(load);
    }
  };

  const beginRefresh = (key: MemoKey, args: Args, deps: R, ctx: RunContext | undefined) => {
    const now = readClock(clock);
    refuseAborted(ctx?.signal);
    const found = table.slots.get(key);
    const live = found?.kind === 'stored' && found.expiresAt > now;
    table.outdate(key);
    const load = newLoad<A, E>(key, 'refresh');
    table.track(load);
    const turn = takeTurn(key);
    const pending = launch(load, args, deps, ctx);
    if (share && !live) table.refreshing.set(key, pending);
    return { turn, pending };
  };

  const opFor =
    (fresh: boolean) =>
    (...args: Args): Op<A, E, R> =>
    async (deps: R, ctx?: RunContext): Promise<Done<A, E>> => {
      const signal = ctx?.signal;
      refuseAborted(signal);
      const key = keyFor(args);
      if (fresh) {
        const { turn, pending } = beginRefresh(key, args, deps, ctx);
        return await deliverInTurn(turn, table.join(pending, signal), signal);
      }
      const hit = lookup(key, signal);
      if (hit !== undefined) return await hit;
      return share ? await startShared(key, args, deps, ctx) : await runAlone(key, args, deps, ctx);
    };

  const refresh = opFor(true);
  return withHandle(opFor(false), { table, clock, ttl, checkKey, store, refresh });
}
