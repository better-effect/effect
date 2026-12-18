import { fieldsOf, firstLineOf, wordsOf } from './marker-fields.ts';
import type { Independence, VendorPolicy, WorkState } from './model.ts';

export type { Independence, VendorPolicy } from './model.ts';

export type Eligibility =
  | { readonly kind: 'yes'; readonly independence: Independence | null }
  | { readonly kind: 'no'; readonly why: string }
  | { readonly kind: 'unknown'; readonly why: string };
export interface SlotWorker {
  readonly agentId: string;
  readonly model: string;
  readonly vendor: string;
}
export interface EligibilityComment {
  readonly id: number;
  readonly createdAt: string;
  readonly body: string;
}
export interface EligibilitySnapshot {
  readonly labels: readonly string[];
  readonly body: string;
  readonly headSha: string | undefined;
  readonly issueComments: readonly EligibilityComment[];
  readonly pullComments: readonly EligibilityComment[];
  readonly reviews: readonly EligibilityComment[];
}
export type ReviewStage = 'plan-review' | 'red-review' | 'code-review';
export type Artifact = 'plan' | 'tests' | 'code';
export type MarkerWord =
  | 'PLAN READY'
  | 'VERIFIED'
  | 'RED READY'
  | 'GREEN READY'
  | 'DISPUTE ACCEPTED'
  | 'REVIEW GRANT'
  | 'CLAIM'
  | 'VERDICT';
export interface ItemMarker {
  readonly id: number;
  readonly createdAt: string;
  readonly word: MarkerWord;
  readonly fields: ReadonlyMap<string, string>;
  readonly lines: readonly string[];
}
export interface Verdict {
  readonly id: number;
  readonly createdAt: string;
  readonly approved: boolean;
  readonly stage: ReviewStage | undefined;
  readonly reviewer: string | undefined;
  readonly independence: Independence | undefined;
  readonly sha: string | undefined;
}
export type Contributors =
  | { readonly kind: 'ok'; readonly ids: ReadonlySet<string> }
  | { readonly kind: 'unknown'; readonly why: string };

export const LATE_REVIEW_ROUND = 3;
export const AUTHOR_WORDS: Readonly<Record<Artifact, readonly MarkerWord[]>> = Object.freeze({
  plan: Object.freeze<MarkerWord[]>(['PLAN READY', 'VERIFIED']),
  tests: Object.freeze<MarkerWord[]>(['RED READY', 'DISPUTE ACCEPTED']),
  code: Object.freeze<MarkerWord[]>(['GREEN READY']),
});
export const STAGE_OF_WORD: Readonly<Record<string, ReviewStage>> = Object.freeze({
  'PLAN READY': 'plan-review',
  VERIFIED: 'plan-review',
  'RED READY': 'red-review',
  'GREEN READY': 'code-review',
});
const REVIEW_ARTIFACT: Readonly<Record<ReviewStage, Artifact>> = Object.freeze({
  'plan-review': 'plan',
  'red-review': 'tests',
  'code-review': 'code',
});
const REVIEW_OF_STATE: Readonly<Record<string, ReviewStage>> = Object.freeze({
  'plan-review': 'plan-review',
  'red-review': 'red-review',
  'code-review': 'code-review',
});
const WORDS: readonly MarkerWord[] = Object.freeze([
  'PLAN READY',
  'VERIFIED',
  'RED READY',
  'GREEN READY',
  'DISPUTE ACCEPTED',
  'REVIEW GRANT',
  'CLAIM',
]);
const VERDICT_HEAD = 'VERDICT:';
const VERDICT_LINES = 3;
const NO_WORKER = 'author marker without a worker id';

function wordOf(line: string): MarkerWord | undefined {
  if (line.startsWith(VERDICT_HEAD)) return 'VERDICT';
  return WORDS.find((word) => line === word || line.startsWith(`${word} `));
}

