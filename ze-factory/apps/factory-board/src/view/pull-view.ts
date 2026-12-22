import { notImplemented } from '@better-effect/kernel';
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

export const pullViewOf: (search: string) => PullView = notImplemented;

export const searchWith: (search: string, key: string, value: string) => string = notImplemented;

export const sortSearch: (search: string, key: string) => string = notImplemented;

export const viewPulls: (rows: readonly PullRow[], view: PullView) => readonly PullRow[] =
  notImplemented;
