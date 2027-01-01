import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  AUTHOR_STATES,
  baseState,
  BLOCKED_REASON,
  candidates,
  exclusion,
  repairRank,
  claimRef,
  DECIDE_STATE,
  DECISION_LABEL,
  DEFAULT_LEASE_MS,
  DEFAULT_LIMIT,
  isModelDecision,
  OWN_HINT,
  STALE_HINT,
  takesStage,
  topRefusal,
  wholePicks,
} from './model.ts';
import { decideFirst } from './choose-decide.ts';
import { startedOrder } from './choose-started.ts';
import type { StartedOrder } from './choose-started.ts';
import { vendorOf } from './vendors.ts';
import type {
  Blocker,
  Board,
  Candidate,
  Comment,
  Details,
  HeldLimits,
  Pick,
  PickTrace,
  Worker,
} from './model.ts';
import { lateRound, verdictsOfStage } from './verdicts.ts';
import {
  AUTHOR_MARKERS,
  approvedHint,
  approvedOpen,
  verdictAfter,
  withdrawnAfter,
} from './approved-open.ts';
import { everyApproved, openCategories, REVIEW_CATEGORIES, stageOf } from './categories.ts';
import { conflictedAmong, warmDetails } from './choose-warm.ts';
import { leaseEndOf, releaseMatchesClaim } from './lease.ts';
import { markersOf, newest, pickMarkersOf } from './pick-markers.ts';
import type { Marker } from './pick-markers.ts';

const VERDICT_STATES: readonly string[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);

interface Read {
  readonly markers: readonly Marker[];
  readonly claim: string;
}

function sameWorker(id: string | undefined, worker: Worker): boolean {
  return id !== undefined && (id === worker.id || id.endsWith(`/${worker.id}`));
}

function isIncompleteHistory(
  comments: readonly Comment[],
): comments is readonly Comment[] & { readonly incomplete: true } {
  return 'incomplete' in comments && comments.incomplete === true;
}

function contributed(state: string, markers: readonly Marker[], worker: Worker): boolean {
  const [authorWord, authorField] = AUTHOR_MARKERS.get(state) ?? [];
  return markers.some(
    (marker) =>
      (authorWord === marker.word &&
        authorField !== undefined &&
        sameWorker(marker.fields.get(authorField), worker)) ||
      (state === 'red-review' &&
        marker.word === 'DISPUTE ACCEPTED' &&
        sameWorker(marker.fields.get('worker'), worker)),
  );
}

function claimRefusal(
  claim: string,
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker | undefined,
): string | undefined {
  const state = baseState(candidate.state);
  if (claim === 'unknown' && VERDICT_STATES.includes(state)) return 'Review history unavailable';
  if (claim === 'live') return HELD_REASON;
  if (worker !== undefined && contributed(state, markers, worker))
    return 'Worker authored this change';
  return undefined;
}

function isLive(claim: Marker, now: number, worker: Worker | undefined): boolean {
  const end = leaseEndOf({
    leaseUntil: claim.fields.get('lease-until') ?? '',
    editedAt: claim.editedAt,
    leaseMs: worker?.leaseMs ?? DEFAULT_LEASE_MS,
  });
  return end > now;
}

function pairFieldsOf(marker: Marker): {
  readonly run: string | undefined;
  readonly worker: string | undefined;
} {
  return { run: marker.fields.get('run'), worker: marker.fields.get('worker') };
}

function newestClaimOrRelease(markers: readonly Marker[], state?: string): Marker | undefined {
  let claim: Marker | undefined;
  let last: Marker | undefined;
  for (const marker of markers) {
    if (state !== undefined && marker.stage !== state) continue;
    if (marker.word === 'CLAIM') {
      claim = marker;
      last = marker;
    } else if (
      marker.word === 'RELEASED' &&
      (claim === undefined || releaseMatchesClaim(pairFieldsOf(claim), pairFieldsOf(marker)))
    ) {
      last = marker;
    }
  }
  return last;
}

function claimState(
  candidate: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker | undefined,
): string {
  const ref = claimRef(candidate.state, candidate.issue.number);
  const hasRef = board.claimRefs.has(ref);
  const last = newestClaimOrRelease(markers, candidate.state);
  if (last?.word !== 'CLAIM' || !isLive(last, board.now, worker)) {
    return hasRef ? 'stale' : 'free';
  }
  return worker && sameWorker(last.fields.get('worker'), worker) ? 'mine' : 'live';
}

