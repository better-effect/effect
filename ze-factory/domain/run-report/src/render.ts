import { OUTCOME_COLUMNS } from '@better-effect/zf-model';
import { ROUND_GROUPS } from './rounds.ts';
import { PHASES } from './report-types.ts';
import type {
  HeavyRow,
  OrderRow,
  PhaseStat,
  RunReport,
  TimeRow,
  TokenRow,
  TokenSection,
} from './report-types.ts';
import type { BounceRow } from './bounces.ts';
import type { VerdictRow } from './verdicts.ts';
import { minutesText, secondsText, tableOf, tokensText } from './table.ts';

const OUTCOMES: readonly string[] = Object.freeze([...OUTCOME_COLUMNS, 'other']);
const NONE = 'none';
const HOUR_MS = 3_600_000;

function ordersTable(rows: readonly OrderRow[]): readonly string[] {
  const total = (outcome: string): number =>
    rows.reduce((sum, row) => sum + (row.counts[outcome] ?? 0), 0);
  const body = rows.map((row) => [
    row.state,
    ...OUTCOMES.map((outcome) => String(row.counts[outcome] ?? 0)),
    String(row.total),
  ]);
  const last = [
    'all',
    ...OUTCOMES.map((outcome) => String(total(outcome))),
    String(rows.reduce((sum, row) => sum + row.total, 0)),
  ];
  return tableOf(['state', ...OUTCOMES, 'orders'], [...body, last]);
}

function causesLines(report: RunReport): readonly string[] {
  if (report.causes.length === 0) return [NONE];
  return report.causes.map((row) => `${String(row.count)}  ${row.outcome}: ${row.cause}`);
}

function phaseText(stat: PhaseStat | undefined): string {
  return stat === undefined
    ? '-'
    : `${minutesText(stat.median)} / ${minutesText(stat.max)} (${String(stat.runs)})`;
}

function timesTable(rows: readonly TimeRow[]): readonly string[] {
  return tableOf(
    ['state', ...PHASES],
    rows.map((row) => [row.state, ...row.phases.map((stat) => phaseText(stat))]),
  );
}

function roundsLines(report: RunReport): readonly string[] {
  if (report.rounds.length === 0) return [NONE];
  const lines: string[] = [];
  for (const group of ROUND_GROUPS) {
    const rows = report.rounds.filter((row) => row.group === group);
    if (rows.length === 0) continue;
    lines.push(`${group}: ${String(rows.reduce((sum, row) => sum + row.count, 0))}`);
    for (const row of rows) lines.push(`  ${String(row.count)}  ${row.key}`);
  }
  return lines;
}

function tokenRowsTable(label: string, rows: readonly TokenRow[]): readonly string[] {
  return tableOf(
    [label, 'runs', 'sum', 'median'],
    rows.map((row) => [row.label, String(row.runs), tokensText(row.sum), tokensText(row.median)]),
  );
}

export function tokenLines(tokens: TokenSection): readonly string[] {
  const head = `tokens known for ${String(tokens.known)} of ${String(tokens.runs)} orders`;
  if (tokens.known === 0) return [head];
  return [
    head,
    ...tokenRowsTable('state', tokens.byState),
    '',
    ...tokenRowsTable('harness and model', tokens.byModel),
    '',
    'most expensive orders',
    ...tokens.top.map((row) => `${tokensText(row.tokens)}  ${row.state}  ${row.runID}`),
  ];
}

function verdictsTable(rows: readonly VerdictRow[]): readonly string[] {
  if (rows.length === 0) return [NONE];
  return tableOf(
    [
      'state',
      'model',
      'runs',
      'approved',
      'changes',
      'closed',
      'no verdict',
      'sent back',
      'refused rounds',
      'median tokens',
    ],
    rows.map((row) => [
      row.state,
      row.model,
      String(row.runs),
      String(row.approved),
      String(row.changes),
      String(row.closed),
      String(row.none),
      String(row.sentBack),
      String(row.refused),
      row.tokens === undefined ? '-' : tokensText(row.tokens),
    ]),
  );
}

function bouncesTable(rows: readonly BounceRow[]): readonly string[] {
  if (rows.length === 0) return [NONE];
  return tableOf(
    ['from', 'to', 'row', 'cause', 'moves'],
    rows.map((row) => [row.state, row.to, row.row, row.cause, String(row.count)]),
  );
}

function heavyTable(rows: readonly HeavyRow[]): readonly string[] {
  if (rows.length === 0) return [NONE];
  return tableOf(
    ['kind', 'jobs', 'wait median s', 'p90 s', 'max s'],
    rows.map((row) => [
      row.kind,
      String(row.jobs),
      secondsText(row.median),
      secondsText(row.p90),
      secondsText(row.max),
    ]),
  );
}

function skipsLines(report: RunReport): readonly string[] {
  if (report.skips.length === 0) return [NONE];
  return report.skips.map((row) => `${String(row.count)}  ${row.why}`);
}

function windowText(report: RunReport): string {
  const hours = Math.round(((report.to - report.from) / HOUR_MS) * 10) / 10;
  return `${new Date(report.from).toISOString()} to ${new Date(report.to).toISOString()} (${String(hours)} h)`;
}

function unpostedLines(report: RunReport): readonly string[] {
  return report.unposted === 0 ? [] : [`traces not posted: ${String(report.unposted)}`];
}

export function renderReport(report: RunReport): readonly string[] {
  return [
    `Report of the agent-director: ${windowText(report)}`,
    `orders: ${String(report.ends.length)}`,
    '',
    'Orders by state and outcome',
    ...ordersTable(report.orders),
    '',
    'Causes of failed and blocked orders',
    ...causesLines(report),
    '',
    'Time per state in minutes: median / max (orders)',
    ...timesTable(report.times),
    '',
    'Extra rounds by cause',
    ...roundsLines(report),
    '',
    'Verdicts by review state and model',
    ...verdictsTable(report.verdicts),
    '',
    'Moves back by cause',
    ...bouncesTable(report.bounces),
    '',
    'Tokens',
    ...tokenLines(report.tokens),
    '',
    'Heavy queue',
    ...heavyTable(report.heavy),
    '',
    'Skips by reason',
    ...skipsLines(report),
    '',
    `unreadable: ${String(report.unreadable)}`,
    ...unpostedLines(report),
  ];
}

export function renderShort(report: RunReport): readonly string[] {
  const lines = [
    `Report of this run: ${String(report.ends.length)} orders`,
    ...ordersTable(report.orders),
    ...tokenLines(report.tokens),
  ];
  return report.unreadable === 0 ? lines : [...lines, `unreadable: ${String(report.unreadable)}`];
}
