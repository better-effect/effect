import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { activityNotice } from './runner-activity.ts';
import type { BoardRead } from '@better-effect/zf-ports';
import type { JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { DAY_MS, MINUTE_MS, attempt, isoOf } from '@better-effect/zf-model';
import type { TrackerComment, TrackerError } from '@better-effect/zf-model';
import { parseEndLine, parseStartLine } from '@better-effect/zf-process-rules';
import type { StartLineFields } from '@better-effect/zf-process-rules';
import { minuteOf } from './queue-body.ts';
import type { QueueNotice } from './queue-body.ts';

const SILENT_MS = 30 * MINUTE_MS;
const REMEMBER_MS = 7 * DAY_MS;
const HEADING = 'A runner is silent';
export interface SilentMachine {
  readonly machine: string;
  readonly since: number;
}

function newestStarts(comments: readonly TrackerComment[]): {
  readonly latest: ReadonlyMap<string, StartLineFields>;
  readonly crashed: ReadonlySet<string>;
} {
  const crashed = new Set<string>();
  const latest = new Map<string, StartLineFields>();
  const ended = new Set<string>();
  for (const c of comments) {
    if (!c.trusted) continue;
    const end = parseEndLine(c.body);
    if (end) (end.reason === 'crash' ? crashed : ended).add(end.startId);
    const start = parseStartLine(c.body);
    if (!start) continue;
    const name = `${start.login}/${start.machine}`;
    const old = latest.get(name);
    if (!old || Date.parse(start.at) > Date.parse(old.at)) latest.set(name, start);
  }
  for (const [name, start] of latest) if (ended.has(start.startId)) latest.delete(name);
  return { latest, crashed };
}
export function silentMachinesOf(
  comments: readonly TrackerComment[],
  now: number,
): readonly SilentMachine[] {
  return silentOf(newestStarts(comments).latest, now);
}
function silentOf(
  starts: ReadonlyMap<string, StartLineFields>,
  now: number,
): readonly SilentMachine[] {
  const machines: SilentMachine[] = [];
  for (const [machine, start] of starts) {
    const since = Math.max(Date.parse(start.at), Date.parse(start.beat ?? start.at));
    if (now - since > SILENT_MS && now - since < REMEMBER_MS) machines.push({ machine, since });
  }
  return machines.toSorted((a, b) =>
    a.since === b.since ? a.machine.localeCompare(b.machine) : a.since - b.since,
  );
}
function logsOf({ tracker, clock }: JobPassPorts): Op<SweepLogs, TrackerError> {
  return op<{ errors: TrackerError }>('questions-logs')(async (ctx) => {
    const since = isoOf(clock.now() - REMEMBER_MS);
    const logs = await ctx.use(tracker.issuesWithLabel('kind:sweep-log', since));
    const notes: TrackerComment[] = [];
    for (const log of logs) notes.push(...(await ctx.use(tracker.comments(log.number, since))));
    const open = logs
      .filter((l) => l.open)
      .map((l) => l.number)
      .toSorted((a, b) => b - a)[0];
    return open === undefined ? { comments: notes } : { comments: notes, open };
  });
}
export function readSweepLogs(ports: JobPassPorts): Op<SweepLogs | undefined> {
  return op('read-sweep-logs')(async (ctx) => {
    const result = await ctx.use(attempt(logsOf(ports)));
    return result.kind === 'ok' ? result.value : undefined;
  });
}
export function runnerNotices(
  ports: JobPassPorts,
  pass: JobPass,
  waiting: BoardRead,
  logs: SweepLogs | undefined,
): Op<readonly QueueNotice[]> {
  return op('questions-silent')(async (ctx) => {
    if (logs === undefined)
      return [{ heading: HEADING, lines: ['Not read in this pass: sweep log.'] }];
    const now = ports.clock.now();
    const { latest: starts, crashed } = newestStarts(logs.comments);
    const lines = silentOf(starts, now).map(
      ({ machine, since }) =>
        `- The runner on \`${machine.replaceAll('`', '')}\` gave its last sign on ${minuteOf(since)} and did not say that it stops. Start it again. While it is off, its workers take no review and no vote.`,
    );
    const fresh = new Map(
      [...starts].filter(
        ([, s]) =>
          !crashed.has(s.startId) &&
          s.beat !== undefined &&
          Date.parse(s.beat) <= now &&
          now - Date.parse(s.beat) <= SILENT_MS,
      ),
    );
    const activity = await ctx.use(activityNotice(ports, pass, waiting, fresh));
    return [{ heading: HEADING, lines }, activity];
  });
}
export interface SweepLogs {
  readonly comments: readonly TrackerComment[];
  readonly open?: number;
}