function reviewedBefore(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  const stages = new Set([candidate.state, baseState(candidate.state)]);
  const verdicts = [...stages].flatMap((stage) => verdictsOfStage(markers, stage));
  return (
    lateRound(verdicts.length) && verdicts.some((verdict) => sameWorker(verdict.reviewer, worker))
  );
}

function claimIsNewest(candidate: Candidate, markers: readonly Marker[]): boolean {
  return newestClaimOrRelease(markers, candidate.state)?.word === 'CLAIM';
}

function vendorReason(
  model: string | undefined,
  worker: Worker,
  waived: boolean,
): string | undefined {
  const shared =
    !waived && model !== undefined && vendorOf(model, worker.vendorRules ?? []) === worker.vendor;
  return shared ? 'Author and reviewer share a vendor' : undefined;
}

function reviewReason(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker,
): string | undefined {
  const state = baseState(candidate.state);
  const author = AUTHOR_MARKERS.get(state);
  if (author === undefined) return undefined;
  const ready = newest(markers, author[0]);
  if (contributed(state, markers, worker)) return 'Worker authored this change';
  const waived =
    worker.sameVendorReviewer === true ||
    (worker.sameVendorAllowed === true && VERDICT_STATES.includes(state));
  return (
    vendorReason(ready?.fields.get('model'), worker, waived) ??
    (reviewedBefore(candidate, markers, worker) ? 'Repeat reviewer in a late round' : undefined)
  );
}

function reviewDone(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker | undefined,
): boolean {
  if (REVIEW_CATEGORIES.has(candidate.state)) return false;
  if (!VERDICT_STATES.includes(candidate.state) || approvedOpen(candidate, markers)) return false;
  const author = AUTHOR_MARKERS.get(candidate.state);
  const verdict = author === undefined ? undefined : verdictAfter(markers, author[0]);
  if (verdict === undefined) return false;
  if (verdict.fields.get('independence') === 'waived' && worker?.sameVendorAllowed !== true) {
    return false;
  }
  return !withdrawnAfter(markers, verdict);
}

function testsRefused(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  return (
    candidate.state === 'green' &&
    sameWorker(newest(markers, 'RED READY')?.fields.get('worker'), worker)
  );
}

function conflictFirst(
  listed: readonly Candidate[],
  details: Details,
  trace?: PickTrace,
): Op<readonly Candidate[]> {
  return op('conflict-first')(async (ctx) => {
    const conflicted = await ctx.use(conflictedAmong(listed, details));
    const first = listed.filter((candidate) => conflicted.has(candidate));
    for (const candidate of first) trace?.conflict(candidate.issue.number);
    return [...first, ...listed.filter((candidate) => !conflicted.has(candidate))].toSorted(
      (a, b) => repairRank(a) - repairRank(b),
    );
  });
}

export function blockedFor(candidate: Candidate, details: Details): Op<string | undefined> {
  return op('blocked-for')(async (ctx) => {
    if (candidate.issue.blockedBy === 0) return undefined;
    const found = await ctx.use(details.blockers(candidate.issue.number));
    if (found.length === 0) return 'Dependency details unavailable';
    return blockReason(candidate, found);
  });
}

function blockReason(candidate: Candidate, found: readonly Blocker[]): string | undefined {
  const open = found.filter((blocker) => blocker.open && !isModelDecision(blocker));
  if (!AUTHOR_STATES.includes(candidate.state)) {
    return open.length > 0 ? 'Open dependencies prevent review or decision' : undefined;
  }
  return open.some((blocker) => !blocker.labels.includes(DECISION_LABEL))
    ? 'Open dependency other than a decision'
    : undefined;
}

function blockedNow(candidate: Candidate, details: Details): Op<string | undefined> {
  return op('blocked-now')(async (ctx) => {
    if (details.confirmBlockers === undefined) return undefined;
    const found = await ctx.use(details.confirmBlockers(candidate.issue.number));
    return found === undefined ? undefined : blockReason(candidate, found);
  });
}

