import type { Op } from '@better-effect/kernel';
import { askerVendor, decideRefusal } from './decide-rule.ts';
import type { DecideRefusal, PickFields } from './decide-rule.ts';
import type { VendorRule } from './vendors.ts';
import type { GhFailure } from './gh-support.ts';
import { heldByPerson } from './person-built.ts';

import { parkedP3, DELIVERY, STAGES, WORKFLOWS, workflowOf, TRACKING_LABELS } from './workflows.ts';
export const WORK_STATES: readonly string[] = DELIVERY;
export const REVIEW_STATES: readonly string[] = Object.freeze(
  DELIVERY.filter((s) => STAGES[s]?.review === true),
);
export const AUTHOR_STATES: readonly string[] = Object.freeze(
  DELIVERY.filter((s) => !(STAGES[s]?.review ?? false)),
);
export const STAGE_ORDER: readonly string[] = Object.freeze(DELIVERY.toReversed());
export const URGENT_PRIORITIES: readonly string[] = Object.freeze([
  'priority:hotfix',
  'priority:P0',
]);
export const MERGE_CONFLICT_STATE = 'dirty';
const NO_LIMIT = Number.POSITIVE_INFINITY;
const STAGES_AFTER_PLAN: readonly string[] = Object.freeze(['plan-review']);
const STAGES_AFTER_RED: readonly string[] = Object.freeze([
  'red-review',
  'green',
  'code-review',
  'merge',
]);
export const STAGE_PREFIX = 'stage:';
export const WAIT_LABEL = 'wait:owner';
export const DECISION_LABEL = 'kind:decision';
export const MODEL_DECISION_LABELS: readonly string[] = Object.freeze([
  DECISION_LABEL,
  'stage:approval',
  'decided-by:models',
]);
export const PICKED_BY_PREFIX = 'picked-by:';
export const DECIDE_STATE = 'decide';
export const BLOCKED_REASON = 'blocked';
export const SKIPPED_KINDS: readonly string[] = Object.freeze([
  'kind:process-polish',
  ...TRACKING_LABELS,
]);
export const PRIORITY_ORDER: readonly string[] = Object.freeze([
  'priority:hotfix',
  'priority:P0',
  'priority:P1',
  'priority:P2',
  'priority:P3',
]);
export const DEFAULT_PRIORITY = 'priority:P2';
export const DEFAULT_LIMIT = 5;
export const PICK_LIMIT = 20;
export const LATE_ROUND = 3;
export const STALE_HINT = 'free claim ref: delete it, then claim';
export const OWN_HINT = 'your claim: continue at its step';
export const APPROVED_HINT = 'approved: move to merge when the checks pass';
export const UNMOVED_HINT = 'approved: the label did not move';
const CODE_FENCE: Readonly<RegExp> = Object.freeze(/^ {0,3}(`{3,}|~{3,})/u);
const CLOSES_LINE: Readonly<RegExp> = Object.freeze(/^closes #([1-9]\d*)[ \t]*$/iu);
export const DEFAULT_LEASE_MS = 1_800_000;
export interface Issue {
  readonly number: number;
  readonly title: string;
  readonly labels: readonly string[];
  readonly createdAt: string;
  readonly body: string;
  readonly comments?: number;
  readonly blockedBy: number;
  readonly blocking: number;
  readonly updatedAt?: string;
}

export interface Blocker {
  readonly number: number;
  readonly open: boolean;
  readonly labels: readonly string[];
}

export function isModelDecision(blocker: Blocker): boolean {
  return MODEL_DECISION_LABELS.every((label) => blocker.labels.includes(label));
}

export interface PullSignals {
  readonly failed: boolean;
  readonly running: boolean;
  readonly approved: boolean;
  readonly conflict: boolean | undefined;
}
export interface PullRequest {
  readonly baseBranch?: string;
  readonly signals?: PullSignals;
  readonly number: number;
  readonly draft: boolean;
  readonly branch: string;
  readonly headSha: string;
  readonly body: string;
  readonly labels?: readonly string[];
  readonly updatedAt?: string;
  readonly trusted: boolean;
  readonly sameRepository: boolean;
}

export interface Comment {
  readonly createdAt: string;
  readonly body: string;
  readonly trusted: boolean;
  readonly updatedAt?: string;
}

export interface Board {
  readonly issues: readonly Issue[];
  readonly pulls: readonly PullRequest[];
  readonly claimRefs: ReadonlySet<string>;
  readonly now: number;
}

interface BlockerReads {
  readonly blocksOpen?: (issue: number) => Op<boolean>;
  readonly blockers: (issue: number) => Op<readonly Blocker[]>;
  readonly confirmBlockers?: (issue: number) => Op<readonly Blocker[] | undefined>;
}

export interface Details extends BlockerReads {
  readonly comments: (
    issue: number,
    pull: number | undefined,
    fresh?: boolean,
  ) => Op<readonly Comment[]>;
  readonly checksDone: (sha: string) => Op<boolean>;
  readonly knownBlockers?: (issue: number) => readonly Blocker[] | undefined;
  readonly conflicted?: (pull: PullRequest) => Op<boolean>;
}

export interface Sources {
  readonly board: (repository: string, fresh?: boolean) => Op<Board, GhFailure>;
  readonly details: (repository: string, fresh?: boolean) => Details;
  readonly summary?: () => string;
  readonly vendorRules?: (modelsFile: string | undefined) => readonly VendorRule[];
  readonly heldLimits?: (limitsFile: string | undefined) => HeldLimits;
  readonly sameVendorReviewers?: (modelsFile: string | undefined) => readonly string[];
  readonly topModels?: (modelsFile: string | undefined) => readonly string[];
}

export interface Worker {
  readonly id: string;
  readonly model: string;
  readonly vendor: string;
  readonly states: readonly string[];
  readonly sameVendorAllowed?: boolean;
  readonly sameVendorReviewer?: boolean;
  readonly vendorRules?: readonly VendorRule[];
  readonly topModels?: readonly string[];
  readonly leaseMs?: number;
}

export interface Candidate {
  readonly issue: Issue;
  readonly state: string;
  readonly priority: string;
  readonly pull: PullRequest | undefined;
  readonly dependents: number;
  readonly held: boolean;
}

export type Progress = 'returned' | 'started' | 'fresh';

export interface Pick {
  readonly number: number;
  readonly state: string;
  readonly priority: string;
  readonly pull: number | undefined;
  readonly title: string;
  readonly hint: string;
  readonly progress?: Progress;
}

export function isConflicted(mergeState: string): boolean {
  return mergeState.trim() === MERGE_CONFLICT_STATE;
}

export function baseState(stage: string): string {
  return stage.split(':', 1)[0] ?? stage;
}

export function wholePicks(picks: readonly Pick[]): readonly Pick[] {
  const seen = new Set<string>();
  return picks.flatMap((pick) => {
    const state = baseState(pick.state);
    const key = `${String(pick.number)}:${state}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ ...pick, state }];
  });
}

