import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { fakeClock, op, run as runOp } from '@better-effect/kernel';
import type { FakeClock, Op } from '@better-effect/kernel';
import { BOARD_MAX_AGE, NO_TRUSTED_LOGINS, openCache, PickError } from '../src/index.ts';
import type { Cache, GhFailure, Store, StoredValue } from '../src/index.ts';
import { FULL_REFRESH, issueBoardRead, mergeIssues, newestUpdate } from '../src/issue-board.ts';
import { loadBoard } from '../src/tracker.ts';
import type { Row } from '../src/tracker-rows.ts';
import { fakeGh } from './support/fake-gh.ts';
import type { FakeGh } from './support/fake-gh.ts';
import { valueOf } from './support/results.ts';

const START = Date.parse('2026-12-13T12:00:00Z');
const KEY = 'o/r/board-issues';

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

function issueLine(
  number: number,
  updatedAt: string,
  extra: Readonly<Record<string, unknown>> = {},
): string {
  return JSON.stringify({
    number,
    title: `issue ${String(number)}`,
    created_at: '2026-12-01T00:00:00Z',
    body: '',
    labels: ['stage:plan'],
    blocked_by: 0,
    blocking: 0,
    updated_at: updatedAt,
    ...extra,
  });
}

function numbersOf(output: string): readonly number[] {
  return output
    .split('\n')
    .filter((line) => line !== '')
    .map((line): number => {
      const parsed: unknown = JSON.parse(line);
      return typeof parsed === 'object' && parsed !== null && 'number' in parsed
        ? Number(parsed.number)
        : 0;
    })
    .toSorted((a, b) => a - b);
}

describe('pick issue board read: unit tests generated from this BDD description: Given a cache that keeps the last merged list of open issues and a clock, When the board of issues is read again after its time to live, Then only the issues that changed since the newest update are fetched and merged (a closed issue is dropped, a new one is added), the full list is read again after an hour, on the first read, with no cache, with a list that has no update time, or when the incremental read fails', () => {
  let folder = '';
  let gh: FakeGh;
  let clock: FakeClock = fakeClock({ now: START });

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'pick-board-speed-'));
    gh = fakeGh(folder);
    clock = fakeClock({ now: START });
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const readOnce = async (cache: Cache): Promise<string> =>
    valueOf(
      await runOp(
        cache.remember(KEY, BOARD_MAX_AGE, () =>
          issueBoardRead('o/r', cache, 'token', KEY, { command: gh.command }),
        ),
        {},
        { clock },
      ),
    );

  it('[PK-119] reads the full list first, then only the changed issues, and merges a changed, a new and a closed issue (valid)', async () => {
    const cache = openCache(memoryStore(), false);
    gh.plan({
      full: [
        issueLine(1, '2026-12-13T10:00:00Z'),
        issueLine(2, '2026-12-13T11:00:00Z'),
        issueLine(3, '2026-12-13T09:00:00Z'),
      ].join('\n'),
    });
    expect(numbersOf(await readOnce(cache))).toStrictEqual([1, 2, 3]);
    expect(gh.calls()).toHaveLength(1);
    expect(gh.calls()[0]?.[2]).toContain('state=open');

    gh.plan({
      since: [
        issueLine(2, '2026-12-13T12:01:00Z', { state: 'closed' }),
        issueLine(3, '2026-12-13T12:02:00Z', { state: 'open', title: 'renamed' }),
        issueLine(4, '2026-12-13T12:03:00Z', { state: 'open' }),
      ].join('\n'),
    });
    await clock.advance(BOARD_MAX_AGE + 1);
    const merged = await readOnce(cache);
    expect(numbersOf(merged)).toStrictEqual([1, 3, 4]);
    expect(merged).toContain('renamed');
    expect(gh.calls()).toHaveLength(2);
    expect(gh.calls()[1]?.[2]).toContain('state=all&since=2026-12-13T11:00:00Z');
  });

  it('[PK-120] serves the cached list inside the time to live with no gh call, and reads the full list again after an hour (valid)', async () => {
    const cache = openCache(memoryStore(), false);
    gh.plan({ full: issueLine(1, '2026-12-13T10:00:00Z'), since: '' });
    await readOnce(cache);
    await clock.advance(BOARD_MAX_AGE / 2);
    await readOnce(cache);
    expect(gh.calls()).toHaveLength(1);
    await clock.advance(BOARD_MAX_AGE);
    await readOnce(cache);
    expect(gh.calls()).toHaveLength(2);
    expect(gh.calls()[1]?.[2]).toContain('state=all');
    await clock.advance(FULL_REFRESH);
    await readOnce(cache);
    expect(gh.calls()).toHaveLength(3);
    expect(gh.calls()[2]?.[2]).toContain('state=open');
  });

  it('[PK-121] a cache with no stored list, a fresh cache and a list with no update time all read the full list (invalid)', async () => {
    const fresh = openCache(memoryStore(), true);
    gh.plan({ full: issueLine(1, '2026-12-13T10:00:00Z') });
    await readOnce(fresh);
    await clock.advance(BOARD_MAX_AGE + 1);
    await readOnce(fresh);
    expect(gh.calls().map((call) => call[2]?.includes('state=open'))).toStrictEqual([true, true]);

    const store = memoryStore();
    const bare = openCache(store, false);
    const noStamp = JSON.stringify({ number: 5, title: 't' });
    store.write(KEY, noStamp, START);
    store.write(`${KEY}-full`, String(START), START);
    gh.plan({ full: issueLine(5, '2026-12-13T10:00:00Z') });
    await clock.advance(BOARD_MAX_AGE + 1);
    await readOnce(bare);
    expect(gh.calls().at(-1)?.[2]).toContain('state=open');
  });

  it('[PK-122] falls back to the full list when the incremental read fails, and fails when the full read fails (exceptional)', async () => {
    const cache = openCache(memoryStore(), false);
    gh.plan({ full: issueLine(1, '2026-12-13T10:00:00Z') });
    await readOnce(cache);
    gh.plan({
      full: [issueLine(1, '2026-12-13T10:00:00Z'), issueLine(2, '2026-12-13T10:30:00Z')].join('\n'),
      fail: 'since',
    });
    await clock.advance(BOARD_MAX_AGE + 1);
    expect(numbersOf(await readOnce(cache))).toStrictEqual([1, 2]);
    expect(gh.calls().map((call) => call[2]?.includes('state=all'))).toStrictEqual([
      false,
      true,
      false,
    ]);

    gh.plan({ fail: 'full' });
    await clock.advance(FULL_REFRESH + 1);
    const failed = await runOp(
      openCache(memoryStore(), false).remember(KEY, BOARD_MAX_AGE, () =>
        issueBoardRead('o/r', openCache(memoryStore(), false), 'token', KEY, {
          command: gh.command,
        }),
      ),
      {},
      { clock },
    );
    expect(failed.kind).toBe('failure');
  });

  it('[PK-123] merges rows by number, drops a closed row, keeps the order of the first sight and finds the newest update time (valid, exceptional)', () => {
    const row = (number: number, updatedAt: string, state?: string): Row => ({
      number,
      updated_at: updatedAt,
      ...(state === undefined ? {} : { state }),
    });
    const merged = mergeIssues(
      [row(1, 'a'), row(2, 'b')],
      [row(2, 'c', 'open'), row(1, 'd', 'closed'), row(3, 'e', 'closed'), row(4, 'f')],
    );
    expect(merged.map((each) => each['number'])).toStrictEqual([2, 4]);
    expect(newestUpdate(merged)).toBe('f');
    expect(newestUpdate([])).toBe('');
    expect(newestUpdate([{ number: 1 }])).toBe('');
    expect(mergeIssues([], [])).toStrictEqual([]);
  });
});

