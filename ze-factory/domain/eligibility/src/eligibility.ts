import { fieldsOf, firstLineOf, isIndependence, wordsOf } from '@better-effect/zf-model';
import type { VendorPolicy, WorkState } from '@better-effect/zf-model';
import { reviewsOwnVendor } from '@better-effect/tools-pick';

export type { Independence, VendorPolicy } from '@better-effect/zf-model';
export type {
  Eligibility,
  SlotWorker,
  EligibilityComment,
  EligibilitySnapshot,
  ReviewStage,
  Artifact,
  MarkerWord,
  ItemMarker,
  Verdict,
  Contributors,
} from './eligibility-types.ts';
import type {
  Eligibility,
  SlotWorker,
  EligibilityComment,
  EligibilitySnapshot,
  ReviewStage,
  Artifact,
  MarkerWord,
  ItemMarker,
  Verdict,
} from './eligibility-types.ts';
import { refused } from './eligibility-types.ts';
import { decideEligibility } from './decide-eligibility.ts';

export { askerVendorOf } from './decide-eligibility.ts';

import {
  AUTHOR_WORDS,
  contributorsOf,
  knownContributors,
  leaseBefore,
  planClaimBefore,
} from './contributors.ts';

export { AUTHOR_WORDS, contributorsOf } from './contributors.ts';
export const LATE_REVIEW_ROUND = 3;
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
  'RELEASED',
]);
const VERDICT_HEAD = 'VERDICT:';
const VERDICT_LINES = 3;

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

function newestAuthor(m: readonly ItemMarker[], artifact: Artifact): ItemMarker | undefined {
  return m.findLast((marker) => AUTHOR_WORDS[artifact].includes(marker.word));
}

export function authorModelOf(m: readonly ItemMarker[], artifact: Artifact): string | undefined {
  const marker = newestAuthor(m, artifact);
  if (marker === undefined) return undefined;
  if (marker.word !== 'VERIFIED') {
    return marker.fields.get('model') ?? leaseBefore(m, marker, artifact)?.fields.get('model');
  }
  return planClaimBefore(m, marker)?.fields.get('model');
}

