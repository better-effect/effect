import { notImplemented } from '@better-effect/kernel';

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
const ROUND_PATTERN: Readonly<RegExp> = Object.freeze(/^ROUND: (\d+)/mu);
const WORD_PATTERN: Readonly<RegExp> = Object.freeze(
  /^(PLAN READY|RED READY|GREEN READY|MERGE WITHDRAWN|CLAIM|RELEASED)\b/u,
);
const VERDICT_PREFIX = 'VERDICT:';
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

export interface PullRequest {
  readonly number: number;
  readonly draft: boolean;
  readonly branch: string;
  readonly headSha: string;
  readonly body: string;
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
  ) => readonly Comment[];
  readonly checksDone: (sha: string) => boolean;
  readonly blockers: (issue: number) => readonly Blocker[];
  readonly conflicted?: (pull: PullRequest) => boolean;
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

interface Marker {
  readonly word: string;
  readonly createdAt: string;
  readonly fields: ReadonlyMap<string, string>;
  readonly round: number | undefined;
}

export const isConflicted: (mergeState: string) => boolean = notImplemented;

function conflictFirst(listed: readonly Candidate[], details: Details): readonly Candidate[] {
  const conflicted = details.conflicted;
  if (conflicted === undefined) return listed;
  const first = listed.filter(
    (candidate) =>
      candidate.pull !== undefined && !candidate.pull.draft && conflicted(candidate.pull),
  );
  const firstSet = new Set(first);
  return [...first, ...listed.filter((candidate) => !firstSet.has(candidate))];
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
    worker.states.includes(state) &&
    !issue.labels.includes(WAIT_LABEL) &&
    !issue.labels.some((name) => SKIPPED_KINDS.includes(name)) &&
    !issue.labels.includes(`${PICKED_BY_PREFIX}${worker.vendor}`)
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
  const pulls = pullsByIssue(board);
  const full = heldStates(board);
  const found: Candidate[] = [];
  for (const issue of board.issues) {
    const state = stateOf(issue);
    if (!takes(issue, state, worker)) continue;
    if (issue.blockedBy > 0 && !AUTHOR_STATES.includes(state)) continue;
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

function markerOf(comment: Comment): Marker {
  const firstLine = comment.body.split('\n', 1)[0] ?? '';
  const word = firstLine.startsWith(VERDICT_PREFIX)
    ? 'VERDICT'
    : (WORD_PATTERN.exec(firstLine)?.[1] ?? '');
  const fields = new Map<string, string>();
  for (const found of firstLine.matchAll(/(\w[\w-]*)=(\S+)/gu)) {
    fields.set(found[1] ?? '', found[2] ?? '');
  }
  const round = ROUND_PATTERN.exec(comment.body)?.[1];
  return {
    word,
    createdAt: comment.createdAt,
    fields,
    round: round === undefined ? undefined : Number(round),
  };
}

function newest(markers: readonly Marker[], word: string, state?: string): Marker | undefined {
  let last: Marker | undefined;
  for (const marker of markers) {
    if (marker.word !== word) continue;
    if (state !== undefined && marker.fields.get('stage') !== state) continue;
    if (last === undefined || marker.createdAt >= last.createdAt) last = marker;
  }
  return last;
}

function sameWorker(id: string | undefined, worker: Worker): boolean {
  return id !== undefined && (id === worker.id || id.endsWith(`/${worker.id}`));
}

const AUTHOR_MARKERS: ReadonlyMap<string, readonly [string, string]> = new Map([
  ['plan-review', ['PLAN READY', 'planner']],
  ['red-review', ['RED READY', 'worker']],
  ['code-review', ['GREEN READY', 'worker']],
  ['merge', ['GREEN READY', 'worker']],
]);

function claimState(
  candidate: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker,
): string {
  const ref = claimRef(candidate.state, candidate.issue.number);
  const hasRef = board.claimRefs.has(ref);
  const claim = newest(markers, 'CLAIM', candidate.state);
  const released = newest(markers, 'RELEASED', candidate.state);
  const lease = Date.parse(claim?.fields.get('lease-until') ?? '');
  const live =
    claim !== undefined &&
    (released === undefined || claim.createdAt > released.createdAt) &&
    lease > board.now;
  if (!live) return hasRef ? 'stale' : 'free';
  return sameWorker(claim.fields.get('worker'), worker) ? 'mine' : 'live';
}

function reviewedBefore(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  const round = Math.max(0, ...markers.map((marker) => marker.round ?? 0)) + 1;
  return (
    round >= LATE_ROUND &&
    markers.some(
      (marker) =>
        marker.word === 'CLAIM' &&
        marker.fields.get('stage') === candidate.state &&
        sameWorker(marker.fields.get('worker'), worker),
    )
  );
}

function claimIsNewest(candidate: Candidate, markers: readonly Marker[]): boolean {
  const claim = newest(markers, 'CLAIM', candidate.state);
  const released = newest(markers, 'RELEASED', candidate.state);
  return claim !== undefined && (released === undefined || claim.createdAt > released.createdAt);
}

function reviewRefused(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  const author = AUTHOR_MARKERS.get(candidate.state);
  if (author === undefined) return false;
  const ready = newest(markers, author[0]);
  const model = ready?.fields.get('model');
  return (
    sameWorker(ready?.fields.get(author[1]), worker) ||
    (model !== undefined && vendorOf(model) === worker.vendor) ||
    reviewedBefore(candidate, markers, worker)
  );
}

export const VERDICT_STATES: readonly string[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);

function reviewDone(candidate: Candidate, markers: readonly Marker[]): boolean {
  if (!VERDICT_STATES.includes(candidate.state)) return false;
  const author = AUTHOR_MARKERS.get(candidate.state);
  const ready = author === undefined ? undefined : newest(markers, author[0]);
  const verdict = newest(markers, 'VERDICT');
  if (ready === undefined || verdict === undefined || verdict.createdAt <= ready.createdAt) {
    return false;
  }
  const withdrawn = newest(markers, 'MERGE WITHDRAWN');
  return withdrawn === undefined || withdrawn.createdAt <= verdict.createdAt;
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

interface Read {
  readonly markers: readonly Marker[];
  readonly claim: string;
}

function markersAndClaim(
  candidate: Candidate,
  board: Board,
  worker: Worker,
  details: Details,
): Read {
  const read = (fresh: boolean): readonly Marker[] =>
    details
      .comments(candidate.issue.number, candidate.pull?.number, fresh)
      .map(markerOf)
      .filter((marker) => marker.word !== '');
  const cached = read(false);
  const claim = claimState(candidate, cached, board, worker);
  if (claim !== 'stale' || !claimIsNewest(candidate, cached)) return { markers: cached, claim };
  const markers = read(true);
  return { markers, claim: claimState(candidate, markers, board, worker) };
}

function pickOf(
  candidate: Candidate,
  board: Board,
  worker: Worker,
  details: Details,
): Pick | undefined {
  if (blockedFor(candidate, details)) return undefined;
  const { markers, claim } = markersAndClaim(candidate, board, worker, details);
  if (claim === 'live') return undefined;
  if (claim === 'mine') return pickFrom(candidate, OWN_HINT);
  if (
    reviewRefused(candidate, markers, worker) ||
    testsRefused(candidate, markers, worker) ||
    reviewDone(candidate, markers)
  )
    return undefined;
  if (!pullReady(candidate, details)) return undefined;
  return pickFrom(candidate, claim === 'stale' ? STALE_HINT : '');
}

function pickFrom(candidate: Candidate, hint: string): Pick {
  return {
    number: candidate.issue.number,
    state: candidate.state,
    priority: candidate.priority,
    pull: candidate.pull?.number,
    title: candidate.issue.title,
    hint,
  };
}

export function choose(
  board: Board,
  worker: Worker,
  details: Details,
  limit: number = DEFAULT_LIMIT,
): readonly Pick[] {
  const listed = conflictFirst(candidates(board, worker), details);
  const found = new Map<number, Pick | undefined>();
  const pickFor = (candidate: Candidate): Pick | undefined => {
    if (!found.has(candidate.issue.number)) {
      found.set(candidate.issue.number, pickOf(candidate, board, worker, details));
    }
    return found.get(candidate.issue.number);
  };
  const claimed = listed.filter((candidate) =>
    board.claimRefs.has(claimRef(candidate.state, candidate.issue.number)),
  );
  const own = claimed.map(pickFor).filter((pick) => pick?.hint === OWN_HINT);
  const picks: Pick[] = own.filter((pick) => pick !== undefined);
  const taken = new Set(picks.map((pick) => pick.number));
  for (const candidate of listed) {
    if (picks.length >= limit) break;
    if (taken.has(candidate.issue.number)) continue;
    const pick = pickFor(candidate);
    if (pick !== undefined) picks.push(pick);
  }
  const mine = picks.filter((pick) => pick.hint === OWN_HINT);
  const others = picks.filter((pick) => pick.hint !== OWN_HINT);
  return [...mine, ...others].slice(0, limit);
}
