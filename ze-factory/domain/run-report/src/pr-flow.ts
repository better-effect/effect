import type { Anomaly, FlowHour, PrFlow } from './activity-types.ts';
import { detailNumber } from './events.ts';
import type { ReportEvent } from './events.ts';
import type { Span } from './spans.ts';
import { sumOf } from './stats.ts';

const HOUR_MS = 3_600_000;
const FLOW_EVENTS: readonly string[] = Object.freeze(['pr-opened', 'pr-lines', 'new-work-started']);

function isMissed(event: ReportEvent): boolean {
  return (detailNumber(event, 'missed') ?? 0) > 0 && event.detail['unblocks'] !== true;
}

function hourOf(events: readonly ReportEvent[], span: Span): FlowHour {
  const named = (name: string): readonly ReportEvent[] =>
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
