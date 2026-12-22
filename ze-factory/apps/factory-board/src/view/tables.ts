import type { BoardEvent, DayTotals, JobRow, PullRow, TotalsRow } from '../model/types.ts';
import { clip, digits, escapeHTML, hhmm, hhmmss, link, table } from './html.ts';
import { PULL_SORT_KEYS, viewPulls } from './pull-view.ts';
import type { PullSortKey, PullView } from './pull-view.ts';
import { issueLink, sinceSpan, text, untilSpan } from './runners.ts';

const NONE = '-';
const JOB_HEADERS = Object.freeze(['job', 'holder', 'model', 'vendor', 'lease left', 'run']);
const PULL_LABELS: Readonly<Record<PullSortKey, string>> = Object.freeze({
  pr: 'PR',
  title: 'title',
  author: 'author',
  issue: 'issue',
  stage: 'stage',
  label: 'PR label',
  checks: 'checks',
  verdict: 'verdict',
  held: 'held by',
  updated: 'updated',
});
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

function runCell(job: JobRow): string {
  const last = job.lastLease === undefined ? undefined : `last lease ${hhmm(job.lastLease)}`;
  const shown = job.run ?? last;
  if (shown === undefined) return NONE;
  return job.url === undefined ? escapeHTML(shown) : link(job.url, shown);
}

function jobCells(job: JobRow, now: number): readonly string[] {
  return [
    escapeHTML(job.job),
    text(job.holder ?? 'nobody'),
    text(job.model),
    text(job.vendor),
    job.leaseUntil === undefined ? NONE : untilSpan(job.leaseUntil, now),
    runCell(job),
  ];
}

export function renderJobs(jobs: readonly JobRow[], now: number): string {
  const rows = jobs.map((job) => jobCells(job, now));
  return `<h2>JOBS</h2>${table(JOB_HEADERS, rows)}`;
}

function pullCells(pull: PullRow, now: number): readonly string[] {
  const draft = pull.draft ? ' <span class="draft">draft</span>' : '';
  return [
    link(pull.url, `#${String(pull.number)}`),
    `${clip(pull.title)}${draft}`,
    escapeHTML(pull.author),
    pull.issue === undefined ? 'no issue' : issueLink(pull.issue),
    escapeHTML([pull.stage, ...pull.extra].join(' ')),
    escapeHTML(pull.prLabel),
    escapeHTML(pull.checks),
    escapeHTML(pull.verdict),
    text(pull.heldBy ?? 'nobody'),
    sinceSpan(pull.updatedAt, now),
  ];
}

function markOf(key: PullSortKey, view: PullView): string {
  if (view.sort !== key) return '';
  return view.descending ? ' ▼' : ' ▲';
}

function sortHead(key: PullSortKey, view: PullView): string {
  return `<button type="button" id="sort-${key}" class="sort">${PULL_LABELS[key]}${markOf(key, view)}</button>`;
}

export function renderPulls(pulls: readonly PullRow[], now: number, view: PullView): string {
  const shown = viewPulls(pulls, view);
  const heads = PULL_SORT_KEYS.map((key) => sortHead(key, view));
  const rows = shown.map((pull) => pullCells(pull, now));
  return `<h2>OPEN PRS (${String(shown.length)})</h2>${table(heads, rows)}`;
}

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
