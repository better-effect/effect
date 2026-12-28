import { compared, counted, groupBy, maxOf, medianOf, percentileOf, sumOf } from './stats.ts';
import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';
import { OUTCOME_COLUMNS } from '@better-effect/zf-model';
import { UNKNOWN_STATE, causeKey, claimedAtOf } from './runs.ts';
import type { RunEnd } from './runs.ts';
import type { FolderFacts } from './folder.ts';
import { roundCauseOf } from './rounds.ts';
import { PHASES } from './report-types.ts';
import type {
  CauseRow,
  ExpensiveRow,
  HeavyRow,
  OrderRow,
  PhaseStat,
  RoundRow,
  SkipRow,
  TimeRow,
  TokenRow,
  TokenSection,
} from './report-types.ts';

const MINUTE_MS = 60_000;
const SECOND_MS = 1_000;
const TOP_ORDERS = 3;
const P90 = 90;
const COOLDOWN_PREFIX = 'cooldown until ';
export const COOLDOWN_WORD = 'cooldown';

export function stateOf(end: RunEnd, folder: FolderFacts | undefined): string {
  return end.state ?? folder?.state ?? UNKNOWN_STATE;
}

export function ordersOf(
  ends: readonly RunEnd[],
  folders: ReadonlyMap<string, FolderFacts>,
): readonly OrderRow[] {
  const groups = groupBy(ends, (end) => stateOf(end, folders.get(end.runID)));
  return [...groups.entries()]
    .map(([state, items]): OrderRow => {
      const counts: Record<string, number> = {};
      for (const outcome of [...OUTCOME_COLUMNS, 'other']) {
        counts[outcome] = items.filter((end) => end.outcome === outcome).length;
      }
      return { state, counts, total: items.length };
    })
    .toSorted((left, right) => left.state.localeCompare(right.state));
}

export function causesOf(ends: readonly RunEnd[]): readonly CauseRow[] {
  const sad = ends.filter((end) => end.outcome === 'failed' || end.outcome === 'blocked');
  const rows = counted(sad.map((end) => `${end.outcome}\u0000${causeKey(end.cause)}`));
  return rows.map(([key, count]): CauseRow => {
    const [outcome = '', cause = ''] = key.split('\u0000');
    return { outcome, cause, count };
  });
}

function gap(from: number | undefined, to: number | undefined): number | undefined {
  if (from === undefined || to === undefined || to < from) return undefined;
  return (to - from) / MINUTE_MS;
}

export function phasesOf(
  end: RunEnd,
  folder: FolderFacts | undefined,
): readonly (number | undefined)[] {
  if (folder === undefined) return PHASES.map(() => undefined);
  return [
    gap(claimedAtOf(end.runID), folder.orderAt),
    gap(folder.orderAt, folder.firstResultAt),
    gap(folder.firstResultAt, folder.acceptedAt),
    gap(folder.acceptedAt, folder.endedAt ?? end.at),
  ];
}

function statOf(values: readonly number[]): PhaseStat | undefined {
  const median = medianOf(values);
  const max = maxOf(values);
  return median === undefined || max === undefined
    ? undefined
    : { runs: values.length, median, max };
}

export function timesOf(
  ends: readonly RunEnd[],
  folders: ReadonlyMap<string, FolderFacts>,
): readonly TimeRow[] {
  const groups = groupBy(ends, (end) => stateOf(end, folders.get(end.runID)));
  return [...groups.entries()]
    .map(([state, items]): TimeRow => {
      const rows = items.map((end) => phasesOf(end, folders.get(end.runID)));
      return {
        state,
        phases: PHASES.map((_, index) =>
          statOf(rows.map((row) => row[index]).filter((value) => value !== undefined)),
        ),
      };
    })
    .toSorted((left, right) => left.state.localeCompare(right.state));
}

export function roundsOf(folders: readonly FolderFacts[]): readonly RoundRow[] {
  const causes = folders.flatMap((folder) => folder.causes.map((line) => roundCauseOf(line)));
  return counted(causes.map((cause) => `${cause.group}\u0000${cause.key}`)).map(
    ([key, count]): RoundRow => {
      const [group = '', name = ''] = key.split('\u0000');
      return { group, key: name, count };
    },
  );
}

