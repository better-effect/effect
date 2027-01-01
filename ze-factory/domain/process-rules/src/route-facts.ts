import { firstLineOf, oldestFirst } from '@better-effect/zf-model';
import type { ItemSnapshot, TrackerComment, WorkState } from '@better-effect/zf-model';
import { ANSWER_START } from './marker-keys.ts';
import type { ReviewStage } from './marker-keys.ts';
import { endedSinceOf } from './stage-since.ts';

export interface ProcessLayout {
  readonly folder: string;
  readonly entry: string;
}
export interface MarkerText {
  readonly key: string;
  readonly prefix: string;
}
export interface Marker {
  readonly key: string;
  readonly firstLine: string;
  readonly body: string;
  readonly url: string;
  readonly createdAt: string;
  readonly id: number;
  readonly on: 'issue' | 'pr';
  readonly kind: 'comment' | 'review';
}
export interface VerdictFields {
  readonly approved: boolean;
  readonly round: number | undefined;
  readonly stage: ReviewStage | undefined;
  readonly sha: string | undefined;
  readonly reviewer: string | undefined;
}
export type Frozen =
  | { readonly kind: 'none' }
  | { readonly kind: 'frozen'; readonly sha: string; readonly verdictUrl: string }
  | { readonly kind: 'no-authority'; readonly sha: string };
export type PullEnd = 'closed-unmerged' | 'merged-open';
export type DecisionMarker = 'QUESTION' | 'ANSWER' | 'MODELS DISAGREE' | 'DECIDED BY MODELS';

