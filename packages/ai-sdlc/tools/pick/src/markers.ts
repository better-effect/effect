import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { REVIEW_CATEGORIES, openCategories, stageOf } from './categories.ts';
import type { CategoryMarker } from './categories.ts';
import type { Board, Candidate, Comment, Details, Worker } from './model.ts';
import {
  AUTHOR_STATES,
  BLOCKED_REASON,
  DECISION_LABEL,
  OWN_HINT,
  STALE_HINT,
  vendorOf,
} from './model.ts';

export const ROUND_PATTERN: Readonly<RegExp> = Object.freeze(/^ROUND: (\d+)/mu);
export const WORD_PATTERN: Readonly<RegExp> = Object.freeze(
  /^(PLAN READY|RED READY|GREEN READY|MERGE WITHDRAWN|CLAIM|RELEASED)\b/u,
);
export const VERDICT_PREFIX = 'VERDICT:';
export const LATE_ROUND = 3;
export function claimRef(stage: string, issue: number): string {
  return `claim/${stage.replace(':', '-')}-${String(issue)}`;
}
export const VERDICT_STATES: readonly string[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);
export const AUTHOR_MARKERS: ReadonlyMap<string, readonly [string, string]> = new Map([
  ['plan-review', ['PLAN READY', 'planner']],
  ['red-review', ['RED READY', 'worker']],
  ['code-review', ['GREEN READY', 'worker']],
  ['merge', ['GREEN READY', 'worker']],
]);

export interface Marker extends CategoryMarker {
  readonly fields: ReadonlyMap<string, string>;
  readonly round: number | undefined;
}

export interface Read {
  readonly markers: readonly Marker[];
  readonly claim: string;
}

function wordOf(firstLine: string): string {
  return firstLine.startsWith(VERDICT_PREFIX)
    ? 'VERDICT'
    : (WORD_PATTERN.exec(firstLine)?.[1] ?? '');
}

function fieldsOf(firstLine: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const found of firstLine.matchAll(/(\w[\w-]*)=(\S+)/gu)) {
    fields.set(found[1] ?? '', found[2] ?? '');
  }
  return fields;
}

function parsedMarker(comment: Comment): Marker {
  const firstLine = comment.body.split('\n', 1)[0] ?? '';
  const word = wordOf(firstLine);
  const fields = fieldsOf(firstLine);
  const stageLine = /^stage=([^\s\r\n]+)/mu.exec(comment.body)?.[1];
  const round = ROUND_PATTERN.exec(comment.body)?.[1];
  return {
    word,
    createdAt: comment.createdAt,
    fields,
    round: round === undefined ? undefined : Number(round),
    stage: stageLine ?? fields.get('stage'),
    approved: firstLine === 'VERDICT: APPROVED',
  };
}

function inferredStage(marker: Marker, before: readonly Marker[]): string | undefined {
  if (marker.word !== 'VERDICT' || marker.stage !== undefined) return marker.stage;
  const author = before
    .toReversed()
    .find((previous) => [...AUTHOR_MARKERS.values()].some(([word]) => word === previous.word));
  if (author === undefined) return undefined;
  return [...AUTHOR_MARKERS].find(([, [word]]) => word === author.word)?.[0];
}

