import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';
import type { DrainRow, StopRow } from './activity-types.ts';
import type { Span } from './spans.ts';

export const STARTS: readonly ReportEvent['event'][] = Object.freeze([
  'supervisor-start',
  'supervisor-restart',
]);
const STOP_MARKS: readonly ReportEvent['event'][] = Object.freeze([
  'stop-ended',
  'summary-skipped',
  'supervisor-end',
]);
const ALIVE: readonly ReportEvent['event'][] = Object.freeze([
  'tails-recovered',
  'start-timing',
  'start-beat',
  'gh-calls',
  'board-read',
]);
const DRAIN_TIMEOUT = '-drain-timeout';
const SAME_STOP_MS = 60_000;

export interface DirectorLife {
  readonly starts: readonly number[];
  readonly stops: readonly StopRow[];
  readonly drains: readonly DrainRow[];
  readonly downs: readonly Span[];
}

function drainReason(event: ReportEvent): string | undefined {
  if (event.event === 'self-update-drain') return 'self-update';
  if (event.event !== 'stop-asked' || detailText(event, 'kind') !== 'drain') return undefined;
  return `${detailText(event, 'by') ?? 'unknown'}: ${detailText(event, 'why') ?? 'no reason'}`;
}

export function isStop(event: ReportEvent): boolean {
  return STOP_MARKS.includes(event.event);
}

function drainsOf(events: readonly ReportEvent[], until: number): readonly DrainRow[] {
  const drains: DrainRow[] = [];
  for (const [index, event] of events.entries()) {
    const reason = drainReason(event);
    if (reason === undefined || event.at < (drains.at(-1)?.to ?? 0)) continue;
    const later = events.slice(index + 1);
    const end = later.findIndex(isStop);
    const inside = end === -1 ? later : later.slice(0, end);
    drains.push({
      from: event.at,
      to: later[end]?.at ?? until,
      reason,
      open: end === -1,
      timedOut: inside.some((each) => each.event.endsWith(DRAIN_TIMEOUT)),
    });
    if (end === -1) break;
  }
  return drains;
}

function stopsOf(events: readonly ReportEvent[]): readonly StopRow[] {
  const stops: StopRow[] = [];
  for (const event of events.filter(isStop)) {
    const last = stops.at(-1);
    if (last !== undefined && event.at - last.at < SAME_STOP_MS) continue;
    stops.push({
      at: event.at,
      reason: detailText(event, 'reason') ?? 'unknown',
      exit: detailNumber(event, 'exit') ?? detailNumber(event, 'code'),
    });
  }
  return stops;
}

function downsOf(events: readonly ReportEvent[], until: number): readonly Span[] {
  const downs: Span[] = [];
  let from: number | undefined;
  for (const event of events) {
    if (isStop(event) || STARTS.includes(event.event)) from ??= event.at;
    if (from === undefined || !ALIVE.includes(event.event)) continue;
    downs.push({ from, to: event.at });
    from = undefined;
  }
  return from === undefined ? downs : [...downs, { from, to: until }];
}

export function directorLife(events: readonly ReportEvent[], until: number): DirectorLife {
  return {
    starts: events.filter((event) => STARTS.includes(event.event)).map((event) => event.at),
    stops: stopsOf(events),
    drains: drainsOf(events, until),
    downs: downsOf(events, until),
  };
}

export function stopCauseOf(events: readonly ReportEvent[], at: number): string | undefined {
  const before = events.filter((event) => event.at <= at);
  const life = before.slice(before.findLastIndex((event) => STARTS.includes(event.event)) + 1);
  const late = life.findLast((event) => event.event.endsWith(DRAIN_TIMEOUT));
  if (late !== undefined) {
    const name = late.event.slice(0, -DRAIN_TIMEOUT.length);
    return `the runner: the ${name} drain passed ${String(detailNumber(late, 'minutes') ?? 0)} min`;
  }
  const asked = life.findLast((event) => event.event === 'stop-asked');
  if (asked === undefined) return undefined;
  return `${detailText(asked, 'by') ?? 'unknown'}: ${detailText(asked, 'why') ?? 'no reason'}`;
}