function confirmedPicks(
  candidate: Candidate,
  picks: readonly Pick[],
  details: Details,
  trace?: PickTrace,
): Op<readonly Pick[]> {
  return op('confirmed-picks')(async (ctx) => {
    const own = picks.filter((pick) => pick.hint === OWN_HINT);
    if (own.length === picks.length) return picks;
    const blocked = await ctx.use(blockedNow(candidate, details));
    if (blocked === undefined) return picks;
    if (own.length === 0) trace?.skip(candidate.issue.number, blocked);
    return own;
  });
}

function waitsForDecision(
  candidate: Candidate,
  markers: readonly Marker[],
  details: Details,
): Op<boolean> {
  return op('waits-for-decision')(async (ctx) => {
    if (!AUTHOR_STATES.includes(candidate.state) || candidate.issue.blockedBy === 0) return false;
    const last = newestClaimOrRelease(markers);
    if (last?.word !== 'RELEASED' || last.fields.get('reason') !== BLOCKED_REASON) return false;
    const found = await ctx.use(details.blockers(candidate.issue.number));
    return found.some(
      (blocker) =>
        blocker.open && blocker.labels.includes(DECISION_LABEL) && !isModelDecision(blocker),
    );
  });
}

function pullReady(candidate: Candidate, details: Details): Op<boolean> {
  return op('pull-ready')(async (ctx) => {
    if (candidate.state !== 'code-review' && candidate.state !== 'merge') return true;
    const pull = candidate.pull;
    if (pull === undefined || pull.draft || pull.signals?.running === true) return false;
    if (await ctx.use(details.checksDone(pull.headSha))) return true;
    return details.conflicted === undefined ? false : ctx.use(details.conflicted(pull));
  });
}

