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
const ROUND_PATTERN: Readonly<RegExp> = Object.freeze(/^ROUND: (\d+)/mu);
const WORD_PATTERN: Readonly<RegExp> = Object.freeze(
  /^(PLAN READY|RED READY|GREEN READY|CLAIM|RELEASED)\b/u,
);
const VERDICT_PREFIX = 'VERDICT:';
const DEPENDS_LABEL: Readonly<RegExp> = Object.freeze(
  /^[\s>*-]*(?:\*\*depends on:\*\*|depends on:)/iu,
);
const NEXT_LABEL: Readonly<RegExp> = Object.freeze(/\*\*[^*\n]+:\*\*/u);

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

interface Marker {
  readonly word: string;
  readonly createdAt: string;
  readonly fields: ReadonlyMap<string, string>;
  readonly round: number | undefined;
}

export function vendorOf(model: string): string {
  const found = VENDOR_PREFIXES.find(([prefix]) => model.startsWith(prefix));
  return found === undefined ? model : found[1];
}

export function claimRef(state: string, issue: number): string {
  return `claim/${state}-${String(issue)}`;
}

function dependsPart(line: string): string | undefined {
  const start = DEPENDS_LABEL.exec(line);
  if (start === null) return undefined;
  const rest = line.slice(start.index + start[0].length);
  const next = NEXT_LABEL.exec(rest);
  return next === null ? rest : rest.slice(0, next.index);
}

export function dependsOn(body: string): readonly number[] {
  const numbers = new Set<number>();
  for (const line of body.split('\n')) {
    for (const found of (dependsPart(line) ?? '').matchAll(/#(\d+)/gu)) {
      numbers.add(Number(found[1]));
    }
  }
  return [...numbers];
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

function blocked(issue: Issue, state: string, open: ReadonlyMap<number, Issue>): boolean {
  return dependsOn(issue.body).some((number) => {
    const other = open.get(number);
    if (other === undefined) return false;
    return !(AUTHOR_STATES.includes(state) && other.labels.includes(DECISION_LABEL));
  });
}

function pullsByIssue(board: Board): ReadonlyMap<number, PullRequest> {
  const pulls = new Map<number, PullRequest>();
  for (const pull of board.pulls) {
    const issue = issueOfPull(pull);
    if (issue !== undefined && !pulls.has(issue)) pulls.set(issue, pull);
  }
  return pulls;
}

function dependentCounts(board: Board): ReadonlyMap<number, number> {
  const counts = new Map<number, number>();
  for (const number of board.issues.flatMap((issue) => dependsOn(issue.body))) {
    counts.set(number, (counts.get(number) ?? 0) + 1);
  }
  return counts;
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

export function candidates(board: Board, worker: Worker): readonly Candidate[] {
  const open = new Map(board.issues.map((issue) => [issue.number, issue]));
  const pulls = pullsByIssue(board);
  const dependents = dependentCounts(board);
  const found: Candidate[] = [];
  for (const issue of board.issues) {
    const state = stateOf(issue);
    if (!takes(issue, state, worker) || blocked(issue, state, open)) continue;
    found.push({
      issue,
      state,
      priority: priorityOf(issue),
      pull: pulls.get(issue.number),
      dependents: dependents.get(issue.number) ?? 0,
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
  if (!board.claimRefs.has(ref)) return 'free';
  const claim = newest(markers, 'CLAIM', candidate.state);
  const released = newest(markers, 'RELEASED', candidate.state);
  const lease = Date.parse(claim?.fields.get('lease-until') ?? '');
  const live =
    claim !== undefined &&
    (released === undefined || claim.createdAt > released.createdAt) &&
    lease > board.now;
  if (!live) return 'stale';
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

function pickOf(
  candidate: Candidate,
  board: Board,
  worker: Worker,
  details: Details,
): Pick | undefined {
  const markers = details
    .comments(candidate.issue.number, candidate.pull?.number)
    .map(markerOf)
    .filter((marker) => marker.word !== '');
  const claim = claimState(candidate, markers, board, worker);
  if (claim === 'live') return undefined;
  if (claim === 'mine') return pickFrom(candidate, OWN_HINT);
  if (reviewRefused(candidate, markers, worker) || testsRefused(candidate, markers, worker))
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
  const listed = candidates(board, worker);
  const claimed = listed.filter((candidate) =>
    board.claimRefs.has(claimRef(candidate.state, candidate.issue.number)),
  );
  const own = claimed
    .map((candidate) => pickOf(candidate, board, worker, details))
    .filter((pick) => pick?.hint === OWN_HINT);
  const picks: Pick[] = own.filter((pick) => pick !== undefined);
  const taken = new Set(picks.map((pick) => pick.number));
  for (const candidate of listed) {
    if (picks.length >= limit) break;
    if (taken.has(candidate.issue.number)) continue;
    const pick = pickOf(candidate, board, worker, details);
    if (pick !== undefined && pick.hint !== OWN_HINT) picks.push(pick);
  }
  return picks.slice(0, limit);
}
