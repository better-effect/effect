import { ageText, stateText, verdictText } from '@better-effect/tools-otel-report';
import type { Verdict, WorkerRow } from '@better-effect/tools-otel-report';
import { isFault } from './diagnose.ts';
import type { SlotRuns, Worktree } from './model.ts';
import { queueWait } from './run-verdicts.ts';

export const ID_LENGTH = 8;
export const SHOWN_FILES = 20;

export function faultText(verdict: Verdict): string {
  if (verdict.kind === 'uncommitted') return `UNCOMMITTED ${String(verdict.files)} files`;
  if (verdict.kind === 'unpushed') return `UNPUSHED ${String(verdict.commits)} commits`;
  if (verdict.kind === 'git-broken') return `GIT-BROKEN ${verdict.reason}`;
  if (verdict.kind === 'wrong-place') return `WRONG-PLACE ${verdict.reason}`;
  if (verdict.kind === 'looping') {
    return `LOOPING ${verdict.tool} x${String(verdict.repeats)}`;
  }
  return verdictText(verdict);
}

function reference(prefix: string, value: number | undefined): string {
  return value === undefined ? '-' : `${prefix}${String(value)}`;
}

function cells(row: WorkerRow, now: number): readonly string[] {
  const session = row.session;
  return [
    row.worker ?? '-',
    reference('#', row.issue),
    reference('#', row.pullRequest),
    session === undefined
      ? '-'
      : `${session.key.harness} ${session.key.sessionID.slice(0, ID_LENGTH)}`,
    session === undefined ? '-' : ageText(now - session.lastEventAt),
    session === undefined ? '-' : stateText(session.state, now),
    row.verdicts.map((verdict) => faultText(verdict)).join(', '),
  ];
}

const HEADER: readonly string[] = Object.freeze([
  'worker',
  'issue',
  'pr',
  'session',
  'last',
  'state',
  'verdicts',
]);

export function isShownRow(row: WorkerRow): boolean {
  return isFault(row) || (row.session !== undefined && row.session.state.kind !== 'idle');
}

export function tableOfRows(rows: readonly WorkerRow[], now: number): string {
  const lines = [HEADER, ...rows.map((row) => cells(row, now))];
  const widths = HEADER.map((_, column) =>
    Math.max(...lines.map((line) => (line[column] ?? '').length)),
  );
  return lines
    .map((line) =>
      line
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}

export function runText(runs: SlotRuns | undefined, now: number): string | undefined {
  const newest = runs?.runs[0];
  if (newest === undefined) return undefined;
  const wait = queueWait(newest, now);
  const waited = wait === undefined ? '' : `, queue wait ${ageText(wait)}`;
  return `  run: ${newest.status}${waited}`;
}

export function detailOfRow(
  row: WorkerRow,
  worktree: Worktree | undefined,
  now: number,
  runs?: SlotRuns,
): string {
  const session = row.session;
  const files = worktree?.changed ?? [];
  return [
    `${row.worker ?? '-'}  issue ${reference('#', row.issue)}  pr ${reference('#', row.pullRequest)}  branch ${row.branch ?? '-'}`,
    session === undefined
      ? '  session: none'
      : `  session: ${session.key.harness} ${session.key.sessionID}  last event ${ageText(now - session.lastEventAt)} ago  ${stateText(session.state, now)}`,
    `  verdicts: ${row.verdicts.map((verdict) => faultText(verdict)).join(', ')}`,
    ...(row.runId === undefined ? [] : [`  run: ${row.runId}`]),
    ...[runText(runs, now)].filter((line) => line !== undefined),
    `  worktree: ${row.worktree ?? '-'}`,
    ...files.slice(0, SHOWN_FILES).map((file) => `    ${file}`),
    ...(files.length > SHOWN_FILES ? [`    and ${String(files.length - SHOWN_FILES)} more`] : []),
    ...(row.next === '' ? [] : [`  next: ${row.next}`]),
  ].join('\n');
}

export function selfText(worktree: Worktree): string {
  if (worktree.changed.length === 0 && worktree.unpushed === 0 && worktree.broken === undefined) {
    return `worker-report: clean (${worktree.path})`;
  }
  return [
    `worker-report: not clean (${worktree.path})`,
    ...(worktree.broken === undefined ? [] : [`  git: ${worktree.broken}`]),
    ...(worktree.unpushed > 0 ? [`  commits not pushed: ${String(worktree.unpushed)}`] : []),
    ...(worktree.changed.length > 0
      ? [`  files not committed: ${String(worktree.changed.length)}`]
      : []),
    ...worktree.changed.slice(0, SHOWN_FILES).map((file) => `    ${file}`),
  ].join('\n');
}
