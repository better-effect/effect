import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  blockedFor,
  claimIsNewest,
  claimState,
  markersOf,
  pullReady,
  openStages,
  ownHint,
  reviewDone,
  reviewRefused,
  staleHint,
  testsRefused,
  waitsForDecision,
} from './markers.ts';
import type { Marker } from './markers.ts';
import { candidates, DEFAULT_LIMIT } from './model.ts';
import type { Board, Candidate, Comment, Details, Pick, Worker } from './model.ts';

function conflictFirst(listed: readonly Candidate[], details: Details): Op<readonly Candidate[]> {
  return op('conflict-first')(async (ctx) => {
    const conflicted = details.conflicted;
    if (conflicted === undefined) return listed;
    const first: Candidate[] = [];
    for (const candidate of listed) {
      if (candidate.pull === undefined || candidate.pull.draft) continue;
      if (await ctx.use(conflicted(candidate.pull))) first.push(candidate);
    }
    const firstSet = new Set(first);
    return [...first, ...listed.filter((candidate) => !firstSet.has(candidate))];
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

function readComments(
  candidate: Candidate,
  details: Details,
  fresh: boolean,
): Op<readonly Comment[]> {
  return details.comments(candidate.issue.number, candidate.pull?.number, fresh);
}

function readClaim(
  candidate: Candidate,
  board: Board,
  worker: Worker,
  details: Details,
): Op<{ readonly markers: readonly Marker[]; readonly claim: string }> {
  return op('read-claim')(async (ctx) => {
    let markers = markersOf(await ctx.use(readComments(candidate, details, false)));
    let claim = claimState(candidate, markers, board, worker);
    if (claim === 'stale' && claimIsNewest(candidate, markers)) {
      markers = markersOf(await ctx.use(readComments(candidate, details, true)));
      claim = claimState(candidate, markers, board, worker);
    }
    return { markers, claim };
  });
}

function baseState(candidate: Candidate): string {
  return candidate.state.split(':', 1)[0] ?? candidate.state;
}

function reviewState(candidate: Candidate): boolean {
  return candidate.state === 'plan-review' || candidate.state === 'code-review';
}

function takesCategory(worker: Worker, state: string, categoryStage: string): boolean {
  return worker.states.includes(state) || worker.states.includes(categoryStage);
}

function claimHint(claim: string): string {
  if (claim === 'mine') return ownHint;
  if (claim === 'stale') return staleHint;
  return '';
}

function reviewRejected(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  if (reviewState(candidate) && reviewRefused(candidate, markers, worker)) return true;
  return testsRefused(candidate, markers, worker) || reviewDone(candidate, markers);
}

function categoryPicks(
  candidate: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker,
): readonly Pick[] {
  const state = baseState(candidate);
  const stages = openStages(state, markers).filter((stage) => takesCategory(worker, state, stage));
  const picks: Pick[] = [];
  for (const stage of stages) {
    const categorized = { ...candidate, state: stage };
    if (reviewRefused(categorized, markers, worker)) continue;
    const claim = claimState(categorized, markers, board, worker);
    if (claim === 'live') continue;
    if (claim === 'whole-mine') return [pickFrom({ ...candidate, state }, ownHint)];
    picks.push(pickFrom(categorized, claimHint(claim)));
  }
  return picks;
}

function candidatePicks(
  candidate: Candidate,
  board: Board,
  worker: Worker,
  details: Details,
): Op<readonly Pick[]> {
  return op('candidate-picks')(async (ctx) => {
    if (await ctx.use(blockedFor(candidate, details))) return [];
    const { markers, claim } = await ctx.use(readClaim(candidate, board, worker, details));
    if (claim === 'live') return [];
    if (claim === 'whole-mine') {
      return [pickFrom({ ...candidate, state: baseState(candidate) }, ownHint)];
    }
    if (claim === 'mine') return [pickFrom(candidate, ownHint)];
    if (await ctx.use(waitsForDecision(candidate, markers, details))) return [];
    if (reviewRejected(candidate, markers, worker)) return [];
    if (!(await ctx.use(pullReady(candidate, details)))) return [];

    return reviewState(candidate)
      ? categoryPicks(candidate, markers, board, worker)
      : [pickFrom(candidate, claimHint(claim))];
  });
}

export function choose(
  board: Board,
  worker: Worker,
  details: Details,
  limit: number = DEFAULT_LIMIT,
): Op<readonly Pick[]> {
  return op('choose')(async (ctx) => {
    const listed = await ctx.use(conflictFirst(candidates(board, worker), details));
    const all: Pick[] = [];
    for (const candidate of listed)
      all.push(...(await ctx.use(candidatePicks(candidate, board, worker, details))));
    const own: Pick[] = [];
    const other: Pick[] = [];
    const ownKeys = new Set<string>();
    const otherKeys = new Set<string>();
    for (const pick of all) {
      const key = `${String(pick.number)}:${pick.state}`;
      if (pick.hint === ownHint) {
        if (!ownKeys.has(key)) own.push(pick);
        ownKeys.add(key);
      } else {
        if (!otherKeys.has(key)) other.push(pick);
        otherKeys.add(key);
      }
    }
    return [...own, ...other].slice(0, limit);
  });
}
