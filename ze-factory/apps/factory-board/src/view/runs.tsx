import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import { textOrder } from '../model/order.ts';
import { durationText } from '../model/texts.ts';
import type { RunRow } from '../model/types.ts';
import {
  bodyRow,
  digits,
  dayTime,
  hhmmss,
  link,
  sinceAt,
  table,
  tableOf,
  uniqueKey,
} from './ui.tsx';
import { issueLink } from './runners.tsx';
import { searchWith, sortHeads, sortViewOf, sortedBy, toggleSort } from './sort.tsx';
import type { SortSpec, SortView } from './sort.tsx';

export type RunSortKey =
  | 'started'
  | 'worker'
  | 'issue'
  | 'model'
  | 'stage'
  | 'result'
  | 'time'
  | 'offpath'
  | 'tokens'
  | 'cost';

export const RUN_SORT_KEYS: readonly RunSortKey[] = Object.freeze([
  'started',
  'worker',
  'issue',
  'model',
  'stage',
  'result',
  'time',
  'offpath',
  'tokens',
  'cost',
]);

export interface RunView extends SortView<RunSortKey> {
  readonly open: string;
}

export const RUN_PREFIX = 'run-';
const OPEN_KEY = 'run';
const NONE = '-';
const MARKER_HEADERS = Object.freeze(['time', 'kind', 'fields']);

function numberOf(value: number | 'unknown' | 'unpriced' | undefined): number {
  return typeof value === 'number' ? value : -1;
}

function durationOf(run: RunRow): number {
  return run.endedAt - run.startedAt;
}

export const RUN_SORT: SortSpec<RunSortKey, RunRow> = Object.freeze({
  keys: RUN_SORT_KEYS,
  labels: Object.freeze({
    started: 'started',
    worker: 'worker',
    issue: 'issue',
    model: 'model',
    stage: 'stage · step',
    result: 'result',
    time: 'time',
    offpath: 'off-path',
    tokens: 'tokens',
    cost: 'cost',
  }),
  compares: Object.freeze({
    started: (a: RunRow, b: RunRow) => a.startedAt - b.startedAt,
    worker: (a: RunRow, b: RunRow) => textOrder(a.worker, b.worker),
    issue: (a: RunRow, b: RunRow) => a.issue - b.issue,
    model: (a: RunRow, b: RunRow) => textOrder(a.model, b.model),
    stage: (a: RunRow, b: RunRow) => textOrder(a.stage ?? '', b.stage ?? ''),
    result: (a: RunRow, b: RunRow) => textOrder(a.result, b.result),
    time: (a: RunRow, b: RunRow) => durationOf(a) - durationOf(b),
    offpath: (a: RunRow, b: RunRow) => numberOf(a.trace?.offPath) - numberOf(b.trace?.offPath),
    tokens: (a: RunRow, b: RunRow) => numberOf(a.trace?.tokens) - numberOf(b.trace?.tokens),
    cost: (a: RunRow, b: RunRow) => numberOf(a.trace?.cost) - numberOf(b.trace?.cost),
  }),
  sortKey: 'runsort',
  orderKey: 'runorder',
  prefix: 'runsort-',
});

export function runViewOf(search: string): RunView {
  return {
    ...sortViewOf(RUN_SORT, search),
    open: new URLSearchParams(search).get(OPEN_KEY) ?? '',
  };
}

export function runSortSearch(search: string, key: string): string {
  return toggleSort(RUN_SORT, search, key);
}

export function openSearch(search: string, run: string): string {
  return searchWith(search, OPEN_KEY, runViewOf(search).open === run ? '' : run);
}

export function viewRuns(rows: readonly RunRow[], view: RunView): readonly RunRow[] {
  return sortedBy(RUN_SORT, rows, view);
}

function stageText(run: RunRow): string {
  const text = [run.stage, run.step].filter((part) => part !== undefined).join(' · ');
  return text === '' ? NONE : text;
}

function timeCell(run: RunRow, now: number): ReactNode {
  return run.result === 'works' ? sinceAt(run.startedAt, now) : durationText(durationOf(run));
}

function factCells(run: RunRow): readonly string[] {
  const { trace } = run;
  if (trace === undefined) return [NONE, NONE, NONE];
  const { offPath, tokens, cost } = trace;
  return [
    String(offPath),
    typeof tokens === 'number' ? digits(tokens) : tokens,
    typeof cost === 'number' ? `$${cost.toFixed(2)}` : cost,
  ];
}

function runCells(run: RunRow, now: number): readonly ReactNode[] {
  const open = (
    <button type="button" id={`${RUN_PREFIX}${uniqueKey(run.key)}`} className="sort">
      {dayTime(run.startedAt, now)}
    </button>
  );
  return [
    open,
    run.worker,
    issueLink(run.issue),
    run.model,
    stageText(run),
    run.result,
    timeCell(run, now),
    ...factCells(run),
  ];
}

function runRow(run: RunRow, now: number): ReactNode {
  return bodyRow(runCells(run, now), run.key);
}

function markersRow(run: RunRow): ReactNode {
  const rows = run.markers.map((marker) => [
    link(marker.url, hhmmss(marker.at)),
    marker.kind,
    marker.fields,
  ]);
  return (
    <tr className="markers">
      <td colSpan={10}>{table(MARKER_HEADERS, rows)}</td>
    </tr>
  );
}

export function renderRuns(rows: readonly RunRow[], now: number, view: RunView): ReactNode {
  const shown = viewRuns(rows, view);
  const body = list(
    shown.map((run) => (
      <>
        {runRow(run, now)}
        {run.key === view.open ? markersRow(run) : null}
      </>
    )),
  );
  return (
    <>
      <h2>RUNS ({String(shown.length)})</h2>
      {tableOf(sortHeads(RUN_SORT, view), body)}
    </>
  );
}
