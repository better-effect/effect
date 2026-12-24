import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { fakeClock, op, run as runOp } from '@better-effect/kernel';
import type { FakeClock, Op } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS, openCache, PickError } from '../src/index.ts';
import type { Board, Cache, GhFailure, Issue, Store, StoredValue } from '../src/index.ts';
import { checkRunsDone, EMPTY_CHECKS_GRACE } from '../src/check-runs.ts';
import { trackerDetails } from '../src/tracker.ts';
import { RUNNING_CHECKS } from '../src/tracker-rows.ts';
import { fakeGh } from './support/fake-gh.ts';
import type { FakeGh } from './support/fake-gh.ts';
import { valueOf } from './support/results.ts';

const START = Date.parse('2026-12-13T12:00:00Z');

function resolved<A>(value: A): Op<A, GhFailure> {
  return op('resolved')(async () => Promise.resolve(value));
}

function issue(number: number, labels: readonly string[], blockedBy = 0): Issue {
  return {
    number,
    title: `issue ${String(number)}`,
    labels,
    createdAt: '2026-12-01',
    body: '',
    blockedBy,
    blocking: 0,
    updatedAt: 'x',
  };
}

function boardOf(issues: readonly Issue[]): Board {
  return { issues, pulls: [], claimRefs: new Set(), now: START };
}

function blockerRow(number: number, state: string, labels: readonly string[]): string {
  return JSON.stringify({ number, state, labels });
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

describe('pick blockers and comments: unit tests generated from this BDD description: Given a cache that keeps the blocker rows of an item for ever and a board with the current labels of every open issue, When the pick reads the blockers of an item, Then a blocker that is on the board has its current labels, a blocker that is not on the board keeps its cached row, a failed read gives no blockers, and the comments of an issue and of its PR are read at the same time and joined in order', () => {
  const answering = (answers: Readonly<Record<string, string>>): Cache => ({
    remember: (key) => {
      const hit = Object.entries(answers).find(([part]) => key.includes(part));
      return hit === undefined
        ? op<{ errors: GhFailure }>('failing')(async (ctx) => {
            await ctx.sleep(0);
            return ctx.fail(new PickError({ message: `no answer for ${key}` }));
          })
        : resolved(hit[1]);
    },
    stats: () => ({ hits: 0, calls: 0 }),
  });

  it('[PK-134] a blocker that the models decided has its new labels from the board, though its cached row is old (valid)', async () => {
    const cache = answering({
      'blockers-1-': blockerRow(9, 'open', ['kind:decision', 'stage:decide']),
    });
    const board = boardOf([
      issue(1, ['stage:plan'], 1),
      issue(9, ['kind:decision', 'stage:approval', 'decided-by:models']),
    ]);
    const details = trackerDetails('o/r', cache, 'token', board, NO_TRUSTED_LOGINS);
    expect(valueOf(await runOp(details.blockers(1)))).toStrictEqual([
      { number: 9, open: true, labels: ['kind:decision', 'stage:approval', 'decided-by:models'] },
    ]);
  });

  it('[PK-135] a blocker that is not on the board keeps its cached row, open or closed (invalid)', async () => {
    const cache = answering({
      'blockers-1-': [
        blockerRow(7, 'closed', ['kind:feature']),
        blockerRow(8, 'open', ['kind:decision']),
      ].join('\n'),
    });
    const board = boardOf([issue(1, ['stage:plan'], 2)]);
    const details = trackerDetails('o/r', cache, 'token', board, NO_TRUSTED_LOGINS);
    expect(valueOf(await runOp(details.blockers(1)))).toStrictEqual([
      { number: 7, open: false, labels: ['kind:feature'] },
      { number: 8, open: true, labels: ['kind:decision'] },
    ]);
  });

  it('[PK-136] a failed blocker read gives no blockers (exceptional)', async () => {
    const details = trackerDetails(
      'o/r',
      answering({}),
      'token',
      boardOf([issue(1, ['stage:plan'], 1)]),
      NO_TRUSTED_LOGINS,
    );
    expect(valueOf(await runOp(details.blockers(1)))).toStrictEqual([]);
  });

  it('[PK-137] reads the comments of the issue and of the PR at the same time and joins them with the issue first, and a failing issue read leaves the PR comments (valid, exceptional)', async () => {
    let active = 0;
    let peak = 0;
    const comment = (body: string): string =>
      JSON.stringify({ created_at: 'x', body, login: 'octo', author_association: 'MEMBER' });
    const cache: Cache = {
      remember: (key) =>
        op<{ errors: GhFailure }>('remember')(async (ctx) => {
          active += 1;
          peak = Math.max(peak, active);
          await ctx.sleep(0);
          active -= 1;
          if (key.includes('comments-v2-5-')) {
            return ctx.fail(new PickError({ message: 'unreadable' }));
          }
          return key.includes('comments-v2-1-') ? comment('issue') : comment('pull');
        }),
      stats: () => ({ hits: 0, calls: 0 }),
    };
    const board = boardOf([issue(1, ['stage:plan']), issue(5, ['stage:plan'])]);
    const details = trackerDetails('o/r', cache, 'token', board, NO_TRUSTED_LOGINS);
    const joined = valueOf(await runOp(details.comments(1, 2)));
    expect(joined.map((each) => each.body)).toStrictEqual(['issue', 'pull']);
    expect(peak).toBe(2);
    const partial = valueOf(await runOp(details.comments(5, 2)));
    expect(partial.map((each) => each.body)).toStrictEqual(['pull']);
    expect(valueOf(await runOp(details.comments(1, undefined)))).toHaveLength(1);
  });
});

describe('pick check runs: unit tests generated from this BDD description: Given the check run statuses that GitHub gives for a head commit, When the pick asks whether the checks are done, Then completed runs are done, any other status is still running, an empty list is still running until it has been empty for ten minutes, and a still running or early answer is never kept as done', () => {
  let folder = '';
  let gh: FakeGh;
  let clock: FakeClock = fakeClock({ now: START });

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'pick-checks-'));
    gh = fakeGh(folder);
    clock = fakeClock({ now: START });
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const done = async (cache: Cache): Promise<ReturnType<typeof runOp<string, GhFailure>>> =>
    runOp(
      cache.remember('o/r/checks-done-abc', undefined, () =>
        checkRunsDone('o/r', 'abc', cache, 'token', { command: gh.command }),
      ),
      {},
      { clock },
    );

  it('[PK-138] completed runs are done, and a queued or running run is not (valid, invalid)', async () => {
    const cache = openCache(memoryStore(), false);
    gh.plan({ full: 'completed\ncompleted\n' });
    expect((await done(cache)).kind).toBe('ok');
    const other = openCache(memoryStore(), false);
    gh.plan({ full: 'completed\nin_progress\n' });
    const running = await done(other);
    expect(running.kind === 'failure' ? running.error.message : '').toBe(RUNNING_CHECKS);
    gh.plan({ full: 'queued\n' });
    expect((await done(openCache(memoryStore(), false))).kind).toBe('failure');
  });

  it('[PK-139] an empty list is still running at first, is not kept as done, and counts as done after ten minutes of being empty (exceptional)', async () => {
    const store = memoryStore();
    const cache = openCache(store, false);
    gh.plan({ full: '' });
    const first = await done(cache);
    expect(first.kind === 'failure' ? first.error.message : '').toBe(RUNNING_CHECKS);
    expect(store.values.has('o/r/checks-done-abc')).toBe(false);
    await clock.advance(EMPTY_CHECKS_GRACE - 1);
    expect((await done(cache)).kind).toBe('failure');
    await clock.advance(1);
    expect((await done(cache)).kind).toBe('ok');
    expect(store.values.get('o/r/checks-done-abc')?.value).toBe('completed');
  });

  it('[PK-140] runs that appear after an empty answer are judged by their status, and a failing call fails the read (invalid)', async () => {
    const cache = openCache(memoryStore(), false);
    gh.plan({ full: '' });
    expect((await done(cache)).kind).toBe('failure');
    gh.plan({ full: 'completed\n' });
    expect((await done(cache)).kind).toBe('ok');
    gh.plan({ fail: 'full' });
    expect((await done(openCache(memoryStore(), false))).kind).toBe('failure');
  });
});

