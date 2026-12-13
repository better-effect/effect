import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import {
  cacheFile,
  fileStore,
  LOCK_STALE,
  LOCK_WAIT,
  openCache,
  statsLine,
} from '../../../packages/tools/pick/src/index.ts';
import type { Store, StoredValue } from '../../../packages/tools/pick/src/index.ts';

const START = Date.parse('2026-12-13T12:00:00Z');
const MAX_AGE = 1000;

interface Clock {
  now: number;
}

function memoryStore(): Store & { readonly values: Map<string, StoredValue> } {
  const values = new Map<string, StoredValue>();
  const locks = new Map<string, number>();
  return {
    values,
    read: (key) => values.get(key),
    write: (key, value, writtenAt) => {
      values.set(key, { value, writtenAt });
    },
    lock: (key, at) => {
      if (locks.has(key)) return false;
      locks.set(key, at);
      return true;
    },
    lockedAt: (key) => locks.get(key),
    unlock: (key) => {
      locks.delete(key);
    },
  };
}

function loader(values: readonly string[]): {
  load: () => ReturnType<typeof ok<string>>;
  count: () => number;
} {
  let calls = 0;
  return {
    load: () => {
      const value = values[Math.min(calls, values.length - 1)] ?? '';
      calls += 1;
      return ok(value);
    },
    count: () => calls,
  };
}

describe('pick cache', () => {
  let folder = '';
  const clock: Clock = { now: START };

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'pick-cache-'));
    clock.now = START;
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[PKX-01] returns a value younger than its time to live and does not call the loader', () => {
    const cache = openCache(fileStore(folder), () => clock.now, false);
    const source = loader(['first', 'second']);
    expect(cache.remember('repo/board-issues', MAX_AGE, source.load)).toStrictEqual(ok('first'));
    clock.now += MAX_AGE / 2;
    expect(cache.remember('repo/board-issues', MAX_AGE, source.load)).toStrictEqual(ok('first'));
    expect(source.count()).toBe(1);
  });

  it('[PKX-02] loads again when the value is older than its time to live, and stores the new value', () => {
    const store = fileStore(folder);
    const source = loader(['first', 'second']);
    openCache(store, () => clock.now, false).remember('repo/board-pulls', MAX_AGE, source.load);
    clock.now += MAX_AGE * 2;
    const later = openCache(store, () => clock.now, false);
    expect(later.remember('repo/board-pulls', MAX_AGE, source.load)).toStrictEqual(ok('second'));
    expect(store.read('repo/board-pulls')?.value).toBe('second');
    expect(source.count()).toBe(2);
  });

  it('[PKX-03] keeps a value with no time to live at any age, and misses a key it never stored', () => {
    const store = fileStore(folder);
    const source = loader(['comments of 7']);
    openCache(store, () => clock.now, false).remember(
      'repo/comments-7-2026-12-13T11:00:00Z',
      undefined,
      source.load,
    );
    clock.now += 7 * 24 * 60 * 60 * 1000;
    const cache = openCache(store, () => clock.now, false);
    expect(
      cache.remember('repo/comments-7-2026-12-13T11:00:00Z', undefined, source.load),
    ).toStrictEqual(ok('comments of 7'));
    expect(source.count()).toBe(1);
    const other = loader(['comments of 7 after a new comment']);
    expect(
      cache.remember('repo/comments-7-2026-12-13T11:05:00Z', undefined, other.load),
    ).toStrictEqual(ok('comments of 7 after a new comment'));
    expect(other.count()).toBe(1);
  });

  it('[PKX-04] waits for a live lock and reads the value of its holder, takes over a stale lock, and loads after the wait limit', () => {
    const waiting = memoryStore();
    waiting.lock('repo/board-issues', clock.now);
    const holder = (): void => {
      clock.now += 50;
      waiting.write('repo/board-issues', 'from the holder', clock.now);
    };
    const source = loader(['own load']);
    const cache = openCache(waiting, () => clock.now, false, holder);
    expect(cache.remember('repo/board-issues', MAX_AGE, source.load)).toStrictEqual(
      ok('from the holder'),
    );
    expect(source.count()).toBe(0);

    const stale = memoryStore();
    stale.lock('repo/board-issues', clock.now - LOCK_STALE - 1);
    const staleSource = loader(['taken over']);
    const staleCache = openCache(
      stale,
      () => clock.now,
      false,
      (milliseconds) => {
        clock.now += milliseconds;
      },
    );
    expect(staleCache.remember('repo/board-issues', MAX_AGE, staleSource.load)).toStrictEqual(
      ok('taken over'),
    );
    expect(staleSource.count()).toBe(1);
    expect(stale.lockedAt('repo/board-issues')).toBeUndefined();

    const stuck = memoryStore();
    stuck.lock('repo/board-issues', clock.now);
    const stuckSource = loader(['after the wait']);
    const started = clock.now;
    const stuckCache = openCache(
      stuck,
      () => clock.now,
      false,
      (milliseconds) => {
        clock.now += milliseconds;
      },
    );
    expect(stuckCache.remember('repo/board-issues', MAX_AGE, stuckSource.load)).toStrictEqual(
      ok('after the wait'),
    );
    expect(clock.now - started).toBeGreaterThanOrEqual(LOCK_WAIT);
    expect(stuckSource.count()).toBe(1);
  });

  it('[PKX-05] a fresh cache skips the read, loads, and stores the new value for the next run', () => {
    const store = fileStore(folder);
    openCache(store, () => clock.now, false).remember('repo/board-claims', MAX_AGE, () =>
      ok('old'),
    );
    const source = loader(['new']);
    const fresh = openCache(store, () => clock.now, true);
    expect(fresh.remember('repo/board-claims', MAX_AGE, source.load)).toStrictEqual(ok('new'));
    expect(source.count()).toBe(1);
    const next = loader(['unused']);
    expect(
      openCache(store, () => clock.now, false).remember('repo/board-claims', MAX_AGE, next.load),
    ).toStrictEqual(ok('new'));
    expect(next.count()).toBe(0);
  });

  it('[PKX-06] counts hits and calls, prints them as one line, and treats a corrupt file as a miss', () => {
    const store = fileStore(folder);
    writeFileSync(cacheFile(folder, 'repo/board-issues'), '{not json');
    const cache = openCache(store, () => clock.now, false);
    const source = loader(['issues']);
    expect(cache.remember('repo/board-issues', MAX_AGE, source.load)).toStrictEqual(ok('issues'));
    cache.remember('repo/board-issues', MAX_AGE, source.load);
    cache.remember('repo/board-issues', MAX_AGE, source.load);
    expect(cache.stats()).toStrictEqual({ hits: 2, calls: 1 });
    expect(statsLine(cache.stats())).toBe('cache: 2/1');
  });
});