function markerOf(comment: EligibilityComment): ItemMarker | undefined {
  const lines = comment.body.split(/\r?\n/u);
  const first = firstLineOf(comment.body);
  const word = wordOf(first);
  if (word === undefined) return undefined;
  const scanned = word === 'VERDICT' ? lines.slice(0, VERDICT_LINES) : [first];
  const fields = fieldsOf(scanned.flatMap((line) => wordsOf(line)));
  return { id: comment.id, createdAt: comment.createdAt, word, fields, lines };
}

function timeOf(createdAt: string): number {
  const time = Date.parse(createdAt);
  return Number.isNaN(time) ? 0 : time;
}

export function itemMarkers(s: EligibilitySnapshot): readonly ItemMarker[] {
  const found = [...s.issueComments, ...s.pullComments, ...s.reviews].flatMap((comment) => {
    const marker = markerOf(comment);
    return marker === undefined ? [] : [marker];
  });
  return found.toSorted((a, b) => {
    const gap = timeOf(a.createdAt) - timeOf(b.createdAt);
    return gap === 0 ? a.id - b.id : gap;
  });
}

function planClaimBefore(m: readonly ItemMarker[], marker: ItemMarker): ItemMarker | undefined {
  const at = m.indexOf(marker);
  return m
    .slice(0, Math.max(at, 0))
    .findLast((earlier) => earlier.word === 'CLAIM' && earlier.fields.get('stage') === 'plan');
}

function workerOf(marker: ItemMarker, key: string): string | undefined {
  return marker.fields.get(key) ?? marker.fields.get('worker');
}

export function contributorsOf(m: readonly ItemMarker[], artifact: Artifact): Contributors {
  const ids = new Set<string>();
  for (const marker of m.filter((each) => AUTHOR_WORDS[artifact].includes(each.word))) {
    const claim = marker.word === 'VERIFIED' ? planClaimBefore(m, marker) : undefined;
    if (marker.word === 'VERIFIED' && claim === undefined) {
      return { kind: 'unknown', why: 'VERIFIED with no plan claim' };
    }
    const id = claim === undefined ? workerOf(marker, 'planner') : claim.fields.get('worker');
    if (id === undefined) return { kind: 'unknown', why: NO_WORKER };
    ids.add(id);
  }
  return { kind: 'ok', ids };
}

function newestAuthor(m: readonly ItemMarker[], artifact: Artifact): ItemMarker | undefined {
  return m.findLast((marker) => AUTHOR_WORDS[artifact].includes(marker.word));
}

export function authorModelOf(m: readonly ItemMarker[], artifact: Artifact): string | undefined {
  const marker = newestAuthor(m, artifact);
  if (marker === undefined) return undefined;
  if (marker.word !== 'VERIFIED') return marker.fields.get('model');
  return planClaimBefore(m, marker)?.fields.get('model');
}

function isStage(text: string | undefined): text is ReviewStage {
  return text === 'plan-review' || text === 'red-review' || text === 'code-review';
}

function isIndependence(text: string | undefined): text is Independence {
  return text === 'cross-vendor' || text === 'same-vendor' || text === 'granted';
}

function stageBefore(m: readonly ItemMarker[], verdict: ItemMarker): ReviewStage | undefined {
  const named = verdict.fields.get('stage');
  if (isStage(named)) return named;
  const at = m.indexOf(verdict);
  const author = m.slice(0, Math.max(at, 0)).findLast((marker) => marker.word in STAGE_OF_WORD);
  return author === undefined ? undefined : STAGE_OF_WORD[author.word];
}

function reviewerBefore(
  m: readonly ItemMarker[],
  verdict: ItemMarker,
  stage: ReviewStage | undefined,
): string | undefined {
  const named = verdict.fields.get('reviewer');
  if (named !== undefined) return named;
  if (stage === undefined) return undefined;
  const at = m.indexOf(verdict);
  const claim = m
    .slice(0, Math.max(at, 0))
    .findLast((marker) => marker.word === 'CLAIM' && marker.fields.get('stage') === stage);
  return claim?.fields.get('worker');
}

