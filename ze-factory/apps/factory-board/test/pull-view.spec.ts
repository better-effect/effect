import { describe, expect, it } from '@rstest/core';
import { PULL_SORT_KEYS, pullViewOf, searchWith, sortSearch, viewPulls } from '../src/index.ts';
import type { PullRow, PullSortKey, PullView } from '../src/index.ts';

const GITHUB = 'https://github.com/better-effect/effect';
const NO_VIEW: PullView = { sort: undefined, descending: false, stage: '', author: '' };

function pull(number: number, fields: Partial<PullRow>): PullRow {
  return {
    number,
    title: 'title',
    url: `${GITHUB}/pull/${String(number)}`,
    author: 'alice',
    draft: false,
    stage: 'green',
    extra: [],
    prLabel: 'ok',
    checks: 'none',
    verdict: 'none',
    updatedAt: '2026-12-21T12:00:00Z',
    ...fields,
  };
}

const A = pull(30, {
  title: 'beta',
  author: 'carol',
  issue: 7,
  stage: 'green',
  prLabel: 'ok',
  checks: '3/3 ok',
  verdict: 'APPROVED',
  heldBy: 'w2',
  updatedAt: '2026-12-21T12:00:00Z',
});
const B = pull(5, {
  title: 'alpha',
  author: 'alice',
  stage: 'merge',
  prLabel: 'missing',
  checks: '1 failed',
  verdict: 'none',
  updatedAt: '2026-12-21T10:00:00Z',
});
const C = pull(12, {
  title: 'gamma',
  author: 'bob',
  issue: 3,
  stage: 'no stage',
  prLabel: 'differs',
  checks: 'none',
  verdict: 'CHANGES',
  heldBy: 'w1',
  updatedAt: '2026-12-21T11:00:00Z',
});
const D = pull(21, {
  title: 'delta',
  author: 'alice',
  issue: 3,
  stage: 'green',
  prLabel: 'ok',
  checks: '2 run',
  verdict: 'APPROVED',
  heldBy: 'w1',
  updatedAt: '2026-12-21T12:00:00Z',
});
const ROWS: readonly PullRow[] = [A, B, C, D];

function sorted(sort: PullSortKey, descending = false): readonly PullRow[] {
  return viewPulls(ROWS, { ...NO_VIEW, sort, descending });
}

