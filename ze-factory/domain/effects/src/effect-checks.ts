import { isRecord } from '@better-effect/kernel/guards';
import type { ResultEffect, Independence, WorkState } from '@better-effect/zf-model';
import { fieldsOf, firstLineOf, wordsOf } from '@better-effect/zf-model';
import {
  approvedVerdict,
  expectedMarkerRound,
  expectedVerdictRound,
  markerKeyOfLine,
  newestOfKey,
} from '@better-effect/zf-process-rules';
import { eventIssueProblem, labelsToCheck } from './effect-event.ts';
import { DECIDED_BY_MODELS } from './effect-labels.ts';
import type {
  ItemMarker,
  MarkerKey,
  MarkerWord,
  ReviewStage,
} from '@better-effect/zf-process-rules';

export type {
  ItemMarker,
  MarkerKey,
  MarkerWord,
  ReviewStage,
} from '@better-effect/zf-process-rules';
export {
  ALWAYS_MARKERS,
  expectedMarkerRound,
  expectedVerdictRound,
  itemMarkersOf,
  MARKER_LINES,
  markerKeyOfLine,
  NEVER_POSTED,
  uncoveredKeys,
} from '@better-effect/zf-process-rules';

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
  readonly unpushed: boolean;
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
  /^decided-by:models$/u,
]);
const LABELS_ALLOWED =
  'priority:P1, priority:P2, priority:P3, scope:<name>, epic:<name>, system-change, kind:decision, stage:decide and decided-by:models';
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

