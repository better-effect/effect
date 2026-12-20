import { isRecord } from '@better-effect/kernel/guards';
import type { ResultEffect } from '@better-effect/zf-model/internal/documents.ts';
import { fieldsOf, firstLineOf, wordsOf } from '@better-effect/zf-model/internal/marker-fields.ts';
import {
  approvedVerdict,
  expectedMarkerRound,
  expectedVerdictRound,
  markerKeyOf,
  newestOfKey,
} from '@better-effect/zf-process-rules/internal/marker-keys.ts';
import type {
  ItemMarker,
  MarkerKey,
  MarkerWord,
  ReviewStage,
} from '@better-effect/zf-process-rules/internal/marker-keys.ts';
import type { Independence, WorkState } from '@better-effect/zf-model/internal/model.ts';

export type {
  ItemMarker,
  MarkerKey,
  MarkerWord,
  ReviewStage,
} from '@better-effect/zf-process-rules/internal/marker-keys.ts';
export {
  ALWAYS_MARKERS,
  expectedMarkerRound,
  expectedVerdictRound,
  itemMarkersOf,
  MARKER_LINES,
  markerKeyOf,
  NEVER_POSTED,
  uncoveredKeys,
} from '@better-effect/zf-process-rules/internal/marker-keys.ts';

export interface CheckFacts {
  readonly state: WorkState;
  readonly issue: number;
  readonly agentId: string;
  readonly model: string;
  readonly vendor: string;
  readonly runId: string;
  readonly pushedHead: string | undefined;
  readonly remoteHead: string | undefined;
  readonly runCommits: readonly string[];
  readonly mainSha: string;
  readonly scratchBases: readonly string[];
  readonly prHead: string | undefined;
  readonly prBody: string | undefined;
  readonly prDraft: boolean | undefined;
  readonly labels: readonly string[];
  readonly markers: readonly ItemMarker[];
  readonly independence: Independence | null;
  readonly grantUrl: string | undefined;
  readonly authorModel: string | undefined;
}

const REVIEW_STAGES: readonly string[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);
const NONE_REASON = 'a none comment must not start with a marker word';
const LABEL_SHAPES: readonly Readonly<RegExp>[] = Object.freeze([
  /^priority:(?:P1|P2|P3)$/u,
  /^scope:.+$/u,
  /^epic:.+$/u,
  /^system-change$/u,
  /^kind:decision$/u,
  /^stage:decide$/u,
]);
const STATUS_TEXT: Readonly<RegExp> = Object.freeze(
  /^(APPROVED|NOT READY|CHANGES REQUESTED) round (\d+) by (\S+)$/u,
);

function mismatch(
  name: string,
  got: string | undefined,
  want: string | undefined,
): string | undefined {
  return got === want
    ? undefined
    : `${name}= must be ${want ?? 'absent'}, it is ${got ?? 'absent'}`;
}

