import { openCategories, REVIEW_CATEGORIES, stageOf } from './categories.ts';
import { AUTHOR_MARKERS, markerOf, newest, sameWorker } from './markers.ts';
import type { Marker } from './markers.ts';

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
export const STAGE_PREFIX = 'stage:';
export const WAIT_LABEL = 'wait:owner';
export const DECISION_LABEL = 'kind:decision';
export const PICKED_BY_PREFIX = 'picked-by:';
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
}

export interface Blocker {
  readonly number: number;
  readonly open: boolean;
  readonly labels: readonly string[];
}

export interface PullRequest {
  readonly number: number;
  readonly draft: boolean;
  readonly branch: string;
  readonly headSha: string;
  readonly body: string;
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
  readonly comments: (issue: number, pull: number | undefined) => readonly Comment[];
  readonly checksDone: (sha: string) => boolean;
  readonly blockers: (issue: number) => readonly Blocker[];
}

export interface Worker {
  readonly id: string;
  readonly model: string;
  readonly vendor: string;
  readonly states: readonly string[];
}

export interface Candidate {
  readonly issue: Issue;
  readonly state: string;
  readonly priority: string;
  readonly pull: PullRequest | undefined;
  readonly dependents: number;
}

export interface Pick {
  readonly number: number;
  readonly state: string;
  readonly priority: string;
  readonly pull: number | undefined;
  readonly title: string;
  readonly hint: string;
}

export function vendorOf(model: string): string {
  const found = VENDOR_PREFIXES.find(([prefix]) => model.startsWith(prefix));
  return found === undefined ? model : found[1];
}

export function claimRef(stage: string, issue: number): string {
  return `claim/${stage.replaceAll(':', '-')}-${String(issue)}`;
}

export function issueOfPull(pull: PullRequest): number | undefined {
  const closes = CLOSES_PATTERN.exec(pull.body);
  if (closes?.[1] !== undefined) return Number(closes[1]);
  const branch = BRANCH_PATTERN.exec(pull.branch);
  return branch?.[1] === undefined ? undefined : Number(branch[1]);
}

function stateOf(issue: Issue): string | undefined {
  const label = issue.labels.find((name) => name.startsWith(STAGE_PREFIX));
  return label?.slice(STAGE_PREFIX.length);
}

function priorityOf(issue: Issue): string {
  return issue.labels.find((name) => PRIORITY_ORDER.includes(name)) ?? DEFAULT_PRIORITY;
}

function blockedFor(candidate: Candidate, details: Details): boolean {
  if (candidate.issue.blockedBy === 0) return false;
  if (!AUTHOR_STATES.includes(candidate.state)) return true;
  const found = details.blockers(candidate.issue.number);
  return (
    found.length === 0 ||
    found.some((blocker) => blocker.open && !blocker.labels.includes(DECISION_LABEL))
  );
}

function pullsByIssue(board: Board): ReadonlyMap<number, PullRequest> {
  const pulls = new Map<number, PullRequest>();
  for (const pull of board.pulls) {
    const issue = issueOfPull(pull);
    if (issue !== undefined && !pulls.has(issue)) pulls.set(issue, pull);
  }
  return pulls;
}

function takes(issue: Issue, state: string | undefined, worker: Worker): state is string {
  return (
    state !== undefined &&
    (worker.states.includes(state) ||
      worker.states.some((token) => token.startsWith(`${state}:`))) &&
    !issue.labels.includes(WAIT_LABEL) &&
    !issue.labels.some((name) => SKIPPED_KINDS.includes(name)) &&
    !issue.labels.includes(`${PICKED_BY_PREFIX}${worker.vendor}`)
  );
}

export function candidates(board: Board, worker: Worker): readonly Candidate[] {
  const pulls = pullsByIssue(board);
  const found: Candidate[] = [];
  for (const issue of board.issues) {
    const state = stateOf(issue);
    if (!takes(issue, state, worker)) continue;
    if (issue.blockedBy > 0 && !AUTHOR_STATES.includes(state)) continue;
    found.push({
      issue,
      state,
      priority: priorityOf(issue),
      pull: pulls.get(issue.number),
      dependents: issue.blocking,
    });
  }
  return found.toSorted(byPickOrder);
}

export function byPickOrder(left: Candidate, right: Candidate): number {
  const priority = PRIORITY_ORDER.indexOf(left.priority) - PRIORITY_ORDER.indexOf(right.priority);
  if (priority !== 0) return priority;
  const withPull = Number(left.pull === undefined) - Number(right.pull === undefined);
  if (withPull !== 0) return withPull;
  if (left.dependents !== right.dependents) return right.dependents - left.dependents;
  return left.issue.createdAt.localeCompare(right.issue.createdAt);
}

function claimState(
  stage: string,
  candidate: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker,
): string {
  const ref = claimRef(stage, candidate.issue.number);
  if (!board.claimRefs.has(ref)) return 'free';
  const claim = newest(markers, 'CLAIM', stage);
  const released = newest(markers, 'RELEASED', stage);
  const lease = Date.parse(claim?.fields.get('lease-until') ?? '');
  const live =
    claim !== undefined &&
    (released === undefined || claim.createdAt > released.createdAt) &&
    lease > board.now;
  if (!live) return 'stale';
  return sameWorker(claim.fields.get('worker'), worker) ? 'mine' : 'live';
}

