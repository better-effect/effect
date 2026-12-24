import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import type { BoardEvent, DayTotals, JobRow, PullRow, TotalsRow } from '../model/types.ts';
import { clip, digits, hhmm, hhmmss, link, table } from './ui.tsx';
import { PULL_SORT, viewPulls } from './pull-view.ts';
import type { PullView } from './pull-view.ts';
import { journeyLink, issueLink, sinceSpan, text, untilSpan } from './runners.tsx';
import { sortHeads } from './sort.tsx';

const NONE = '-';
const JOB_HEADERS = Object.freeze(['job', 'holder', 'model', 'vendor', 'lease left', 'run']);
export const OUTCOME_ORDER = Object.freeze([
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
  'traces',
  ...OUTCOME_ORDER,
  'off-path',
  'tokens',
  'cost',
  'unknown',
]);
const EVENT_HEADERS = Object.freeze(['time', 'author', 'worker', 'kind', 'issue', 'fields']);

function runCell(job: JobRow): ReactNode {
  const last = job.lastLease === undefined ? undefined : `last lease ${hhmm(job.lastLease)}`;
  const shown = job.run ?? last;
  if (shown === undefined) return NONE;
  return job.url === undefined ? shown : link(job.url, shown);
}

function jobCells(job: JobRow, now: number): readonly ReactNode[] {
  return [
    job.job,
    text(job.holder ?? 'nobody'),
    text(job.model),
    text(job.vendor),
    job.leaseUntil === undefined ? NONE : untilSpan(job.leaseUntil, now),
    runCell(job),
  ];
}

export function renderJobs(jobs: readonly JobRow[], now: number): ReactNode {
  const rows = jobs.map((job) => jobCells(job, now));
  return (
    <>
      <h2>JOBS</h2>
      {table(JOB_HEADERS, rows)}
    </>
  );
}

function pullCells(pull: PullRow, now: number): readonly ReactNode[] {
  const draft = pull.draft ? (
    <>
      {' '}
      <span className="draft">draft</span>
    </>
  ) : (
    ''
  );
  return [
    <>
      {link(pull.url, `#${String(pull.number)}`)}
      {journeyLink(pull.number)}
    </>,
    <>
      {clip(pull.title)}
      {draft}
    </>,
    pull.author,
    pull.issue === undefined ? 'no issue' : issueLink(pull.issue),
    [pull.stage, ...pull.extra].join(' '),
    pull.prLabel,
    pull.checks,
    pull.verdict,
    text(pull.heldBy ?? 'nobody'),
    sinceSpan(pull.updatedAt, now),
  ];
}

export function renderPulls(pulls: readonly PullRow[], now: number, view: PullView): ReactNode {
  const shown = viewPulls(pulls, view);
  const heads = sortHeads(PULL_SORT, view);
  const rows = shown.map((pull) => pullCells(pull, now));
  return (
    <>
      <h2>OPEN PRS ({String(shown.length)})</h2>
      {table(heads, rows)}
    </>
  );
}

function totalCells(row: TotalsRow): readonly ReactNode[] {
  const known = row.unknown < row.runs;
  return [
    `${row.login} / ${row.machine}`,
    String(row.runs),
    ...OUTCOME_ORDER.map((name) => String(row.outcomes[name])),
    String(row.offPath),
    known ? digits(row.tokens) : NONE,
    known ? `$${row.cost.toFixed(2)}` : NONE,
    String(row.unknown),
  ];
}

function pairText(pairs: readonly (readonly [string, number])[], unit: string): string {
  return pairs.map(([name, count]) => `${name} ${String(count)}${unit}`).join(' · ');
}

export function renderTotals(totals: DayTotals): ReactNode {
  const models =
    totals.byModel.length === 0 ? '' : <p>by model: {pairText(totals.byModel, ' traces')}</p>;
  const stops = list(
    totals.stops.map((stop) => (
      <p>
        stops {stop.runner}: {pairText(stop.reasons, '')}
      </p>
    )),
  );
  const rows = totals.rows.map(totalCells);
  return (
    <>
      <h2>LAST 24 HOURS</h2>
      {table(TOTAL_HEADERS, rows)}
      {models}
      {stops}
    </>
  );
}

function eventCells(event: BoardEvent): readonly ReactNode[] {
  return [
    link(event.url, hhmmss(event.at)),
    event.author,
    event.worker,
    event.kind,
    issueLink(event.issue),
    event.fields,
  ];
}

export function renderEvents(events: readonly BoardEvent[]): ReactNode {
  return (
    <>
      <h2>EVENTS (newest 50)</h2>
      {table(EVENT_HEADERS, events.map(eventCells))}
    </>
  );
}