function firstMismatch(
  fields: ReadonlyMap<string, string>,
  wants: Readonly<Record<string, string | undefined>>,
): string | undefined {
  for (const [name, want] of Object.entries(wants)) {
    const problem = mismatch(name, fields.get(name), want);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

function whoOf(f: CheckFacts, role: string): Record<string, string> {
  return { [role]: f.agentId, model: f.model };
}

function verdictShaOf(f: CheckFacts): string | undefined {
  switch (f.state) {
    case 'plan-review':
      return '-';
    case 'red-review':
      return newestOfKey(f.markers, 'tests-ready')?.fields.get('sha');
    case 'code-review':
      return f.prHead;
    case 'plan':
    case 'red':
    case 'green':
    case 'merge':
    case 'decide':
      return undefined;
    default:
      return f.state satisfies never;
  }
}

function isReviewStage(state: WorkState): state is ReviewStage {
  return REVIEW_STAGES.includes(state);
}

function verdictLineProblem(
  f: CheckFacts,
  stage: ReviewStage,
  lines: readonly string[],
): string | undefined {
  const round = String(expectedVerdictRound(f.markers, stage));
  if (lines[1]?.trim() !== `ROUND: ${round}`) {
    return `line 2 must be ROUND: ${round}, it is ${lines[1] ?? 'missing'}`;
  }
  const problem = firstMismatch(fieldsOf(wordsOf(lines[2] ?? '')), {
    stage: f.state,
    round,
    reviewer: f.agentId,
    model: f.model,
    'author-model': f.authorModel,
    independence: f.independence ?? undefined,
    sha: verdictShaOf(f),
  });
  return problem === undefined ? undefined : `line 3: ${problem}`;
}

function checkVerdict(body: string, f: CheckFacts): string | undefined {
  const stage = f.state;
  if (!isReviewStage(stage)) return `a verdict is posted in a review state, not in ${stage}`;
  const problem = verdictLineProblem(f, stage, body.split(/\r?\n/u));
  if (problem !== undefined) return problem;
  const grant = f.grantUrl;
  return f.independence === 'granted' && (grant === undefined || !body.includes(grant))
    ? 'a granted review names the grant link in its body'
    : undefined;
}

function checkDisputeAnswer(
  fields: ReadonlyMap<string, string>,
  f: CheckFacts,
): string | undefined {
  const dispute = newestOfKey(f.markers, 'dispute');
  if (dispute === undefined) return 'no DISPUTE marker is there to answer';
  return firstMismatch(fields, { round: dispute.fields.get('round'), ...whoOf(f, 'worker') });
}

function checkAcceptedSha(fields: ReadonlyMap<string, string>, f: CheckFacts): string | undefined {
  const sha = fields.get('sha');
  return sha !== undefined && f.runCommits.includes(sha)
    ? undefined
    : 'sha= must be a commit of this run';
}

function checkFrozen(fields: ReadonlyMap<string, string>, f: CheckFacts): string | undefined {
  const verdict = approvedVerdict(f.markers, 'red-review');
  return firstMismatch(fields, { sha: verdict?.fields.get('sha'), verdict: verdict?.url });
}

type FieldCheck = (fields: ReadonlyMap<string, string>, f: CheckFacts) => string | undefined;

function roundWants(
  f: CheckFacts,
  word: MarkerWord,
  role: string,
  sha: string | undefined,
): Readonly<Record<string, string | undefined>> {
  return { round: String(expectedMarkerRound(f.markers, word)), ...whoOf(f, role), sha };
}

const checkTestsReady: FieldCheck = (fields, f) =>
  firstMismatch(fields, roundWants(f, 'RED READY', 'worker', f.pushedHead ?? f.remoteHead)) ??
  (fields.has('no-verify') && !f.labels.includes('system-change')
    ? 'no-verify= only goes with system-change'
    : undefined);

const checkImplementation: FieldCheck = (fields, f) =>
  f.prDraft === false
    ? firstMismatch(fields, roundWants(f, 'GREEN READY', 'worker', f.pushedHead ?? f.remoteHead))
    : 'the PR must be ready for review before GREEN READY';

const checkTestsCarried: FieldCheck = (fields, f) => {
  const ready = newestOfKey(f.markers, 'tests-ready');
  return firstMismatch(fields, {
    sha: ready?.fields.get('sha'),
    model: ready?.fields.get('model'),
  });
};

const FIELD_CHECKS: Readonly<Partial<Record<MarkerKey, FieldCheck>>> = Object.freeze({
  'plan-ready': (fields, f) =>
    firstMismatch(fields, {
      round: String(expectedMarkerRound(f.markers, 'PLAN READY')),
      sha: undefined,
      'origin-main': undefined,
      planner: f.agentId,
      model: f.model,
    }),
  'tests-ready': checkTestsReady,
  'implementation-ready': checkImplementation,
  dispute: (fields, f) =>
    firstMismatch(fields, {
      round: String(expectedMarkerRound(f.markers, 'DISPUTE')),
      ...whoOf(f, 'worker'),
    }),
  verified: (fields, f) =>
    [f.mainSha, ...f.scratchBases].includes(fields.get('sha') ?? '')
      ? undefined
      : 'sha= must be the sha of main or of the scratch base',
  'dispute-accepted': (fields, f) => checkDisputeAnswer(fields, f) ?? checkAcceptedSha(fields, f),
  'dispute-rejected': checkDisputeAnswer,
  'frozen-line-missing': checkFrozen,
  'tests-carried': checkTestsCarried,
  queued: checkQueued,
  'ready-for-owner-merge': checkQueued,
  pick: (fields, f) => firstMismatch(fields, { vendor: f.vendor, model: f.model, run: f.runId }),
});

function checkQueued(fields: ReadonlyMap<string, string>, f: CheckFacts): string | undefined {
  return firstMismatch(fields, {
    sha: f.prHead ?? approvedVerdict(f.markers, 'code-review')?.fields.get('sha'),
  });
}

export function checkMarkerBody(
  marker: MarkerKey,
  body: string,
  f: CheckFacts,
): string | undefined {
  const first = firstLineOf(body);
  const key = markerKeyOf(first);
  if (marker === 'none') return key === undefined ? undefined : NONE_REASON;
  if (key === 'never') return 'claim, released and trace markers are the agent-director only';
  if (key !== marker) return `the first line is not a ${marker} marker`;
  if (marker === 'verdict-approved' || marker === 'verdict-changes-requested') {
    return checkVerdict(body, f);
  }
  return FIELD_CHECKS[marker]?.(fieldsOf(wordsOf(first)), f);
}

export function checkLabel(
  kind: 'add-label' | 'remove-label',
  label: string,
  f: CheckFacts,
): string | undefined {
  if (label.startsWith('stage:')) return 'a stage label moves only by swap-state-label';
  if (kind === 'remove-label') return 'no label is removed by a result';
  if (label === 'wait:owner') return undefined;
  return label === `picked-by:${f.vendor}` && f.state === 'decide'
    ? undefined
    : `${label} is not a label a result may add`;
}

function redShaLine(body: string): string | undefined {
  return body.split(/\r?\n/u).find((line) => line.startsWith('RED-SHA:'));
}

function redReviewLineProblem(lines: readonly string[], f: CheckFacts): string | undefined {
  const sha = newestOfKey(f.markers, 'tests-ready')?.fields.get('sha');
  return lines[1] === `RED-SHA: ${sha ?? ''}`
    ? undefined
    : `line 2 must be RED-SHA: ${sha ?? 'the newest RED READY sha'}`;
}

export function checkPrBody(
  body: string,
  f: CheckFacts,
  opening: boolean,
  draft: boolean,
): string | undefined {
  const lines = body.split(/\r?\n/u);
  if (lines[0] !== `Closes #${String(f.issue)}`) return `line 1 must be Closes #${String(f.issue)}`;
  if (opening) {
    return redShaLine(body) !== undefined
      ? 'a new PR body has no RED-SHA line'
      : openingDraftProblem(f, draft);
  }
  if (f.state === 'red-review') return redReviewLineProblem(lines, f);
  return redShaLine(body) === redShaLine(f.prBody ?? '')
    ? undefined
    : 'the RED-SHA line changes only in red review';
}

function openingDraftProblem(f: CheckFacts, draft: boolean): string | undefined {
  return f.state === 'red' && !draft ? 'the PR of a red run opens as a draft' : undefined;
}

function reviewCommentProblem(comment: unknown): string | undefined {
  if (!isRecord(comment)) return 'each comment is an object';
  const { path, line, side, body } = comment;
  return typeof path === 'string' &&
    typeof line === 'number' &&
    Number.isInteger(line) &&
    side === 'RIGHT' &&
    typeof body === 'string'
    ? undefined
    : 'each comment holds path, an integer line, side RIGHT and body';
}

export function checkReviewFile(json: unknown, f: CheckFacts): string | undefined {
  if (!isRecord(json)) return 'the review file is a JSON object';
  if (json['commit_id'] !== f.prHead) return `commit_id must be the head ${f.prHead ?? ''}`;
  if (json['event'] !== 'COMMENT') return 'event must be COMMENT';
  if (typeof json['body'] !== 'string') return 'body must be a string';
  const comments = json['comments'] ?? [];
  if (!Array.isArray(comments)) return 'comments must be a list';
  return comments.map(reviewCommentProblem).find((problem) => problem !== undefined);
}

const STATE_OF_STATUS: Readonly<Record<string, string>> = Object.freeze({
  APPROVED: 'success',
  'NOT READY': 'pending',
  'CHANGES REQUESTED': 'failure',
});

export function checkVerdictStatus(
  e: Extract<ResultEffect, { kind: 'verdict-status' }>,
  approved: boolean | undefined,
  round: number,
  f: CheckFacts,
): string | undefined {
  if (f.state !== 'code-review') return 'the verdict status is set in code review';
  if (approved === undefined) return 'a verdict comment must come before the verdict status';
  const match = STATUS_TEXT.exec(e.description);
  if (match === null) {
    return 'the description is <APPROVED|NOT READY|CHANGES REQUESTED> round <n> by <model>';
  }
  const word = match[1] ?? '';
  if (match[2] !== String(round) || match[3] !== f.model) {
    return `the description must name round ${String(round)} by ${f.model}`;
  }
  if ((word === 'CHANGES REQUESTED') === approved || STATE_OF_STATUS[word] !== e.state) {
    return `${e.state} does not go with ${word} after ${approved ? 'an approving' : 'a changes-requested'} verdict`;
  }
  return undefined;
}

export function checkCloseComment(
  e: Extract<ResultEffect, { kind: 'close-issue' }>,
  verdictIndex: number | undefined,
): string | undefined {
  if (verdictIndex === undefined) return 'no approving verdict comment is in the list';
  const word = e.reason === 'completed' ? 'Verified' : 'Not needed';
  return e.comment === `${word}: {{url:${String(verdictIndex)}}}`
    ? undefined
    : `the comment must be "${word}: {{url:${String(verdictIndex)}}}"`;
}

export function checkNewIssue(
  e: Extract<ResultEffect, { kind: 'file-issue' }>,
  openTitles: readonly string[],
): string | undefined {
  if (openTitles.includes(e.title)) return `an open issue has the title ${e.title}`;
  const bad = e.labels.find((label) => !LABEL_SHAPES.some((shape) => shape.test(label)));
  if (bad !== undefined) return `${bad} is not a label of a new issue`;
  return e.labels.includes('stage:decide') === e.labels.includes('kind:decision')
    ? undefined
    : 'stage:decide goes with kind:decision only';
}

export interface LedgerRefs {
  readonly issues: ReadonlyMap<string, number>;
  readonly urls: ReadonlyMap<number, string>;
}

function placeholderValue(kind: string, name: string, ids: LedgerRefs): string | undefined {
  if (kind === 'url') return ids.urls.get(Number(name));
  const number = ids.issues.get(name);
  return number === undefined ? undefined : `#${String(number)}`;
}

export function resolvePlaceholders(
  text: string,
  ids: LedgerRefs,
): { readonly text: string } | { readonly unresolved: readonly string[] } {
  const unresolved: string[] = [];
  const replaced = text.replaceAll(
    /\{\{(issue|url):([a-z0-9-]+)\}\}/gu,
    (whole, kind: string, name: string) => {
      const value = placeholderValue(kind, name, ids);
      if (value === undefined) unresolved.push(whole);
      return value ?? whole;
    },
  );
  return unresolved.length === 0 ? { text: replaced } : { unresolved };
}