export function verdictsOf(m: readonly ItemMarker[]): readonly Verdict[] {
  return m
    .filter((marker) => marker.word === 'VERDICT')
    .flatMap((marker) => {
      const head = marker.lines[0] ?? '';
      const approved = head.includes('APPROVED') && !head.includes('CHANGES_REQUESTED');
      if (!approved && !head.includes('CHANGES_REQUESTED')) return [];
      const stage = stageBefore(m, marker);
      const level = marker.fields.get('independence');
      return [
        {
          id: marker.id,
          createdAt: marker.createdAt,
          approved,
          stage,
          reviewer: reviewerBefore(m, marker, stage),
          independence: isIndependence(level) ? level : undefined,
          sha: marker.fields.get('sha'),
        },
      ];
    });
}

export function roundOf(verdicts: readonly Verdict[], stage: ReviewStage): number {
  return verdicts.filter((verdict) => verdict.stage === stage).length + 1;
}

export function grantFor(
  m: readonly ItemMarker[],
  input: {
    readonly stage: ReviewStage;
    readonly head: string;
    readonly agentId: string;
    readonly barred: ReadonlySet<string>;
  },
): ItemMarker | undefined {
  return m.findLast((marker) => {
    if (marker.word !== 'REVIEW GRANT') return false;
    const { fields } = marker;
    const by = fields.get('by');
    return (
      fields.get('stage') === input.stage &&
      fields.get('head') === input.head &&
      fields.get('reviewer') === input.agentId &&
      by !== undefined &&
      !input.barred.has(by)
    );
  });
}

export function askerVendorOf(body: string): string | undefined {
  const named = new Set<string>();
  for (const found of body.matchAll(/^Asker-vendor:[ \t]*(\S.*?)[ \t]*\r?$/gmu))
    named.add((found[1] ?? '').toLowerCase());
  const [only] = named;
  return named.size === 1 && only !== undefined && only !== '' ? only : undefined;
}

function decideEligibility(s: EligibilitySnapshot, worker: SlotWorker): Eligibility {
  const asker = askerVendorOf(s.body);
  const own = worker.vendor.toLowerCase();
  if (asker === undefined) return { kind: 'no', why: 'asker vendor unknown' };
  if (asker === own) return { kind: 'no', why: 'asker vendor' };
  if (s.labels.some((label) => label.toLowerCase() === `picked-by:${own}`)) {
    return { kind: 'no', why: 'vendor represented' };
  }
  return { kind: 'yes', independence: null };
}

function wroteFindings(verdicts: readonly Verdict[], agentID: string): Eligibility | undefined {
  const requested = verdicts.filter((verdict) => !verdict.approved);
  if (requested.some((verdict) => verdict.reviewer === agentID)) {
    return { kind: 'no', why: 'wrote findings' };
  }
  if (requested.some((verdict) => verdict.reviewer === undefined)) {
    return { kind: 'unknown', why: 'findings with no reviewer' };
  }
  return undefined;
}

function authorEligibility(
  m: readonly ItemMarker[],
  worker: SlotWorker,
  state: WorkState,
): Eligibility {
  const found = wroteFindings(verdictsOf(m), worker.agentId);
  if (found !== undefined) return found;
  if (state !== 'green') return { kind: 'yes', independence: null };
  const tests = contributorsOf(m, 'tests');
  if (tests.kind === 'unknown') return tests;
  return tests.ids.has(worker.agentId)
    ? { kind: 'no', why: 'contributor of the tests' }
    : { kind: 'yes', independence: null };
}

function headOf(m: readonly ItemMarker[], stage: ReviewStage, sha: string | undefined): string {
  if (stage !== 'plan-review') return sha ?? 'none';
  return `plan-r${String(m.filter((marker) => marker.word === 'PLAN READY').length)}`;
}

