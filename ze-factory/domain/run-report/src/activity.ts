import { isNumber, isRecord } from '@better-effect/kernel/guards';
import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';
import type {
  Activity,
  ActivityInput,
  ActivityLimits,
  GhRow,
  Health,
  LaneRow,
  RunFacts,
  RunRow,
} from './activity-types.ts';
import { anomaliesOf } from './anomalies.ts';
import { slotUse } from './director-idle.ts';
import { directorLife, stopCauseOf } from './director-life.ts';
import { loopHealthOf } from './loop-health.ts';
import { heavyJobs } from './heavy-jobs.ts';
import type { HeavyJobFacts } from './heavy-jobs.ts';
import { readyPartOf } from './ready-level.ts';
import { joinRuns } from './run-join.ts';
import type { JoinedRun } from './run-join.ts';
import { splitRun } from './run-split.ts';
import { outcomeOf } from './runs.ts';
import { clipped, overlapMs } from './spans.ts';
import type { Span } from './spans.ts';
import { groupBy, medianOf, sumOf } from './stats.ts';
import { ownerListOf } from './owner-list.ts';
import { stallsOf } from './why-idle.ts';
import { freshWorkFirst, newWorkFirst, prFlowOf } from './pr-flow.ts';

const MINUTE_MS = 60_000;
const QUIET_MS = 900_000;
const LONG_RUN_MINUTES = 60;
const FREE_SLOT_MINUTES = 10;
export const DEFAULT_LIMITS: ActivityLimits = Object.freeze({
  longRunMs: LONG_RUN_MINUTES * MINUTE_MS,
  freeSlotMs: FREE_SLOT_MINUTES * MINUTE_MS,
  gateMs: 5000,
});
const CAUSE_HEAD = 60;
const CAUSE_TAIL = 60;
const TELLS_RUN: readonly ReportEvent['event'][] = Object.freeze(['run-started', 'run-ended']);
const HANDED: readonly string[] = Object.freeze(['handed-off', 'completed']);

export function shortCause(cause: string): string {
  const text = cause.replaceAll(/\s+/gu, ' ').trim();
  return text.length <= CAUSE_HEAD + CAUSE_TAIL
    ? text
    : `${text.slice(0, CAUSE_HEAD)} ... ${text.slice(-CAUSE_TAIL)}`;
}

function endFacts(
  run: JoinedRun,
  events: readonly ReportEvent[],
): Pick<RunRow, 'outcome' | 'cause'> {
  const { end } = run;
  if (end === undefined) return { outcome: run.live ? 'running' : 'no end', cause: undefined };
  const cause = detailText(end, 'cause');
  const outcome = outcomeOf(
    { outcome: detailText(end, 'outcome') ?? 'other', cause },
    detailText(end, 'reason'),
  );
  if (outcome === 'stopped') {
    return { outcome, cause: stopCauseOf(events, end.at) ?? cause };
  }
  return { outcome, cause: cause === undefined ? undefined : shortCause(cause) };
}

export function textIn(
  events: readonly ReportEvent[],
  key: 'state' | 'model' | 'harness',
): string | undefined {
  const told = events.findLast(
    (event) => TELLS_RUN.includes(event.event) && detailText(event, key) !== undefined,
  );
  return told === undefined ? undefined : detailText(told, key);
}

export function issueIn(events: readonly ReportEvent[]): number | undefined {
  return (
    events.find((event) => event.issue !== undefined)?.issue ??
    events.map((event) => detailNumber(event, 'issue')).find((issue) => issue !== undefined)
  );
}

function factsOf(
  run: JoinedRun,
  events: readonly ReportEvent[],
  stops: readonly number[],
): RunFacts {
  const { split, modelSpans, jobs, rounds, gateRounds } = splitRun(run, stops);
  const { runID, slot, from, to, live } = run;
  const row: RunRow = {
    runID,
    slot,
    from,
    to,
    live,
    issue: issueIn(run.events),
    state:
      textIn(run.events, 'state') ?? run.events.find((event) => event.state !== undefined)?.state,
    model: textIn(run.events, 'model'),
    ...endFacts(run, events),
    totalMs: to - from,
    split,
    rounds,
    gateRounds,
  };
  return { row, events: run.events, jobs, modelSpans };
}

