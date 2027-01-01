import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  candidates,
  heldLimitsOfText,
  MODEL_DECISION_LABELS,
  isModelDecision,
  stateOf,
  priorityOf,
  PRIORITY_ORDER,
  pullsByIssue,
  URGENT_PRIORITIES,
} from '@better-effect/tools-pick';
import type { JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { HOUR_MS, DAY_MS, attempt } from '@better-effect/zf-model';
import type {
  Board,
  BoardIssue,
  BoardPull,
  DatedBlocker,
  TrackerError,
  TrackerComment,
} from '@better-effect/zf-model';
import { parseMarker } from '@better-effect/zf-process-rules';
import { idleCandidates, idleFactsOf } from './idle-items.ts';
import type { IdleFacts } from './idle-items.ts';
import type { KeptIdle, IdleStore } from './idle-store.ts';
import { minuteOf } from './queue-body.ts';
import type { QueueNotice } from './queue-body.ts';
import { lineTitle } from './waits.ts';
const IDLE_MS = 4 * HOUR_MS;
const IDLE_SHOWN = 10;
const IDLE = 'Waits for more than 4 hours';
interface Item {
  readonly issue: BoardIssue;
  readonly pull: BoardPull | undefined;
  readonly board: ReadonlyMap<number, BoardIssue>;
}
interface Reported {
  readonly issue: BoardIssue;
  readonly facts: IdleFacts;
}
export interface IdleRead {
  readonly waiting: readonly BoardIssue[];
  readonly kept: IdleStore;
  readonly notices: readonly QueueNotice[];
  readonly unread: readonly number[];
}
function keyOf({ issue, pull, board }: Item, blockers: readonly number[]): string {
  if (issue.updatedAt === undefined || (pull && pull.updatedAt === undefined)) return '';
  const labels = blockers.map((n) => [
    n,
    board
      .get(n)
      ?.labels.filter((l) => MODEL_DECISION_LABELS.includes(l))
      .toSorted(),
  ]);
  return JSON.stringify([
    issue.number,
    issue.updatedAt,
    issue.labels,
    issue.blockedBy,
    pull?.number,
    pull?.updatedAt,
    labels,
  ]);
}
function freeTime(
  ports: JobPassPorts,
  issue: BoardIssue,
  blockers: readonly DatedBlocker[],
): Op<number, TrackerError> {
  return op<{ errors: TrackerError }>('idle-free-time')(async (ctx) => {
    const { off } = await ctx.use(ports.tracker.labelTimes(issue.number, 'wait:owner'));
    let freed = off === undefined ? 0 : Date.parse(off);
    for (const blocker of blockers.filter((b) => b.open && isModelDecision(b))) {
      for (const label of MODEL_DECISION_LABELS) {
        const { on } = await ctx.use(ports.tracker.labelTimes(blocker.number, label));
        freed = Math.max(freed, Date.parse(on ?? ''));
      }
    }
    return freed;
  });
}
function missingBlocker(
  issue: BoardIssue,
  open: readonly number[],
  blockers: readonly DatedBlocker[],
): boolean {
  return (
    open.length < issue.blockedBy ||
    blockers.some((b) => !b.open && !Number.isFinite(Date.parse(b.closedAt ?? '')))
  );
}
function unreadClaim(c: TrackerComment): boolean {
  return c.trusted && /^CLAIM(?:\s|$)/u.test(c.body) && parseMarker(c) === undefined;
}
function readOne(ports: JobPassPorts, item: Item): Op<KeptIdle | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('idle-read-one')(async (ctx) => {
    const { tracker } = ports;
    const { issue, pull } = item;
    if (issue.labels.filter((l) => l.startsWith('stage:')).length !== 1) return undefined;
    const stage = stateOf(issue) ?? '';
    const { on } = await ctx.use(tracker.labelTimes(issue.number, `stage:${stage}`));
    const labelled = Date.parse(on ?? '');
    if (!Number.isFinite(labelled)) return undefined;
    const blockers = await ctx.use(tracker.dependencies(issue.number));
    const open = blockers.filter((b) => b.open).map((b) => b.number);
    if (missingBlocker(issue, open, blockers)) return undefined;
    const freed = await ctx.use(freeTime(ports, issue, blockers));
    if (!Number.isFinite(freed)) return undefined;
    const own = await ctx.use(tracker.comments(issue.number));
    const onPull = pull === undefined ? [] : await ctx.use(tracker.comments(pull.number));
    const comments = [...own, ...onPull];
    if (comments.some(unreadClaim)) return undefined;
    const facts = idleFactsOf({
      issue,
      stage,
      labelled,
      freed,
      comments,
      blockers,
    });
    return { key: keyOf(item, open), blockers: open, facts: facts ?? null };
  });
}
function order(a: Reported, b: Reported): number {
  const rank = (r: Reported) => PRIORITY_ORDER.indexOf(priorityOf(r.issue));
  const priority = rank(a) - rank(b);
  if (priority !== 0) return priority;
  const age = a.facts.since - b.facts.since;
  return age === 0 ? a.issue.number - b.issue.number : age;
}
function lineOf({ issue, facts }: Reported, repository: string): string {
  const n = String(issue.number);
  const priority = priorityOf(issue).slice('priority:'.length);
  const head = `- ${priority} [#${n}](https://github.com/${repository}/issues/${n}) ${lineTitle(issue)}: ${stateOf(issue) ?? ''},`;
  const since = minuteOf(facts.since);
  const { drops } = facts;
  return drops
    ? `${head} ${String(drops.count)} runs ended with no result, the last with "${drops.reason}", since ${since}.`
    : `${head} waits since ${since}; ${facts.why}.`;
}
function linesOf(items: readonly Reported[], repository: string): string[] {
  const shown = items
    .toSorted(order)
    .filter(({ issue }, i) => i < IDLE_SHOWN || URGENT_PRIORITIES.includes(priorityOf(issue)));
  const lines = shown.map((item) => lineOf(item, repository));
  if (shown.length < items.length) lines.push(`${String(items.length - shown.length)} more.`);
  return lines;
}
function noticesOf(
  rows: readonly Reported[],
  unread: readonly number[],
  repo: string,
): readonly QueueNotice[] {
  const drops = linesOf(
    rows.filter((r) => r.facts.drops !== undefined),
    repo,
  );
  const idle = linesOf(
    rows.filter((r) => r.facts.drops === undefined),
    repo,
  );
  if (unread.length > 0)
    idle.push(`Not read in this pass: ${unread.map((n) => `#${String(n)}`).join(', ')}.`);
  return [
    { heading: 'Workers take it and drop it', lines: drops },
    { heading: IDLE, lines: idle },
  ];
}
function entryOf(
  ports: JobPassPorts,
  pass: JobPass,
  item: Item,
  old: KeptIdle | undefined,
): Op<KeptIdle | undefined> {
  return op('idle-entry')(async (ctx) => {
    if (old && old.key !== '' && old.key === keyOf(item, old.blockers)) return old;
    if (!pass.mayGoOn()) return undefined;
    const result = await ctx.use(attempt(readOne(ports, item)));
    return result.kind === 'ok' ? result.value : undefined;
  });
}
function shows(facts: IdleFacts, now: number): boolean {
  return facts.drops !== undefined || now - facts.since > (facts.held ? DAY_MS : IDLE_MS);
}
export function readIdle(
  ports: JobPassPorts,
  pass: JobPass,
  source: Board,
  stored: IdleStore,
): Op<IdleRead> {
  return op('idle-read')(async (ctx) => {
    const kept: Record<string, KeptIdle> = {};
    const rows: Reported[] = [];
    const unread: number[] = [];
    const board = new Map(source.issues.map((i) => [i.number, i]));
    const pulls = pullsByIssue(source.pulls);
    const now = ports.clock.now();
    for (const issue of idleCandidates(source.issues)) {
      const key = String(issue.number);
      const item = { issue, pull: pulls.get(issue.number), board };
      const entry = await ctx.use(entryOf(ports, pass, item, stored[key]));
      if (entry === undefined) {
        unread.push(issue.number);
        continue;
      }
      if (entry.key !== '') kept[key] = entry;
      if (entry.facts && shows(entry.facts, now)) rows.push({ issue, facts: entry.facts });
    }
    const capacity = candidates(
      source,
      undefined,
      undefined,
      heldLimitsOfText(ports.setup.limitsText),
    );
    const held = new Set(capacity.filter((c) => c.held).map((c) => c.issue.number));
    const waiting = rows
      .filter((r) => !r.facts.held && r.facts.drops === undefined && !held.has(r.issue.number))
      .map((r) => r.issue);
    return { waiting, kept, unread, notices: noticesOf(rows, unread, ports.setup.repository) };
  });
}
