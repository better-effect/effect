import { notImplemented } from '@better-effect/kernel';
import type { BoardEvent, DayTotals, JobRow, PullRow, TotalsRow } from '../model/types.ts';
import { digits, escapeHTML, hhmm, hhmmss, link, table } from './html.ts';
import type { PullView } from './pull-view.ts';
import { issueLink, text, untilSpan } from './runners.ts';

const NONE = '-';
const JOB_HEADERS = Object.freeze(['job', 'holder', 'model', 'vendor', 'lease left', 'run']);
const OUTCOME_ORDER = Object.freeze([
  'handed-off',
  'completed',
  'blocked',
  'failed',
  'paused',
  'ownership-lost',
  'stopped',
] as const);
const TOTAL_HEADERS = Object.freeze([
  'contributor / machine',
  'runs',
  ...OUTCOME_ORDER,
  'off-path',
  'tokens',
  'cost',
  'unknown',
]);
const EVENT_HEADERS = Object.freeze(['time', 'author', 'worker', 'kind', 'issue', 'fields']);

function jobCells(job: JobRow, now: number): readonly string[] {
  const last = job.lastLease === undefined ? NONE : `last lease ${hhmm(job.lastLease)}`;
  return [
    escapeHTML(job.job),
    text(job.holder ?? 'nobody'),
    text(job.model),
    text(job.vendor),
    job.leaseUntil === undefined ? NONE : untilSpan(job.leaseUntil, now),
    job.run === undefined ? last : escapeHTML(job.run),
  ];
}

export function renderJobs(jobs: readonly JobRow[], now: number): string {
  const rows = jobs.map((job) => jobCells(job, now));
  return `<h2>JOBS</h2>${table(JOB_HEADERS, rows)}`;
}

export const renderPulls: (pulls: readonly PullRow[], now: number, view: PullView) => string =
  notImplemented;

function totalCells(row: TotalsRow): readonly string[] {
  const known = row.unknown < row.runs;
  return [
    escapeHTML(`${row.login} / ${row.machine}`),
    String(row.runs),
    ...OUTCOME_ORDER.map((name) => String(row.outcomes[name])),
    String(row.offPath),
    known ? digits(row.tokens) : NONE,
    known ? `$${row.cost.toFixed(2)}` : NONE,
    String(row.unknown),
  ];
}

function pairText(pairs: readonly (readonly [string, number])[], unit: string): string {
  return pairs.map(([name, count]) => `${escapeHTML(name)} ${String(count)}${unit}`).join(' · ');
}

export function renderTotals(totals: DayTotals): string {
  const models =
    totals.byModel.length === 0 ? '' : `<p>by model: ${pairText(totals.byModel, ' runs')}</p>`;
  const stops = totals.stops
    .map((stop) => `<p>stops ${escapeHTML(stop.runner)}: ${pairText(stop.reasons, '')}</p>`)
    .join('');
  const rows = totals.rows.map(totalCells);
  return `<h2>LAST 24 HOURS</h2>${table(TOTAL_HEADERS, rows)}${models}${stops}`;
}

function eventCells(event: BoardEvent): readonly string[] {
  return [
    link(event.url, hhmmss(event.at)),
    escapeHTML(event.author),
    escapeHTML(event.worker),
    escapeHTML(event.kind),
    issueLink(event.issue),
    escapeHTML(event.fields),
  ];
}

export function renderEvents(events: readonly BoardEvent[]): string {
  return `<h2>EVENTS (newest 50)</h2>${table(EVENT_HEADERS, events.map(eventCells))}`;
}
