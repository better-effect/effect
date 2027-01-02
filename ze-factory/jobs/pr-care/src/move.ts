import { PERSON_BUILT_LABEL, WAIT_LABEL, issueOfPull } from '@better-effect/tools-pick';
import type { MarkerKey } from '@better-effect/zf-process-rules';
import { isSyncPull, markerForHead } from './pull-facts.ts';
import type { NewestKey } from '@better-effect/zf-process-rules';
import type { PullFacts } from './pull-facts.ts';

export type MoveRow = 'code-conflict' | 'broken-pr-return';

export interface Move {
  readonly row: MoveRow;
  readonly from: string;
  readonly to: string;
  readonly marker: 'conflict' | 'failed-check';
}

const HELD_LABELS = Object.freeze([WAIT_LABEL, 'system-change', PERSON_BUILT_LABEL]);
const REMOTE_PREFIX = 'origin/';
const CUT_MS = 60_000;
const PLAN_LISTENS: readonly NewestKey[] = Object.freeze([
  'plan-ready',
  'verdict-changes-requested',
]);

function isOwnPull({ input: { pull, baseRef, issue } }: PullFacts): boolean {
  return (
    issueOfPull(pull) === issue?.number &&
    !isSyncPull(pull) &&
    pull.baseBranch === baseRef.replace(REMOTE_PREFIX, '')
  );
}

function mayMove(facts: PullFacts): boolean {
  const { issue, comments, morePulls = false } = facts.input;
  return (
    !morePulls &&
    !facts.waits &&
    !facts.process &&
    !facts.held &&
    isOwnPull(facts) &&
    facts.link.kind === 'linked' &&
    comments !== undefined &&
    issue?.labels.every((label) => !HELD_LABELS.includes(label)) === true
  );
}

function newestAt(facts: PullFacts, key: MarkerKey): number | undefined {
  const at = facts.markers.findLast((marker) => marker.key === key)?.createdAt;
  return at === undefined ? undefined : Date.parse(at);
}

function isNewer(facts: PullFacts, later: MarkerKey, earlier: MarkerKey): boolean {
  const newer = newestAt(facts, later);
  const older = newestAt(facts, earlier);
  return newer !== undefined && older !== undefined && newer > older;
}

const back = (from: string, to: string, marker: Move['marker']): Move => ({
  row: 'broken-pr-return',
  from,
  to,
  marker,
});

const LONGER_BEFORE = Object.freeze(/[\w/-]$/u);
const LONGER_AFTER = Object.freeze(/^(?:[\w/-]|\.\w)/u);

function namesFile(body: string, file: string): boolean {
  for (let at = body.indexOf(file); at !== -1; at = body.indexOf(file, at + 1)) {
    const end = at + file.length;
    const before = body.slice(Math.max(at - 1, 0), at);
    if (!LONGER_BEFORE.test(before) && !LONGER_AFTER.test(body.slice(end, end + 2))) return true;
  }
  return false;
}

function planNamesAll(facts: PullFacts): boolean {
  const body = facts.input.issue?.body ?? '';
  return facts.conflictFiles.every((file) => namesFile(body, file));
}

function planListens({ stage, newest }: PullFacts): boolean {
  return stage !== 'plan' || newest === undefined || PLAN_LISTENS.includes(newest);
}

function isDue(facts: PullFacts, move: Move): boolean {
  const marker = markerForHead(facts, move.marker);
  if (marker === undefined) return true;
  const changed = Date.parse(facts.input.issue?.updatedAt ?? '');
  return changed - Date.parse(marker.createdAt) <= CUT_MS;
}

function conflictMove(facts: PullFacts): Move | undefined {
  switch (facts.stage) {
    case 'code-review':
      return { row: 'code-conflict', from: 'code-review', to: 'green', marker: 'conflict' };
    case 'red-review':
      return back('red-review', 'red', 'conflict');
    case 'plan-review':
      return planNamesAll(facts) ? undefined : back('plan-review', 'plan', 'conflict');
    case 'plan':
      return planNamesAll(facts) || isNewer(facts, 'conflict', 'plan-ready')
        ? undefined
        : back('plan', 'plan', 'conflict');
    case undefined:
    default:
      return undefined;
  }
}

function failedMove(facts: PullFacts): Move | undefined {
  const { stage } = facts;
  if (stage !== 'plan' && stage !== 'plan-review') return undefined;
  if (newestAt(facts, 'tests-ready') !== undefined) return undefined;
  if (isNewer(facts, 'plan-ready', 'failed-check')) return undefined;
  if (stage === 'plan' && isNewer(facts, 'failed-check', 'plan-ready')) return undefined;
  return back(stage, 'plan', 'failed-check');
}

function wantedMove(facts: PullFacts): Move | undefined {
  if (facts.conflict) return conflictMove(facts);
  return facts.failedCheck === undefined ? undefined : failedMove(facts);
}

export function moveOf(facts: PullFacts): Move | undefined {
  if (!mayMove(facts) || !planListens(facts)) return undefined;
  const move = wantedMove(facts);
  return move !== undefined && isDue(facts, move) ? move : undefined;
}
