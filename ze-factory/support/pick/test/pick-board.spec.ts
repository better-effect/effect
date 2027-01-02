import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Cache } from '../src/cache.ts';
import { NO_TRUSTED_LOGINS, PickError } from '../src/index.ts';
import type { Board, Issue } from '../src/index.ts';
import { toPull } from '../src/tracker-rows.ts';
import { loadBoard, trackerDetails } from '../src/tracker.ts';
import { valueOf } from './support/results.ts';

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function issueRow(number: number): string {
  return JSON.stringify({
    number,
    title: `issue ${String(number)}`,
    created_at: '2026-12-01T00:00:00Z',
    body: '',
    labels: ['stage:plan'],
    blocked_by: 0,
    blocking: 0,
    updated_at: 'x',
  });
}

function pullRow(number: number): string {
  return JSON.stringify({
    number,
    draft: false,
    branch: `issue-${String(number)}`,
    sha: 'a',
    body: `Closes #${String(number)}`,
    labels: [],
    updated_at: 'x',
    login: 'octo',
    author_association: 'MEMBER',
    head_repo: 'o/r',
  });
}

const lines = (count: number, row: (number: number) => string): string =>
  Array.from({ length: count }, (_, index) => row(index + 1)).join('\n');

describe('pick board and details: unit tests generated from this BDD description: Given a board of more rows than one page of GitHub and a detail read that fails for one item, When the pick loads the board and chooses, Then every row of every page is on the board, and an item whose detail read fails gives no line while the other items are listed', () => {
  it('[PKG-12] the board read keeps the rows of all pages: 150 issues and 120 pulls (valid)', async () => {
    const answers: Readonly<Record<string, string>> = {
      'o/r/board-issues': lines(150, issueRow),
      'o/r/board-pulls-v3': lines(120, pullRow),
      'o/r/board-claims': '',
    };
    const cache: Cache = {
      remember: (key) => resolved(answers[key] ?? ''),
      stats: () => ({ hits: 0, calls: 0 }),
    };
    const board = valueOf(await runOp(loadBoard('o/r', 0, cache, 'token', NO_TRUSTED_LOGINS)));
    expect(board.issues).toHaveLength(150);
    expect(board.pulls).toHaveLength(120);
    expect(board.issues.at(-1)?.number).toBe(150);
    expect(board.pulls.at(-1)?.number).toBe(120);
  });

  it('[PK-70] a detail read that fails gives an empty list for that item and the read of another item still answers (exceptional)', async () => {
    const issue = (number: number): Issue => ({
      number,
      title: `issue ${String(number)}`,
      labels: ['stage:red'],
      createdAt: '2026-12-01',
      body: '',
      blockedBy: 1,
      blocking: 0,
    });
    const board: Board = {
      issues: [issue(1), issue(2)],
      pulls: [],
      claimRefs: new Set(),
      now: Date.parse('2026-12-12T20:00:00Z'),
    };
    const good = JSON.stringify({ created_at: 'x', body: 'RED READY', login: 'octo' });
    const cache: Cache = {
      remember: (key) =>
        key.includes('-1-')
          ? op<{ errors: PickError }>('failing-read')(async (ctx) => {
              await ctx.sleep(0);
              return ctx.fail(new PickError({ message: 'unreadable' }));
            })
          : resolved(good),
      stats: () => ({ hits: 0, calls: 0 }),
    };
    const details = trackerDetails('o/r', cache, 'token', board, NO_TRUSTED_LOGINS);
    expect(valueOf(await runOp(details.comments(1, undefined)))).toStrictEqual([]);
    expect(valueOf(await runOp(details.blockers(1)))).toStrictEqual([]);
    expect(
      valueOf(await runOp(details.comments(2, undefined))).map((comment) => comment.body),
    ).toStrictEqual(['RED READY']);
  });

  it('[PK-153] the known blockers come from the cache only: a kept list has the labels of the board, and an unread list, a broken list and a cache with no peek give nothing (valid, invalid, exceptional)', () => {
    const issue = (number: number, labels: readonly string[], blockedBy = 0): Issue => ({
      number,
      title: '',
      labels,
      createdAt: 'x',
      body: '',
      blockedBy,
      blocking: 0,
      updatedAt: 'u',
    });
    const board: Board = {
      issues: [issue(1, [], 2), issue(2, ['stage:red']), issue(3, [], 1), issue(4, [], 1)],
      pulls: [],
      claimRefs: new Set(),
      now: 0,
    };
    const row = (number: number, state: string): string =>
      JSON.stringify({ number, state, labels: ['old'] });
    const kept = new Map([
      ['o/r/blockers-1-u-2', `${row(2, 'open')}\n${row(9, 'closed')}`],
      ['o/r/blockers-4-u-1', '{broken'],
    ]);
    let loads = 0;
    const cache: Cache = {
      remember: () => {
        loads += 1;
        return resolved('');
      },
      stats: () => ({ hits: 0, calls: 0 }),
      peek: (key) => kept.get(key),
    };
    const known = trackerDetails('o/r', cache, 'token', board, NO_TRUSTED_LOGINS).knownBlockers;
    expect(known?.(1)).toStrictEqual([
      { number: 2, open: true, labels: ['stage:red'] },
      { number: 9, open: false, labels: ['old'] },
    ]);
    expect(known?.(3)).toBeUndefined();
    expect(known?.(4)).toBeUndefined();
    const { remember, stats } = cache;
    const blind = trackerDetails('o/r', { remember, stats }, 'token', board, NO_TRUSTED_LOGINS);
    expect(blind.knownBlockers?.(1)).toBeUndefined();
    expect(loads).toBe(0);
  });

  it('[PK-88] a pull row marks sameRepository by the head repository, ignoring case, and a row with no head repository is not the same (valid, invalid, exceptional)', () => {
    const base = {
      number: 1,
      draft: false,
      branch: 'issue-1',
      sha: 'a',
      body: 'Closes #1',
      labels: [],
      updated_at: 'x',
      login: 'octo',
      author_association: 'MEMBER',
    };
    const same = (row: Readonly<Record<string, unknown>>): boolean =>
      toPull(row, NO_TRUSTED_LOGINS, 'o/r').sameRepository;
    expect(same({ ...base, head_repo: 'O/R' })).toBe(true);
    expect(same({ ...base, head_repo: 'evil/r' })).toBe(false);
    expect(same({ ...base, head_repo: null })).toBe(false);
    expect(same(base)).toBe(false);
  });
});
