import { isNumber, isRecord } from '@better-effect/kernel/guards';
import { detailNumber } from './events.ts';
import type { ReportEvent } from './events.ts';
import type { IdleRow, RunRow } from './activity-types.ts';
import type { DirectorLife } from './director-life.ts';
import { covers, piecesOf } from './spans.ts';
import type { Span } from './spans.ts';

export const NOT_TOLD = 'no reason in the log';

export interface SlotUse {
  readonly slots: number;
  readonly slotMs: number;
  readonly busyMs: number;
  readonly idle: readonly IdleRow[];
}

export function pickReason(event: ReportEvent): string {
  const { skips } = event.detail;
  const codes = isRecord(skips) ? Object.entries(skips) : [];
  const counted = codes.flatMap(([code, count]) => (isNumber(count) ? [{ code, count }] : []));
  const [most] = counted.toSorted((a, b) => b.count - a.count);
  return most === undefined ? 'pick empty: nothing listed' : `pick empty: ${most.code}`;
}

function slotNames(events: readonly ReportEvent[], runs: readonly RunRow[]): ReadonlySet<string> {
  const picked = events.flatMap((event) =>
    event.event === 'pick-empty' && event.slot !== undefined ? [event.slot] : [],
  );
  return new Set([...runs.map((run) => run.slot), ...picked]);
}

export function slotCounter(
  events: readonly ReportEvent[],
  runs: readonly RunRow[],
): (at: number) => number {
  const beats = events.flatMap((event) => {
    const slots = event.event === 'start-beat' ? detailNumber(event, 'slots') : undefined;
    return slots === undefined ? [] : [{ at: event.at, slots }];
  });
  const named = slotNames(events, runs).size;
  return (at) => (beats.findLast((beat) => beat.at <= at) ?? beats[0])?.slots ?? named;
}

export function lastPick(
  picks: readonly ReportEvent[],
  slot: string,
  since: number,
  at: number,
): ReportEvent | undefined {
  return picks.findLast((pick) => pick.slot === slot && pick.at >= since && pick.at <= at);
}

function toldReasons(
  picks: readonly ReportEvent[],
  runs: readonly RunRow[],
  busy: ReadonlySet<string>,
  at: number,
): readonly string[] {
  const slots = new Set(picks.flatMap(({ slot }) => (slot === undefined ? [] : [slot])));
  return [...slots]
    .filter((slot) => !busy.has(slot))
    .flatMap((slot) => {
      const since = runs.findLast((run) => run.slot === slot && run.to <= at)?.to ?? 0;
      const pick = lastPick(picks, slot, since, at);
      return pick === undefined ? [] : [pickReason(pick)];
    });
}

export function slotUse(
  events: readonly ReportEvent[],
  runs: readonly RunRow[],
  life: DirectorLife,
  window: Span,
): SlotUse {
  const countAt = slotCounter(events, runs);
  const picks = events.filter((event) => event.event === 'pick-empty');
  const beats = events.filter((event) => event.event === 'start-beat');
  const spans: readonly Span[] = [...runs, ...life.drains, ...life.downs];
  const cuts = [
    ...spans.flatMap((span) => [span.from, span.to]),
    ...[...picks, ...beats].map((event) => event.at),
  ];
  const idle = new Map<string, number>();
  const add = (reason: string, ms: number): void => {
    if (ms > 0) idle.set(reason, (idle.get(reason) ?? 0) + ms);
  };
  let slotMs = 0;
  let busyMs = 0;
  for (const piece of piecesOf(window, cuts)) {
    const length = piece.to - piece.from;
    const busy = new Set(runs.filter((run) => covers(run, piece.from)).map((run) => run.slot));
    const slots = Math.max(countAt(piece.from), busy.size);
    const free = slots - busy.size;
    slotMs += slots * length;
    busyMs += busy.size * length;
    if (life.downs.some((down) => covers(down, piece.from))) add('restart', free * length);
    else if (life.drains.some((drain) => covers(drain, piece.from))) add('drain', free * length);
    else {
      const told = toldReasons(picks, runs, busy, piece.from).slice(0, free);
      for (const reason of told) add(reason, length);
      add(NOT_TOLD, (free - told.length) * length);
    }
  }
  return {
    slots: countAt(window.to),
    slotMs,
    busyMs,
    idle: [...idle.entries()]
      .map(([reason, ms]) => ({ reason, ms }))
      .toSorted((a, b) => b.ms - a.ms),
  };
}
