import { detailNumber } from './events.ts';
import type { ReportEvent } from './events.ts';
import type { Span } from './spans.ts';
import { medianOf } from './stats.ts';

const PREFIX = 'ready-';
export const READY_SLICES = 12;

export interface ReadyPart {
  readonly made: number;
  readonly adopted: number;
  readonly missed: number;
  readonly stale: number;
  readonly dropped: number;
  readonly adoptRate: number | undefined;
  readonly savedMs: number | undefined;
  readonly adoptedOrderMs: number | undefined;
  readonly missedOrderMs: number | undefined;
  readonly levels: readonly number[];
}

interface Level {
  readonly at: number;
  readonly level: number;
}

function levelsOf(events: readonly ReportEvent[]): readonly Level[] {
  return events.flatMap((event) => {
    const level = detailNumber(event, 'level');
    return level === undefined ? [] : [{ at: event.at, level }];
  });
}

function meanIn(levels: readonly Level[], from: number, to: number): number {
  const before = levels.findLast((each) => each.at <= from);
  const inside = levels.filter((each) => each.at > from && each.at < to);
  const steps = [{ at: from, level: before?.level ?? 0 }, ...inside];
  const area = steps.reduce(
    (sum, step, index) => sum + step.level * ((steps[index + 1]?.at ?? to) - step.at),
    0,
  );
  return to > from ? area / (to - from) : 0;
}

export function readyPartOf(events: readonly ReportEvent[], window: Span): ReadyPart | undefined {
  const own = events.filter((event) => event.event.startsWith(PREFIX));
  const [first] = own;
  if (first === undefined) return undefined;
  const named = (name: ReportEvent['event']): readonly ReportEvent[] =>
    own.filter((event) => event.event === name);
  const median = (name: ReportEvent['event'], key: string): number | undefined =>
    medianOf(named(name).flatMap((event) => detailNumber(event, key) ?? []));
  const adopted = named('ready-adopted').length;
  const missed = named('ready-missed').length;
  const from = Math.max(window.from, first.at);
  const step = (window.to - from) / READY_SLICES;
  const levels = levelsOf(own);
  return {
    made: named('ready-made').length,
    adopted,
    missed,
    stale: named('ready-stale').length,
    dropped: named('ready-dropped').length,
    adoptRate: adopted + missed === 0 ? undefined : adopted / (adopted + missed),
    savedMs: median('ready-adopted', 'savedMs'),
    adoptedOrderMs: median('ready-adopted', 'orderMs'),
    missedOrderMs: median('ready-missed', 'orderMs'),
    levels: Array.from({ length: READY_SLICES }, (_, index) =>
      meanIn(levels, from + index * step, from + (index + 1) * step),
    ),
  };
}