export function takesStage(worker: Worker | undefined, state: string, stage: string): boolean {
  return worker === undefined || worker.states.includes(state) || worker.states.includes(stage);
}

function takesState(worker: Worker, state: string): boolean {
  return worker.states.some((wanted) => wanted === state || wanted.startsWith(`${state}:`));
}

export function claimRef(state: string, issue: number): string {
  return `claim/${state.replace(':', '-')}-${String(issue)}`;
}

function closedOn(line: string): number | undefined {
  const found = CLOSES_LINE.exec(line);
  return found?.[1] === undefined ? undefined : Number(found[1]);
}

export function linesOutsideCode(lines: readonly string[]): readonly string[] {
  let fence: string | undefined;
  return lines.filter((line) => {
    const mark = CODE_FENCE.exec(line)?.[1];
    if (mark === undefined) return fence === undefined;
    if (fence === undefined) fence = mark;
    else if (mark.startsWith(fence)) fence = undefined;
    return false;
  });
}

export function closesLineOf(body: string): number | undefined {
  const lines = body.split(/\r?\n/u);
  const first = closedOn(lines[0] ?? '');
  if (first !== undefined) return first;
  const named = new Set(linesOutsideCode(lines).flatMap((line) => closedOn(line) ?? []));
  const [only] = named;
  return named.size === 1 ? only : undefined;
}

export function issueOfPull(pull: PullRequest): number | undefined {
  const issue = closesLineOf(pull.body);
  if (issue === undefined || !pull.sameRepository) return undefined;
  return pull.branch === `issue-${String(issue)}` || pull.trusted ? issue : undefined;
}

