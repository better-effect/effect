import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { decideRank } from './decide-rule.ts';
import { DECIDE_STATE, PICKED_BY_PREFIX, PRIORITY_ORDER } from './model.ts';
import type { Candidate, Details, Worker } from './model.ts';
import { markersOf, pickMarkersOf } from './pick-markers.ts';

function isDecision(candidate: Candidate): boolean {
  return candidate.state === DECIDE_STATE && candidate.pull === undefined;
}

function hasPick(candidate: Candidate): boolean {
  return candidate.issue.labels.some((label) => label.startsWith(PICKED_BY_PREFIX));
}

export function decideFirst(
  listed: readonly Candidate[],
  worker: Worker | undefined,
  details: Details,
): Op<readonly Candidate[]> {
  return op('decide-first')(async (ctx) => {
    const topModels = worker?.topModels;
    const open = listed.filter(isDecision);
    if (worker === undefined || topModels === undefined || open.length < 2) return listed;
    const rows: { readonly candidate: Candidate; readonly rank: number }[] = [];
    for (const candidate of open) {
      const { number, body } = candidate.issue;
      const picks = hasPick(candidate)
        ? pickMarkersOf(markersOf(await ctx.use(details.comments(number, undefined))))
        : [];
      const rules = worker.vendorRules ?? [];
      rows.push({ candidate, rank: decideRank({ body, picks, rules, topModels }, worker) });
    }
    const placeOf = (candidate: Candidate): number => PRIORITY_ORDER.indexOf(candidate.priority);
    const sorted = rows
      .toSorted((a, b) => {
        const priority = placeOf(a.candidate) - placeOf(b.candidate);
        return priority === 0 ? a.rank - b.rank : priority;
      })
      .map((row) => row.candidate)
      .values();
    return listed.map((candidate) =>
      isDecision(candidate) ? (sorted.next().value ?? candidate) : candidate,
    );
  });
}
