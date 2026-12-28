import { isArray, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import type { PrFlow } from './activity-types.ts';
import { detailNumber } from './events.ts';
import type { ReportEvent } from './events.ts';
import { tableOf } from './table.ts';

const HOUR_CHARS = 16;

function reasonLines(event: ReportEvent, key = 'reasons'): readonly string[] {
  const told = event.detail[key];
  if (!isRecord(told)) return [];
  return Object.entries(told)
    .flatMap(([reason, count]) => (isNumber(count) ? [{ reason, count }] : []))
    .toSorted((a, b) => b.count - a.count)
    .map(({ reason, count }) => `  ${String(count)}  ${reason}`);
}

function gapLines(event: ReportEvent): readonly string[] {
  const told = event.detail['gapIssues'];
  if (!isArray(told)) return [];
  return told.flatMap((gap) => {
    if (!isRecord(gap)) return [];
    const { issue, state, why } = gap;
    return isNumber(issue) && isString(state) && isString(why)
      ? [`  gap in the team: #${String(issue)} (${state}): ${why}`]
      : [];
  });
}

function newestLines(event: ReportEvent | undefined): readonly string[] {
  if (event === undefined) return [];
  const count = (key: string): string => String(detailNumber(event, key) ?? 0);
  return [
    `newest board: ${count('openPrs')} open PRs, ${count('lines')} with a line, ${count('free')} free for a slot, ${count('gaps')} that no slot may take, ${count('noLine')} with no open issue`,
    ...reasonLines(event),
    ...gapLines(event),
  ];
}

function freshLines(event: ReportEvent | undefined): readonly string[] {
  if (event === undefined) return [];
  const waiting = String(detailNumber(event, 'startedWaiting') ?? 0);
  return [
    `newest fresh start: ${waiting} started lines with no PR that the slot could not take`,
    ...reasonLines(event, 'startedReasons'),
  ];
}

export function prFlowLines({ hours, newest, newestFresh }: PrFlow): readonly string[] {
  if (hours.length === 0) return ['none'];
  const rows = hours.map((hour) => [
    `${new Date(hour.from).toISOString().slice(0, HOUR_CHARS)}Z`,
    String(hour.opened),
    String(hour.merged),
    String(hour.opened - hour.merged),
    hour.openPrs === undefined ? 'unknown' : String(hour.openPrs),
    String(hour.newWork),
    String(hour.missed),
    String(hour.fresh),
    String(hour.startedLeft),
  ]);
  const head = [
    'hour',
    'opened here',
    'merged',
    'net',
    'open',
    'new work',
    'PR line missed',
    'fresh',
    'started left',
  ];
  return [...tableOf(head, rows), ...newestLines(newest), ...freshLines(newestFresh)];
}