function reviewedBefore(stage: string, markers: readonly Marker[], worker: Worker): boolean {
  const round = Math.max(0, ...markers.map((marker) => marker.round ?? 0)) + 1;
  return (
    round >= LATE_ROUND &&
    markers.some(
      (marker) =>
        marker.word === 'CLAIM' &&
        marker.fields.get('stage') === stage &&
        sameWorker(marker.fields.get('worker'), worker),
    )
  );
}

function authorRefused(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  const author = AUTHOR_MARKERS.get(candidate.state);
  if (author === undefined) return false;
  const ready = newest(markers, author[0]);
  const model = ready?.fields.get('model');
  return (
    sameWorker(ready?.fields.get(author[1]), worker) ||
    (model !== undefined && vendorOf(model) === worker.vendor)
  );
}

function testsRefused(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  return (
    candidate.state === 'green' &&
    sameWorker(newest(markers, 'RED READY')?.fields.get('worker'), worker)
  );
}

function pullReady(candidate: Candidate, details: Details): boolean {
  if (candidate.state !== 'code-review' && candidate.state !== 'merge') return true;
  const pull = candidate.pull;
  return pull !== undefined && !pull.draft && details.checksDone(pull.headSha);
}

function pickFrom(candidate: Candidate, stage: string, hint: string): Pick {
  return {
    number: candidate.issue.number,
    state: stage,
    priority: candidate.priority,
    pull: candidate.pull?.number,
    title: candidate.issue.title,
    hint,
  };
}

function wholeStatePick(
  candidate: Candidate,
  markers: readonly Marker[],
  claim: string,
  worker: Worker,
): readonly Pick[] {
  const refused =
    authorRefused(candidate, markers, worker) ||
    (AUTHOR_MARKERS.has(candidate.state) && reviewedBefore(candidate.state, markers, worker)) ||
    testsRefused(candidate, markers, worker);
  return refused ? [] : [pickFrom(candidate, candidate.state, claim === 'stale' ? STALE_HINT : '')];
}

function categoryPicks(
  candidate: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker,
): readonly Pick[] {
  const picks: Pick[] = [];
  for (const stage of openCategories(candidate.state, markers)) {
    if (!worker.states.includes(candidate.state) && !worker.states.includes(stage)) continue;
    const claim = claimState(stage, candidate, markers, board, worker);
    if (claim === 'live') continue;
    if (claim === 'mine') picks.push(pickFrom(candidate, stage, OWN_HINT));
    else if (!reviewedBefore(stage, markers, worker)) {
      picks.push(pickFrom(candidate, stage, claim === 'stale' ? STALE_HINT : ''));
    }
  }
  return picks;
}

function picksOf(
  candidate: Candidate,
  board: Board,
  worker: Worker,
  details: Details,
): readonly Pick[] {
  if (blockedFor(candidate, details)) return [];
  const markers = details
    .comments(candidate.issue.number, candidate.pull?.number)
    .map(markerOf)
    .filter((marker) => marker.word !== '');
  const claim = claimState(candidate.state, candidate, markers, board, worker);
  if (claim === 'live') return [];
  if (claim === 'mine') return [pickFrom(candidate, candidate.state, OWN_HINT)];
  if (!pullReady(candidate, details)) return [];
  if (!REVIEW_CATEGORIES.has(candidate.state)) {
    return wholeStatePick(candidate, markers, claim, worker);
  }
  return authorRefused(candidate, markers, worker)
    ? []
    : categoryPicks(candidate, markers, board, worker);
}

function stagesOf(candidate: Candidate): readonly string[] {
  const categories = REVIEW_CATEGORIES.get(candidate.state) ?? [];
  return [candidate.state, ...categories.map((category) => stageOf(candidate.state, category))];
}

function hasClaimRef(candidate: Candidate, board: Board): boolean {
  return stagesOf(candidate).some((stage) =>
    board.claimRefs.has(claimRef(stage, candidate.issue.number)),
  );
}

function keyOf(pick: Pick): string {
  return `${String(pick.number)} ${pick.state}`;
}

export function choose(
  board: Board,
  worker: Worker,
  details: Details,
  limit: number = DEFAULT_LIMIT,
): readonly Pick[] {
  const listed = candidates(board, worker);
  const picks: Pick[] = [];
  const taken = new Set<string>();
  for (const candidate of listed.filter((found) => hasClaimRef(found, board))) {
    for (const pick of picksOf(candidate, board, worker, details)) {
      if (pick.hint !== OWN_HINT) continue;
      picks.push(pick);
      taken.add(keyOf(pick));
    }
  }
  for (const candidate of listed) {
    if (picks.length >= limit) break;
    for (const pick of picksOf(candidate, board, worker, details)) {
      if (pick.hint === OWN_HINT || taken.has(keyOf(pick))) continue;
      picks.push(pick);
      taken.add(keyOf(pick));
    }
  }
  return picks.slice(0, limit);
}
