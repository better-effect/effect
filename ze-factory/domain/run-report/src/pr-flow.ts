import type { Anomaly, FlowHour, PrFlow } from './activity-types.ts';
import { detailNumber } from './events.ts';
import type { ReportEvent } from './events.ts';
import type { Span } from './spans.ts';
import { sumOf } from './stats.ts';

const HOUR_MS = 3_600_000;
const FLOW_EVENTS: readonly ReportEvent['event'][] = Object.freeze([
  'pr-opened',
  'pr-lines',
  'new-work-started',
]);

function isMissed(event: ReportEvent): boolean {
  return (detailNumber(event, 'missed') ?? 0) > 0 && event.detail['unblocks'] !== true;
}

function startedLeftOf(event: ReportEvent): number {
  const byRule = event.detail['jumped'] === true || event.detail['unblocks'] === true;
  return byRule ? 0 : (detailNumber(event, 'startedLeft') ?? 0);
}

function isFresh(event: ReportEvent): boolean {
  return event.event === 'new-work-started' && event.detail['progress'] === 'fresh';
}

function hourOf(events: readonly ReportEvent[], span: Span): FlowHour {
  const named = (name: ReportEvent['event']): readonly ReportEvent[] =>
    events.filter((event) => event.event === name && event.at >= span.from && event.at < span.to);
  const boards = named('pr-lines');
  const last = boards.at(-1);
  const started = named('new-work-started');
  return {
    ...span,
    opened: named('pr-opened').length,
    merged: sumOf(boards.map((event) => detailNumber(event, 'merged') ?? 0)),
    openPrs: last === undefined ? undefined : detailNumber(last, 'openPrs'),
    newWork: started.length,
    missed: started.filter(isMissed).length,
    fresh: started.filter(isFresh).length,
    startedLeft: Math.max(0, ...started.map(startedLeftOf)),
  };
}

export function prFlowOf(events: readonly ReportEvent[], window: Span): PrFlow {
  const own = events.filter((event) => FLOW_EVENTS.includes(event.event));
  const hours = new Set(own.map((event) => Math.floor(event.at / HOUR_MS) * HOUR_MS));
  return {
    hours: [...hours]
      .toSorted((a, b) => a - b)
      .map((from) =>
        hourOf(own, {
          from: Math.max(from, window.from),
          to: Math.min(from + HOUR_MS, window.to + 1),
        }),
      ),
    newest: own.findLast((event) => event.event === 'pr-lines'),
    newestFresh: own.findLast(isFresh),
  };
}

export function newWorkFirst(events: readonly ReportEvent[]): readonly Anomaly[] {
  return events
    .filter((event) => event.event === 'new-work-started' && isMissed(event))
    .map((event) => {
      const count = String(detailNumber(event, 'missed') ?? 0);
      const issue = String(detailNumber(event, 'issue') ?? '?');
      const text = `${event.slot ?? 'a slot'} started #${issue} while it could take ${count} lines with an open PR`;
      return { kind: 'new-work-first' as const, text };
    });
}

export function freshWorkFirst(events: readonly ReportEvent[]): readonly Anomaly[] {
  return events
    .filter((event) => event.event === 'new-work-started' && startedLeftOf(event) > 0)
    .map((event) => {
      const issue = String(detailNumber(event, 'issue') ?? '?');
      const text = `${event.slot ?? 'a slot'} started the fresh #${issue} while it could take ${String(startedLeftOf(event))} started lines`;
      return { kind: 'fresh-work-first' as const, text };
    });
}
