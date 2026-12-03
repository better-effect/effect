// memo: caches the outcome of an op factory per key (values and typed failures alike), with LRU capacity and shared in-flight loads.
/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons are arbitrary values by design */
import { err, ok, settle } from '@better-effect/core';
import type { Err, Ok, Op, Result, RunContext } from '@better-effect/core';

type Done<A, E> = Ok<A> | Err<E>;

/** Entries kept at most when `capacity` is not given; the least recently used one goes first. */
export const DEFAULT_MEMO_CAPACITY = 1000;

/** Concurrent callers of one key share one load unless `shareInFlight` says otherwise. */
export const DEFAULT_SHARE_IN_FLIGHT = true;

/** Key of a factory without arguments. */
export const DEFAULT_MEMO_KEY = '@better-effect/cache/default';

export type MemoKey = string | number | bigint | boolean | null | undefined;

export type DefaultKey<Args extends readonly unknown[]> = Args extends readonly []
  ? undefined
  : Args[0];

export type KeyArg<K> = undefined extends K ? [key?: K] : [key: K];

export interface BaseMemoOptions<A, E, K extends MemoKey = MemoKey> {
  /** Milliseconds to keep a completed result (0, negative or NaN: do not store). Default Infinity. */
  readonly ttl?: number | ((result: Result<A, E>, key: K) => number);
  readonly capacity?: number;
  readonly shareInFlight?: boolean;
}

export type MemoOptions<
  Args extends readonly unknown[],
  A,
  E,
  K extends MemoKey = MemoKey,
> = BaseMemoOptions<A, E, K> &
  (Args extends readonly []
    ? { readonly key?: undefined }
    : { readonly key: (...args: Args) => K });

/** A factory with arguments needs `key`; one without arguments does not. */
export type MemoRest<Args extends readonly unknown[], A, E> = [] extends Args
  ? [options?: MemoOptions<Args, A, E>]
  : [
      options: MemoOptions<Args, A, E> & {
        readonly key: (...args: Args) => MemoKey;
      },
    ];

/** The function returned by `memo`: same arguments as the factory, returns the memoized op. */
export type Memoized<Args extends readonly unknown[], A, E, R> = (...args: Args) => Op<A, E, R>;

type Key = MemoKey;

interface Load<A, E> {
  readonly key: Key;
  readonly controller: AbortController;
  readonly settled: Promise<Done<A, E>>;
  waiters: number;
  cancelled: boolean;
  slot?: Slot<A, E>;
}

type Slot<A, E> =
  | { readonly kind: 'pending'; readonly load: Load<A, E> }
  | { readonly kind: 'stored'; readonly result: Done<A, E>; readonly expiresAt: number };

function clockNow(ctx: RunContext | undefined): number {
  return ctx?.clock?.now() ?? Date.now();
}

function deliver<A, E>(outcome: Result<A, E>): Done<A, E> {
  if (outcome.kind === 'ok') return ok(outcome.value);
  if (outcome.kind === 'failure') return err(outcome.error);
  throw outcome.kind === 'defect' ? outcome.defect : outcome.reason;
}

// The shared load keeps the starter's clock and random, but never its signal or ending records.
function loadContext(ctx: RunContext | undefined, signal: AbortSignal): RunContext {
  return {
    signal,
    ...(ctx?.clock === undefined ? {} : { clock: ctx.clock }),
    ...(ctx?.random === undefined ? {} : { random: ctx.random }),
  };
}

