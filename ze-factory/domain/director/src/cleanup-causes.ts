import type { JSONValue } from '@better-effect/zf-model';
import type { TidyNote } from '@better-effect/zf-worktrees';
import type { CleanupReport } from './worktree-cleanup.ts';
import { RECENT_WHY } from './worktree-tidy.ts';

const WAITING_WHY = 'the pass ended at its bound, and the next pass goes on with them';
const LIVE_WHY = 'a run, an ahead tree or the pool holds them';

type Cause = Readonly<Record<string, JSONValue>>;

function groupsOf(known: ReadonlyMap<string, TidyNote>): Readonly<Record<string, Cause>> {
  const groups = new Map<string, { count: number; path: string; why: string }>();
  for (const { outcome, path, why } of [...known.values()].toSorted((a, b) =>
    a.path.localeCompare(b.path),
  )) {
    const group = groups.get(outcome);
    if (group === undefined) groups.set(outcome, { count: 1, path, why });
    else group.count += 1;
  }
  return Object.fromEntries(groups);
}

export function cleanupCausesOf(
  known: ReadonlyMap<string, TidyNote>,
  report: Pick<CleanupReport, 'keptRecent' | 'waiting' | 'live'>,
): Readonly<Record<string, Cause>> {
  const { keptRecent, waiting, live } = report;
  return {
    ...(keptRecent > 0 ? { 'kept-recent': { count: keptRecent, why: RECENT_WHY } } : {}),
    ...(waiting > 0 ? { waiting: { count: waiting, why: WAITING_WHY } } : {}),
    ...(live > 0 ? { live: { count: live, why: LIVE_WHY } } : {}),
    ...groupsOf(known),
  };
}
