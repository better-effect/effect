import { priorityOf, stageOf } from './workflow.ts';
import type { Catalog, WorkItem } from './workflow.ts';
import type { FactoryBoardState, PullRow } from './types.ts';

export interface ForecastRow {
  readonly issue: WorkItem | undefined;
  readonly pulls: readonly PullRow[];
  readonly stage: string;
  readonly priority: string;
  readonly repair: number;
  readonly skip: string | undefined;
}

function order(a: ForecastRow, b: ForecastRow): number {
  return (
    (a.issue?.baseRank ?? Number.MAX_SAFE_INTEGER) - (b.issue?.baseRank ?? Number.MAX_SAFE_INTEGER)
  );
}
export function forecast(state: FactoryBoardState, catalog: Catalog): ForecastRow[] {
  const seen = new Set<number>();
  const rows: ForecastRow[] = catalog.issues.map((issue) => {
    const stage = issue.state ?? stageOf(issue);
    const pulls = state.pulls.filter((p) =>
      issue.linkedPull !== undefined ? p.number === issue.linkedPull : p.issue === issue.number,
    );
    for (const p of pulls) seen.add(p.number);
    return {
      issue,
      pulls,
      stage,
      priority: priorityOf(issue),
      repair: issue.repair ?? 2,
      skip: issue.skip,
    };
  });
  for (const p of state.pulls) {
    if (!seen.has(p.number))
      rows.push({
        issue: undefined,
        pulls: [p],
        stage: p.stage,
        priority: '—',
        repair: 2,
        skip: undefined,
      });
  }
  return rows.toSorted(order);
}
