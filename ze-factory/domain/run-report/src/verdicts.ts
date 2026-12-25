import type { FolderFacts } from './folder.ts';
import { roundCauseOf } from './rounds.ts';
import type { RunEnd } from './runs.ts';
import { stateOf } from './sections.ts';
import { groupBy, medianOf } from './stats.ts';

export type Verdict = 'approved' | 'changes' | 'closed' | 'none';

export interface VerdictRow {
  readonly state: string;
  readonly model: string;
  readonly runs: number;
  readonly approved: number;
  readonly changes: number;
  readonly closed: number;
  readonly none: number;
  readonly sentBack: number;
  readonly refused: number;
  readonly tokens: number | undefined;
}

const BACK_OF: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'plan-review': Object.freeze(['plan']),
  'red-review': Object.freeze(['red', 'plan']),
  'code-review': Object.freeze(['green', 'red', 'plan']),
});
const REFUSED_GROUPS: readonly string[] = Object.freeze(['refused effect', 'result file problems']);

interface Reviewed {
  readonly end: RunEnd;
  readonly state: string;
  readonly folder: FolderFacts | undefined;
}

function backOf(state: string): readonly string[] {
  return Object.hasOwn(BACK_OF, state) ? (BACK_OF[state] ?? []) : [];
}

export function verdictOf(run: Reviewed): Verdict {
  const to = run.folder?.swapTo;
  if (run.end.outcome === 'completed') return 'closed';
  if (run.end.outcome !== 'handed-off' || to === undefined) return 'none';
  return backOf(run.state).includes(to) ? 'changes' : 'approved';
}

function wasSentBack(run: Reviewed, all: readonly Reviewed[]): boolean {
  const issue = run.folder?.issue;
  if (issue === undefined || verdictOf(run) !== 'approved') return false;
  return all.some(
    (later) =>
      later.folder?.issue === issue &&
      later.end.at > run.end.at &&
      later.state !== run.state &&
      later.end.outcome === 'handed-off' &&
      later.folder.swapTo !== undefined &&
      backOf(run.state).includes(later.folder.swapTo),
  );
}

function refusedOf(run: Reviewed): number {
  return (run.folder?.causes ?? []).filter((cause) =>
    REFUSED_GROUPS.includes(roundCauseOf(cause).group),
  ).length;
}

export function verdictsOf(
  ends: readonly RunEnd[],
  folders: ReadonlyMap<string, FolderFacts>,
): readonly VerdictRow[] {
  const all = ends.map((end): Reviewed => {
    const folder = folders.get(end.runID);
    return { end, folder, state: stateOf(end, folder) };
  });
  const reviews = all.filter((run) => backOf(run.state).length > 0);
  const modelOf = (run: Reviewed): string => run.end.model ?? run.folder?.model ?? 'unknown';
  const groups = groupBy(reviews, (run) => `${run.state}\u0000${modelOf(run)}`);
  return [...groups.entries()]
    .map(([key, runs]): VerdictRow => {
      const [state = '', model = ''] = key.split('\u0000');
      const count = (verdict: Verdict): number =>
        runs.filter((run) => verdictOf(run) === verdict).length;
      return {
        state,
        model,
        runs: runs.length,
        approved: count('approved'),
        changes: count('changes'),
        closed: count('closed'),
        none: count('none'),
        sentBack: runs.filter((run) => wasSentBack(run, all)).length,
        refused: runs.reduce((sum, run) => sum + refusedOf(run), 0),
        tokens: medianOf(runs.map((run) => run.end.tokens).filter((value) => value !== undefined)),
      };
    })
    .toSorted((left, right) =>
      left.state === right.state
        ? left.model.localeCompare(right.model)
        : left.state.localeCompare(right.state),
    );
}
