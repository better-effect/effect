import {
  claimRef,
  DECIDE_STATE,
  PICKED_BY_PREFIX,
  QUORUM_PICKS,
  topRefusal,
} from '@better-effect/tools-pick';
import type { Board, DecideRefusal, Issue, Worker } from '@better-effect/tools-pick';

export type TopGapReason =
  | DecideRefusal
  | 'no slot lists decide'
  | 'too few top-model slots'
  | 'two picks stand, no result';

export type GapBoard = Pick<Board, 'issues'> & Partial<Pick<Board, 'claimRefs'>>;

const ORDER: readonly TopGapReason[] = Object.freeze([
  'not a top model',
  'asker unknown',
  'asker vendor, asker worker unknown',
  'worker asked the question',
  'no slot lists decide',
  'too few top-model slots',
  'two picks stand, no result',
]);

function pickedVendors(issue: Issue): readonly string[] {
  return issue.labels
    .filter((label) => label.startsWith(PICKED_BY_PREFIX))
    .map((label) => label.slice(PICKED_BY_PREFIX.length).toLowerCase());
}

function takersOf(issue: Issue, workers: readonly Worker[]): readonly Worker[] {
  const open = workers.filter(
    (worker) => worker.states.includes(DECIDE_STATE) && topRefusal(issue, worker) === undefined,
  );
  return [...new Map(open.map((worker) => [worker.id, worker])).values()];
}

function staffed(issue: Issue, workers: readonly Worker[]): boolean {
  const picked = pickedVendors(issue);
  if (picked.length >= QUORUM_PICKS) return false;
  const takers = takersOf(issue, workers);
  const pickers = picked.filter((vendor) =>
    takers.some((worker) => worker.vendor.toLowerCase() === vendor),
  );
  return takers.length - pickers.length >= QUORUM_PICKS - picked.length;
}

export function topUnstaffed(
  board: GapBoard,
  open: readonly Issue[],
  workers: readonly Worker[],
): readonly Issue[] {
  return open.filter(
    (issue) =>
      board.claimRefs?.has(claimRef(DECIDE_STATE, issue.number)) !== true &&
      !staffed(issue, workers),
  );
}

function reasonOf(issue: Issue, worker: Worker): TopGapReason {
  const refusal = topRefusal(issue, worker);
  if (refusal !== undefined) return refusal;
  if (!worker.states.includes(DECIDE_STATE)) return 'no slot lists decide';
  return pickedVendors(issue).length >= QUORUM_PICKS
    ? 'two picks stand, no result'
    : 'too few top-model slots';
}

export function topReasonOf(issue: Issue, workers: readonly Worker[]): TopGapReason {
  const found = workers.map((worker) => ORDER.indexOf(reasonOf(issue, worker)));
  return ORDER[Math.max(0, ...found)] ?? 'not a top model';
}
