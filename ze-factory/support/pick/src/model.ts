import type { Op } from '@better-effect/kernel';

export const WORK_STATES: readonly string[] = Object.freeze([
  'plan',
  'plan-review',
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
]);
export const REVIEW_STATES: readonly string[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
  'merge',
]);
export const AUTHOR_STATES: readonly string[] = Object.freeze(['plan', 'red', 'green']);
export const STAGE_ORDER: readonly string[] = Object.freeze([
  'merge',
  'code-review',
  'green',
  'red-review',
  'red',
  'plan-review',
  'plan',
]);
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
  'kind:tracking',
  'epic',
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

const CLOSES_LINE: Readonly<RegExp> = Object.freeze(/^closes #([1-9]\d*)[ \t]*$/iu);
export const DEFAULT_LEASE_MS = 1_800_000;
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

export function isModelDecision(blocker: Blocker): boolean {
  return MODEL_DECISION_LABELS.every((label) => blocker.labels.includes(label));
}

export interface PullRequest {
  readonly number: number;
  readonly draft: boolean;
  readonly branch: string;
  readonly headSha: string;
  readonly body: string;
  readonly labels?: readonly string[];
  readonly updatedAt?: string;
  readonly trusted: boolean;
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

export function closesLineOf(body: string): number | undefined {
  const first = (body.split('\n', 1)[0] ?? '').replace(/\r$/u, '');
  const found = CLOSES_LINE.exec(first);
  return found?.[1] === undefined ? undefined : Number(found[1]);
}

export function issueOfPull(pull: PullRequest): number | undefined {
  const issue = closesLineOf(pull.body);
  if (issue === undefined) return undefined;
  return pull.branch === `issue-${String(issue)}` || pull.trusted ? issue : undefined;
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

function stateOf(issue: Issue): string | undefined {
  const label = issue.labels.find((name) => name.startsWith(STAGE_PREFIX));
  return label?.slice(STAGE_PREFIX.length);
}

function priorityOf(issue: Issue): string {
  return issue.labels.find((name) => PRIORITY_ORDER.includes(name)) ?? DEFAULT_PRIORITY;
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

function takes(issue: Issue, state: string | undefined, worker: Worker): state is string {
  return (
    state !== undefined &&
    worker.states.includes(state) &&
    !issue.labels.includes(WAIT_LABEL) &&
    !issue.labels.some((name) => SKIPPED_KINDS.includes(name)) &&
    !represented(issue, worker.vendor) &&
    (state !== DECIDE_STATE || mayDecide(issue, worker))
  );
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

export function candidates(board: Board, worker: Worker): readonly Candidate[] {
  const pulls = pullsByIssue(board.pulls);
  const full = heldStates(board);
  const found: Candidate[] = [];
  for (const issue of board.issues) {
    const state = stateOf(issue);
    if (!takes(issue, state, worker)) continue;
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

export function byPickOrder(left: Candidate, right: Candidate): number {
  const withPull = Number(left.pull === undefined) - Number(right.pull === undefined);
  if (withPull !== 0) return withPull;
  const held = Number(left.held) - Number(right.held);
  if (held !== 0) return held;
  const priority = PRIORITY_ORDER.indexOf(left.priority) - PRIORITY_ORDER.indexOf(right.priority);
  if (priority !== 0) return priority;
  const stage = STAGE_ORDER.indexOf(left.state) - STAGE_ORDER.indexOf(right.state);
  if (stage !== 0) return stage;
  if (left.dependents !== right.dependents) return right.dependents - left.dependents;
  return left.issue.createdAt.localeCompare(right.issue.createdAt);
}
