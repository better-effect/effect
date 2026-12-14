import type { SessionTelemetry, Verdict } from '@better-effect/tools-otel-report';
import type { DiagnosisLimits, SessionLink, SlotRun, SlotRuns } from './model.ts';

export const LIVE_STATUSES: readonly string[] = Object.freeze([
  'queued',
  'preparing',
  'starting',
  'running',
  'waiting',
]);
export const BROKEN_STATUSES: readonly string[] = Object.freeze(['failed', 'interrupted']);
export const DONE_STATUS = 'completed';
export const CUT_MARK = '…';
export const WAIT_WORDS: readonly string[] = Object.freeze(['sleep', 'wait']);
export const COMMAND_WORD = Object.freeze(/"(?:command|bash_command|cmd)":\[?"(?<word>[\w.-]+)/u);

function isLimited(runs: SlotRuns, now: number): boolean {
  if ((runs.snoozedUntil ?? 0) > now) return true;
  const newest = runs.runs[0]?.runID;
  return (runs.limitResetAt ?? 0) > now && newest !== undefined && newest === runs.limitRunID;
}

function isRestartLoop(runs: readonly SlotRun[], limits: DiagnosisLimits): boolean {
  const newest = runs.slice(0, limits.restartLoop);
  return (
    newest.length >= limits.restartLoop &&
    newest.every((run) => BROKEN_STATUSES.includes(run.status))
  );
}

function startVerdicts(runs: readonly SlotRun[], limits: DiagnosisLimits): readonly Verdict[] {
  const [newest, previous] = runs;
  if (newest === undefined) return [];
  if (newest.status === 'queued' && previous?.status === 'failed') {
    return [{ kind: 'queued-behind-failed-run' }];
  }
  if (isRestartLoop(runs, limits)) return [{ kind: 'restart-loop' }];
  const lasted = newest.completedAt - newest.requestedAt;
  if (newest.status === 'failed' && lasted >= 0 && lasted < limits.failedAtStart) {
    return [{ kind: 'failed-at-start' }];
  }
  return [];
}

export function slotVerdicts(
  runs: SlotRuns | undefined,
  limits: DiagnosisLimits,
  now: number,
): readonly Verdict[] {
  if (runs === undefined) return [];
  return [
    ...((runs.pendingRequests ?? 0) > 0 ? [{ kind: 'waiting-for-answer' } as const] : []),
    ...(isLimited(runs, now) ? [{ kind: 'usage-limit' } as const] : []),
    ...startVerdicts(runs.runs, limits),
  ];
}

export function queueWait(run: SlotRun | undefined, now: number): number | undefined {
  if (run === undefined || run.requestedAt <= 0) return undefined;
  const started = run.startedAt ?? 0;
  if (started > 0) return Math.max(0, started - run.requestedAt);
  return LIVE_STATUSES.includes(run.status) ? Math.max(0, now - run.requestedAt) : undefined;
}

export function isEndedEarly(
  session: SessionTelemetry,
  runs: SlotRuns | undefined,
  hasClaim: boolean,
  limits: DiagnosisLimits,
): boolean {
  const newest = runs?.runs[0];
  if (newest?.status !== DONE_STATUS || hasClaim) return false;
  const started = newest.startedAt ?? 0;
  if (started <= 0 || newest.completedAt < started) return false;
  const short = newest.completedAt - started < limits.endedEarly;
  const sameRun = session.firstEventAt >= newest.requestedAt;
  return short && sameRun && session.counts.toolCalls <= limits.endedEarlyTools;
}

function waitWordOf(name: string, detail: string): string {
  const word = COMMAND_WORD.exec(detail)?.groups?.['word'];
  return (word ?? name).toLowerCase();
}

export function isWait(name: string, detail: string): boolean {
  const lower = name.toLowerCase();
  if (WAIT_WORDS.some((word) => lower === word || lower.endsWith(`_${word}`))) return true;
  return WAIT_WORDS.includes(waitWordOf(name, detail));
}

export function loopOf(session: SessionTelemetry, limits: DiagnosisLimits): Verdict | undefined {
  const tools = session.slow.slowestTools;
  const [first] = tools;
  if (first === undefined || tools.length < limits.looping) return undefined;
  if (session.counts.toolCalls < limits.loopingCalls) return undefined;
  if (first.detail === '' || first.detail.endsWith(CUT_MARK)) return undefined;
  if (isWait(first.name, first.detail)) return undefined;
  const same = tools.every((tool) => tool.name === first.name && tool.detail === first.detail);
  return same ? { kind: 'looping', tool: first.name, repeats: tools.length } : undefined;
}

export function linkOf(
  session: SessionTelemetry,
  links: readonly SessionLink[] | undefined,
): SessionLink | undefined {
  return links?.find((link) => link.session === session.key.sessionID);
}

export function aliveByLink(link: SessionLink | undefined): boolean | undefined {
  if (link === undefined) return undefined;
  if (link.live) return true;
  return BROKEN_STATUSES.includes(link.lastStatus) ? false : undefined;
}

export function slotByThread(
  link: SessionLink | undefined,
  runs: readonly SlotRuns[] | undefined,
): string | undefined {
  if (link === undefined) return undefined;
  return runs?.find((slot) => slot.threadID === link.threadID)?.slot;
}
