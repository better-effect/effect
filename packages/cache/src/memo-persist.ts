import { DEFAULT_CLOCK, err, ok, op, panic, scope, settle } from '@better-effect/core';
import type { Err, Ok } from '@better-effect/core';
import type { MemoKey } from './memo.ts';

/**
 * The key-value port that a `memo` store fits, such as a `Map` or a Keyv instance.
 * @see https://better-effect.dev/api/cache/KeyValueStore
 */
export interface KeyValueStore<V = unknown> {
  readonly get: (key: string) => V | undefined | PromiseLike<V | undefined>;
  readonly set: (key: string, value: V, ttl?: number) => unknown;
  readonly delete: (key: string) => unknown;
}

/**
 * The structural Standard Schema v1 validator that checks what a store gives back.
 * @see https://better-effect.dev/api/cache/StandardSchemaLike
 */
export interface StandardSchemaLike<Out> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
    ) =>
      | { readonly value: Out; readonly issues?: undefined }
      | { readonly issues: readonly unknown[] }
      | Promise<
          | { readonly value: Out; readonly issues?: undefined }
          | { readonly issues: readonly unknown[] }
        >;
    readonly types?: { readonly input: unknown; readonly output: Out } | undefined;
  };
}

/**
 * One outcome that `memo` writes to a persistent store, with the time when it expires.
 * @see https://better-effect.dev/api/cache/StoredEntry
 */
export type StoredEntry =
  | { readonly kind: 'ok'; readonly value: unknown; readonly expiresAt: number | null }
  | { readonly kind: 'failure'; readonly error: unknown; readonly expiresAt: number | null };

/**
 * The store, namespace and validators of the persistent tier of `memo`.
 * @see https://better-effect.dev/api/cache/MemoPersistOptions
 */
export interface MemoPersistOptions<A, E> {
  readonly store: KeyValueStore<StoredEntry>;
  readonly namespace: string;
  readonly value: StandardSchemaLike<A>;
  readonly failure?: StandardSchemaLike<E>;
}

export interface Stored<A, E> {
  readonly result: Ok<A> | Err<E>;
  readonly expiresAt: number | null;
}

export function persistAtCall<A, E>(
  persist: MemoPersistOptions<A, E> | undefined,
): MemoPersistOptions<A, E> | undefined {
  if (persist === undefined) return undefined;
  const { store, namespace, value, failure } = persist;
  return failure === undefined ? { store, namespace, value } : { store, namespace, value, failure };
}

export function storeKey(namespace: string, key: MemoKey): string {
  return JSON.stringify([namespace, typeof key, String(key)]);
}

async function attempt<T>(step: () => T): Promise<Awaited<T> | undefined> {
  const asked = await settle<Awaited<T>, never, object>(async () => ok(await step()))({});
  const done = asked.kind === 'ok' ? asked.value : asked;
  return done.kind === 'ok' ? done.value : undefined;
}

function isExpiry(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isStoredEntry(value: unknown): value is StoredEntry {
  if (typeof value !== 'object' || value === null) return false;
  if (!('kind' in value && 'expiresAt' in value && isExpiry(value.expiresAt))) return false;
  if (value.kind === 'ok') return 'value' in value;
  return value.kind === 'failure' && 'error' in value;
}

async function validated<T>(
  schema: StandardSchemaLike<T>,
  raw: unknown,
): Promise<{ readonly value: T } | undefined> {
  const result = await schema['~standard'].validate(raw);
  if (result.issues !== undefined) return undefined;
  return 'value' in result ? { value: result.value } : undefined;
}

async function checked<A, E>(
  persist: MemoPersistOptions<A, E>,
  entry: StoredEntry,
): Promise<Ok<A> | Err<E> | undefined> {
  if (entry.kind === 'ok') {
    const passed = await validated(persist.value, entry.value);
    return passed === undefined ? undefined : ok(passed.value);
  }
  if (persist.failure === undefined) return undefined;
  const passed = await validated(persist.failure, entry.error);
  return passed === undefined ? undefined : err(passed.value);
}

export async function readStored<A, E>(
  persist: MemoPersistOptions<A, E>,
  key: MemoKey,
  now: number,
): Promise<Stored<A, E> | undefined> {
  return await attempt(async (): Promise<Stored<A, E> | undefined> => {
    const entry: unknown = await persist.store.get(storeKey(persist.namespace, key));
    if (!isStoredEntry(entry)) return undefined;
    const { expiresAt } = entry;
    if (expiresAt !== null && expiresAt <= now) return undefined;
    const result = await checked(persist, entry);
    return result === undefined ? undefined : { result, expiresAt };
  });
}

function wireForm(error: unknown): unknown {
  if (typeof error !== 'object' || error === null) return error;
  if (!('toJSON' in error) || typeof error.toJSON !== 'function') return error;
  return Reflect.apply(error.toJSON, error, []);
}

function entryOf<A, E>(result: Ok<A> | Err<E>, expiresAt: number | null): StoredEntry {
  return result.kind === 'ok'
    ? { kind: 'ok', value: result.value, expiresAt }
    : { kind: 'failure', error: wireForm(result.error), expiresAt };
}

export type StoreReport = 'done' | 'failed' | 'skipped';

export async function writeStored<A, E>(
  persist: MemoPersistOptions<A, E>,
  key: MemoKey,
  result: Ok<A> | Err<E>,
  now: number,
  ms: number,
): Promise<StoreReport> {
  if (result.kind === 'failure' && persist.failure === undefined) return 'skipped';
  const written = await attempt(async () => {
    const expiresAt = Number.isFinite(ms) ? now + ms : null;
    const name = storeKey(persist.namespace, key);
    const entry = entryOf(result, expiresAt);
    await (expiresAt === null
      ? persist.store.set(name, entry)
      : persist.store.set(name, entry, ms));
    return true;
  });
  return written === true ? 'done' : 'failed';
}

export async function deleteStored<A, E>(
  persist: MemoPersistOptions<A, E>,
  key: MemoKey,
): Promise<StoreReport> {
  const deleted = await attempt(async () => {
    await persist.store.delete(storeKey(persist.namespace, key));
    return true;
  });
  return deleted === true ? 'done' : 'failed';
}

export async function settledOrAborted(work: Promise<unknown>, signal: AbortSignal): Promise<void> {
  const finished = Promise.allSettled([work]);
  if (signal.aborted) return;
  const waiting = scope(
    async (s) => {
      const sleep = op('memo-abort-wait')(async (ctx) => {
        await DEFAULT_CLOCK.sleep(Number.POSITIVE_INFINITY, { signal: ctx.signal });
      });
      const sleeper = s.spawn(settle(sleep));
      await Promise.race([finished, sleeper.done]);
    },
    { onExit: 'abort' },
  );
  await settle(waiting)({}, { signal });
}

export async function waitOrAbort<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (signal === undefined) return await work;
  await settledOrAborted(work, signal);
  return signal.aborted ? panic(signal.reason) : await work;
}