function represented(issue: Issue, vendor: string): boolean {
  const label = `${PICKED_BY_PREFIX}${vendor}`.toLowerCase();
  return issue.labels.some((name) => name.toLowerCase() === label);
}

export function topRefusal(
  issue: Issue,
  worker: Worker,
  picks?: readonly PickFields[],
): DecideRefusal | undefined {
  const { vendorRules: rules = [], topModels } = worker;
  return topModels === undefined
    ? undefined
    : decideRefusal({ body: issue.body, picks, rules, topModels }, worker);
}

export function mayDecide(issue: Issue, worker: Worker): boolean {
  if (worker.topModels !== undefined) return topRefusal(issue, worker) === undefined;
  const asker = askerVendor(issue.body, worker.vendorRules ?? []);
  return asker !== undefined && asker !== worker.vendor && !represented(issue, worker.vendor);
}

export function stateOf(issue: Issue): string | undefined {
  const label = issue.labels.find((name) => name.startsWith(STAGE_PREFIX));
  return label?.slice(STAGE_PREFIX.length);
}

export function priorityOf(issue: Issue): string {
  return PRIORITY_ORDER.find((name) => issue.labels.includes(name)) ?? DEFAULT_PRIORITY;
}

function pullRank(pull: PullRequest, issue: number): number {
  return pull.branch === `issue-${String(issue)}` ? 0 : 1;
}

export function pullsByIssue(pullList: readonly PullRequest[]): ReadonlyMap<number, PullRequest> {
  const pulls = new Map<number, PullRequest>();
  for (const pull of pullList) {
    const issue = issueOfPull(pull);
    if (issue === undefined) continue;
    const held = pulls.get(issue);
    const better =
      held === undefined ||
      pullRank(pull, issue) - pullRank(held, issue) < 0 ||
      (pullRank(pull, issue) === pullRank(held, issue) && pull.number < held.number);
    if (better) pulls.set(issue, pull);
  }
  return pulls;
}

export interface PickTrace {
  readonly ranked?: (items: readonly Candidate[]) => void;
  readonly skip: (issue: number, reason: string) => void;
  readonly conflict: (issue: number) => void;
  readonly progress?: (issue: number, progress: Progress) => void;
}
const ASKER_LINE: Readonly<RegExp> = Object.freeze(/^Asker-vendor:[ \t]*\S/mu);
function decisionExclusion(issue: Issue, state: string, worker: Worker): string | undefined {
  if (worker.topModels !== undefined) {
    const refusal = state === DECIDE_STATE ? topRefusal(issue, worker) : undefined;
    return refusal === undefined ? undefined : `Decision: ${refusal}`;
  }
  if (represented(issue, worker.vendor)) return 'Vendor already represented';
  if (state === DECIDE_STATE && !mayDecide(issue, worker))
    return 'Asker vendor missing, ambiguous or the same';
  return undefined;
}

function profileExclusion(
  issue: Issue,
  state: string,
  worker: Worker | undefined,
): string | undefined {
  if (!worker) {
    if (!WORK_STATES.includes(state) && state !== DECIDE_STATE) return 'Outside picker stages';
    if (state === DECIDE_STATE && !ASKER_LINE.test(issue.body))
      return 'Missing or ambiguous asker vendor';
    return undefined;
  }
  return decisionExclusion(issue, state, worker);
}
function waitingReason(issue: Issue): string | undefined {
  if (issue.labels.includes(WAIT_LABEL)) return 'Waiting for owner';
  if (issue.labels.includes('wait:batch')) return 'Waiting for batch';
  if (parkedP3(issue)) return 'Parked P3';
  return undefined;
}
export function exclusion(
  issue: Issue,
  state: string,
  worker: Worker | undefined,
): string | undefined {
  if (worker !== undefined && !takesState(worker, state)) return 'Stage outside worker profile';
  const wait = waitingReason(issue);
  if (wait !== undefined) return wait;
  if (issue.labels.some((name) => SKIPPED_KINDS.includes(name)))
    return 'Tracking, epic or process polish';
  if (heldByPerson(issue.labels, AUTHOR_STATES.includes(state))) return 'A person builds it';
  if (worker === undefined && issue.labels.filter((l) => l.startsWith(STAGE_PREFIX)).length > 1)
    return 'Conflicting stage labels';
  const route = workflowOf(issue);
  const outside = () => !WORKFLOWS[route].stages.includes(state) || state === 'approval';
  if (outside()) return 'Outside picker stages';
  return profileExclusion(issue, state, worker);
}

