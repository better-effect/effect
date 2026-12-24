import type { SessionState, SessionTelemetry, Verdict } from './model.ts';
import { spanLines, t3Text } from './slow.ts';
import type { SlowExtras } from './slow.ts';

export const MILLIS_IN_SECOND = 1000;
export const SECONDS_IN_MINUTE = 60;
export const ID_LENGTH = 8;
export const PERCENT = 100;

export function ageText(millis: number): string {
  const seconds = Math.max(0, Math.round(millis / MILLIS_IN_SECOND));
  if (seconds < SECONDS_IN_MINUTE) return `${String(seconds)}s`;
  return `${String(Math.round(seconds / SECONDS_IN_MINUTE))}m`;
}

export function stateText(state: SessionState, now: number): string {
  const age = ageText(now - state.since);
  if (state.kind === 'tool') return `tool ${state.name} ${age}`;
  return `${state.kind} ${age}`;
}

export const PROVIDER_LIMITS: Readonly<Record<string, string>> = Object.freeze({
  '402': 'spend limit',
  '429': 'rate or usage limit',
});

export function limitNameOf(status: string): string | undefined {
  return PROVIDER_LIMITS[status];
}

export function verdictText(verdict: Verdict): string {
  if (verdict.kind === 'hung-tool') return `HUNG-TOOL ${verdict.tool} ${ageText(verdict.age)}`;
  if (verdict.kind === 'hung-model') return `HUNG-MODEL ${ageText(verdict.age)}`;
  if (verdict.kind === 'provider-stopped') {
    const limit = limitNameOf(verdict.status);
    return `PROVIDER-STOPPED ${verdict.status}${limit === undefined ? '' : ` (${limit})`}`;
  }
  if (verdict.kind === 'provider-errors') {
    return `PROVIDER-ERRORS ${verdict.status} x${String(verdict.count)}`;
  }
  return verdict.kind.toUpperCase();
}

function share(part: number, whole: number): string {
  return whole <= 0 ? '0%' : `${String(Math.round((part / whole) * PERCENT))}%`;
}

export function slowText(session: SessionTelemetry): string {
  const span = Math.max(1, session.lastEventAt - session.firstEventAt);
  const tools = session.slow.slowestTools
    .slice(0, 2)
    .map((tool) => `${tool.name} ${ageText(tool.duration)}`)
    .join(', ');
  const firstToken =
    session.slow.firstToken > 0 ? `, first token ${ageText(session.slow.firstToken)}` : '';
  const slowest = tools === '' ? '' : ` (${tools})`;
  return `model ${share(session.slow.model, span)}${firstToken}, tools ${share(session.slow.tools, span)}${slowest}`;
}

function cells(session: SessionTelemetry, now: number): readonly string[] {
  const counts = session.counts;
  return [
    session.slot ?? '-',
    session.key.harness,
    session.key.sessionID.slice(0, ID_LENGTH),
    ageText(now - session.lastEventAt),
    stateText(session.state, now),
    verdictText(session.verdict),
    String(counts.modelCalls),
    String(counts.toolCalls),
    String(counts.apiErrors),
    `${String(counts.tokensIn)}/${String(counts.tokensCached)}/${String(counts.tokensOut)}`,
    counts.cost > 0 ? counts.cost.toFixed(2) : '-',
  ];
}

const HEADER: readonly string[] = Object.freeze([
  'slot',
  'harness',
  'session',
  'last',
  'state',
  'verdict',
  'model',
  'tools',
  'errors',
  'tokens in/cached/out',
  'cost',
]);

export function columnsText(rows: readonly (readonly string[])[]): string {
  const width = Math.max(0, ...rows.map((row) => row.length));
  const widths = Array.from({ length: width }, (_, column) =>
    Math.max(...rows.map((row) => (row[column] ?? '').length)),
  );
  return rows
    .map((row) =>
      row
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}

export function tableOf(sessions: readonly SessionTelemetry[], now: number): string {
  return columnsText([HEADER, ...sessions.map((session) => cells(session, now))]);
}

function clock(time: number): string {
  return new Date(time).toISOString().slice(11, 19);
}

function extraLines(extras: SlowExtras | undefined): readonly string[] {
  if (extras === undefined || extras.spans.length === 0) return [];
  return ['  slowest spans:', ...spanLines(extras.spans)];
}

export function detailOf(session: SessionTelemetry, now: number, extras?: SlowExtras): string {
  const t3 =
    extras === undefined ? '' : t3Text(extras.stalls, session.firstEventAt, session.lastEventAt);
  const lines = [
    `${session.slot ?? '-'}  ${session.key.harness}  session ${session.key.sessionID}  model ${session.model ?? '-'}`,
    `  brief: ${session.brief ?? '-'}`,
    `  state: ${stateText(session.state, now)}${session.state.kind === 'tool' ? `  ${session.state.detail}` : ''}`,
    `  verdict: ${verdictText(session.verdict)}`,
    `  slow: ${slowText(session)}${t3}`,
    ...session.slow.slowestTools.map(
      (tool) => `    ${ageText(tool.duration).padStart(4)}  ${tool.name}  ${tool.detail}`,
    ),
    ...extraLines(extras),
    `  process files read: ${String(session.reads.length)}`,
    ...session.reads.map((read) => `    ${clock(read.time)}  ${read.how.padEnd(5)}  ${read.path}`),
  ];
  return lines.join('\n');
}

export function isShown(session: SessionTelemetry, newestOfSlot: boolean): boolean {
  if (session.verdict.kind !== 'ok' || session.state.kind !== 'idle') return true;
  return session.slot !== undefined && newestOfSlot;
}

export function shownSessions(sessions: readonly SessionTelemetry[]): readonly SessionTelemetry[] {
  const seen = new Set<string>();
  return sessions.filter((session) => {
    const newest = session.slot !== undefined && !seen.has(session.slot);
    if (session.slot !== undefined) seen.add(session.slot);
    return isShown(session, newest);
  });
}
