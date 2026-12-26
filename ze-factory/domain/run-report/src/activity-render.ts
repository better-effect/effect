import type {
  Activity,
  Health,
  OwnerList,
  RunRow,
  StallRow,
  UnblockPart,
} from './activity-types.ts';
import type { ReadyPart } from './ready-level.ts';
import { loopHealthLines } from './loop-health.ts';
import { prFlowLines } from './pr-flow-render.ts';
import { PARTS } from './run-split.ts';
import type { Part } from './run-split.ts';
import { sumOf } from './stats.ts';
import { minutesText, secondsText, tableOf } from './table.ts';

const MINUTE_MS = 60_000;
const SECOND_MS = 1000;
const PERCENT = 100;
const KINDS_SHOWN = 5;
const NONE = 'none';
const PART_NAMES: Readonly<Record<Part, string>> = Object.freeze({
  prepare: 'prepare',
  model: 'answering',
  requests: 'requests',
  queue: 'queue wait',
  checks: 'checks',
  effects: 'effects',
  other: 'other',
});
export const EMPTY_WINDOW = 'The event log has no event in this window.';

function mins(ms: number): string {
  return minutesText(ms / MINUTE_MS);
}

function minutesOr(ms: number | undefined): string {
  return ms === undefined ? 'unknown' : `${mins(ms)} min`;
}

function shareText(share: number | undefined): string {
  return share === undefined ? 'unknown' : `${(share * PERCENT).toFixed(1)}%`;
}

function clockText(at: number): string {
  return `${new Date(at).toISOString().slice(0, 19)}Z`;
}

function runCells(run: RunRow): readonly string[] {
  return [
    `#${String(run.issue ?? '?')}`,
    run.state ?? 'unknown',
    run.model ?? 'unknown',
    run.outcome,
    mins(run.totalMs),
    ...PARTS.map((part) => mins(run.split[part])),
    String(run.rounds),
    String(run.gateRounds),
  ];
}

function runLines(runs: readonly RunRow[]): readonly string[] {
  if (runs.length === 0) return [NONE];
  const total = (part: Part): string => mins(sumOf(runs.map((run) => run.split[part])));
  const sums = ['all', '', '', '', mins(sumOf(runs.map((run) => run.totalMs)))];
  const causes = runs.flatMap((run) =>
    run.cause === undefined
      ? []
      : [`#${String(run.issue ?? '?')} ${run.outcome}, cause: ${run.cause}`],
  );
  return [
    ...tableOf(
      [
        'issue',
        'state',
        'model',
        'outcome',
        'total',
        ...PARTS.map((part) => PART_NAMES[part]),
        'rounds',
        'gate rounds',
      ],
      [...runs.map(runCells), [...sums, ...PARTS.map(total), '', '']],
    ),
    ...causes,
  ];
}

function secondsOr(ms: number | undefined): string {
  return ms === undefined ? 'unknown' : `${secondsText(ms / SECOND_MS)} s`;
}

function readyLines(ready: ReadyPart | undefined): readonly string[] {
  if (ready === undefined) return [];
  const { made, adopted, missed, stale, dropped, levels } = ready;
  return [
    '',
    'Ready buffer',
    `made: ${String(made)}, adopted: ${String(adopted)}, missed: ${String(missed)}, stale: ${String(stale)}, dropped: ${String(dropped)}`,
    `adopt rate: ${shareText(ready.adoptRate)}, median time saved: ${secondsOr(ready.savedMs)}`,
    `median time of an order: ${secondsOr(ready.adoptedOrderMs)} with a ready item, ${secondsOr(ready.missedOrderMs)} without`,
    `mean level, oldest first: ${levels.map((level) => level.toFixed(1)).join(' ')}`,
  ];
}

