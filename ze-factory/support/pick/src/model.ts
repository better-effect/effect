import type { Op } from '@better-effect/kernel';

import { DELIVERY, STAGES, WORKFLOWS, workflowOf, TRACKING_LABELS } from './workflows.ts';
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
export const PLAN_REVIEW_LIMIT = 15;
export const MERGE_CONFLICT_STATE = 'dirty';
export const CODE_QUEUE_LIMIT = 10;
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
export const VENDOR_PREFIXES: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze(['gpt-', 'OpenAI'] as const),
  Object.freeze(['claude-', 'Anthropic'] as const),
  Object.freeze(['grok-', 'xAI'] as const),
  Object.freeze(['deepseek', 'DeepSeek'] as const),
  Object.freeze(['opencode-go/deepseek', 'DeepSeek'] as const),
]);

const CLOSES_PATTERN: Readonly<RegExp> = Object.freeze(/^(?:closes|fixes|resolves) #(\d+)\b/imu);
const BRANCH_PATTERN: Readonly<RegExp> = Object.freeze(/^issue-(\d+)$/u);
export interface Issue {
  readonly number: number;
  readonly title: string;
  readonly labels: readonly string[];
  readonly createdAt: string;
  readonly body: string;
  readonly blockedBy: number;
  readonly blocking: number;
  readonly updatedAt?: string;
}

export interface Blocker {
  readonly number: number;
  readonly open: boolean;
  readonly labels: readonly string[];
}

export interface PullSignals {
  readonly failed: boolean;
  readonly running: boolean;
  readonly approved: boolean;
  readonly conflict: boolean | undefined;
}
export interface PullRequest {
  readonly signals?: PullSignals;
  readonly number: number;
  readonly draft: boolean;
  readonly branch: string;
  readonly headSha: string;
  readonly body: string;
  readonly labels?: readonly string[];
  readonly updatedAt?: string;
}

export interface Comment {
  readonly createdAt: string;
  readonly body: string;
}

export interface Board {
  readonly issues: readonly Issue[];
  readonly pulls: readonly PullRequest[];
  readonly claimRefs: ReadonlySet<string>;
  readonly now: number;
}

export interface Details {
  readonly comments: (
    issue: number,
    pull: number | undefined,
    fresh?: boolean,
  ) => Op<readonly Comment[]>;
  readonly checksDone: (sha: string) => Op<boolean>;
  readonly blockers: (issue: number) => Op<readonly Blocker[]>;
  readonly conflicted?: (pull: PullRequest) => Op<boolean>;
}

export interface Worker {
  readonly id: string;
  readonly model: string;
  readonly vendor: string;
  readonly states: readonly string[];
  readonly sameVendorAllowed?: boolean;
}

export interface Candidate {
  readonly issue: Issue;
  readonly state: string;
  readonly priority: string;
  readonly pull: PullRequest | undefined;
  readonly dependents: number;
  readonly held: boolean;
}

export interface Pick {
  readonly number: number;
  readonly state: string;
  readonly priority: string;
  readonly pull: number | undefined;
  readonly title: string;
  readonly hint: string;
}

export function isConflicted(mergeState: string): boolean {
  return mergeState.trim() === MERGE_CONFLICT_STATE;
}

export function vendorOf(model: string): string {
  const found = VENDOR_PREFIXES.find(([prefix]) => model.startsWith(prefix));
  return found === undefined ? model : found[1];
}

export function claimRef(state: string, issue: number): string {
  return `claim/${state}-${String(issue)}`;
}

export function issueOfPull(pull: PullRequest): number | undefined {
  const closes = CLOSES_PATTERN.exec(pull.body);
  if (closes?.[1] !== undefined) return Number(closes[1]);
  const branch = BRANCH_PATTERN.exec(pull.branch);
  return branch?.[1] === undefined ? undefined : Number(branch[1]);
}

function knownVendor(name: string): string | undefined {
  const wanted = name.toLowerCase();
  return VENDOR_PREFIXES.map(([, vendor]) => vendor).find(
    (vendor) => vendor.toLowerCase() === wanted,
  );
}

export function askerVendor(body: string): string | undefined {
  const named = new Set<string | undefined>();
  for (const found of body.matchAll(/^Asker-vendor:[ \t]*(\S.*?)[ \t]*\r?$/gmu))
    named.add(knownVendor(found[1] ?? ''));
  const [only] = named;
  return named.size === 1 ? only : undefined;
}

function represented(issue: Issue, vendor: string): boolean {
  const label = `${PICKED_BY_PREFIX}${vendor}`.toLowerCase();
  return issue.labels.some((name) => name.toLowerCase() === label);
}

export function mayDecide(issue: Issue, worker: Worker): boolean {
  const asker = askerVendor(issue.body);
  return asker !== undefined && asker !== worker.vendor && !represented(issue, worker.vendor);
}

export function stateOf(issue: Issue): string | undefined {
  const label = issue.labels.find((name) => name.startsWith(STAGE_PREFIX));
  return label?.slice(STAGE_PREFIX.length);
}

export function priorityOf(issue: Issue): string {
  return PRIORITY_ORDER.find((name) => issue.labels.includes(name)) ?? DEFAULT_PRIORITY;
}

function pullsByIssue(board: Board): ReadonlyMap<number, PullRequest> {
  const pulls = new Map<number, PullRequest>();
  for (const pull of board.pulls) {
    const issue = issueOfPull(pull);
    if (issue !== undefined && !pulls.has(issue)) pulls.set(issue, pull);
  }
  return pulls;
}

export interface PickTrace {
  readonly ranked?: (items: readonly Candidate[]) => void;
  readonly skip: (issue: number, reason: string) => void;
  readonly conflict: (issue: number) => void;
}
function profileExclusion(
  issue: Issue,
  state: string,
  worker: Worker | undefined,
): string | undefined {
  if (!worker) {
    if (!WORK_STATES.includes(state) && state !== DECIDE_STATE) return 'Outside picker stages';
    if (state === DECIDE_STATE && askerVendor(issue.body) === undefined)
      return 'Missing or ambiguous asker vendor';
    return undefined;
  }
  if (represented(issue, worker.vendor)) return 'Vendor already represented';
  if (state === DECIDE_STATE && !mayDecide(issue, worker))
    return 'Asker vendor missing, ambiguous or the same';
  return undefined;
}
export function exclusion(
  issue: Issue,
  state: string,
  worker: Worker | undefined,
): string | undefined {
  if (worker?.states.includes(state) === false) return 'Stage outside worker profile';
  if (issue.labels.includes(WAIT_LABEL)) return 'Waiting for owner';
  if (issue.labels.some((name) => SKIPPED_KINDS.includes(name)))
    return 'Tracking, epic or process polish';
  if (issue.labels.filter((l) => l.startsWith(STAGE_PREFIX)).length > 1)
    return 'Conflicting stage labels';
  const route = workflowOf(issue);
  const outside = () => !WORKFLOWS[route].stages.includes(state) || state === 'approval';
  if (outside()) return 'Outside picker stages';
  const reason = profileExclusion(issue, state, worker);
  if (reason !== undefined) return reason;
  if (issue.blockedBy > 0 && !AUTHOR_STATES.includes(state))
    return 'Open dependencies prevent review or decision';
  return undefined;
}

function counts(issue: Issue): boolean {
  return (
    !issue.labels.includes(WAIT_LABEL) && !issue.labels.some((name) => SKIPPED_KINDS.includes(name))
  );
}

function waitingIn(board: Board, states: readonly string[]): number {
  return board.issues.filter((issue) => counts(issue) && states.includes(stateOf(issue) ?? ''))
    .length;
}

function heldStates(board: Board): readonly string[] {
  const held: string[] = [];
  if (waitingIn(board, STAGES_AFTER_PLAN) >= PLAN_REVIEW_LIMIT) held.push('plan');
  if (waitingIn(board, STAGES_AFTER_RED) >= CODE_QUEUE_LIMIT) held.push('red');
  return held;
}

export function candidates(
  board: Board,
  worker: Worker | undefined,
  trace?: PickTrace,
): readonly Candidate[] {
  const pulls = pullsByIssue(board);
  const full = heldStates(board);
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