export function markersOf(comments: readonly Comment[]): readonly Marker[] {
  const parsed: Marker[] = [];
  for (const comment of comments.toSorted((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  )) {
    const marker = parsedMarker(comment);
    if (marker.word === '') continue;
    parsed.push({ ...marker, stage: inferredStage(marker, parsed) });
  }
  return parsed;
}

export function markerOf(comment: Comment): Marker {
  return parsedMarker(comment);
}

export function newest(
  markers: readonly Marker[],
  word: string,
  state?: string,
): Marker | undefined {
  let last: Marker | undefined;
  for (const marker of markers) {
    if (marker.word !== word) continue;
    if (state !== undefined && marker.stage !== state) continue;
    if (last === undefined || marker.createdAt >= last.createdAt) last = marker;
  }
  return last;
}

export function sameWorker(id: string | undefined, worker: Worker): boolean {
  return id !== undefined && (id === worker.id || id.endsWith(`/${worker.id}`));
}

function baseState(stage: string): string {
  return stage.split(':', 1)[0] ?? stage;
}

function claimAt(
  stage: string,
  candidate: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker,
): string {
  const ref = claimRef(stage, candidate.issue.number);
  const hasRef = board.claimRefs.has(ref);
  const claim = newest(markers, 'CLAIM', stage);
  const released = newest(markers, 'RELEASED', stage);
  const lease = Date.parse(claim?.fields.get('lease-until') ?? '');
  const live =
    claim !== undefined &&
    (released === undefined || claim.createdAt > released.createdAt) &&
    lease > board.now;
  if (!live) return hasRef ? 'stale' : 'free';
  return sameWorker(claim.fields.get('worker'), worker) ? 'mine' : 'live';
}

export function reviewedBefore(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker,
): boolean {
  const round = Math.max(0, ...markers.map((marker) => marker.round ?? 0)) + 1;
  const stage = candidate.state;
  const state = baseState(stage);
  return (
    round >= LATE_ROUND &&
    markers.some(
      (marker) =>
        marker.word === 'CLAIM' &&
        (marker.stage === stage || marker.stage === state) &&
        sameWorker(marker.fields.get('worker'), worker),
    )
  );
}

export function reviewRefused(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker,
): boolean {
  const state = baseState(candidate.state);
  const author = AUTHOR_MARKERS.get(state);
  if (author === undefined) return false;
  const ready = newest(markers, author[0]);
  const model = ready?.fields.get('model');
  return (
    sameWorker(ready?.fields.get(author[1]), worker) ||
    (model !== undefined && vendorOf(model) === worker.vendor) ||
    reviewedBefore(candidate, markers, worker)
  );
}

export function reviewDone(candidate: Candidate, markers: readonly Marker[]): boolean {
  if (candidate.state !== 'red-review') return false;
  const ready = newest(markers, 'RED READY');
  const verdict = newest(markers, 'VERDICT', 'red-review');
  if (ready === undefined || verdict === undefined || verdict.createdAt <= ready.createdAt)
    return false;
  const withdrawn = newest(markers, 'MERGE WITHDRAWN');
  return withdrawn === undefined || withdrawn.createdAt <= verdict.createdAt;
}

export function testsRefused(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker,
): boolean {
  return (
    candidate.state === 'green' &&
    sameWorker(newest(markers, 'RED READY')?.fields.get('worker'), worker)
  );
}

export function claimState(
  candidate: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker,
): string {
  const state = baseState(candidate.state);
  if (state !== candidate.state) {
    const whole = claimAt(state, candidate, markers, board, worker);
    if (whole !== 'free' && whole !== 'stale') return whole === 'mine' ? 'whole-mine' : whole;
  }
  return claimAt(candidate.state, candidate, markers, board, worker);
}

export function claimIsNewest(candidate: Candidate, markers: readonly Marker[]): boolean {
  const claim = newest(markers, 'CLAIM', candidate.state);
  const released = newest(markers, 'RELEASED', candidate.state);
  return claim !== undefined && (released === undefined || claim.createdAt > released.createdAt);
}

export function blockedFor(candidate: Candidate, details: Details): Op<boolean> {
  return op('blocked-for')(async (ctx) => {
    if (candidate.issue.blockedBy === 0) return false;
    if (!AUTHOR_STATES.includes(baseState(candidate.state))) return true;
    const found = await ctx.use(details.blockers(candidate.issue.number));
    return (
      found.length === 0 ||
      found.some((blocker) => blocker.open && !blocker.labels.includes(DECISION_LABEL))
    );
  });
}

export function waitsForDecision(
  candidate: Candidate,
  markers: readonly Marker[],
  details: Details,
): Op<boolean> {
  return op('waits-for-decision')(async (ctx) => {
    const state = baseState(candidate.state);
    if (!AUTHOR_STATES.includes(state) || candidate.issue.blockedBy === 0) return false;
    const claim = newest(markers, 'CLAIM');
    const release = newest(markers, 'RELEASED');
    const last =
      release !== undefined && (claim === undefined || release.createdAt > claim.createdAt)
        ? release
        : claim;
    if (last?.word !== 'RELEASED' || last.fields.get('reason') !== BLOCKED_REASON) return false;
    const found = await ctx.use(details.blockers(candidate.issue.number));
    return found.some((blocker) => blocker.open && blocker.labels.includes(DECISION_LABEL));
  });
}

export function pullReady(candidate: Candidate, details: Details): Op<boolean> {
  return op('pull-ready')(async (ctx) => {
    const state = baseState(candidate.state);
    if (state !== 'code-review' && state !== 'merge') return true;
    const pull = candidate.pull;
    return pull !== undefined && !pull.draft && (await ctx.use(details.checksDone(pull.headSha)));
  });
}

export function openStages(state: string, markers: readonly Marker[]): readonly string[] {
  const categories = REVIEW_CATEGORIES.get(state);
  if (categories === undefined) return [];
  return openCategories(state, markers).map((category) => stageOf(state, category));
}

export function readMarkers(comments: readonly Comment[]): readonly Marker[] {
  return markersOf(comments);
}

export function reviewIsDone(candidate: Candidate, markers: readonly Marker[]): boolean {
  return reviewDone(candidate, markers);
}

export const ownHint = OWN_HINT;
export const staleHint = STALE_HINT;
