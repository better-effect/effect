import { notImplemented } from '@better-effect/kernel';
import type { RunRow } from '../model/types.ts';

export type RunSortKey =
  | 'started'
  | 'worker'
  | 'issue'
  | 'model'
  | 'stage'
  | 'result'
  | 'time'
  | 'offpath'
  | 'tokens'
  | 'cost';

export const RUN_SORT_KEYS: readonly RunSortKey[] = Object.freeze([
  'started',
  'worker',
  'issue',
  'model',
  'stage',
  'result',
  'time',
  'offpath',
  'tokens',
  'cost',
]);

export interface RunView {
  readonly sort: RunSortKey | undefined;
  readonly descending: boolean;
  readonly open: string;
}

export const runViewOf: (search: string) => RunView = notImplemented;

export const runSortSearch: (search: string, key: string) => string = notImplemented;

export const viewRuns: (rows: readonly RunRow[], view: RunView) => readonly RunRow[] =
  notImplemented;

export const renderRuns: (rows: readonly RunRow[], now: number, view: RunView) => string =
  notImplemented;