describe('factory board pull view: unit tests generated from this BDD description: Given the open pull request rows of the board in their default order and an address query, When the view is read from the query, a column head is clicked, and the rows are sorted and filtered, Then an empty query gives no sort, ascending order and no filter, and the rows keep their default order (FBP-01); each sort key orders its column right, ties keep the default order, the issue sorts with no issue last and the stage by rank, and descending reverses the order but not the ties (FBP-02); the click on a head sorts ascending, the second click on the same head reverses, the third goes back to ascending, another head starts ascending, an unknown head changes nothing, and the contributor and the filters stay in the query (FBP-03); the stage filter, the author filter, both together and an unknown value keep the rows that match, and an empty value keeps all (FBP-04); an unknown sort key, an unknown order and a hostile stage in the query are safe, an empty value deletes its key, and the query makes a round trip (FBP-05)', () => {
  it('[FBP-01] an empty query gives no sort, ascending order and empty filters, the sort keys are the ten column heads in order, and the rows keep their default order and the list stays the same when it is empty (valid)', () => {
    expect(pullViewOf('')).toStrictEqual(NO_VIEW);
    expect(pullViewOf('?')).toStrictEqual(NO_VIEW);
    expect(PULL_SORT_KEYS).toStrictEqual([
      'pr',
      'title',
      'author',
      'issue',
      'stage',
      'label',
      'checks',
      'verdict',
      'held',
      'updated',
    ]);
    expect(viewPulls(ROWS, NO_VIEW)).toStrictEqual(ROWS);
    expect(viewPulls([], { ...NO_VIEW, sort: 'pr' })).toStrictEqual([]);
  });

  it('[FBP-02] each sort key orders its column, a tie keeps the default order, the issue sorts with no issue last, the stage sorts by its rank with no stage last, and descending reverses the order and keeps the tie order (valid and exceptional)', () => {
    expect(sorted('pr')).toStrictEqual([B, C, D, A]);
    expect(sorted('title')).toStrictEqual([B, A, D, C]);
    expect(sorted('author')).toStrictEqual([B, D, C, A]);
    expect(sorted('issue')).toStrictEqual([C, D, A, B]);
    expect(sorted('stage')).toStrictEqual([B, A, D, C]);
    expect(sorted('label')).toStrictEqual([C, B, A, D]);
    expect(sorted('checks')).toStrictEqual([B, D, A, C]);
    expect(sorted('verdict')).toStrictEqual([A, D, C, B]);
    expect(sorted('held')).toStrictEqual([B, C, D, A]);
    expect(sorted('updated')).toStrictEqual([B, C, A, D]);
    expect(sorted('pr', true)).toStrictEqual([A, D, C, B]);
    expect(sorted('issue', true)).toStrictEqual([B, A, C, D]);
    expect(sorted('author', true)).toStrictEqual([A, C, B, D]);
    expect(sorted('stage', true)).toStrictEqual([C, A, D, B]);
    expect(sorted('updated', true)).toStrictEqual([A, D, C, B]);
    expect(ROWS).toStrictEqual([A, B, C, D]);
  });

  it('[FBP-03] the first click on a head sorts ascending, the second on the same head gives the order desc, the third gives ascending again, another head starts ascending, an unknown head returns the query unchanged, and the contributor and the filters stay (valid and invalid)', () => {
    const first = sortSearch('', 'stage');
    expect(first).toBe('?sort=stage');
    const second = sortSearch(first, 'stage');
    expect(second).toBe('?sort=stage&order=desc');
    const third = sortSearch(second, 'stage');
    expect(third).toBe('?sort=stage');
    expect(sortSearch(second, 'title')).toBe('?sort=title');
    expect(sortSearch('?sort=pr', 'bogus')).toBe('?sort=pr');
    expect(sortSearch('', 'sort-pr')).toBe('');
    expect(sortSearch('?contributor=valorkin&stage=green&author=alice', 'pr')).toBe(
      '?contributor=valorkin&stage=green&author=alice&sort=pr',
    );
    expect(sortSearch('?contributor=valorkin&sort=pr&order=desc&author=alice', 'pr')).toBe(
      '?contributor=valorkin&sort=pr&author=alice',
    );
    expect(sortSearch('?sort=bogus&order=desc', 'pr')).toBe('?sort=pr');
    expect(pullViewOf(second)).toStrictEqual({ ...NO_VIEW, sort: 'stage', descending: true });
  });

  it('[FBP-04] the stage filter, the author filter and both together keep the matching rows in the sort order, the value no stage matches the rows with no stage, an unknown value keeps no rows and an empty value keeps all (valid and invalid)', () => {
    const view = (stage: string, author: string): PullView => ({ ...NO_VIEW, stage, author });
    expect(viewPulls(ROWS, view('green', ''))).toStrictEqual([A, D]);
    expect(viewPulls(ROWS, view('', 'alice'))).toStrictEqual([B, D]);
    expect(viewPulls(ROWS, view('green', 'alice'))).toStrictEqual([D]);
    expect(viewPulls(ROWS, view('no stage', ''))).toStrictEqual([C]);
    expect(viewPulls(ROWS, view('plan', ''))).toStrictEqual([]);
    expect(viewPulls(ROWS, view('', 'nobody'))).toStrictEqual([]);
    expect(viewPulls(ROWS, view('', ''))).toStrictEqual(ROWS);
    expect(viewPulls(ROWS, { ...view('green', ''), sort: 'pr', descending: true })).toStrictEqual([
      A,
      D,
    ]);
    expect(viewPulls(ROWS, { ...view('green', ''), sort: 'author' })).toStrictEqual([D, A]);
  });

  it('[FBP-05] an unknown sort key, an unknown order and a hostile stage in the query are read safely, an empty value deletes its key and keeps the others, a value with a space makes a round trip, and the order alone gives no sort (invalid and exceptional)', () => {
    expect(pullViewOf('?sort=bogus&order=up&stage=%3Cb%3E')).toStrictEqual({
      sort: undefined,
      descending: false,
      stage: '<b>',
      author: '',
    });
    expect(pullViewOf('?order=desc')).toStrictEqual({ ...NO_VIEW, descending: true });
    expect(pullViewOf('contributor=x&sort=pr&order=desc&author=a%22b')).toStrictEqual({
      sort: 'pr',
      descending: true,
      stage: '',
      author: 'a"b',
    });
    expect(searchWith('?a=1&b=2', 'a', '')).toBe('?b=2');
    expect(searchWith('?a=1', 'a', '')).toBe('');
    expect(searchWith('', 'stage', '')).toBe('');
    expect(searchWith('?contributor=x', 'author', 'y')).toBe('?contributor=x&author=y');
    expect(searchWith('?stage=red&author=y', 'stage', 'green')).toBe('?stage=green&author=y');
    const spaced = searchWith('', 'stage', 'no stage');
    expect(pullViewOf(spaced).stage).toBe('no stage');
    const hostile = searchWith('', 'author', '<b>&"x"');
    expect(pullViewOf(hostile).author).toBe('<b>&"x"');
    expect(hostile).not.toContain('<');
  });
});
