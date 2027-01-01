import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  AUTHOR_STATES,
  baseState,
  repairRank,
  DECISION_LABEL,
  isModelDecision,
  OWN_HINT,
} from './model.ts';
import { vendorOf } from './vendors.ts';
import type { Blocker, Candidate, Details, Pick, PickTrace, Worker } from './model.ts';
import { lateRound, verdictsOfStage } from './verdicts.ts';
import { AUTHOR_MARKERS, approvedOpen, verdictAfter, withdrawnAfter } from './approved-open.ts';
import { REVIEW_CATEGORIES } from './categories.ts';
import { conflictedAmong } from './choose-warm.ts';
import { newest } from './pick-markers.ts';
import type { Marker } from './pick-markers.ts';

export const VERDICT_STATES: readonly string[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);

export function sameWorker(id: string | undefined, worker: Worker): boolean {
  return id !== undefined && (id === worker.id || id.endsWith(`/${worker.id}`));
}

export function contributed(state: string, markers: readonly Marker[], worker: Worker): boolean {
  if (!VERDICT_STATES.includes(state)) return false;
  const author = AUTHOR_MARKERS.get(state);
  if (author === undefined) return false;
  return markers.some(
    (marker) =>
      (marker.word === author[0] && sameWorker(marker.fields.get(author[1]), worker)) ||
      (state === 'red-review' &&
        marker.word === 'DISPUTE ACCEPTED' &&
        sameWorker(marker.fields.get('worker'), worker)),
  );
}

export function reviewedBefore(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker,
): boolean {
  const stages = new Set([candidate.state, baseState(candidate.state)]);
  const verdicts = [...stages].flatMap((stage) => verdictsOfStage(markers, stage));
  return (
    lateRound(verdicts.length) && verdicts.some((verdict) => sameWorker(verdict.reviewer, worker))
  );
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

export function reviewReason(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker,
): string | undefined {
  const state = baseState(candidate.state);
  const author = AUTHOR_MARKERS.get(state);
  if (author === undefined) return undefined;
  const ready = newest(markers, author[0]);
  if (
    state === 'merge'
      ? sameWorker(ready?.fields.get(author[1]), worker)
      : contributed(state, markers, worker)
  )
    return 'Worker authored this change';
  const waived =
    worker.sameVendorReviewer === true ||
    (worker.sameVendorAllowed === true && VERDICT_STATES.includes(state));
  return (
    vendorReason(ready?.fields.get('model'), worker, waived) ??
    (reviewedBefore(candidate, markers, worker) ? 'Repeat reviewer in a late round' : undefined)
  );
}

export function reviewDone(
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

export function conflictFirst(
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

export function blockReason(candidate: Candidate, found: readonly Blocker[]): string | undefined {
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

export function confirmedPicks(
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

export function pullReady(candidate: Candidate, details: Details): Op<boolean> {
  return op('pull-ready')(async (ctx) => {
    if (candidate.state !== 'code-review' && candidate.state !== 'merge') return true;
    const pull = candidate.pull;
    if (pull === undefined || pull.draft || pull.signals?.running === true) return false;
    if (await ctx.use(details.checksDone(pull.headSha))) return true;
    return details.conflicted === undefined ? false : ctx.use(details.conflicted(pull));
  });
}