function tokenRow(label: string, ends: readonly RunEnd[]): TokenRow | undefined {
  const values = ends.map((end) => end.tokens).filter((value) => value !== undefined);
  const median = medianOf(values);
  return median === undefined
    ? undefined
    : { label, runs: values.length, sum: sumOf(values), median };
}

function tokenRows(groups: ReadonlyMap<string, readonly RunEnd[]>): readonly TokenRow[] {
  return [...groups.entries()]
    .map(([label, items]) => tokenRow(label, items))
    .filter((row) => row !== undefined)
    .toSorted(
      (left, right) => compared(right.sum, left.sum) ?? left.label.localeCompare(right.label),
    );
}

export function tokensOf(
  ends: readonly RunEnd[],
  folders: ReadonlyMap<string, FolderFacts>,
): TokenSection {
  const modelOf = (end: RunEnd): string =>
    `${end.harness ?? 'unknown'} ${end.model ?? folders.get(end.runID)?.model ?? 'unknown'}`;
  const known = ends.filter((end) => end.tokens !== undefined);
  const top = known
    .map((end): ExpensiveRow => ({
      runID: end.runID,
      state: stateOf(end, folders.get(end.runID)),
      tokens: end.tokens ?? 0,
    }))
    .toSorted(
      (left, right) => compared(right.tokens, left.tokens) ?? left.runID.localeCompare(right.runID),
    )
    .slice(0, TOP_ORDERS);
  return {
    known: known.length,
    runs: ends.length,
    byState: tokenRows(groupBy(known, (end) => stateOf(end, folders.get(end.runID)))),
    byModel: tokenRows(groupBy(known, modelOf)),
    top,
  };
}

interface HeavyJob {
  readonly kind: string;
  readonly wait: number;
}

function heavyJobsOf(events: readonly ReportEvent[]): readonly HeavyJob[] {
  const waiting = new Map<string, string[]>();
  const jobs: HeavyJob[] = [];
  const queued = (event: ReportEvent): void => {
    const slot = event.slot ?? '';
    waiting.set(slot, [...(waiting.get(slot) ?? []), detailText(event, 'kind') ?? 'unknown']);
  };
  const ended = (event: ReportEvent): void => {
    const slot = event.slot ?? '';
    const kinds = waiting.get(slot) ?? [];
    const first = kinds.shift() ?? 'unknown';
    waiting.set(slot, kinds);
    jobs.push({
      kind: detailText(event, 'kind') ?? first,
      wait: (detailNumber(event, 'waitMs') ?? 0) / SECOND_MS,
    });
  };
  for (const event of events) {
    if (event.event === 'heavy-queued') queued(event);
    else if (event.event === 'heavy-ended') ended(event);
  }
  return jobs;
}

export function heavyOf(events: readonly ReportEvent[]): readonly HeavyRow[] {
  const jobs = heavyJobsOf(events);
  return [...groupBy(jobs, (job) => job.kind).entries()]
    .map(([kind, items]): HeavyRow => {
      const waits = items.map((item) => item.wait);
      return {
        kind,
        jobs: items.length,
        median: medianOf(waits) ?? 0,
        p90: percentileOf(waits, P90) ?? 0,
        max: maxOf(waits) ?? 0,
      };
    })
    .toSorted(
      (left, right) => compared(right.jobs, left.jobs) ?? left.kind.localeCompare(right.kind),
    );
}

export function skipsOf(events: readonly ReportEvent[]): readonly SkipRow[] {
  const reasons = events
    .filter((event) => event.event === 'line-skipped')
    .map((event) => {
      const why = detailText(event, 'why') ?? 'no reason';
      return why.startsWith(COOLDOWN_PREFIX) ? COOLDOWN_WORD : why;
    });
  return counted(reasons).map(([why, count]): SkipRow => ({ why, count }));
}
