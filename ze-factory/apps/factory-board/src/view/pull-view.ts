import { stageRank } from '../model/pulls.ts';
import { firstDiff, textOrder, timeOf } from '../model/order.ts';
import type { PullRow } from '../model/types.ts';

export type PullSortKey =
  | 'pr'
  | 'title'
  | 'author'
  | 'issue'
  | 'stage'
  | 'label'
  | 'checks'
  | 'verdict'
  | 'held'
  | 'updated';

export const PULL_SORT_KEYS: readonly PullSortKey[] = Object.freeze([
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

export interface PullView {
  readonly sort: PullSortKey | undefined;
  readonly descending: boolean;
  readonly stage: string;
  readonly author: string;
}

type Compare = (a: PullRow, b: PullRow) => number;

const NOBODY = 'nobody';
const DESCENDING = 'desc';
const ORDER_KEY = 'order';
const SORT_KEY = 'sort';

function issueOrder(a: PullRow, b: PullRow): number {
  return firstDiff(
    Number(a.issue === undefined) - Number(b.issue === undefined),
    (a.issue ?? 0) - (b.issue ?? 0),
  );
}

const COMPARES: Readonly<Record<PullSortKey, Compare>> = Object.freeze({
  pr: (a, b) => a.number - b.number,
  title: (a, b) => textOrder(a.title, b.title),
  author: (a, b) => textOrder(a.author, b.author),
  issue: issueOrder,
  stage: (a, b) => stageRank(a) - stageRank(b),
  label: (a, b) => textOrder(a.prLabel, b.prLabel),
  checks: (a, b) => textOrder(a.checks, b.checks),
  verdict: (a, b) => textOrder(a.verdict, b.verdict),
  held: (a, b) => textOrder(a.heldBy ?? NOBODY, b.heldBy ?? NOBODY),
  updated: (a, b) => timeOf(a.updatedAt) - timeOf(b.updatedAt),
});

function sortKeyOf(text: string | null): PullSortKey | undefined {
  return PULL_SORT_KEYS.find((key) => key === text);
}

export function pullViewOf(search: string): PullView {
  const params = new URLSearchParams(search);
  return {
    sort: sortKeyOf(params.get(SORT_KEY)),
    descending: params.get(ORDER_KEY) === DESCENDING,
    stage: params.get('stage') ?? '',
    author: params.get('author') ?? '',
  };
}

export function searchWith(search: string, key: string, value: string): string {
  const params = new URLSearchParams(search);
  if (value === '') params.delete(key);
  else params.set(key, value);
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

export function sortSearch(search: string, key: string): string {
  const sort = sortKeyOf(key);
  if (sort === undefined) return search;
  const view = pullViewOf(search);
  if (view.sort !== sort) return searchWith(searchWith(search, SORT_KEY, sort), ORDER_KEY, '');
  return searchWith(search, ORDER_KEY, view.descending ? '' : DESCENDING);
}

export function viewPulls(rows: readonly PullRow[], view: PullView): readonly PullRow[] {
  const shown = rows.filter(
    (row) =>
      (view.stage === '' || row.stage === view.stage) &&
      (view.author === '' || row.author === view.author),
  );
  if (view.sort === undefined) return shown;
  const compare = COMPARES[view.sort];
  const sign = view.descending ? -1 : 1;
  return shown.toSorted((a, b) => sign * compare(a, b));
}
