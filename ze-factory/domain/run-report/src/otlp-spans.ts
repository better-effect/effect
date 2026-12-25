import type { ReportEvent } from './events.ts';
import { heavyJobs } from './heavy-jobs.ts';
import { looseJobTrace, passTrace, startTraces } from './otlp-director.ts';
import { runTraceSpans } from './otlp-runs.ts';
import type { SpanRecord } from './otlp-trace.ts';
import { joinRuns } from './run-join.ts';
import type { Span } from './spans.ts';

export interface LogSpansInput extends Span {
  readonly events: readonly ReportEvent[];
}
export interface LogSpans {
  readonly spans: readonly SpanRecord[];
  readonly traces: number;
  readonly open: number;
}

export function logSpans(input: LogSpansInput): LogSpans {
  const { from, to } = input;
  const events = input.events.filter((event) => event.at <= to).toSorted((a, b) => a.at - b.at);
  const runs = joinRuns(events, to);
  const owned = new Set(runs.flatMap((run) => run.events));
  const loose = events.filter((event) => !owned.has(event));
  const whole = [
    ...runs
      .filter((run) => run.events.some((event) => event.at >= from))
      .map((run) => runTraceSpans(run)),
    ...startTraces(events),
    ...events.map((event) => ({ spans: passTrace(event), open: false })),
    ...heavyJobs(loose, to).map((job) => ({ spans: looseJobTrace(job), open: false })),
  ].filter(({ spans }) => spans.some((span) => span.to >= from));
  return {
    spans: whole.flatMap(({ spans }) => spans),
    traces: whole.length,
    open: whole.filter((trace) => trace.open).length,
  };
}