function resolved(value: string): Op<string, GhFailure> {
  return op('resolved')(async () => Promise.resolve(value));
}

describe('pick board load: unit tests generated from this BDD description: Given a cache that records each read of the board, When the board is loaded, Then the issues, the pulls and the claims are read at the same time, a fresh load asks every board read to skip the cache, and a failure of one read fails the load', () => {
  const recording = (): {
    readonly cache: Cache;
    readonly fresh: Map<string, boolean | undefined>;
    readonly peak: () => number;
  } => {
    const fresh = new Map<string, boolean | undefined>();
    let active = 0;
    let peak = 0;
    const cache: Cache = {
      remember: (key, _maxAge, _load, freshRead) =>
        op<{ errors: GhFailure }>('remember')(async (ctx) => {
          fresh.set(key, freshRead);
          active += 1;
          peak = Math.max(peak, active);
          await ctx.sleep(0);
          active -= 1;
          return '';
        }),
      stats: () => ({ hits: 0, calls: 0 }),
    };
    return { cache, fresh, peak: () => peak };
  };

  it('[PK-124] starts the issue, pull and claim reads together (valid)', async () => {
    const seen = recording();
    const pullLine = JSON.stringify({
      number: 1,
      draft: false,
      branch: 'b',
      sha: 'a',
      body: '',
      head_repo: 'o/r',
    });
    const cache: Cache = {
      ...seen.cache,
      remember: (key, maxAge, load, freshRead) =>
        key.endsWith('board-pulls-v3')
          ? resolved(pullLine)
          : seen.cache.remember(key, maxAge, load, freshRead),
    };
    valueOf(await runOp(loadBoard('o/r', 0, cache, 'token', NO_TRUSTED_LOGINS)));
    expect(seen.peak()).toBeGreaterThanOrEqual(2);
  });

  it('[PK-125] a fresh load passes the fresh flag to the issues, pulls, claims and heads reads, and a normal load does not (valid, invalid)', async () => {
    const pullLine = JSON.stringify({
      number: 1,
      draft: false,
      branch: 'b',
      sha: 'a',
      body: '',
      head_repo: 'o/r',
    });
    for (const fresh of [true, false]) {
      const keys = new Map<string, boolean | undefined>();
      const cache: Cache = {
        remember: (key, _maxAge, _load, freshRead) => {
          keys.set(key, freshRead);
          return resolved(key.endsWith('board-pulls-v3') ? pullLine : '');
        },
        stats: () => ({ hits: 0, calls: 0 }),
      };
      valueOf(await runOp(loadBoard('o/r', 0, cache, 'token', NO_TRUSTED_LOGINS, fresh)));
      expect([...keys.keys()].toSorted()).toStrictEqual([
        'o/r/board-claims',
        'o/r/board-heads',
        'o/r/board-issues',
        'o/r/board-pulls-v3',
      ]);
      expect([...keys.values()].every((value) => value === fresh)).toBe(true);
    }
  });

  it('[PK-126] a failing claims read fails the whole load with its error (exceptional)', async () => {
    const cache: Cache = {
      remember: (key) =>
        key.endsWith('board-claims')
          ? op<{ errors: GhFailure }>('failing')(async (ctx) => {
              await ctx.sleep(0);
              return ctx.fail(new PickError({ message: 'claims unreadable' }));
            })
          : resolved(''),
      stats: () => ({ hits: 0, calls: 0 }),
    };
    const result = await runOp(loadBoard('o/r', 0, cache, 'token', NO_TRUSTED_LOGINS));
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.message : '').toBe('claims unreadable');
  });
});
