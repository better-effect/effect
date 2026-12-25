import { causeOf, err, ok, panic, scope, settle } from '@better-effect/core';
import type { Err, Ok, Op, Result, RunContext } from '@better-effect/core';
import { sharesInFlight, usableCapacity } from './memo-options.ts';
import { persistAtCall, readStored, waitOrAbort, writeStored } from './memo-persist.ts';
import type { MemoPersistOptions } from './memo-persist.ts';

type Done<A, E> = Ok<A> | Err<E>;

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
export type Memoized<Args extends readonly unknown[], A, E, R> = (...args: Args) => Op<A, E, R>;

interface Load<A, E> {
  readonly key: MemoKey;
  stop: (reason: unknown) => void;
  waiters: number;
  cancelled: boolean;
  slot?: Slot<A, E>;
}

interface PendingSlot<A, E> {
  readonly kind: 'pending';
  readonly load: Load<A, E>;
  readonly settled: Promise<Done<A, E>>;
}

type Slot<A, E> =
  | PendingSlot<A, E>
  | { readonly kind: 'stored'; readonly result: Done<A, E>; readonly expiresAt: number };

interface Abandoned {
  readonly kind: 'aborted';
  readonly reason: unknown;
}

interface Consulted<A, E> {
  readonly result?: Done<A, E>;
  readonly ms: number;
  readonly settled: Result<A, E>;
}

const IGNORE_STOP = (): void => undefined;

function isCancelled<A, E>(load: Load<A, E> | undefined): boolean {
  return load?.cancelled === true;
}

function clockNow(ctx: RunContext | undefined): number {
  return ctx?.clock?.now() ?? Date.now();
}

function callerSignal<A, E>(
  load: Load<A, E> | undefined,
  ctx: RunContext | undefined,
): AbortSignal | undefined {
  return load === undefined ? ctx?.signal : undefined;
}

function deliver<A, E>(outcome: Result<A, E>): Done<A, E> {
  if (outcome.kind === 'ok') return ok(outcome.value);
  if (outcome.kind === 'failure') return err(outcome.error);
  return panic(causeOf(outcome));
}

function loadContext(ctx: RunContext | undefined): RunContext {
  return {
    ...(ctx?.clock === undefined ? {} : { clock: ctx.clock }),
    ...(ctx?.random === undefined ? {} : { random: ctx.random }),
  };
}

function isMemoKey(value: unknown): value is MemoKey {
  const kind = typeof value;
  if (kind === 'undefined') return value === undefined;
  if (kind === 'string' || kind === 'number' || kind === 'bigint' || kind === 'boolean') {
    return true;
  }
  return value === null;
}

function rejectedKind(key: unknown): string {
  const kind = typeof key;
  return kind === 'undefined' ? 'object' : kind;
}

/**
 * Caches the outcomes of an op factory under the key that `key` makes from its arguments.
 * @see https://better-effect.dev/api/cache/memo
 */
export function memo<Args extends readonly unknown[], A, E, R, K extends MemoKey>(
  factory: (...args: Args) => Op<A, E, R>,
  options: BaseMemoOptions<NoInfer<A>, NoInfer<E>, K> & { readonly key: (...args: Args) => K },
): Memoized<Args, A, E, R>;
/**
 * Caches the outcomes of an op factory with no argument or one key argument.
 * @see https://better-effect.dev/api/cache/memo
 */
