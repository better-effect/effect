import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GhFailure } from './gh-support.ts';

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
  readonly forget?: (prefix: string) => void;
}

export interface CacheStats {
  readonly hits: number;
  readonly calls: number;
}

export interface Cache {
  readonly remember: (
    key: string,
    maxAge: number | undefined,
    load: () => Op<string, GhFailure>,
    fresh?: boolean,
  ) => Op<string, GhFailure>;
  readonly stats: () => CacheStats;
  readonly peek?: (key: string) => string | undefined;
  readonly forget?: (prefix: string) => void;
  readonly firstTime?: (key: string) => Op<number, GhFailure>;
}

type Load = () => Op<string, GhFailure>;

export function statsLine(stats: CacheStats): string {
  return `cache: ${String(stats.hits)}/${String(stats.calls)}`;
}

function hitOf(
  stored: StoredValue | undefined,
  maxAge: number | undefined,
  since: number,
  now: number,
): string | undefined {
  if (stored === undefined || stored.writtenAt < since) return undefined;
  if (maxAge !== undefined && now - stored.writtenAt >= maxAge) return undefined;
  return stored.value;
}

export function openCache(store: Store, fresh: boolean): Cache {
  let hits = 0;
  let calls = 0;

  const loadAndStore = (key: string, load: Load): Op<string, GhFailure> =>
    op<{ errors: GhFailure }>('cache-load')(async (ctx) => {
      calls += 1;
      const loaded = await ctx.use(load());
      store.write(key, loaded, ctx.now());
      return loaded;
    });

  const lockedLoad = (
    key: string,
    maxAge: number | undefined,
    load: Load,
    started: number,
    since: number,
  ): Op<string, GhFailure> =>
    op<{ errors: GhFailure }>('cache-locked-load')(async (ctx) => {
      for (;;) {
        if (store.lock(key, ctx.now())) {
          try {
            return await ctx.use(loadAndStore(key, load));
          } finally {
            store.unlock(key);
          }
        }
        const lockedAt = store.lockedAt(key);
        if (lockedAt !== undefined && ctx.now() - lockedAt > LOCK_STALE) {
          store.unlock(key);
          continue;
        }
        if (ctx.now() - started >= LOCK_WAIT) return await ctx.use(loadAndStore(key, load));
        await ctx.sleep(LOCK_POLL);
        const written = hitOf(store.read(key), maxAge, since, ctx.now());
        if (written !== undefined) {
          hits += 1;
          return written;
        }
      }
    });

  const remember = (
    key: string,
    maxAge: number | undefined,
    load: Load,
    freshRead = false,
  ): Op<string, GhFailure> =>
    op<{ errors: GhFailure }>('cache-remember')(async (ctx) => {
      const skipRead = fresh || freshRead;
      const started = ctx.now();
      const since = skipRead ? started : Number.NEGATIVE_INFINITY;
      const cached = skipRead ? undefined : hitOf(store.read(key), maxAge, since, started);
      if (cached !== undefined) {
        hits += 1;
        return cached;
      }
      return await ctx.use(lockedLoad(key, maxAge, load, started, since));
    });

  const firstTime = (key: string): Op<number, GhFailure> =>
    op<{ errors: GhFailure }>('cache-first-time')(async (ctx) => {
      const kept = Number(store.read(key)?.value);
      if (Number.isFinite(kept)) return Promise.resolve(kept);
      const now = ctx.now();
      store.write(key, String(now), now);
      return Promise.resolve(now);
    });

  return {
    remember,
    firstTime,
    stats: () => ({ hits, calls }),
    peek: (key) => (fresh ? undefined : store.read(key)?.value),
    forget: (prefix) => {
      store.forget?.(prefix);
    },
  };
}
