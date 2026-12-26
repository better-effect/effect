import { STARTS } from './director-life.ts';
import type { ReportEvent } from './events.ts';
import type { Span } from './spans.ts';

const LIVE = 'otel-started';
const FAILED = 'otel-failed';

export function liveSpansOf(events: readonly ReportEvent[]): readonly Span[] {
  const live: Span[] = [];
  let from: number | undefined;
  for (const event of events) {
    const ends = STARTS.includes(event.event) || event.event === LIVE || event.event === FAILED;
    if (!ends) continue;
    if (from !== undefined) live.push({ from, to: event.at });
    from = event.event === LIVE ? event.at : undefined;
  }
  return from === undefined ? live : [...live, { from, to: Number.POSITIVE_INFINITY }];
}

export function sentLive(live: readonly Span[], spans: readonly Span[]): boolean {
  const from = Math.min(...spans.map((span) => span.from));
  return live.some((span) => span.from <= from && from < span.to);
}