function markersAndClaim(
  candidate: Candidate,
  board: Board,
  worker: Worker | undefined,
  details: Details,
): Op<Read> {
  return op('markers-and-claim')(async (ctx) => {
    const read = async (
      fresh: boolean,
    ): Promise<{ readonly markers: readonly Marker[]; readonly incomplete: boolean }> => {
      const comments = await ctx.use(
        details.comments(candidate.issue.number, candidate.pull?.number, fresh),
      );
      return { markers: markersOf(comments), incomplete: isIncompleteHistory(comments) };
    };
    const cached = await read(false);
    if (cached.incomplete && VERDICT_STATES.includes(baseState(candidate.state)))
      return { markers: cached.markers, claim: 'unknown' };
    const { markers: cachedMarkers } = cached;
    const claim = claimState(candidate, cachedMarkers, board, worker);
    if (claim !== 'stale' || !claimIsNewest(candidate, cachedMarkers))
      return { markers: cachedMarkers, claim };
    const refreshed = await read(true);
    return {
      markers: refreshed.markers,
      claim: refreshed.incomplete
        ? 'unknown'
        : claimState(candidate, refreshed.markers, board, worker),
    };
  });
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

function markerReason(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker | undefined,
): string | undefined {
  const reason = worker ? reviewReason(candidate, markers, worker) : undefined;
  if (reason !== undefined) return reason;
  if (worker && candidate.state === DECIDE_STATE) {
    const refusal = topRefusal(candidate.issue, worker, pickMarkersOf(markers));
    return refusal === undefined ? undefined : `Decision: ${refusal}`;
  }
  if (worker && testsRefused(candidate, markers, worker)) return 'Worker wrote the failing tests';
  if (reviewDone(candidate, markers, worker))
    return 'Verdict already recorded after the latest handoff';
  return undefined;
}
export interface PickPool {
  readonly workers: readonly Worker[];
  readonly matched: (issue: number, workers: readonly string[]) => void;
}
function workerReason(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker | undefined,
  pool: PickPool | undefined,
): string | undefined {
  if (worker || !pool || pool.workers.length === 0) return markerReason(candidate, markers, worker);
  const reasons = new Set<string>();
  const eligible: string[] = [];
  for (const slot of pool.workers) {
    const why =
      exclusion(candidate.issue, candidate.state, slot) ?? markerReason(candidate, markers, slot);
    if (why !== undefined) reasons.add(why);
    else eligible.push(slot.id);
  }
  if (eligible.length === 0) return [...reasons].join(' · ');
  pool.matched(candidate.issue.number, eligible);
  return undefined;
}
function hintOf(candidate: Candidate, markers: readonly Marker[], claim: string): string {
  if (claim === 'stale') return STALE_HINT;
  return approvedHint(candidate, markers);
}
function readinessReason(candidate: Candidate): string {
  if (!candidate.pull) return 'Review requires an open PR';
  return candidate.pull.draft ? 'PR is a draft' : 'PR checks still running';
}
const DONE_REASON = 'Verdict already recorded after the latest handoff';
const HELD_REASON = 'Another worker holds the claim';
const LATE_REASON = 'Repeat reviewer in a late round';
const PROFILE_REASON = 'Stage outside worker profile';

function countedVerdicts(
  markers: readonly Marker[],
  worker: Worker | undefined,
): readonly Marker[] {
  if (worker?.sameVendorAllowed === true) return markers;
  return markers.filter(
    (marker) => marker.word !== 'VERDICT' || marker.fields.get('independence') !== 'waived',
  );
}

function categoryPick(
  part: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker | undefined,
): Pick | string {
  if (worker !== undefined && reviewedBefore(part, markers, worker)) return LATE_REASON;
  const held = claimState(part, markers, board, worker);
  if (held === 'live') return HELD_REASON;
  if (held === 'mine') return pickFrom(part, OWN_HINT);
  return pickFrom(part, held === 'stale' ? STALE_HINT : '');
}

function openStages(
  candidate: Candidate,
  counted: readonly Marker[],
  markers: readonly Marker[],
): readonly string[] | string {
  const state = candidate.state;
  const open = openCategories(state, counted);
  if (open.length > 0) return open.map((category) => stageOf(state, category));
  if (!everyApproved(state, counted)) return DONE_REASON;
  if (approvedOpen(candidate, markers)) return [];
  const last = newest(markers, 'VERDICT');
  const withdrawn = last !== undefined && withdrawnAfter(markers, last);
  const every = REVIEW_CATEGORIES.get(state) ?? [];
  return withdrawn ? every.map((category) => stageOf(state, category)) : DONE_REASON;
}

function categoryPicks(
  candidate: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker | undefined,
): readonly Pick[] | string {
  const counted = countedVerdicts(markers, worker);
  const open = openStages(candidate, counted, markers);
  if (typeof open === 'string') return open;
  if (open.length === 0) return [pickFrom(candidate, approvedHint(candidate, markers))];
  const picks: Pick[] = [];
  const reasons: string[] = [];
  for (const stage of open) {
    if (!takesStage(worker, candidate.state, stage)) continue;
    const found = categoryPick({ ...candidate, state: stage }, markers, board, worker);
    if (typeof found === 'string') reasons.push(found);
    else picks.push(found);
  }
  return picks.length > 0 ? picks : (reasons[0] ?? PROFILE_REASON);
}

function openPicks(
  candidate: Candidate,
  markers: readonly Marker[],
  claim: string,
  at: { readonly board: Board; readonly worker: Worker | undefined },
): readonly Pick[] | string {
  if (!REVIEW_CATEGORIES.has(candidate.state) || claim === 'stale') {
    return [pickFrom(candidate, hintOf(candidate, markers, claim))];
  }
  return categoryPicks(candidate, markers, at.board, at.worker);
}

function picksOf(
  candidate: Candidate,
  board: Board,
  worker: Worker | undefined,
  details: Details,
  more: { readonly whole: boolean; readonly trace?: PickTrace; readonly pool?: PickPool },
): Op<readonly Pick[]> {
  const { trace, pool } = more;
  return op('picks-of')(async (ctx) => {
    const skip = (reason: string): readonly Pick[] => {
      trace?.skip(candidate.issue.number, reason);
      return [];
    };
    const blocked = await ctx.use(blockedFor(candidate, details));
    if (blocked !== undefined) return skip(blocked);
    const { markers, claim } = await ctx.use(markersAndClaim(candidate, board, worker, details));
    const refusal = claimRefusal(claim, candidate, markers, worker);
    if (refusal !== undefined) return skip(refusal);
    if (claim === 'mine') return [pickFrom(candidate, OWN_HINT)];
    if (await ctx.use(waitsForDecision(candidate, markers, details)))
      return skip('Released pending an open decision');
    const reason = workerReason(candidate, markers, worker, pool);
    if (reason !== undefined) return skip(reason);
    if (!(await ctx.use(pullReady(candidate, details)))) return skip(readinessReason(candidate));
    const found = openPicks(candidate, markers, claim, { board, worker });
    if (typeof found === 'string') return skip(found);
    return more.whole ? wholePicks(found) : found;
  });
}

function stagesOf(state: string): readonly string[] {
  const categories = REVIEW_CATEGORIES.get(state) ?? [];
  return [state, ...categories.map((category) => stageOf(state, category))];
}

interface ChooseInput {
  readonly board: Board;
  readonly worker: Worker | undefined;
  readonly details: Details;
  readonly limit: number;
  readonly whole: boolean;
  readonly trace?: PickTrace;
  readonly pool?: PickPool;
  readonly wip: HeldLimits;
  readonly warmWidth: number | undefined;
  readonly startedFirst: boolean;
}

type ChooseArgs = readonly [
  board: Board,
  worker: Worker | undefined,
  details: Details,
  limit?: number,
  trace?: PickTrace,
  pool?: PickPool,
  wip?: HeldLimits,
  warmWidth?: number,
  startedFirst?: boolean,
];

function chooseOf(whole: boolean, args: ChooseArgs): Op<readonly Pick[]> {
  const [board, worker, details, limit = DEFAULT_LIMIT, trace, pool, wip = {}, ...more] = args;
  const [warmWidth, startedFirst = false] = more;
  const input = { board, worker, details, limit, whole, wip, warmWidth, startedFirst };
  return chooseBy(inputOf(input, trace, pool));
}

export function choose(...args: ChooseArgs): Op<readonly Pick[]> {
  return chooseOf(false, args);
}

export function chooseWhole(...args: ChooseArgs): Op<readonly Pick[]> {
  return chooseOf(true, args);
}

function inputOf(input: ChooseInput, trace?: PickTrace, pool?: PickPool): ChooseInput {
  return {
    ...input,
    ...(trace === undefined ? {} : { trace }),
    ...(pool === undefined ? {} : { pool }),
  };
}

function orderOf(ranked: readonly Candidate[], input: ChooseInput): Op<StartedOrder> {
  return op('order-of')(async (ctx) => {
    const listed = await ctx.use(decideFirst(ranked, input.worker, input.details));
    if (!input.startedFirst) return { listed, progress: new Map() };
    const order = await ctx.use(startedOrder(listed, input.details, input.warmWidth));
    for (const [issue, progress] of order.progress) input.trace?.progress?.(issue, progress);
    return order;
  });
}

function chooseBy(input: ChooseInput): Op<readonly Pick[]> {
  const { board, worker, details, limit, trace, wip } = input;
  return op('choose')(async (ctx) => {
    const ranked = await ctx.use(
      conflictFirst(candidates(board, worker, trace, wip), details, trace),
    );
    const { listed, progress } = await ctx.use(orderOf(ranked, input));
    trace?.ranked?.(listed);
    const claimed = listed.filter((candidate) =>
      stagesOf(candidate.state).some((stage) =>
        board.claimRefs.has(claimRef(stage, candidate.issue.number)),
      ),
    );
    const warmed = await ctx.use(warmDetails(claimed, listed, details, input.warmWidth));
    const found = new Map<number, readonly Pick[]>();
    const picksFor = async (candidate: Candidate): Promise<readonly Pick[]> => {
      const known = found.get(candidate.issue.number);
      if (known !== undefined) return known;
      const picks = await ctx.use(picksOf(candidate, board, worker, warmed, input));
      found.set(candidate.issue.number, picks);
      return picks;
    };
    const own: Pick[] = [];
    const others: Pick[] = [];
    const seen = new Set<string>();
    const add = (pick: Pick): void => {
      const key = `${String(pick.number)}:${pick.state}`;
      if (seen.has(key)) return;
      seen.add(key);
      const known = progress.get(pick.number);
      const told = known === undefined ? pick : { ...pick, progress: known };
      (pick.hint === OWN_HINT ? own : others).push(told);
    };
    for (const candidate of claimed) {
      for (const pick of await picksFor(candidate)) if (pick.hint === OWN_HINT) add(pick);
    }
    for (const candidate of listed) {
      if (own.length + others.length >= limit) break;
      const picks = await picksFor(candidate);
      for (const pick of await ctx.use(confirmedPicks(candidate, picks, warmed, trace))) add(pick);
    }
    return [...own, ...others].slice(0, limit);
  });
}
