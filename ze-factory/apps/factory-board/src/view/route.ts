import { elementKey } from './ui.tsx';
import { PULL_SORT, pullViewOf, sortSearch } from './pull-view.ts';
import type { PullView } from './pull-view.ts';
import { RUN_SORT, openSearch, runSortSearch, runViewOf } from './runs.tsx';
import type { RunView } from './runs.tsx';

export type TabName =
  | 'overview'
  | 'runners'
  | 'prs'
  | 'runs'
  | 'events'
  | 'diagnostics'
  | 'attention'
  | 'workflows'
  | 'director'
  | 'picker'
  | 'contributors'
  | 'jobs'
  | 'issues'
  | 'questions'
  | 'decisions'
  | 'claims'
  | 'analytics'
  | 'journey'
  | 'how-it-works'
  | 'architecture'
  | 'concepts';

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
  'attention',
  'workflows',
  'director',
  'picker',
  'contributors',
  'jobs',
  'issues',
  'questions',
  'decisions',
  'claims',
  'analytics',
  'journey',
  'how-it-works',
  'architecture',
  'concepts',
]);

export function routeOf(hash: string): Route {
  const [path = ''] = hash.replace(/^#/u, '').split('?');
  const [lead, name, card = ''] = path.split('/');
  const tab = TAB_NAMES.find((known) => known === name);
  if (lead !== '' || tab === undefined) return { tab: 'overview', card: '' };
  if (tab === 'how-it-works')
    return { tab, card: TAB_NAMES.find((t) => t === card && t !== tab) ?? '' };
  if (tab === 'journey') return { tab, card: /^[1-9]\d{0,8}$/u.test(card) ? card : '' };
  return { tab, card: tab === 'runners' ? elementKey(card) : '' };
}

export function boardViewOf(hash: string, search: string): BoardView {
  return { route: routeOf(hash), search, pulls: pullViewOf(search), runs: runViewOf(search) };
}

const PRIMARY_BUTTON = 0;

export interface ClickFacts {
  readonly button?: number;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
}

export function plainClick(click: ClickFacts): boolean {
  const primary = (click.button ?? PRIMARY_BUTTON) === PRIMARY_BUTTON;
  return primary && click.metaKey !== true && click.ctrlKey !== true && click.shiftKey !== true;
}

export function searchAfterClick(search: string, id: string, run: string | null): string {
  if (id.startsWith(RUN_SORT.prefix))
    return runSortSearch(search, id.slice(RUN_SORT.prefix.length));
  if (id.startsWith(PULL_SORT.prefix)) return sortSearch(search, id.slice(PULL_SORT.prefix.length));
  return run === null ? search : openSearch(search, run);
}