export function memo<Args extends readonly unknown[], A, E, R, K extends MemoKey>(
  factory: (...args: Args) => Op<A, E, R>,
  options: BaseMemoOptions<NoInfer<A>, NoInfer<E>, K> & { readonly key: (...args: Args) => K },
): Memoized<Args, A, E, R>;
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
  const capacity = options?.capacity ?? DEFAULT_MEMO_CAPACITY;
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new RangeError(`memo: capacity must be a positive integer, got ${String(capacity)}`);
  }
  const share = options?.shareInFlight ?? DEFAULT_SHARE_IN_FLIGHT;
  const ttl = options?.ttl ?? Number.POSITIVE_INFINITY;
  const slots = new Map<Key, Slot<A, E>>();

  const put = (key: Key, slot: Slot<A, E>): void => {
    slots.delete(key);
    slots.set(key, slot);
    while (slots.size > capacity) {
      for (const oldest of slots.keys()) {
        slots.delete(oldest);
        break;
      }
    }
  };

  const join = (load: Load<A, E>, signal: AbortSignal | undefined): Promise<Done<A, E>> => {
    load.waiters += 1;
    if (signal === undefined) return load.settled;
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        load.waiters -= 1;
        if (load.waiters === 0) {
          load.cancelled = true;
          if (load.slot !== undefined && slots.get(load.key) === load.slot) slots.delete(load.key);
          load.controller.abort(signal.reason);
        }
        reject(signal.reason);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      load.settled.then(
        (result) => {
          signal.removeEventListener('abort', onAbort);
          resolve(result);
        },
        (thrown: unknown) => {
          signal.removeEventListener('abort', onAbort);
          reject(thrown);
        },
      );
    });
  };

  // Reads the ttl of a completed result; a ttl that throws turns the outcome into a defect.
  const consult = (
    outcome: Result<A, E>,
    key: Key,
  ): { result?: Done<A, E>; ms: number; settled: Result<A, E> } => {
    if (outcome.kind !== 'ok' && outcome.kind !== 'failure') return { ms: 0, settled: outcome };
    const result = deliver(outcome);
    try {
      return { result, ms: typeof ttl === 'function' ? ttl(result, key) : ttl, settled: outcome };
    } catch (error) {
      return { result, ms: 0, settled: { kind: 'defect', defect: error } };
    }
  };

  // Decides what a finished load leaves behind; a ttl that throws turns the load into a defect.
  const finish = (
    outcome: Result<A, E>,
    key: Key,
    load: Load<A, E> | undefined,
    now: number,
  ): Result<A, E> => {
    if (load?.cancelled === true) return outcome;
    const current = load === undefined || slots.get(key) === load.slot;
    const { result, ms, settled } = consult(outcome, key);
    if (result !== undefined && ms > 0 && current) {
      put(key, { kind: 'stored', result, expiresAt: now + ms });
      return settled;
    }
    if (load !== undefined && current) slots.delete(key);
    return settled;
  };

  const execute = async (
    args: Args,
    deps: R,
    runCtx: RunContext | undefined,
  ): Promise<Result<A, E>> => {
    try {
      const done = await settle(factory(...args))(deps, runCtx);
      return done.kind === 'ok'
        ? done.value
        : { kind: 'defect', defect: new TypeError('settle failed') };
    } catch (error) {
      return { kind: 'defect', defect: error };
    }
  };

  // A fresh stored result, or the load already running for the key; undefined means start one.
  const lookup = (
    key: Key,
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
    return found !== undefined && share ? join(found.load, signal) : undefined;
  };

  const startShared = (
    key: Key,
    args: Args,
    deps: R,
    ctx: RunContext | undefined,
  ): Promise<Done<A, E>> => {
    const controller = new AbortController();
    let resolveLoad: (result: Done<A, E>) => void = () => undefined;
    let rejectLoad: (thrown: unknown) => void = () => undefined;
    const settled = new Promise<Done<A, E>>((resolve, reject) => {
      resolveLoad = resolve;
      rejectLoad = reject;
    });
    // A load abandoned by every waiter rejects with nobody listening; that is not an unhandled rejection.
    settled.catch(() => undefined);
    const load: Load<A, E> = { key, controller, settled, waiters: 0, cancelled: false };
    load.slot = { kind: 'pending', load };
    put(key, load.slot);
    const waiting = join(load, ctx?.signal);
    void execute(args, deps, loadContext(ctx, controller.signal)).then((outcome) => {
      try {
        resolveLoad(deliver(finish(outcome, key, load, clockNow(ctx))));
      } catch (thrown) {
        rejectLoad(thrown);
      }
    });
    return waiting;
  };

  return (...args: Args): Op<A, E, R> =>
    (deps: R, ctx?: RunContext): Promise<Done<A, E>> => {
      const signal = ctx?.signal;
      if (signal?.aborted === true) return Promise.reject(signal.reason);
      const key = options?.key?.(...args) ?? DEFAULT_MEMO_KEY;
      const hit = lookup(key, signal, ctx);
      if (hit !== undefined) return hit;
      if (share) return startShared(key, args, deps, ctx);
      return execute(args, deps, ctx).then((outcome) =>
        deliver(finish(outcome, key, undefined, clockNow(ctx))),
      );
    };
}