function counts(issue: Issue): boolean {
  return (
    waitingReason(issue) === undefined && !issue.labels.some((name) => SKIPPED_KINDS.includes(name))
  );
}

function waitingIn(board: Board, states: readonly string[]): number {
  return board.issues.filter((issue) => counts(issue) && states.includes(stateOf(issue) ?? ''))
    .length;
}

export interface HeldLimits {
  readonly plan?: number | undefined;
  readonly code?: number | undefined;
}

function heldStates(board: Board, wip: HeldLimits): readonly string[] {
  const held: string[] = [];
  if (waitingIn(board, STAGES_AFTER_PLAN) >= (wip.plan ?? NO_LIMIT)) held.push('plan');
  if (waitingIn(board, STAGES_AFTER_RED) >= (wip.code ?? NO_LIMIT)) held.push('red');
  return held;
}

export function candidates(
  board: Board,
  worker: Worker | undefined,
  trace?: PickTrace,
  wip: HeldLimits = {},
): readonly Candidate[] {
  const pulls = pullsByIssue(board.pulls);
  const full = heldStates(board, wip);
  const found: Candidate[] = [];
  for (const issue of board.issues) {
    const state = stateOf(issue);
    if (state === undefined) {
      trace?.skip(issue.number, 'No stage label');
      continue;
    }
    const reason = exclusion(issue, state, worker);
    if (reason !== undefined) {
      trace?.skip(issue.number, reason);
      continue;
    }
    const priority = priorityOf(issue);
    const pull = pulls.get(issue.number);
    found.push({
      issue,
      state,
      priority,
      pull,
      dependents: issue.blocking,
      held: pull === undefined && full.includes(state) && !URGENT_PRIORITIES.includes(priority),
    });
  }
  return found.toSorted(byPickOrder);
}

export function repairRank(item: Candidate): number {
  const pull = item.pull;
  if (!pull || pull.draft || pull.signals?.failed !== true) return 2;
  if (pull.signals.approved || item.state === 'merge') return 0;
  return item.state === 'code-review' ? 1 : 2;
}
function conflict(item: Candidate): boolean {
  return item.pull?.draft === false && item.pull.signals?.conflict === true;
}

export function comparePicks(
  left: Candidate,
  right: Candidate,
  conflicts?: ReadonlySet<number>,
): readonly [number, string] {
  const repair = repairRank(left) - repairRank(right);
  if (repair !== 0) return [repair, 'Failing CI on completed implementation ranks first'];
  const hasConflict = (c: Candidate) => Number(conflicts?.has(c.issue.number) ?? conflict(c));
  const dirty = hasConflict(right) - hasConflict(left);
  if (dirty !== 0) return [dirty, 'Conflicting PRs move ahead of the normal queue'];
  const withPull = Number(left.pull === undefined) - Number(right.pull === undefined);
  if (withPull !== 0) return [withPull, 'Open PRs rank ahead of issues without PRs'];
  const held = Number(left.held) - Number(right.held);
  if (held !== 0) return [held, 'Downstream capacity delays new work'];
  const priority = PRIORITY_ORDER.indexOf(left.priority) - PRIORITY_ORDER.indexOf(right.priority);
  if (priority !== 0) return [priority, 'Priority breaks the tie'];
  const stage = STAGE_ORDER.indexOf(left.state) - STAGE_ORDER.indexOf(right.state);
  if (stage !== 0) return [stage, 'Stage order breaks the priority tie'];
  if (left.dependents !== right.dependents)
    return [right.dependents - left.dependents, 'More dependent issues rank first'];
  const age = left.issue.createdAt.localeCompare(right.issue.createdAt);
  return [
    age,
    age !== 0 ? 'Older issue wins the tie' : 'Equal ranking factors preserve source order',
  ];
}
export function byPickOrder(left: Candidate, right: Candidate): number {
  return comparePicks(left, right)[0];
}