function directorLines({ director }: Activity): readonly string[] {
  const { starts, stops, drains, idle, lanes, gh } = director;
  const idleMs = sumOf(idle.map((row) => row.ms));
  const kinds = gh.kinds.slice(0, KINDS_SHOWN).map(([kind, count]) => `${kind} ${String(count)}`);
  return [
    `starts: ${String(starts.length)}${starts.map((at) => `, ${clockText(at)}`).join('')}`,
    `stops: ${String(stops.length)}${stops.map((stop) => `, ${clockText(stop.at)} (${stop.reason})`).join('')}`,
    `drains: ${String(drains.length)}`,
    ...drains.map(
      (drain) =>
        `  since ${clockText(drain.from)}, ${mins(drain.to - drain.from)} min${drain.open ? ' so far' : ''}${drain.timedOut ? ', passed its limit' : ''}: ${drain.reason}`,
    ),
    `slots: ${String(director.slots)}, slot minutes: ${mins(director.slotMs)}, with a run: ${mins(director.busyMs)}, idle: ${mins(idleMs)}`,
    ...idle.map((row) => `  ${mins(row.ms)}  ${row.reason}`),
    `GitHub calls: ${String(gh.calls)}${gh.remaining === undefined ? '' : `, budget left: ${String(gh.remaining)}`}${kinds.length === 0 ? '' : `, most: ${kinds.join(', ')}`}`,
    '',
    'Heavy queue wait by lane, in this window, in minutes',
    ...(lanes.length === 0
      ? [NONE]
      : tableOf(
          ['lane', 'jobs', 'wait', 'longest'],
          lanes.map((row) => [row.lane, String(row.jobs), mins(row.waitMs), mins(row.longestMs)]),
        )),
    ...readyLines(director.ready),
    ...loopHealthLines(director.loop),
  ];
}

function unblockLines({ taken, left, why }: UnblockPart): readonly string[] {
  const issues = taken.map(({ issue, holds }) => `#${String(issue)} (holds back ${String(holds)})`);
  const codes = left.map(([code, count]) => `${code} ${String(count)}`).join(', ');
  return [
    ...(issues.length === 0 ? [] : [`  the director took into plan: ${issues.join(', ')}`]),
    ...(codes === '' ? [] : [`  roots that the director did not take: ${codes}`]),
    ...(why === undefined ? [] : [`  the last unblock pass did not run: ${why}`]),
  ];
}

function stallLines(stall: StallRow): readonly string[] {
  const { from, to, open, maxRuns, openPrs, limit, issues, reasons, roots, rootCount } = stall;
  const codes = reasons.map(([code, count]) => `${code} ${String(count)}`).join(', ');
  return [
    `${maxRuns === 0 ? 'no slot' : `at most ${String(maxRuns)} slots`} held a run since ${clockText(from)}, ${mins(to - from)} min${open ? ' so far' : ''}: open PRs ${String(openPrs)}, the limit is ${String(limit)}`,
    `  issues with an open PR: ${String(issues)}${codes === '' ? '' : ` (${codes})`}`,
    `  what holds them back, the ${String(roots.length)} largest of ${String(rootCount)}:`,
    ...roots.map(
      (root) => `    #${String(root.issue)} ${root.code}, holds back ${String(root.holds)}`,
    ),
    ...unblockLines(stall.unblock),
  ];
}

function ownerLines(owner: OwnerList | undefined): readonly string[] {
  if (owner === undefined || owner.count === 0) return [NONE];
  const { at, count, rows } = owner;
  return [
    `${String(count)} open issues wait for the owner at ${clockText(at)}, ${String(rows.length)} shown:`,
    ...rows.map(
      ({ issue, hours, holds }) =>
        `  #${String(issue)} opened ${String(hours)} h before, holds back ${String(holds)} issues with an open PR`,
    ),
  ];
}

function healthLines(health: Health): readonly string[] {
  return [
    `slot time with a model at work: ${shareText(health.slotUse)}`,
    `run time with a model at work: ${shareText(health.modelShare)}`,
    `median queue wait of a run: ${minutesOr(health.medianQueueMs)}`,
    `median time from claim to hand-off: ${minutesOr(health.claimToHandOffMs)}`,
  ];
}

export function renderActivity(activity: Activity): readonly string[] {
  const { from, to } = activity;
  const head = `Activity of the agent-director: ${clockText(from)} to ${clockText(to)}, ${String(activity.events)} events`;
  const broken = `broken lines skipped: ${String(activity.unreadable)}`;
  if (activity.events === 0 && activity.runs.length === 0) return [head, EMPTY_WINDOW, broken];
  return [
    head,
    '',
    'Runs, in minutes',
    ...runLines(activity.runs),
    '',
    'Director',
    ...directorLines(activity),
    '',
    'Why idle',
    ...(activity.stalls.length === 0 ? [NONE] : activity.stalls.flatMap(stallLines)),
    '',
    'Waits for the owner',
    ...ownerLines(activity.owner),
    '',
    'Health',
    ...healthLines(activity.health),
    '',
    'Open PRs',
    ...prFlowLines(activity.prFlow),
    '',
    'Anomalies',
    ...(activity.anomalies.length === 0
      ? [NONE]
      : activity.anomalies.map((each) => `${each.kind}: ${each.text}`)),
    '',
    broken,
  ];
}
