import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { PickError } from './airlocks/gh.ts';

export const BOARD_MAX_AGE = 120_000;
export const LOCK_STALE = 60_000;
export const LOCK_WAIT = 30_000;
export const LOCK_POLL = 100;

export interface StoredValue {
  readonly value: string;
  readonly writtenAt: number;
}

export interface Store {
  readonly read: (key: string) => StoredValue | undefined;
  readonly write: (key: string, value: string, writtenAt: number) => void;
  readonly lock: (key: string, at: number) => boolean;
  readonly lockedAt: (key: string) => number | undefined;
  readonly unlock: (key: string) => void;
}

export interface CacheStats {
  readonly hits: number;
  readonly calls: number;
}

export interface Cache {
  readonly remember: (
    key: string,
    maxAge: number | undefined,
    load: () => SyncResult<string, PickError>,
    fresh?: boolean,
  ) => SyncResult<string, PickError>;
  readonly stats: () => CacheStats;
}

type Load = () => SyncResult<string, PickError>;

function pause(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

export function statsLine(stats: CacheStats): string {
  return `cache: ${String(stats.hits)}/${String(stats.calls)}`;
}

export function openCache(
  store: Store,
  clock: () => number,
  fresh: boolean,
  sleep: (milliseconds: number) => void = pause,
): Cache {
  let hits = 0;
  let calls = 0;

  const hitOf = (
    stored: StoredValue | undefined,
    maxAge: number | undefined,
    since: number,
  ): SyncResult<string, PickError> | undefined => {
    if (stored === undefined || stored.writtenAt < since) return undefined;
    if (maxAge !== undefined && clock() - stored.writtenAt >= maxAge) return undefined;
    hits += 1;
    return ok(stored.value);
  };

  const loadAndStore = (key: string, load: Load): SyncResult<string, PickError> => {
    calls += 1;
    const loaded = load();
    if (loaded.kind === 'ok') store.write(key, loaded.value, clock());
    return loaded;
  };

  const staleLock = (key: string): boolean => {
    const lockedAt = store.lockedAt(key);
    return lockedAt !== undefined && clock() - lockedAt > LOCK_STALE;
  };

  const lockedLoad = (
    key: string,
    maxAge: number | undefined,
    load: Load,
    started: number,
    since: number,
  ): SyncResult<string, PickError> => {
    for (;;) {
      if (store.lock(key, clock())) {
        const loaded = loadAndStore(key, load);
        store.unlock(key);
        return loaded;
      }
      if (staleLock(key)) {
        store.unlock(key);
        continue;
      }
      if (clock() - started >= LOCK_WAIT) return loadAndStore(key, load);
      sleep(LOCK_POLL);
      const written = hitOf(store.read(key), maxAge, since);
      if (written !== undefined) return written;
    }
  };

  const remember = (
    key: string,
    maxAge: number | undefined,
    load: Load,
    freshRead = false,
  ): SyncResult<string, PickError> => {
    const skipRead = fresh || freshRead;
    const started = clock();
    const since = skipRead ? started : Number.NEGATIVE_INFINITY;
    const cached = skipRead ? undefined : hitOf(store.read(key), maxAge, since);
    return cached ?? lockedLoad(key, maxAge, load, started, since);
  };

  return { remember, stats: () => ({ hits, calls }) };
}