function isStage(text: string | undefined): text is ReviewStage {
  return text === 'plan-review' || text === 'red-review' || text === 'code-review';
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

function counted(verdicts: readonly Verdict[], policy: VendorPolicy): readonly Verdict[] {
  return verdicts.filter(
    (verdict) => verdict.independence !== 'waived' || policy.unknownAuthorsAllowed === true,
  );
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

function wroteFindings(verdicts: readonly Verdict[], agentID: string): Eligibility | undefined {
  const requested = verdicts.filter((verdict) => !verdict.approved);
  if (requested.some((verdict) => verdict.reviewer === agentID)) {
    return refused('not-pickable', 'wrote findings');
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
  policy: VendorPolicy,
): Eligibility {
  const found = wroteFindings(counted(verdictsOf(m), policy), worker.agentId);
  if (found !== undefined) return found;
  if (state !== 'green') return { kind: 'yes', independence: null };
  const tests = contributorsOf(m, 'tests');
  if (tests.kind === 'unknown') return { kind: 'unknown', why: tests.why };
  return tests.ids.has(worker.agentId)
    ? refused('not-pickable', 'contributor of the tests')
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
  readonly workVendor: string | undefined;
  readonly barred: ReadonlySet<string>;
}): Eligibility {
  const { m, worker, policy, stage, authorVendor } = input;
  if (worker.vendor !== authorVendor && worker.vendor !== input.workVendor) {
    return { kind: 'yes', independence: 'cross-vendor' };
  }
  if (reviewsOwnVendor(policy.sameVendorReviewers, worker.vendor)) {
    return { kind: 'yes', independence: 'same-vendor' };
  }
  const head = headOf(m, stage, input.s.headSha);
  if (grantUsable(m, stage, head, input.barred, worker.agentId)) {
    return { kind: 'yes', independence: 'granted' };
  }
  return policy.unknownAuthorsAllowed === true
    ? { kind: 'yes', independence: 'waived' }
    : refused('vendor-rule', 'same vendor, no grant');
}

function lateRound(
  verdicts: readonly Verdict[],
  stage: ReviewStage,
  agentID: string,
): Eligibility | undefined {
  if (roundOf(verdicts, stage) < LATE_REVIEW_ROUND) return undefined;
  const ofStage = verdicts.filter((verdict) => verdict.stage === stage);
  if (ofStage.some((verdict) => verdict.reviewer === agentID)) {
    return refused('not-pickable', 'reviewed this stage before, round >= 3');
  }
  return ofStage.some((verdict) => verdict.reviewer === undefined)
    ? { kind: 'unknown', why: 'a verdict of this stage names no reviewer' }
    : undefined;
}

function workVendorOf(
  s: EligibilitySnapshot,
  stage: ReviewStage,
  policy: VendorPolicy,
): string | undefined {
  return stage === 'plan-review' || s.workModel === undefined
    ? undefined
    : policy.vendorOf(s.workModel);
}

function noAuthorModel(input: {
  readonly m: readonly ItemMarker[];
  readonly s: EligibilitySnapshot;
  readonly worker: SlotWorker;
  readonly policy: VendorPolicy;
  readonly stage: ReviewStage;
  readonly barred: ReadonlySet<string>;
}): Eligibility {
  const { m, s, worker, policy, stage, barred } = input;
  const artifact = REVIEW_ARTIFACT[stage];
  if (policy.unknownAuthorsAllowed !== true || newestAuthor(m, artifact) === undefined) {
    return { kind: 'unknown', why: 'no author model' };
  }
  const head = headOf(m, stage, s.headSha);
  return grantUsable(m, stage, head, barred, worker.agentId)
    ? { kind: 'yes', independence: 'granted' }
    : { kind: 'yes', independence: 'waived' };
}

function downgraded(answer: Eligibility): Eligibility {
  return answer.kind === 'yes' &&
    (answer.independence === 'cross-vendor' || answer.independence === 'same-vendor')
    ? { kind: 'yes', independence: 'waived' }
    : answer;
}

function planMismatch(
  stage: ReviewStage,
  worker: SlotWorker,
  authorVendor: string,
  policy: VendorPolicy,
): Eligibility | undefined {
  const planVendor = stage === 'plan-review' ? policy.planReviewerOf(authorVendor) : undefined;
  if (planVendor === undefined || planVendor === worker.vendor) return undefined;
  return policy.unknownAuthorsAllowed === true
    ? { kind: 'yes', independence: 'waived' }
    : refused('vendor-rule', `plan of ${authorVendor} goes to ${planVendor}`);
}

function reviewEligibility(
  s: EligibilitySnapshot,
  worker: SlotWorker,
  stage: ReviewStage,
  policy: VendorPolicy,
): Eligibility {
  const m = itemMarkers(s);
  const artifact = REVIEW_ARTIFACT[stage];
  const contributors = knownContributors(m, artifact, policy);
  if (contributors.kind === 'unknown') return { kind: 'unknown', why: contributors.why };
  if (contributors.ids.has(worker.agentId)) return refused('not-pickable', 'contributor');
  const late = lateRound(counted(verdictsOf(m), policy), stage, worker.agentId);
  if (late !== undefined) return late;
  const model = authorModelOf(m, artifact);
  const barred = new Set([...contributors.ids, worker.agentId]);
  if (model === undefined) return noAuthorModel({ m, s, worker, policy, stage, barred });
  const authorVendor = policy.vendorOf(model);
  if (authorVendor === undefined) {
    return refused('unknown', 'author model has no vendor: ask a person');
  }
  const mismatch = planMismatch(stage, worker, authorVendor, policy);
  if (mismatch !== undefined) return mismatch;
  const workVendor = workVendorOf(s, stage, policy);
  const level = levelOf({ m, s, worker, policy, stage, authorVendor, workVendor, barred });
  return contributors.dropped ? downgraded(level) : level;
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
      return authorEligibility(itemMarkers(s), worker, state, policy);
    default:
      return state satisfies never;
  }
}
