import { notImplemented } from '@better-effect/kernel';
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

export const openCache: (
  store: Store,
  clock: () => number,
  fresh: boolean,
  sleep?: (milliseconds: number) => void,
) => Cache = notImplemented;

export const statsLine: (stats: CacheStats) => string = notImplemented;
