import { notImplemented } from '@better-effect/kernel';
import type { PullView } from './pull-view.ts';
import type { RunView } from './runs.ts';

export type TabName = 'overview' | 'runners' | 'prs' | 'runs' | 'events' | 'diagnostics';

export interface Route {
  readonly tab: TabName;
  readonly card: string;
}

export interface BoardView {
  readonly route: Route;
  readonly search: string;
  readonly pulls: PullView;
  readonly runs: RunView;
}

export const routeOf: (hash: string) => Route = notImplemented;

export const boardViewOf: (hash: string, search: string) => BoardView = notImplemented;

export const searchAfterClick: (search: string, id: string, run: string | null) => string =
  notImplemented;