describe('pick check runs with no cache: unit tests generated from this BDD description: Given a PR head with no check runs and a pick that runs with --no-cache, so that its cache reads GitHub again for each answer, When the pick asks twice whether the checks are done, Then the time when the list was first seen empty is kept in the store apart from the fresh reads, so that two fresh picks ten minutes apart reach the grace, an earlier pick does not, and a mark that is no number is written again', () => {
  let folder = '';
  let gh: FakeGh;
  let clock: FakeClock = fakeClock({ now: START });

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'pick-checks-fresh-'));
    gh = fakeGh(folder);
    clock = fakeClock({ now: START });
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const done = async (cache: Cache): Promise<ReturnType<typeof runOp<string, GhFailure>>> =>
    runOp(checkRunsDone('o/r', 'abc', cache, 'token', { command: gh.command }), {}, { clock });

  it('[PKGR-01] two fresh picks ten minutes apart on the same store reach the grace and count the empty list as done (valid)', async () => {
    const store = memoryStore();
    gh.plan({ full: '' });
    const first = await done(openCache(store, true));
    expect(first.kind === 'failure' ? first.error.message : '').toBe(RUNNING_CHECKS);
    await clock.advance(EMPTY_CHECKS_GRACE);
    const second = await done(openCache(store, true));
    expect(second.kind === 'ok' ? second.value : second.kind).toBe('completed');
  });

  it('[PKGR-02] a fresh pick one moment before the grace, and a fresh read of the same cache, still see running checks (invalid)', async () => {
    const store = memoryStore();
    const cache = openCache(store, true);
    gh.plan({ full: '' });
    await done(cache);
    await clock.advance(EMPTY_CHECKS_GRACE - 1);
    expect((await done(cache)).kind).toBe('failure');
    expect((await done(openCache(store, true))).kind).toBe('failure');
    await clock.advance(1);
    expect((await done(cache)).kind).toBe('ok');
  });

  it('[PKGR-03] a stored mark that is no number is written again with the time now, so that the grace starts then and does not stay out of reach (exceptional)', async () => {
    const store = memoryStore();
    store.write('o/r/checks-empty-abc', 'not a time', START - EMPTY_CHECKS_GRACE);
    gh.plan({ full: '' });
    expect((await done(openCache(store, true))).kind).toBe('failure');
    expect(store.values.get('o/r/checks-empty-abc')?.value).toBe(String(START));
    await clock.advance(EMPTY_CHECKS_GRACE);
    expect((await done(openCache(store, false))).kind).toBe('ok');
  });
  it('[PKGR-04] a cache with no first-time store falls back to its remember, so that a cache that keeps values still reaches the grace (valid)', async () => {
    const full = openCache(memoryStore(), false);
    const cache: Cache = { remember: full.remember, stats: full.stats };
    gh.plan({ full: '' });
    expect((await done(cache)).kind).toBe('failure');
    await clock.advance(EMPTY_CHECKS_GRACE);
    expect((await done(cache)).kind).toBe('ok');
  });
});
