import { isNumber, isRecord } from '@better-effect/kernel/guards';
import { callRowsOf } from './call-rows.ts';
import { detailNumber } from './events.ts';
import type { ReportEvent } from './events.ts';
import { groupBy, sumOf } from './stats.ts';
import { secondsText, tableOf } from './table.ts';

const KINDS_SHOWN = 10;
const SECOND_MS = 1000;

export interface CallKindRow {
  readonly kind: string;
  readonly count: number;
  readonly totalMs: number;
  readonly longestMs: number;
}
export interface LoopHealth {
  readonly gauges: number;
  readonly lagMs: number;
  readonly use: number;
  readonly children: number;
  readonly inFlight: number;
  readonly waiting: readonly (readonly [string, number])[];
  readonly blocks: number;
  readonly blockedMs: number;
  readonly longestBlockMs: number;
  readonly slowTicks: number;
  readonly calls: readonly CallKindRow[];
  readonly dropped: number;
}

function numberAt(event: ReportEvent, part: string, key: string): number {
  const found = event.detail[part];
  const value = isRecord(found) ? found[key] : undefined;
  return isNumber(value) ? value : 0;
}

function waitingOf(gauges: readonly ReportEvent[]): readonly (readonly [string, number])[] {
  const most = new Map<string, number>();
  for (const { detail } of gauges) {
    const { lanes } = detail;
    if (!isRecord(lanes)) continue;
    for (const [group, lane] of Object.entries(lanes)) {
      const waiting = isRecord(lane) ? lane['waiting'] : undefined;
      if (isNumber(waiting)) most.set(group, Math.max(most.get(group) ?? 0, waiting));
    }
  }
  return [...most];
}

function callsOf(events: readonly ReportEvent[]): readonly CallKindRow[] {
  const rows = events.flatMap(callRowsOf);
  return [...groupBy(rows, (row) => row.kind)]
    .map(([kind, all]): CallKindRow => {
      const times = all.map((row) => row.to - row.from);
      return {
        kind,
        count: all.length,
        totalMs: sumOf(times),
        longestMs: Math.max(...times),
      };
    })
    .toSorted((a, b) => b.totalMs - a.totalMs);
}

export function loopHealthOf(events: readonly ReportEvent[]): LoopHealth | undefined {
  const named = (name: ReportEvent['event']): readonly ReportEvent[] =>
    events.filter((event) => event.event === name);
  const gauges = named('gauges');
  const blocks = named('loop-blocked');
  const calls = named('call-times');
  if (gauges.length + blocks.length + calls.length === 0) return undefined;
  const most = (values: readonly number[]): number => Math.max(0, ...values);
  const lasted = blocks.map((event) => detailNumber(event, 'ms') ?? 0);
  return {
    gauges: gauges.length,
    lagMs: most(gauges.map((event) => numberAt(event, 'loop', 'max'))),
    use: most(gauges.map((event) => numberAt(event, 'loop', 'use'))),
    children: most(gauges.map((event) => detailNumber(event, 'children') ?? 0)),
    inFlight: most(gauges.map((event) => numberAt(event, 'gh', 'inFlight'))),
    waiting: waitingOf(gauges),
    blocks: sumOf(blocks.map((event) => 1 + (detailNumber(event, 'more') ?? 0))),
    blockedMs: sumOf(lasted),
    longestBlockMs: most(lasted),
    slowTicks: named('tick-times').length,
    calls: callsOf(calls),
    dropped: sumOf(calls.map((event) => detailNumber(event, 'dropped') ?? 0)),
  };
}

function seconds(ms: number): string {
  return secondsText(ms / SECOND_MS);
}

export function loopHealthLines(health: LoopHealth | undefined): readonly string[] {
  if (health === undefined) return [];
  const waiting = health.waiting.map(([group, count]) => `${group} ${String(count)}`).join(', ');
  const dropped = health.dropped === 0 ? '' : `, not kept: ${String(health.dropped)}`;
  return [
    '',
    'Loop and calls',
    `blocked loop: ${String(health.blocks)} times, ${seconds(health.blockedMs)} s told, longest ${seconds(health.longestBlockMs)} s; ticks of 1 s or more: ${String(health.slowTicks)}`,
    `most in ${String(health.gauges)} gauges: lag ${seconds(health.lagMs)} s, loop use ${String(Math.round(health.use * 100))}%, child processes ${String(health.children)}, calls at the same time ${String(health.inFlight)}${waiting === '' ? '' : `, waiting jobs: ${waiting}`}`,
    ...(health.calls.length === 0
      ? []
      : [
          `GitHub and git calls, in seconds${dropped}`,
          ...tableOf(
            ['call', 'count', 'sum', 'longest'],
            health.calls
              .slice(0, KINDS_SHOWN)
              .map((row) => [
                row.kind,
                String(row.count),
                seconds(row.totalMs),
                seconds(row.longestMs),
              ]),
          ),
        ]),
  ];
}