export const SKIPPED_KEYS: readonly string[] = Object.freeze(['claim', 'released', 'trace']);
export const NOT_COMMENT_KEYS: readonly string[] = Object.freeze([
  'finding-fix',
  'finding-decision',
  'finding-follow-up',
  'tests-frozen-a-line-in-the-pr-body',
  'naming-key-the-first-line-of-the-issue-body',
  'naming-follow-up-a-line-in-the-issue-body',
]);
export const QUESTION_HEADING: Readonly<RegExp> = Object.freeze(/^## Q\d+:/u);
export const DECISION_MARKER: Readonly<RegExp> = Object.freeze(
  /^(QUESTION|MODELS DISAGREE|DECIDED BY MODELS)/u,
);
export const FROZEN_LINE: Readonly<RegExp> = Object.freeze(/^RED-SHA:\s*([0-9a-f]{7,40})\s*$/mu);

const CODE_SPAN: Readonly<RegExp> = Object.freeze(/`([^`]+)`/u);
const PREFIX_END: Readonly<RegExp> = Object.freeze(/[\s:#=]+$/u);
const ROUND_LINE: Readonly<RegExp> = Object.freeze(/^ROUND:[ \t]*(\d+)[ \t]*$/mu);
const ROUND_FIELD: Readonly<RegExp> = Object.freeze(/\bround=(\d+)/u);
const VERDICT_PREFIX = 'VERDICT: ';
const VERDICT_KEYS: readonly string[] = Object.freeze([
  'verdict-approved',
  'verdict-changes-requested',
]);
const STAGE_OF_AUTHOR: Readonly<Record<string, ReviewStage>> = Object.freeze({
  'plan-ready': 'plan-review',
  verified: 'plan-review',
  'tests-ready': 'red-review',
  'implementation-ready': 'code-review',
});
const COUNTED_AUTHOR: Readonly<Record<string, string>> = Object.freeze({
  plan: 'plan-ready',
  red: 'tests-ready',
  green: 'implementation-ready',
});
const STAGE_OF_STATE: Readonly<Record<string, ReviewStage>> = Object.freeze({
  'plan-review': 'plan-review',
  'red-review': 'red-review',
  'code-review': 'code-review',
});

function prefixOf(description: string): string | undefined {
  const span = CODE_SPAN.exec(description)?.[1];
  if (span === undefined) return undefined;
  const words: string[] = [];
  const end = span.includes('<') ? span.indexOf('<') : span.length;
  for (const word of span.slice(0, end).split(/\s+/u)) {
    if (word === '' || word.includes('=')) break;
    words.push(word);
  }
  const prefix = words.join(' ').replace(PREFIX_END, '');
  return prefix === '' ? undefined : prefix;
}

export function markerPrefixesOf(texts: ReadonlyMap<string, string>): readonly MarkerText[] {
  const found: MarkerText[] = [];
  for (const [key, description] of texts) {
    if (NOT_COMMENT_KEYS.includes(key)) continue;
    const prefix = prefixOf(description);
    if (prefix !== undefined) found.push({ key, prefix });
  }
  return found;
}

function fixedKeyOf(firstLine: string): string | undefined {
  if (QUESTION_HEADING.test(firstLine)) return 'question';
  return ANSWER_START.test(firstLine) ? 'answer' : undefined;
}

export function markerKeyOf(texts: readonly MarkerText[], firstLine: string): string | undefined {
  const fixed = fixedKeyOf(firstLine);
  if (fixed !== undefined) return fixed;
  let best: MarkerText | undefined;
  for (const text of texts) {
    if (!firstLine.startsWith(text.prefix)) continue;
    const next = firstLine.charAt(text.prefix.length);
    if (next !== '' && next !== ' ' && next !== ':') continue;
    if (best === undefined || text.prefix.length > best.prefix.length) best = text;
  }
  return best?.key;
}

function timeOf(marker: { readonly createdAt: string }): number {
  const time = Date.parse(marker.createdAt);
  return Number.isNaN(time) ? 0 : time;
}

function markerOf(
  texts: readonly MarkerText[],
  source: {
    readonly body: string;
    readonly url: string;
    readonly createdAt: string;
    readonly id: number;
  },
  place: Pick<Marker, 'on' | 'kind'>,
): Marker | undefined {
  const firstLine = firstLineOf(source.body);
  const key = markerKeyOf(texts, firstLine);
  return key === undefined
    ? undefined
    : {
        key,
        firstLine,
        body: source.body,
        url: source.url,
        createdAt: source.createdAt,
        id: source.id,
        ...place,
      };
}

export function commentMarkersOf(
  texts: readonly MarkerText[],
  comments: readonly TrackerComment[],
): readonly Marker[] {
  return comments
    .flatMap((comment) => markerOf(texts, comment, { on: 'issue', kind: 'comment' }) ?? [])
    .toSorted(oldestFirst);
}

export function markersOf(texts: readonly MarkerText[], snapshot: ItemSnapshot): readonly Marker[] {
  const found: Marker[] = [];
  const add = (marker: Marker | undefined): void => {
    if (marker !== undefined) found.push(marker);
  };
  for (const comment of snapshot.issueComments) {
    add(markerOf(texts, comment, { on: 'issue', kind: 'comment' }));
  }
  for (const comment of snapshot.pullComments) {
    add(markerOf(texts, comment, { on: 'pr', kind: 'comment' }));
  }
  for (const review of snapshot.pull?.reviews ?? []) {
    add(
      markerOf(texts, { ...review, createdAt: review.submittedAt }, { on: 'pr', kind: 'review' }),
    );
  }
  return found.toSorted(oldestFirst);
}

export function newestMarkerOf(markers: readonly Marker[], state: WorkState): Marker | undefined {
  const ready = markers.findLast((marker) => marker.key === 'tests-ready');
  const inRed = state === 'red' || state === 'red-review';
  return markers.findLast(
    (marker) =>
      !SKIPPED_KEYS.includes(marker.key) &&
      !(
        inRed &&
        marker.key === 'failed-check' &&
        ready !== undefined &&
        timeOf(marker) > timeOf(ready)
      ),
  );
}

function fieldOf(line: string, name: string): string | undefined {
  return new RegExp(`(?:^|\\s)${name}=(\\S+)`, 'u').exec(line)?.[1];
}

function stageNamed(text: string | undefined): ReviewStage | undefined {
  return text === 'plan-review' || text === 'red-review' || text === 'code-review'
    ? text
    : undefined;
}

export function verdictFieldsOf(marker: Marker): VerdictFields | undefined {
  if (!VERDICT_KEYS.includes(marker.key)) return undefined;
  const lines = marker.body.split(/\r?\n/u);
  const third = lines[2] ?? '';
  const round = ROUND_LINE.exec(marker.body)?.[1];
  return {
    approved: marker.firstLine.startsWith(`${VERDICT_PREFIX}APPROVED`),
    round: round === undefined ? undefined : Number(round),
    stage: stageNamed(fieldOf(third, 'stage')),
    sha: fieldOf(third, 'sha'),
    reviewer: fieldOf(third, 'reviewer'),
  };
}

export function verdictStageOf(marker: Marker, before: readonly Marker[]): ReviewStage | undefined {
  const fields = verdictFieldsOf(marker);
  if (fields === undefined) return undefined;
  if (fields.stage !== undefined) return fields.stage;
  const author = before.findLast((one) => STAGE_OF_AUTHOR[one.key] !== undefined);
  return author === undefined ? undefined : STAGE_OF_AUTHOR[author.key];
}

function heldRound(marker: Marker): number | undefined {
  const fields = verdictFieldsOf(marker);
  if (fields !== undefined) return fields.round;
  const held = ROUND_FIELD.exec(marker.firstLine)?.[1];
  return held === undefined ? undefined : Number(held);
}

function countedOf(state: WorkState, markers: readonly Marker[]): readonly Marker[] {
  const author = COUNTED_AUTHOR[state];
  if (author !== undefined) return markers.filter((marker) => marker.key === author);
  const stage = STAGE_OF_STATE[state];
  if (stage === undefined) return [];
  return markers.filter((marker, at) => verdictStageOf(marker, markers.slice(0, at)) === stage);
}

export function roundOf(state: WorkState, markers: readonly Marker[]): number | null {
  if (state === 'merge' || state === 'decide') return null;
  const counted = countedOf(state, markers);
  const next = counted.length + 1;
  const held = counted.map(heldRound).filter((round): round is number => round !== undefined);
  return held.includes(next) ? Math.max(...held) + 1 : next;
}

export function frozenLineOf(prBody: string): string | undefined {
  return FROZEN_LINE.exec(prBody)?.[1];
}

export function frozenOf(markers: readonly Marker[]): Frozen {
  const ready = markers.findLast((marker) => marker.key === 'tests-ready');
  if (ready === undefined) return { kind: 'none' };
  const sha = fieldOf(ready.firstLine, 'sha') ?? '';
  const verdict = markers.find((marker, at) => {
    const fields = verdictFieldsOf(marker);
    return (
      fields?.approved === true &&
      fields.sha === sha &&
      sha !== '' &&
      verdictStageOf(marker, markers.slice(0, at)) === 'red-review'
    );
  });
  return verdict === undefined
    ? { kind: 'no-authority', sha }
    : { kind: 'frozen', sha, verdictUrl: verdict.url };
}

export function approvedShaOf(markers: readonly Marker[]): string | undefined {
  const approved = markers.findLast((marker, at) => {
    const fields = verdictFieldsOf(marker);
    return (
      fields?.approved === true && verdictStageOf(marker, markers.slice(0, at)) === 'code-review'
    );
  });
  return approved === undefined ? undefined : verdictFieldsOf(approved)?.sha;
}

function decisionOf(comment: TrackerComment): DecisionMarker | undefined {
  if (ANSWER_START.test(firstLineOf(comment.body))) return 'ANSWER';
  const word = DECISION_MARKER.exec(comment.body)?.[1];
  return word === 'QUESTION' || word === 'MODELS DISAGREE' || word === 'DECIDED BY MODELS'
    ? word
    : undefined;
}

export function newestDecisionOf(comments: readonly TrackerComment[]): DecisionMarker | undefined {
  return comments
    .toSorted(oldestFirst)
    .map((comment) => decisionOf(comment))
    .findLast((decision) => decision !== undefined);
}

export const PULL_STATES: readonly WorkState[] = Object.freeze([
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
]);

interface EndedFact {
  readonly state: 'closed' | 'merged';
  readonly closedAt: string | undefined;
  readonly mergedAt: string | undefined;
  readonly sound: boolean;
}

function endedFactOf(snapshot: ItemSnapshot): EndedFact | undefined {
  const { endedPull, pull } = snapshot;
  if (endedPull !== undefined) {
    return {
      state: endedPull.state,
      closedAt: endedPull.closedAt,
      mergedAt: endedPull.mergedAt,
      sound: !endedPull.crossRepository,
    };
  }
  if (pull === undefined || pull.state === 'open') return undefined;
  return {
    state: pull.state,
    closedAt: pull.closedAt,
    mergedAt: pull.mergedAt,
    sound: pull.trusted,
  };
}

function timeAfter(text: string | undefined, since: number): number | undefined {
  const time = text === undefined ? Number.NaN : Date.parse(text);
  return Number.isNaN(time) || time <= since ? undefined : time;
}

export function mergedByPullOf(snapshot: ItemSnapshot, markers: readonly Marker[]): boolean {
  const fact = endedFactOf(snapshot);
  if (fact?.state !== 'merged' || !fact.sound) return false;
  return timeAfter(fact.mergedAt, endedSinceOf(markers)) !== undefined;
}

export function pullEndOf(
  snapshot: ItemSnapshot,
  markers: readonly Marker[],
  state: WorkState,
  now: number,
  graceMs: number | undefined,
): PullEnd | undefined {
  const fact = endedFactOf(snapshot);
  if (fact === undefined || !fact.sound || !PULL_STATES.includes(state)) return undefined;
  const since = endedSinceOf(markers);
  if (fact.state === 'closed') {
    return timeAfter(fact.closedAt, since) === undefined ? undefined : 'closed-unmerged';
  }
  const merged = timeAfter(fact.mergedAt, since);
  if (snapshot.issue.state !== 'open' || graceMs === undefined || merged === undefined) {
    return undefined;
  }
  return now - merged < graceMs ? undefined : 'merged-open';
}