function lanesOf(all: readonly HeavyJobFacts[], window: Span): readonly LaneRow[] {
  const jobs = all
    .map((job) => ({ lane: job.lane ?? 'not started', wait: clipped(job.wait, window) }))
    .filter(({ wait }) => wait !== undefined);
  return [...groupBy(jobs, (job) => job.lane).entries()]
    .map(([lane, rows]): LaneRow => {
      const waits = rows.map(({ wait }) => (wait === undefined ? 0 : wait.to - wait.from));
      return {
        lane,
        jobs: rows.length,
        waitMs: sumOf(waits),
        longestMs: Math.max(...waits),
      };
    })
    .toSorted((a, b) => a.lane.localeCompare(b.lane));
}

function ghOf(events: readonly ReportEvent[]): GhRow {
  const calls = events.filter((event) => event.event === 'gh-calls');
  const kinds = new Map<string, number>();
  for (const event of calls) {
    const told = event.detail['kinds'];
    if (!isRecord(told)) continue;
    for (const [kind, count] of Object.entries(told)) {
      if (isNumber(count)) kinds.set(kind, (kinds.get(kind) ?? 0) + count);
    }
  }
  const last = calls.at(-1);
  return {
    calls: sumOf(calls.map((event) => detailNumber(event, 'calls') ?? 0)),
    kinds: [...kinds.entries()].toSorted((a, b) => b[1] - a[1]),
    remaining: last === undefined ? undefined : detailNumber(last, 'remaining'),
  };
}

function shareOf(part: number, whole: number): number | undefined {
  return whole > 0 ? part / whole : undefined;
}

function healthOf(shown: readonly RunFacts[], window: Span, slotMs: number): Health {
  const modelMs = sumOf(shown.map(({ modelSpans }) => overlapMs(modelSpans, window)));
  const rows = shown.map(({ row }) => row);
  const handed = rows.filter((row) => HANDED.includes(row.outcome));
  return {
    slotUse: shareOf(modelMs, slotMs),
    modelShare: shareOf(
      sumOf(rows.map((row) => row.split.model)),
      sumOf(rows.map((row) => row.totalMs)),
    ),
    medianQueueMs: medianOf(rows.map((row) => row.split.queue)),
    claimToHandOffMs: medianOf(handed.map((row) => row.totalMs)),
  };
}

export function buildActivity(input: ActivityInput): Activity {
  const { from, to, unreadable, limits = DEFAULT_LIMITS } = input;
  const window: Span = { from, to };
  const events = input.events.filter((event) => event.at <= to).toSorted((a, b) => a.at - b.at);
  const inside = events.filter((event) => event.at >= from);
  const life = directorLife(events, to);
  const stops = life.downs.map((down) => down.from);
  const active = new Set(
    events.filter((event) => event.at >= from - QUIET_MS).map((event) => event.runID),
  );
  const every = joinRuns(events, to).map((run) => factsOf(run, events, stops));
  const owned = new Set(every.flatMap((each) => each.events));
  const free = events.filter((event) => !owned.has(event));
  const jobs = [...every.flatMap((each) => each.jobs), ...heavyJobs(free, to, stops)];
  const facts = every.filter(({ row }) => !row.live || active.has(row.runID));
  const shown = facts.filter(({ row }) => row.to >= from);
  const runs = facts.map(({ row }) => row);
  const logged: Span = { from: Math.min(to, Math.max(from, events[0]?.at ?? to)), to };
  const ready = readyPartOf(inside, logged);
  const loop = loopHealthOf(inside);
  const use = slotUse(events, runs, life, logged);
  return {
    from,
    to,
    events: inside.length,
    unreadable,
    runs: shown.map(({ row }) => row),
    director: {
      starts: life.starts.filter((at) => at >= from),
      stops: life.stops.filter((stop) => stop.at >= from),
      drains: life.drains.filter((drain) => drain.to > from),
      ...use,
      lanes: lanesOf(jobs, window),
      gh: ghOf(inside),
      ...(ready === undefined ? {} : { ready }),
      ...(loop === undefined ? {} : { loop }),
    },
    stalls: stallsOf(events, to).filter((stall) => stall.to > from),
    owner: ownerListOf(events),
    prFlow: prFlowOf(inside, { from, to }),
    health: healthOf(shown, window, use.slotMs),
    anomalies: [
      ...newWorkFirst(inside),
      ...freshWorkFirst(inside),
      ...anomaliesOf(shown, { events, runs, life, window }, limits),
    ],
  };
}
