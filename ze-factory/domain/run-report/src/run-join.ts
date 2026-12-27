import { isRunID } from '@better-effect/zf-model';
import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';
import { claimedAtOf, slotOfRun } from './runs.ts';
import { groupBy } from './stats.ts';
import type { Span } from './spans.ts';

export interface JoinedRun extends Span {
  readonly runID: string;
  readonly slot: string;
  readonly end: ReportEvent | undefined;
  readonly live: boolean;
  readonly events: readonly ReportEvent[];
}

const LATE_MS = 5000;
const OF_NO_RUN: readonly ReportEvent['event'][] = Object.freeze(['line-skipped', 'pick-empty']);

function endTimeOf(end: ReportEvent): number {
  const stated = Date.parse(detailText(end, 'at') ?? '');
  return Number.isFinite(stated) && stated <= end.at ? stated : end.at;
}

interface Claim {
  readonly runID: string;
  readonly slot: string;
  readonly from: number;
}

function claimsOf(events: readonly ReportEvent[]): readonly Claim[] {
  const runIDs = new Set(events.flatMap(({ runID }) => (runID === undefined ? [] : [runID])));
  return [...runIDs]
    .filter((runID) => isRunID(runID))
    .flatMap((runID) => {
      const from = claimedAtOf(runID);
      return from === undefined ? [] : [{ runID, slot: slotOfRun(runID), from }];
    })
    .toSorted((a, b) => a.from - b.from);
}

function boundOf(
  claim: Claim,
  own: readonly ReportEvent[],
  next: Claim | undefined,
  until: number,
): Omit<JoinedRun, 'events'> {
  const end = own.findLast((event) => event.event === 'run-ended');
  if (end !== undefined) {
    return { ...claim, to: Math.max(claim.from, endTimeOf(end)), end, live: false };
  }
  if (next === undefined) return { ...claim, to: Math.max(claim.from, until), end, live: true };
  const last = own.at(-1)?.at ?? claim.from;
  return { ...claim, to: Math.max(claim.from, Math.min(last, next.from)), end, live: false };
}

function itemOf(event: ReportEvent): number | undefined {
  return event.issue ?? detailNumber(event, 'issue');
}

function ownerOf(
  event: ReportEvent,
  runs: readonly Omit<JoinedRun, 'events'>[],
  issues: ReadonlyMap<string, number>,
): string | undefined {
  const run = runs.findLast((each) => each.from <= event.at);
  if (run === undefined || event.at > run.to + LATE_MS) return undefined;
  const item = itemOf(event);
  const issue = issues.get(run.runID);
  return item !== undefined && issue !== undefined && item !== issue ? undefined : run.runID;
}

function issuesOf(events: readonly ReportEvent[]): ReadonlyMap<string, number> {
  const issues = new Map<string, number>();
  for (const event of events) {
    const issue =
      event.issue ?? (event.event === 'run-ended' ? detailNumber(event, 'issue') : undefined);
    if (event.runID !== undefined && issue !== undefined) issues.set(event.runID, issue);
  }
  return issues;
}

export function joinRuns(events: readonly ReportEvent[], until: number): readonly JoinedRun[] {
  const own = Map.groupBy(events, (event) => event.runID);
  const bySlot = groupBy(claimsOf(events), (claim) => claim.slot);
  const runs = new Map(
    [...bySlot.entries()].map(([slot, claims]) => [
      slot,
      claims.map((claim, index) =>
        boundOf(claim, own.get(claim.runID) ?? [], claims[index + 1], until),
      ),
    ]),
  );
  const issues = issuesOf(events);
  const taken = Map.groupBy(events, (event) => {
    if (event.runID !== undefined) return event.runID;
    if (event.slot === undefined || OF_NO_RUN.includes(event.event)) return undefined;
    return ownerOf(event, runs.get(event.slot) ?? [], issues);
  });
  return [...runs.values()]
    .flat()
    .map((run) => ({ ...run, events: taken.get(run.runID) ?? [] }))
    .toSorted((a, b) => a.to - b.to);
}