function mismatches(
  fields: ReadonlyMap<string, string>,
  wants: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const problems = Object.entries(wants)
    .map(([name, want]) => mismatch(name, fields.get(name), want))
    .filter((problem) => problem !== undefined);
  return problems.length === 0 ? undefined : problems.join('; ');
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
  const problem = mismatches(fieldsOf(wordsOf(lines[2] ?? '')), {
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
  return mismatches(fields, { round: dispute.fields.get('round'), ...whoOf(f, 'worker') });
}

function checkAcceptedSha(fields: ReadonlyMap<string, string>, f: CheckFacts): string | undefined {
  const sha = fields.get('sha');
  return sha !== undefined && f.runCommits.includes(sha)
    ? undefined
    : 'sha= must be a commit of this run';
}

function checkFrozen(fields: ReadonlyMap<string, string>, f: CheckFacts): string | undefined {
  const verdict = approvedVerdict(f.markers, 'red-review');
  return mismatches(fields, { sha: verdict?.fields.get('sha'), verdict: verdict?.url });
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
  mismatches(fields, roundWants(f, 'RED READY', 'worker', f.pushedHead ?? f.remoteHead)) ??
  (fields.has('no-verify') && !f.labels.includes('system-change')
    ? 'no-verify= only goes with system-change'
    : undefined);

const checkImplementation: FieldCheck = (fields, f) =>
  f.prDraft === false
    ? mismatches(fields, roundWants(f, 'GREEN READY', 'worker', f.pushedHead ?? f.remoteHead))
    : 'the PR must be ready for review before GREEN READY';

const checkTestsCarried: FieldCheck = (fields, f) => {
  const ready = newestOfKey(f.markers, 'tests-ready');
  return mismatches(fields, {
    sha: ready?.fields.get('sha'),
    model: ready?.fields.get('model'),
  });
};

function scratchListOf(f: CheckFacts): string {
  return f.scratchBases.length === 0 ? 'none' : f.scratchBases.join(', ');
}

const FIELD_CHECKS: Readonly<Partial<Record<MarkerKey, FieldCheck>>> = Object.freeze({
  'plan-ready': (fields, f) =>
    mismatches(fields, {
      round: String(expectedMarkerRound(f.markers, 'PLAN READY')),
      sha: undefined,
      'origin-main': undefined,
      planner: f.agentId,
      model: f.model,
    }),
  'tests-ready': checkTestsReady,
  'implementation-ready': checkImplementation,
  dispute: (fields, f) =>
    mismatches(fields, {
      round: String(expectedMarkerRound(f.markers, 'DISPUTE')),
      ...whoOf(f, 'worker'),
    }),
  verified: (fields, f) =>
    [f.mainSha, ...f.scratchBases].includes(fields.get('sha') ?? '')
      ? undefined
      : `sha= must be the sha of main (${f.mainSha}) or of a scratch base (${scratchListOf(f)})`,
  'dispute-accepted': (fields, f) => checkDisputeAnswer(fields, f) ?? checkAcceptedSha(fields, f),
  'dispute-rejected': checkDisputeAnswer,
  'frozen-line-missing': checkFrozen,
  'tests-carried': checkTestsCarried,
  queued: checkQueued,
  'ready-for-owner-merge': checkQueued,
  pick: (fields, f) => mismatches(fields, { vendor: f.vendor, model: f.model, run: f.runId }),
});

function checkQueued(fields: ReadonlyMap<string, string>, f: CheckFacts): string | undefined {
  return mismatches(fields, {
    sha: f.prHead ?? approvedVerdict(f.markers, 'code-review')?.fields.get('sha'),
  });
}

export function checkMarkerLine(marker: MarkerKey, body: string): string | undefined {
  const key = markerKeyOfLine(firstLineOf(body));
  if (marker === 'none') return key === undefined ? undefined : NONE_REASON;
  if (key === 'never') return 'claim, released and trace markers are the agent-director only';
  return key === marker ? undefined : `the first line is not a ${marker} marker`;
}

export function checkMarkerBody(
  marker: MarkerKey,
  body: string,
  f: CheckFacts,
): string | undefined {
  const first = firstLineOf(body);
  const line = checkMarkerLine(marker, body);
  if (line !== undefined || marker === 'none') return line;
  if (marker === 'verdict-approved' || marker === 'verdict-changes-requested') {
    return checkVerdict(body, f);
  }
  return FIELD_CHECKS[marker]?.(fieldsOf(wordsOf(first)), f);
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

export interface AskerCheck {
  readonly vendor: string;
  readonly body: string;
}

function askerProblem(asker: AskerCheck): string | undefined {
  const named = [...asker.body.matchAll(/^Asker-vendor:[ \t]*(\S.*?)[ \t]*\r?$/gmu)].map(
    (found) => found[1] ?? '',
  );
  const wanted = asker.vendor.toLowerCase();
  if (named.length > 0 && named.every((name) => name.toLowerCase() === wanted)) return undefined;
  const found =
    named.length === 0 ? 'it holds no such line' : `it names ${[...new Set(named)].join(', ')}`;
  return `the body of a decision issue needs your vendor on a line of its own, with no heading mark, list mark or bold text, and ${found}. Without it no model may pick. Write exactly this line into the body file: \`Asker-vendor: ${asker.vendor}\``;
}

export function checkNewIssue(
  e: Extract<ResultEffect, { kind: 'file-issue' }>,
  openTitles: readonly string[],
  asker?: AskerCheck,
): string | undefined {
  if (openTitles.includes(e.title)) return `an open issue has the title ${e.title}`;
  if (e.labels.some((label) => label.includes(',')))
    return 'a label holds a comma: give one label name in each entry of labels';
  const bad = labelsToCheck(e).find((label) => !LABEL_SHAPES.some((shape) => shape.test(label)));
  if (bad !== undefined)
    return `${bad} is not a label of a new issue. A new issue takes only ${LABELS_ALLOWED}`;
  if (e.labels.includes('stage:decide') !== e.labels.includes('kind:decision'))
    return 'stage:decide goes with kind:decision only';
  if (e.labels.includes(DECIDED_BY_MODELS) && !e.labels.includes('kind:decision'))
    return `${DECIDED_BY_MODELS} goes with kind:decision only`;
  const eventProblem = eventIssueProblem(e);
  if (eventProblem !== undefined) return eventProblem;
  return asker !== undefined && e.labels.includes('stage:decide') ? askerProblem(asker) : undefined;
}