function grantUsable(
  m: readonly ItemMarker[],
  stage: ReviewStage,
  head: string,
  barred: ReadonlySet<string>,
  agentID: string,
): boolean {
  const grant = grantFor(m, { stage, head, agentId: agentID, barred });
  if (grant === undefined) return false;
  const author = newestAuthor(m, REVIEW_ARTIFACT[stage]);
  const authorAt = author === undefined ? -1 : m.indexOf(author);
  const better = verdictsOf(m).filter((verdict) => {
    const at = m.findIndex((marker) => marker.id === verdict.id && marker.word === 'VERDICT');
    const onHead = stage === 'plan-review' || verdict.sha === head;
    const level = verdict.independence;
    return (
      verdict.stage === stage &&
      at > authorAt &&
      onHead &&
      (level === 'cross-vendor' || level === 'same-vendor')
    );
  });
  return better.length === 0;
}

function levelOf(input: {
  readonly m: readonly ItemMarker[];
  readonly s: EligibilitySnapshot;
  readonly worker: SlotWorker;
  readonly policy: VendorPolicy;
  readonly stage: ReviewStage;
  readonly authorVendor: string;
  readonly barred: ReadonlySet<string>;
}): Eligibility {
  const { m, worker, policy, stage, authorVendor } = input;
  if (worker.vendor !== authorVendor) return { kind: 'yes', independence: 'cross-vendor' };
  if (policy.sameVendorReviewers.includes(worker.vendor)) {
    return { kind: 'yes', independence: 'same-vendor' };
  }
  const head = headOf(m, stage, input.s.headSha);
  return grantUsable(m, stage, head, input.barred, worker.agentId)
    ? { kind: 'yes', independence: 'granted' }
    : { kind: 'no', why: 'same vendor, no grant' };
}

function lateRound(
  verdicts: readonly Verdict[],
  stage: ReviewStage,
  agentID: string,
): Eligibility | undefined {
  if (roundOf(verdicts, stage) < LATE_REVIEW_ROUND) return undefined;
  const ofStage = verdicts.filter((verdict) => verdict.stage === stage);
  if (ofStage.some((verdict) => verdict.reviewer === agentID)) {
    return { kind: 'no', why: 'reviewed this stage before, round >= 3' };
  }
  return ofStage.some((verdict) => verdict.reviewer === undefined)
    ? { kind: 'unknown', why: 'a verdict of this stage names no reviewer' }
    : undefined;
}

function reviewEligibility(
  s: EligibilitySnapshot,
  worker: SlotWorker,
  stage: ReviewStage,
  policy: VendorPolicy,
): Eligibility {
  const m = itemMarkers(s);
  const artifact = REVIEW_ARTIFACT[stage];
  const contributors = contributorsOf(m, artifact);
  if (contributors.kind === 'unknown') return contributors;
  if (contributors.ids.has(worker.agentId)) return { kind: 'no', why: 'contributor' };
  const late = lateRound(verdictsOf(m), stage, worker.agentId);
  if (late !== undefined) return late;
  const model = authorModelOf(m, artifact);
  if (model === undefined) return { kind: 'unknown', why: 'no author model' };
  const authorVendor = policy.vendorOf(model);
  if (authorVendor === undefined) {
    return { kind: 'no', why: 'author model has no vendor: ask a person' };
  }
  const planVendor = stage === 'plan-review' ? policy.planReviewerOf(authorVendor) : undefined;
  if (planVendor !== undefined && planVendor !== worker.vendor) {
    return { kind: 'no', why: `plan of ${authorVendor} goes to ${planVendor}` };
  }
  const barred = new Set([...contributors.ids, worker.agentId]);
  return levelOf({ m, s, worker, policy, stage, authorVendor, barred });
}

export function mayWork(
  s: EligibilitySnapshot,
  worker: SlotWorker,
  state: WorkState,
  policy: VendorPolicy,
): Eligibility {
  switch (state) {
    case 'merge':
      return { kind: 'yes', independence: null };
    case 'decide':
      return decideEligibility(s, worker);
    case 'plan-review':
    case 'red-review':
    case 'code-review': {
      const stage = REVIEW_OF_STATE[state];
      return stage === undefined
        ? { kind: 'unknown', why: 'unknown review stage' }
        : reviewEligibility(s, worker, stage, policy);
    }
    case 'plan':
    case 'red':
    case 'green':
      return authorEligibility(itemMarkers(s), worker, state);
    default:
      return state satisfies never;
  }
}
