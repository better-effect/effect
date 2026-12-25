import type { ReactNode } from 'react';
export interface SortView<K extends string> {
  readonly sort: K | undefined;
  readonly descending: boolean;
}

export interface SortSpec<K extends string, R> {
  readonly keys: readonly K[];
  readonly labels: Readonly<Record<K, string>>;
  readonly compares: Readonly<Record<K, (a: R, b: R) => number>>;
  readonly sortKey: string;
  readonly orderKey: string;
  readonly prefix: string;
}

const DESCENDING = 'desc';

export function searchWith(search: string, key: string, value: string): string {
  const params = new URLSearchParams(search);
  if (value === '') params.delete(key);
  else params.set(key, value);
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

export function sortViewOf<K extends string, R>(spec: SortSpec<K, R>, search: string): SortView<K> {
  const params = new URLSearchParams(search);
  const text = params.get(spec.sortKey);
  return {
    sort: spec.keys.find((key) => key === text),
    descending: params.get(spec.orderKey) === DESCENDING,
  };
}

export function toggleSort<K extends string, R>(
  spec: SortSpec<K, R>,
  search: string,
  key: string,
): string {
  const sort = spec.keys.find((name) => name === key);
  if (sort === undefined) return search;
  const view = sortViewOf(spec, search);
  if (view.sort !== sort) {
    return searchWith(searchWith(search, spec.sortKey, sort), spec.orderKey, '');
  }
  return searchWith(search, spec.orderKey, view.descending ? '' : DESCENDING);
}

export function sortedBy<K extends string, R>(
  spec: SortSpec<K, R>,
  rows: readonly R[],
  view: SortView<K>,
): readonly R[] {
  if (view.sort === undefined) return rows;
  const compare = spec.compares[view.sort];
  const sign = view.descending ? -1 : 1;
  return rows.toSorted((a, b) => sign * compare(a, b));
}

function markOf<K extends string>(key: K, view: SortView<K>): string {
  if (view.sort !== key) return '';
  return view.descending ? ' ▼' : ' ▲';
}

export function sortHeads<K extends string, R>(
  spec: SortSpec<K, R>,
  view: SortView<K>,
): readonly ReactNode[] {
  return spec.keys.map((key) => (
    <button type="button" id={`${spec.prefix}${key}`} className="sort">
      {spec.labels[key]}
      {markOf(key, view)}
    </button>
  ));
}
