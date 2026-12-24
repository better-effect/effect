import { stageRank } from '../model/pulls.ts';
import { firstDiff, textOrder, timeOf } from '../model/order.ts';
import type { PullRow } from '../model/types.ts';
import { sortViewOf, sortedBy, toggleSort } from './sort.tsx';
import type { SortSpec, SortView } from './sort.tsx';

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

export interface PullView extends SortView<PullSortKey> {
  readonly stage: string;
  readonly author: string;
}

const NOBODY = 'nobody';

function issueOrder(a: PullRow, b: PullRow): number {
  return firstDiff(
    Number(a.issue === undefined) - Number(b.issue === undefined),
    (a.issue ?? 0) - (b.issue ?? 0),
  );
}

export const PULL_SORT: SortSpec<PullSortKey, PullRow> = Object.freeze({
  keys: PULL_SORT_KEYS,
  labels: Object.freeze({
    pr: 'PR',
    title: 'title',
    author: 'author',
    issue: 'issue',
    stage: 'stage',
    label: 'PR label',
    checks: 'checks',
    verdict: 'verdict',
    held: 'held by',
    updated: 'updated',
  }),
  compares: Object.freeze({
    pr: (a: PullRow, b: PullRow) => a.number - b.number,
    title: (a: PullRow, b: PullRow) => textOrder(a.title, b.title),
    author: (a: PullRow, b: PullRow) => textOrder(a.author, b.author),
    issue: issueOrder,
    stage: (a: PullRow, b: PullRow) => stageRank(a) - stageRank(b),
    label: (a: PullRow, b: PullRow) => textOrder(a.prLabel, b.prLabel),
    checks: (a: PullRow, b: PullRow) => textOrder(a.checks, b.checks),
    verdict: (a: PullRow, b: PullRow) => textOrder(a.verdict, b.verdict),
    held: (a: PullRow, b: PullRow) => textOrder(a.heldBy ?? NOBODY, b.heldBy ?? NOBODY),
    updated: (a: PullRow, b: PullRow) => timeOf(a.updatedAt) - timeOf(b.updatedAt),
  }),
  sortKey: 'sort',
  orderKey: 'order',
  prefix: 'sort-',
});

export function pullViewOf(search: string): PullView {
  const params = new URLSearchParams(search);
  return {
    ...sortViewOf(PULL_SORT, search),
    stage: params.get('stage') ?? '',
    author: params.get('author') ?? '',
  };
}

export function sortSearch(search: string, key: string): string {
  return toggleSort(PULL_SORT, search, key);
}

export function viewPulls(rows: readonly PullRow[], view: PullView): readonly PullRow[] {
  const shown = rows.filter(
    (row) =>
      (view.stage === '' || row.stage === view.stage) &&
      (view.author === '' || row.author === view.author),
  );
  return sortedBy(PULL_SORT, shown, view);
}
