import { notImplemented } from '@better-effect/kernel';
import { parseEndLine } from '@better-effect/zf-process-rules';
import type { ParsedMarker } from '@better-effect/zf-process-rules';
import { DAY_MS } from '../config.ts';
import { countsOf, firstDiff, groupOf, textOrder, timeOf } from './order.ts';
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
  const [login = '', machine = 'unknown'] = entry.trace.worker.split('/');
  return entry.trace.worker.includes('/') ? [login, machine] : [entry.author, 'unknown'];
}

const rowOf: (login: string, machine: string, entries: readonly TraceEntry[]) => TotalsRow =
  notImplemented;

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
    byModel: countsOf(entries.map((entry) => entry.trace.model)),
    stops: stopsOf(sweepComments, now),
  };
}
