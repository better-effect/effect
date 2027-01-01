import { releaseMatchesClaim } from '@better-effect/tools-pick/lease';
import {
  parkedP3,
  blockReason,
  decisionHolds,
  isModelDecision,
  DEFAULT_LEASE_MS,
  stateOf,
  priorityOf,
  PRIORITY_ORDER,
  SKIPPED_KINDS,
  STAGE_ORDER,
  REVIEW_STATES,
  pickFieldsOf,
} from '@better-effect/tools-pick';
import { liveUntilOf, parseMarker } from '@better-effect/zf-process-rules';
import type { ClaimMarker, ReleasedMarker } from '@better-effect/zf-process-rules';
import { droppedRunsOf, inOrder, turnOf, DROPS_SHOWN, QUIET_ENDS } from './dropped-runs.ts';
import type { BoardIssue, TrackerComment, DatedBlocker } from '@better-effect/zf-model';
import type { Drops } from './dropped-runs.ts';
export interface IdleInput {
  readonly issue: BoardIssue;
  readonly stage: string;
  readonly labelled: number;
  readonly freed: number;
  readonly comments: readonly TrackerComment[];
  readonly blockers: readonly DatedBlocker[];
}
export interface IdleFacts {
  readonly since: number;
  readonly why: string;
  readonly held: boolean;
  readonly drops?: Drops;
}
const SKIP = Object.freeze(['wait:owner', 'wait:batch', 'epic', ...SKIPPED_KINDS]);
const STAGES = Object.freeze([...STAGE_ORDER, 'decide']);
const priority = (issue: BoardIssue): number => PRIORITY_ORDER.indexOf(priorityOf(issue));
export function idleCandidates(issues: readonly BoardIssue[]): readonly BoardIssue[] {
  return issues
    .filter(
      (issue) =>
        !parkedP3(issue) &&
        !issue.labels.some((l) => SKIP.includes(l)) &&
        stateOf(issue) !== 'plan' &&
        STAGES.includes(stateOf(issue) ?? ''),
    )
    .toSorted((a, b) => {
      const rank = priority(a) - priority(b);
      return rank === 0 ? a.number - b.number : rank;
    });
}
function votesOf(comments: readonly TrackerComment[]): string {
  const votes = comments
    .map((c) => pickFieldsOf(c.body)?.get('vendor')?.toLowerCase())
    .filter((v): v is string => v !== undefined && /^[\w.-]+$/u.test(v));
  const [first, second] = [...new Set(votes)].toSorted();
  if (first === undefined) return 'no model voted yet';
  if (second === undefined) return `only ${first} voted; it waits for a model of another vendor`;
  return `${first} and ${second} voted, but the label did not move`;
}
type Last = ClaimMarker | ReleasedMarker | undefined;
function verdict(input: IdleInput): string | undefined {
  if (!REVIEW_STATES.includes(input.stage)) return undefined;
  const newest = input.comments.findLast((c) => turnOf(c) !== undefined);
  if (!newest || Date.parse(newest.createdAt) <= input.labelled) return undefined;
  const turn = turnOf(newest);
  if (turn === 'verdict-approved') return 'the review approved it, but the label did not move';
  if (turn === 'verdict-changes-requested')
    return 'the review asked for changes, but the label did not move';
  return undefined;
}
function lastReason(last: Last): string {
  if (last?.kind === 'claim') return 'the last claim ran out with no release';
  if (last?.kind === 'released' && !QUIET_ENDS.includes(last.reason))
    return `the last run ended with "${last.reason}"`;
  return 'no reason known';
}
function latestTime(last: Last): number {
  if (!last) return 0;
  const at = Date.parse(last.createdAt);
  if (last.kind === 'released') return at;
  const lease = liveUntilOf(last, DEFAULT_LEASE_MS);
  return Number.isFinite(lease) ? Math.max(at, lease) : at;
}
function heldFacts(input: IdleInput, since: number): IdleFacts | undefined {
  if (input.stage !== 'code-review' && input.stage !== 'merge') return undefined;
  const ids = input.blockers
    .filter((b) => b.open && !isModelDecision(b))
    .map((b) => b.number)
    .toSorted((a, b) => a - b);
  const names = ids.map((n) => `#${String(n)}`).join(', ');
  return { since, held: true, why: `it stands behind ${names}, still open` };
}
function personBuilds(stage: string, issue: BoardIssue): boolean {
  return (stage === 'red' || stage === 'green') && issue.labels.includes('kind:person-built');
}
function lastWork(comments: readonly TrackerComment[]): {
  readonly last: Last;
  readonly ended: number;
} {
  let claim: ClaimMarker | undefined;
  let release: ReleasedMarker | undefined;
  for (const comment of comments) {
    const marker = parseMarker(comment);
    if (marker?.kind === 'claim') claim = marker;
    if (marker?.kind === 'released') {
      release = marker;
      if (claim && releaseMatchesClaim(claim, marker)) claim = undefined;
    }
  }
  return { last: claim ?? release, ended: Math.max(latestTime(claim), latestTime(release)) };
}
export function idleFactsOf(input: IdleInput): IdleFacts | undefined {
  const { issue, stage, blockers } = input;
  const comments = inOrder(input.comments);
  const { last, ended } = lastWork(comments);
  const closed = blockers.filter((b) => !b.open).map((b) => Date.parse(b.closedAt ?? ''));
  const from = Math.max(input.labelled, input.freed, ...closed);
  const since = Math.max(from, ended);
  const reason = last?.kind === 'released' ? last.reason : undefined;
  if (blockReason(stage, blockers) !== undefined || decisionHolds(stage, reason, blockers))
    return heldFacts(input, since);
  if (personBuilds(stage, issue))
    return { since, held: false, why: 'a person builds it, so no worker takes it' };
  const why =
    stage === 'decide' ? votesOf(comments) : (verdict({ ...input, comments }) ?? lastReason(last));
  const drops = droppedRunsOf(comments, from);
  return drops && drops.count >= DROPS_SHOWN
    ? { since: drops.since, why, held: false, drops }
    : { since, why, held: false };
}
