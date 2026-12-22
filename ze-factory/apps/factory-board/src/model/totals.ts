import { parseEndLine } from '@better-effect/zf-process-rules';
import type { ParsedMarker } from '@better-effect/zf-process-rules';
import { DAY_MS } from '../config.ts';
import {
  countsOf,
  firstDiff,
  groupOf,
  mergedCounts,
  runnerOfWorker,
  textOrder,
  timeOf,
  totalOf,
} from './order.ts';
import type { BoardComment, DayTotals, MarkedComment, RunnerStops, TotalsRow } from './types.ts';

type TraceMarker = Extract<ParsedMarker, { readonly kind: 'trace' }>;

interface TraceEntry {
  readonly author: string;
  readonly trace: TraceMarker;
}

function tracesOf(marked: readonly MarkedComment[], now: number): readonly TraceEntry[] {
  return marked.flatMap(({ comment, marker }) =>
    marker.kind === 'trace' && timeOf(comment.createdAt) >= now - DAY_MS
      ? [{ author: comment.author, trace: marker }]
      : [],
  );
}

function runnerOf(entry: TraceEntry): readonly [string, string] {
  return runnerOfWorker(entry.trace.worker, entry.author);
}

function rowOf(login: string, machine: string, entries: readonly TraceEntry[]): TotalsRow {
  const traces = entries.map((entry) => entry.trace);
  const count = (name: TraceMarker['outcome']): number =>
    traces.filter((trace) => trace.outcome === name).length;
  const known = traces.flatMap((trace) =>
    trace.tokens === 'unknown' || typeof trace.cost !== 'number'
      ? []
      : [{ tokens: trace.tokens, cost: trace.cost }],
  );
  return {
    login,
    machine,
    runs: traces.length,
    outcomes: {
      completed: count('completed'),
      'handed-off': count('handed-off'),
      blocked: count('blocked'),
      paused: count('paused'),
      failed: count('failed'),
      'ownership-lost': count('ownership-lost'),
      stopped: count('stopped'),
    },
    offPath: totalOf(traces.map((trace) => trace.offPath)),
    tokens:
      totalOf(known.map((item) => item.tokens)) +
      totalOf(
        traces.flatMap((t) =>
          t.cost === 'unpriced' && typeof t.tokens === 'number' ? [t.tokens] : [],
        ),
      ),
    cost: totalOf(known.map((item) => item.cost)),
    unknown: traces.length - known.length,
    models: countsOf(traces.map((trace) => trace.model)),
  };
}

function stopsOf(sweepComments: readonly BoardComment[], now: number): readonly RunnerStops[] {
  const ends = sweepComments.flatMap((comment) => {
    const end = parseEndLine(comment.body);
    return end !== undefined && timeOf(end.at) >= now - DAY_MS ? [end] : [];
  });
  return [...groupOf(ends, (end) => `${end.login}/${end.machine}`)]
    .toSorted(([a], [b]) => textOrder(a, b))
    .map(([runner, group]) => ({ runner, reasons: countsOf(group.map((end) => end.reason)) }));
}

export function dayTotals(
  marked: readonly MarkedComment[],
  sweepComments: readonly BoardComment[],
  now: number,
): DayTotals {
  const entries = tracesOf(marked, now);
  const rows = [...groupOf(entries, (entry) => runnerOf(entry).join('/'))].map(([, group]) => {
    const [login = '', machine = ''] = group.map(runnerOf).at(0) ?? [];
    return rowOf(login, machine, group);
  });
  return {
    rows: rows.toSorted((a, b) =>
      firstDiff(textOrder(a.login, b.login), textOrder(a.machine, b.machine)),
    ),
    byModel: mergedCounts(rows.flatMap((row) => row.models)),
    stops: stopsOf(sweepComments, now),
  };
}
