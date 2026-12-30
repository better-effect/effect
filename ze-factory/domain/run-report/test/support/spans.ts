import { parseEvents } from '../../src/events.ts';
import { logSpans } from '../../src/otlp-spans.ts';
import type { LogSpans } from '../../src/otlp-spans.ts';
import type { SpanRecord } from '../../src/otlp-trace.ts';
import { at, timeOf } from './activity.ts';
import { lineOf } from './events.ts';
import type { EventSeed } from './events.ts';

export function spansOf(
  seeds: readonly EventSeed[],
  window: readonly [string, string] = ['10:00:00', '11:00:00'],
  extra: readonly string[] = [],
): LogSpans {
  const { events } = parseEvents([...seeds.map(lineOf), ...extra].join('\n'));
  return logSpans({ events, from: timeOf(window[0]), to: timeOf(window[1]) });
}

export function named(spans: readonly SpanRecord[], name: string): readonly SpanRecord[] {
  return spans.filter((span) => span.name === name);
}

export function clocksOf(span: SpanRecord | undefined): readonly string[] {
  return span === undefined
    ? []
    : [span.from, span.to].map((time) => new Date(time).toISOString().slice(11, 19));
}

export function jobEvents(input: {
  readonly job: string;
  readonly queued: string;
  readonly started: string;
  readonly ended?: string;
  readonly slot?: string;
  readonly runID?: string;
  readonly kind?: string;
  readonly label?: string;
  readonly result?: string;
}): readonly EventSeed[] {
  const { job, queued, started, ended, slot = 'w1', runID, kind = 'request' } = input;
  const waitMs = timeOf(started) - timeOf(queued);
  const base = {
    slot,
    ...(runID === undefined ? {} : { runId: runID }),
  };
  const facts = { job, kind, group: 'short', label: input.label ?? 'pnpm nx run core:test' };
  return [
    { ...base, at: at(queued), event: 'heavy-queued', detail: { ...facts, issue: 7, ahead: 3 } },
    { ...base, at: at(started), event: 'heavy-started', detail: { ...facts, waitMs, lane: 2 } },
    ...(ended === undefined
      ? []
      : [
          {
            ...base,
            at: at(ended),
            event: 'heavy-ended',
            detail: {
              ...facts,
              waitMs,
              runMs: timeOf(ended) - timeOf(started),
              result: input.result ?? 'ok',
            },
          },
        ]),
  ];
}
