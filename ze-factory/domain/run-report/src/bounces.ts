import type { FolderFacts } from './folder.ts';
import type { RunEnd } from './runs.ts';
import { UNKNOWN_STATE } from './runs.ts';
import { compared, groupBy } from './stats.ts';

export interface BounceRow {
  readonly state: string;
  readonly to: string;
  readonly row: string;
  readonly cause: string;
  readonly count: number;
}

interface Cause {
  readonly name: string;
  readonly words: Readonly<RegExp>;
}

const STAGES: readonly string[] = Object.freeze([
  'plan',
  'plan-review',
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
]);

export const OTHER_CAUSE = 'other findings';
const NO_ROW = 'no row';

const CAUSES: readonly Cause[] = Object.freeze([
  Object.freeze({
    name: 'new file in a closed folder',
    words: Object.freeze(/\bZNS-0[12]\b|closed folder/u),
  }),
  Object.freeze({
    name: 'conflict with main',
    words:
      /\bconflict(?:s|ed|ing)?\b.{0,60}\bmain\b|\bmain\b.{0,40}\bconflicts?\b|merge_conflict/iu,
  }),
  Object.freeze({
    name: 'stale plan base',
    words: Object.freeze(/\bstale\b|\bmain moved\b|\banchors? .{0,80}\bmoved\b|\bnew Base\b/iu),
  }),
  Object.freeze({
    name: 'lint or API gate of a listed file',
    words: Object.freeze(/\bchanged-lint\b|\bapi-report\b|\bno-comments\b|\bvocabulary\b/iu),
  }),
]);

const CHECK_ROW = 'code-failed-check';
const FAILED_CHECK = 'failed CI check';

export function bounceCauseOf(row: string, summary: string): string {
  const found = CAUSES.find((cause) => cause.words.test(summary));
  if (found !== undefined) return found.name;
  return row === CHECK_ROW ? FAILED_CHECK : OTHER_CAUSE;
}

export function movesBack(from: string, to: string): boolean {
  const start = STAGES.indexOf(from);
  const end = STAGES.indexOf(to);
  return end >= 0 && end < start;
}

function moveOf(end: RunEnd, folder: FolderFacts): Omit<BounceRow, 'count'> | undefined {
  const state = end.state ?? folder.state ?? UNKNOWN_STATE;
  const { swapTo: to, swapRow: row = NO_ROW, summary = '' } = folder;
  if (end.outcome !== 'handed-off' || to === undefined || !movesBack(state, to)) return undefined;
  return { state, to, row, cause: bounceCauseOf(row, summary) };
}

export function bouncesOf(
  ends: readonly RunEnd[],
  folders: ReadonlyMap<string, FolderFacts>,
): readonly BounceRow[] {
  const moves = ends.flatMap((end) => {
    const folder = folders.get(end.runID);
    return folder === undefined ? [] : (moveOf(end, folder) ?? []);
  });
  const groups = groupBy(moves, (move) => `${move.state} ${move.to} ${move.row} ${move.cause}`);
  return [...groups.values()]
    .flatMap((group) => group.slice(0, 1).map((move) => ({ ...move, count: group.length })))
    .toSorted(
      (left, right) =>
        compared(right.count, left.count) ??
        `${left.row} ${left.cause}`.localeCompare(`${right.row} ${right.cause}`),
    );
}