export function memo<Args extends readonly [] | readonly [key: MemoKey], A, E, R>(
  factory: (...args: Args) => Op<A, E, R>,
  options?: BaseMemoOptions<NoInfer<A>, NoInfer<E>, DefaultKey<Args>> & {
    readonly key?: undefined;
  },
): Memoized<Args, A, E, R>;
export function memo<Args extends readonly unknown[], A, E, R>(
  factory: (...args: Args) => Op<A, E, R>,
  options?: BaseMemoOptions<A, E> & { readonly key?: ((...args: Args) => MemoKey) | undefined },
): Memoized<Args, A, E, R> {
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
  const slots = new Map<MemoKey, Slot<A, E>>();

  const keyFor = (args: Args): MemoKey => {
    const key: unknown = keyOf === undefined ? args[0] : keyOf(...args);
    return isMemoKey(key)
      ? key
      : panic(new TypeError(`${INVALID_MEMO_KEY_MESSAGE}${rejectedKind(key)}`));
  };

  const put = (key: MemoKey, slot: Slot<A, E>): void => {
    slots.delete(key);
    slots.set(key, slot);
    while (slots.size > capacity) {
      for (const oldest of slots.keys()) {
        slots.delete(oldest);
        break;
      }
    }
  };

  const abandon = (load: Load<A, E>, signal: AbortSignal): void => {
    load.waiters -= 1;
    if (load.waiters > 0) return;
    load.cancelled = true;
    if (load.slot !== undefined && slots.get(load.key) === load.slot) slots.delete(load.key);
    load.stop(signal.reason);
  };

  const waitFor = async (
    { load, settled }: PendingSlot<A, E>,
    signal: AbortSignal,
  ): Promise<Done<A, E>> => {
    let onAbort: () => void = IGNORE_STOP;
    const gone = new Promise<Abandoned>((resolve) => {
      onAbort = (): void => {
        abandon(load, signal);
        resolve({ kind: 'aborted', reason: signal.reason });
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const winner = await Promise.race([settled, gone]);
      return winner.kind === 'aborted' ? panic(winner.reason) : winner;
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  };

  const join = async (
    pending: PendingSlot<A, E>,
    signal: AbortSignal | undefined,
  ): Promise<Done<A, E>> => {
    pending.load.waiters += 1;
    return signal === undefined ? await pending.settled : await waitFor(pending, signal);
  };

  const consult = async (outcome: Result<A, E>, key: MemoKey): Promise<Consulted<A, E>> => {
    if (outcome.kind !== 'ok' && outcome.kind !== 'failure') return { ms: 0, settled: outcome };
    const result = deliver(outcome);
    if (typeof ttl !== 'function') return { result, ms: ttl, settled: outcome };
    const asked = await settle<number, never, object>(
      async () => await Promise.resolve(ok(ttl(result, key))),
    )({});
    const verdict = asked.kind === 'ok' ? asked.value : asked;
    return verdict.kind === 'ok'
      ? { result, ms: verdict.value, settled: outcome }
      : { result, ms: 0, settled: verdict };
  };

  const finish = async (
    outcome: Result<A, E>,
    key: MemoKey,
    load: Load<A, E> | undefined,
    ctx: RunContext | undefined,
  ): Promise<Result<A, E>> => {
    if (isCancelled(load)) return outcome;
    const current = load === undefined || slots.get(key) === load.slot;
    const now = clockNow(ctx);
    const { result, ms, settled } = await consult(outcome, key);
    if (result !== undefined && ms > 0 && current) {
      put(key, { kind: 'stored', result, expiresAt: now + ms });
      if (persist !== undefined) {
        const written = writeStored(persist, key, result, now, ms);
        await waitOrAbort(written, callerSignal(load, ctx));
      }
      return settled;
    }
    if (load !== undefined && current) slots.delete(key);
    return settled;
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

  const lookup = (
    key: MemoKey,
    signal: AbortSignal | undefined,
    ctx: RunContext | undefined,
  ): Promise<Done<A, E>> | undefined => {
    const found = slots.get(key);
    if (found?.kind === 'stored') {
      if (found.expiresAt > clockNow(ctx)) {
        put(key, found);
        return Promise.resolve(found.result);
      }
      slots.delete(key);
      return undefined;
    }
    return found !== undefined && share ? join(found, signal) : undefined;
  };

  const recall = async (
    stored: MemoPersistOptions<A, E>,
    key: MemoKey,
    ctx: RunContext | undefined,
    load: Load<A, E> | undefined,
  ): Promise<Done<A, E> | undefined> => {
    const left: { reason?: unknown } = {};
    if (load !== undefined) {
      load.stop = (reason): void => {
        left.reason = reason;
      };
    }
    const reading = readStored(stored, key, clockNow(ctx));
    const found = await waitOrAbort(reading, callerSignal(load, ctx));
    if (isCancelled(load)) return panic(left.reason);
    if (found === undefined) return undefined;
    if (load === undefined || slots.get(key) === load.slot) {
      const expiresAt = found.expiresAt ?? Number.POSITIVE_INFINITY;
      put(key, { kind: 'stored', result: found.result, expiresAt });
    }
    return found.result;
  };

  const runShared = async (
    load: Load<A, E>,
    args: Args,
    deps: R,
    ctx: RunContext | undefined,
  ): Promise<Result<A, E>> => {
    const loading = scope<Result<A, E>, never, R>(
      async (s) => {
        const task = s.spawn(settle(delayed(args)));
        load.stop = (reason): void => {
          task.abort(reason);
        };
        const done = await task.done;
        return done.kind === 'ok' ? done.value : done;
      },
      { onExit: 'abort' },
    );
    const ended = await loading(deps, loadContext(ctx));
    return ended.kind === 'ok' ? ended.value : ended;
  };

  const startShared = async (
    key: MemoKey,
    args: Args,
    deps: R,
    ctx: RunContext | undefined,
  ): Promise<Done<A, E>> => {
    const load: Load<A, E> = { key, stop: IGNORE_STOP, waiters: 0, cancelled: false };
    const settled = (async (): Promise<Done<A, E>> => {
      await Promise.resolve();
      if (persist !== undefined) {
        const hit = await recall(persist, key, ctx, load);
        if (hit !== undefined) return hit;
      }
      const outcome = await runShared(load, args, deps, ctx);
      return deliver(await finish(outcome, key, load, ctx));
    })();
    const pending: PendingSlot<A, E> = { kind: 'pending', load, settled };
    load.slot = pending;
    put(key, pending);
    return await join(pending, ctx?.signal);
  };

  const runAlone = async (
    key: MemoKey,
    args: Args,
    deps: R,
    ctx: RunContext | undefined,
  ): Promise<Done<A, E>> => {
    if (persist !== undefined) {
      const hit = await recall(persist, key, ctx, undefined);
      if (hit !== undefined) return hit;
    }
    const outcome = await execute(args, deps, ctx);
    return deliver(await finish(outcome, key, undefined, ctx));
  };

  return (...args: Args): Op<A, E, R> =>
    async (deps: R, ctx?: RunContext): Promise<Done<A, E>> => {
      const signal = ctx?.signal;
      if (signal?.aborted === true) return panic(signal.reason);
      const key = keyFor(args);
      const hit = lookup(key, signal, ctx);
      if (hit !== undefined) return await hit;
      return share ? await startShared(key, args, deps, ctx) : await runAlone(key, args, deps, ctx);
    };
}
