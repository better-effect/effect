import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { timeout } from '@better-effect/core';
import { fakeClock, ok, op, run as runOp } from '@better-effect/kernel';
import type { FakeClock, Op, Result } from '@better-effect/kernel';
import {
  cacheFile,
  fileStore,
  LOCK_POLL,
  LOCK_STALE,
  LOCK_WAIT,
  openCache,
  statsLine,
} from '../src/index.ts';
import type { Cache, GhFailure, Store, StoredValue } from '../src/index.ts';

const START = Date.parse('2026-12-13T12:00:00Z');
const MAX_AGE = 1000;
const LOCK_SUFFIX = '.lock';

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
  load: () => Op<string, GhFailure>;
  count: () => number;
} {
  let calls = 0;
  return {
    load: () =>
      op('load')(async () => {
        const value = values[Math.min(calls, values.length - 1)] ?? '';
        calls += 1;
        return Promise.resolve(value);
      }),
    count: () => calls,
  };
}

function lockFolders(folder: string): readonly string[] {
  return readdirSync(folder).filter((name) => name.endsWith(LOCK_SUFFIX));
}

describe('pick cache', () => {
  let folder = '';
  let clock: FakeClock = fakeClock({ now: START });

  const remembered = async (
    cache: Cache,
    key: string,
    maxAge: number | undefined,
    load: () => Op<string, GhFailure>,
  ): Promise<Result<string, GhFailure>> => runOp(cache.remember(key, maxAge, load), {}, { clock });

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'pick-cache-'));
    clock = fakeClock({ now: START });
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[PKX-01] returns a value younger than its time to live and does not call the loader', async () => {
    const cache = openCache(fileStore(folder), false);
    const source = loader(['first', 'second']);
    expect(await remembered(cache, 'repo/board-issues', MAX_AGE, source.load)).toStrictEqual(
      ok('first'),
    );
    await clock.advance(MAX_AGE / 2);
    expect(await remembered(cache, 'repo/board-issues', MAX_AGE, source.load)).toStrictEqual(
      ok('first'),
    );
    expect(source.count()).toBe(1);
  });

  it('[PKX-02] loads again when the value is older than its time to live, and stores the new value', async () => {
    const store = fileStore(folder);
    const source = loader(['first', 'second']);
    await remembered(openCache(store, false), 'repo/board-pulls', MAX_AGE, source.load);
    await clock.advance(MAX_AGE * 2);
    const later = openCache(store, false);
    expect(await remembered(later, 'repo/board-pulls', MAX_AGE, source.load)).toStrictEqual(
      ok('second'),
    );
    expect(store.read('repo/board-pulls')?.value).toBe('second');
    expect(source.count()).toBe(2);
  });

  it('[PKX-03] keeps a value with no time to live at any age, and misses a key it never stored', async () => {
    const store = fileStore(folder);
    const source = loader(['comments of 7']);
    await remembered(
      openCache(store, false),
      'repo/comments-7-2026-12-13T11:00:00Z',
      undefined,
      source.load,
    );
    await clock.advance(7 * 24 * 60 * 60 * 1000);
    const cache = openCache(store, false);
    expect(
      await remembered(cache, 'repo/comments-7-2026-12-13T11:00:00Z', undefined, source.load),
    ).toStrictEqual(ok('comments of 7'));
    expect(source.count()).toBe(1);
    const other = loader(['comments of 7 after a new comment']);
    expect(
      await remembered(cache, 'repo/comments-7-2026-12-13T11:05:00Z', undefined, other.load),
    ).toStrictEqual(ok('comments of 7 after a new comment'));
    expect(other.count()).toBe(1);
  });

  it('[PKX-04] waits for a live lock and reads the value of its holder, takes over a stale lock, and loads after the wait limit', async () => {
    const waiting = memoryStore();
    waiting.lock('repo/board-issues', clock.now());
    const source = loader(['own load']);
    const waited = remembered(openCache(waiting, false), 'repo/board-issues', MAX_AGE, source.load);
    await clock.advance(0);
    waiting.write('repo/board-issues', 'from the holder', clock.now() + LOCK_POLL / 2);
    await clock.advance(LOCK_POLL);
    expect(await waited).toStrictEqual(ok('from the holder'));
    expect(source.count()).toBe(0);

    const stale = memoryStore();
    stale.lock('repo/board-issues', clock.now() - LOCK_STALE - 1);
    const staleSource = loader(['taken over']);
    expect(
      await remembered(openCache(stale, false), 'repo/board-issues', MAX_AGE, staleSource.load),
    ).toStrictEqual(ok('taken over'));
    expect(staleSource.count()).toBe(1);
    expect(stale.lockedAt('repo/board-issues')).toBeUndefined();

    const stuck = memoryStore();
    stuck.lock('repo/board-issues', clock.now());
    const stuckSource = loader(['after the wait']);
    const started = clock.now();
    const stuckRun = remembered(
      openCache(stuck, false),
      'repo/board-issues',
      MAX_AGE,
      stuckSource.load,
    );
    await clock.advance(0);
    await clock.advance(LOCK_WAIT + LOCK_POLL);
    expect(await stuckRun).toStrictEqual(ok('after the wait'));
    expect(clock.now() - started).toBeGreaterThanOrEqual(LOCK_WAIT);
    expect(stuckSource.count()).toBe(1);
  });

  it('[PKX-05] a fresh cache skips the read, loads, and stores the new value for the next run', async () => {
    const store = fileStore(folder);
    await remembered(openCache(store, false), 'repo/board-claims', MAX_AGE, () =>
      op('old')(async () => Promise.resolve('old')),
    );
    const source = loader(['new']);
    const fresh = openCache(store, true);
    expect(await remembered(fresh, 'repo/board-claims', MAX_AGE, source.load)).toStrictEqual(
      ok('new'),
    );
    expect(source.count()).toBe(1);
    const next = loader(['unused']);
    expect(
      await remembered(openCache(store, false), 'repo/board-claims', MAX_AGE, next.load),
    ).toStrictEqual(ok('new'));
    expect(next.count()).toBe(0);
  });

  it('[PKX-06] counts hits and calls, prints them as one line, and treats a corrupt file as a miss', async () => {
    const store = fileStore(folder);
    writeFileSync(cacheFile(folder, 'repo/board-issues'), '{not json');
    const cache = openCache(store, false);
    const source = loader(['issues']);
    expect(await remembered(cache, 'repo/board-issues', MAX_AGE, source.load)).toStrictEqual(
      ok('issues'),
    );
    await remembered(cache, 'repo/board-issues', MAX_AGE, source.load);
    await remembered(cache, 'repo/board-issues', MAX_AGE, source.load);
    expect(cache.stats()).toStrictEqual({ hits: 2, calls: 1 });
    expect(statsLine(cache.stats())).toBe('cache: 2/1');
  });

  it('[PKX-07] removes the lock folder when the run is aborted while the loader runs', async () => {
    const cache = openCache(fileStore(folder), false);
    const slow = (): Op<string, GhFailure> =>
      op('slow')(async (ctx) => {
        await ctx.sleep(LOCK_STALE, { signal: ctx.signal });
        return 'never';
      });
    const running = runOp(
      timeout(cache.remember('repo/board-issues', MAX_AGE, slow), MAX_AGE),
      {},
      { clock },
    );
    await clock.advance(0);
    expect(lockFolders(folder)).toHaveLength(1);
    await clock.advance(MAX_AGE);
    const result = await running;
    expect(result.kind).toBe('failure');
    expect(lockFolders(folder)).toStrictEqual([]);
  });

  it('[PKX-08] peek gives the stored value at any age, gives nothing for a missing key, and gives nothing for a fresh cache (valid, invalid)', async () => {
    const store = fileStore(folder);
    await remembered(openCache(store, false), 'repo/board-issues', MAX_AGE, loader(['rows']).load);
    await clock.advance(MAX_AGE * 100);
    const cache = openCache(store, false);
    expect(cache.peek?.('repo/board-issues')).toBe('rows');
    expect(cache.peek?.('repo/board-other')).toBeUndefined();
    expect(openCache(store, true).peek?.('repo/board-issues')).toBeUndefined();
  });

  it('[PKX-09] forget removes the value files of a key prefix, keeps the other keys, the locks and a missing folder is no error (valid, invalid, exceptional)', async () => {
    const store = fileStore(folder);
    const cache = openCache(store, false);
    for (const key of ['repo/board-issues', 'repo/board-pulls-v3', 'repo/comments-v2-1-x']) {
      await remembered(cache, key, undefined, loader(['v']).load);
    }
    store.lock('repo/board-claims', clock.now());
    writeFileSync(`${cacheFile(folder, 'repo/board-issues')}.tmp-1`, 'x');
    cache.forget?.('repo/board-');
    expect(store.read('repo/board-issues')).toBeUndefined();
    expect(store.read('repo/board-pulls-v3')).toBeUndefined();
    expect(store.read('repo/comments-v2-1-x')?.value).toBe('v');
    expect(readdirSync(folder).some((name) => name.endsWith('.tmp-1'))).toBe(true);
    expect(lockFolders(folder)).toHaveLength(1);
    expect(() => {
      fileStore(path.join(folder, 'missing')).forget?.('repo/');
    }).not.toThrow();
    const memory = memoryStore();
    memory.write('repo/board-issues', 'v', 0);
    openCache(memory, false).forget?.('repo/board-');
    expect(memory.read('repo/board-issues')?.value).toBe('v');
  });
});
