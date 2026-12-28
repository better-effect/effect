import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { WARM_CONCURRENCY } from './choose-warm.ts';
import { STAGE_ORDER, URGENT_PRIORITIES, baseState } from './model.ts';
import type { Candidate, Details, Progress } from './model.ts';
import { markersOf } from './pick-markers.ts';

const HAND_OFFS: ReadonlyMap<string, string> = new Map([
  ['plan', 'PLAN READY'],
  ['red', 'RED READY'],
  ['green', 'GREEN READY'],
]);
const TOUCHED: readonly string[] = Object.freeze(['CLAIM', 'RELEASED']);
const FIRST_STAGE = 'plan';
const PULL_PLACE = 0;
const URGENT_PLACE = 1;
const PLACES: Readonly<Record<Progress, number>> = Object.freeze({
  returned: 2,
  started: 3,
  fresh: 4,
});

export interface StartedOrder {
  readonly listed: readonly Candidate[];
  readonly progress: ReadonlyMap<number, Progress>;
}

function untouched({ pull, state }: Candidate): Progress {
  return pull === undefined && state === FIRST_STAGE ? 'fresh' : 'started';
}

function hasMarkers({ issue, pull, state }: Candidate): boolean {
  return HAND_OFFS.has(baseState(state)) && (pull !== undefined || (issue.comments ?? 0) > 0);
}

function progressOf(candidate: Candidate, details: Details): Op<Progress> {
  return op('progress-of')(async (ctx) => {
    if (!hasMarkers(candidate)) return untouched(candidate);
    const { issue, pull, state } = candidate;
    const words = markersOf(await ctx.use(details.comments(issue.number, pull?.number))).map(
      (marker) => marker.word,
    );
    if (words.includes(HAND_OFFS.get(baseState(state)) ?? '')) return 'returned';
    return words.some((word) => TOUCHED.includes(word)) ? 'started' : untouched(candidate);
  });
}

export function startedOrder(
  listed: readonly Candidate[],
  details: Details,
  width: number = WARM_CONCURRENCY,
): Op<StartedOrder> {
  return op('started-order')(async (ctx) => {
    const known = await ctx.use(
      all(
        listed.map((candidate) => progressOf(candidate, details)),
        { concurrency: width },
      ),
    );
    const rows = listed.map((candidate, at) => {
      const progress = known[at] ?? untouched(candidate);
      const urgent = URGENT_PRIORITIES.includes(candidate.priority);
      const place = urgent ? URGENT_PLACE : PLACES[progress];
      return {
        candidate,
        progress,
        place: candidate.pull === undefined ? place : PULL_PLACE,
        stage: STAGE_ORDER.indexOf(baseState(candidate.state)),
      };
    });
    const sorted = rows.toSorted((a, b) => {
      if (a.place !== b.place) return a.place - b.place;
      return a.place > URGENT_PLACE ? a.stage - b.stage : 0;
    });
    return {
      listed: sorted.map((row) => row.candidate),
      progress: new Map(rows.map((row) => [row.candidate.issue.number, row.progress])),
    };
  });
}
