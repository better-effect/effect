import { elementKey } from './html.ts';
import { PULL_SORT, pullViewOf, sortSearch } from './pull-view.ts';
import type { PullView } from './pull-view.ts';
import { RUN_PREFIX, RUN_SORT, openSearch, runSortSearch, runViewOf } from './runs.ts';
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

const TAB_NAMES: readonly TabName[] = Object.freeze([
  'overview',
  'runners',
  'prs',
  'runs',
  'events',
  'diagnostics',
]);

export function routeOf(hash: string): Route {
  const [path = ''] = hash.replace(/^#/u, '').split('?');
  const [lead, name, card = ''] = path.split('/');
  const tab = TAB_NAMES.find((known) => known === name);
  if (lead !== '' || tab === undefined) return { tab: 'overview', card: '' };
  return { tab, card: tab === 'runners' ? elementKey(card) : '' };
}

export function boardViewOf(hash: string, search: string): BoardView {
  return { route: routeOf(hash), search, pulls: pullViewOf(search), runs: runViewOf(search) };
}

export function searchAfterClick(search: string, id: string, run: string | null): string {
  if (id.startsWith(RUN_SORT.prefix))
    return runSortSearch(search, id.slice(RUN_SORT.prefix.length));
  if (id.startsWith(PULL_SORT.prefix)) return sortSearch(search, id.slice(PULL_SORT.prefix.length));
  return id.startsWith(RUN_PREFIX) && run !== null ? openSearch(search, run) : search;
}
