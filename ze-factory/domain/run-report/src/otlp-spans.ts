import type { ReportEvent } from './events.ts';
import { heavyJobs } from './heavy-jobs.ts';
import { looseJobTrace, passTrace, startTraces, timedTrace } from './otlp-director.ts';
import { liveSpansOf, sentLive } from './live-spans.ts';
import { runTraceSpans } from './otlp-runs.ts';
import type { SpanRecord } from './otlp-trace.ts';
import { joinRuns } from './run-join.ts';
import type { Span } from './spans.ts';

export interface LogSpansInput extends Span {
  readonly events: readonly ReportEvent[];
  readonly all?: boolean;
}
export interface LogSpans {
  readonly spans: readonly SpanRecord[];
  readonly traces: number;
  readonly open: number;
  readonly live: number;
}

export function logSpans(input: LogSpansInput): LogSpans {
  const { from, to } = input;
  const events = input.events.filter((event) => event.at <= to).toSorted((a, b) => a.at - b.at);
  const runs = joinRuns(events, to);
  const owned = new Set(runs.flatMap((run) => run.events));
  const loose = events.filter((event) => !owned.has(event));
  const live = input.all === true ? [] : liveSpansOf(events);
  const found = [
    ...runs
      .filter((run) => run.events.some((event) => event.at >= from))
      .map((run) => runTraceSpans(run)),
    ...startTraces(events),
    ...events.map((event) => ({ spans: passTrace(event), open: false })),
    ...events.map((event) => ({ spans: timedTrace(event), open: false })),
    ...heavyJobs(loose, to).map((job) => ({ spans: looseJobTrace(job), open: false })),
  ].filter(({ spans }) => spans.some((span) => span.to >= from));
  const whole = found.filter(({ spans }) => !sentLive(live, spans));
  return {
    spans: whole.flatMap(({ spans }) => spans),
    traces: whole.length,
    open: whole.filter((trace) => trace.open).length,
    live: found.length - whole.length,
  };
}
