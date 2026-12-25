import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { URGENT_PRIORITIES, chooseWhole, pullsByIssue, stateOf } from '@better-effect/tools-pick';
import type { Board, Details, Pick, Progress, Worker } from '@better-effect/tools-pick';
import type { SlotRecord } from '@better-effect/zf-model';
import { cooldownSkip } from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { knownRefusal } from './candidate-refusals.ts';
import type { Shared } from './candidate-walk.ts';
import { teamOf } from './decide-gap.ts';
import { firstLinesOf } from './flow-stall.ts';
import { pickRefusals } from './pick-refusals.ts';

export const PR_LINES_SHOWN = 20;
export const PROFILE_REASON = 'Stage outside worker profile';
export const VENDOR_REASON = 'Author and reviewer share a vendor';
export const DONE_REASON = 'Verdict already recorded after the latest handoff';
export const NO_WORKER_REASON = 'author marker without a worker id';
const REASON_JOINT = ' · ';
const MINUTE_MS = 60_000;
const NEW_STATES: readonly string[] = Object.freeze(['plan', 'plan-review', 'red']);

export type PrGapWhy =
  | 'no slot lists the stage'
  | 'no slot of another vendor'
  | 'the verdict did not move the stage'
  | 'an author marker names no worker';

export interface PrGap {
  readonly issue: number;
  readonly state: string;
  readonly why: PrGapWhy;
}

export interface PrLines {
  readonly lines: number;
  readonly free: readonly number[];
  readonly gaps: readonly PrGap[];
  readonly reasons: Readonly<Record<string, number>>;
  readonly noLine: readonly number[];
}

interface Read {
  readonly ports: CandidatePorts;
  readonly board: Board;
  readonly details: Details;
  readonly now: number;
}

function withPull(board: Board): Board {
  const pulls = pullsByIssue(board.pulls);
  return { ...board, issues: board.issues.filter((issue) => pulls.has(issue.number)) };
}

function noLineOf(board: Board): readonly number[] {
  const pulls = pullsByIssue(board.pulls);
  const lined = new Set(board.issues.map((issue) => pulls.get(issue.number)?.number));
  return board.pulls.map((pull) => pull.number).filter((number) => !lined.has(number));
}

function gapWhyOf(reason: string): PrGapWhy | undefined {
  const parts = reason.split(REASON_JOINT).filter((part) => part !== PROFILE_REASON);
  if (parts.length === 0) return 'no slot lists the stage';
  if (parts.includes(DONE_REASON)) return 'the verdict did not move the stage';
  if (parts.some((part) => part.includes(NO_WORKER_REASON)))
    return 'an author marker names no worker';
  return parts.every((part) => part === VENDOR_REASON) ? 'no slot of another vendor' : undefined;
}

function plainReason(reason: string): string {
  const parts = reason.split(REASON_JOINT).filter((part) => part !== PROFILE_REASON);
  return gapWhyOf(reason) ?? parts.join(REASON_JOINT);
}

function heldWhy(read: Read, line: Pick, eligible: readonly string[]): string | undefined {
  const { ports, board, now } = read;
  const window = { now, ms: ports.limits.itemFailureWindow };
  if (cooldownSkip(line, ports.state.get(), window) !== undefined) return 'cooldown';
  const refusals = eligible.map(
    (worker) => knownRefusal(ports.memory, { board, line, worker, now })?.why,
  );
  return refusals.every((why) => why !== undefined) ? refusals[0] : undefined;
}

function countsOf(reasons: Iterable<string>): Readonly<Record<string, number>> {
  const counts = new Map<string, number>();
  for (const reason of reasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return Object.fromEntries([...counts].toSorted((a, b) => b[1] - a[1]));
}

export function prLinesOf(read: Read, workers: readonly Worker[]): Op<PrLines> {
  return op('pr-lines-of')(async (ctx) => {
    const board = withPull(read.board);
    const eligible = new Map<number, readonly string[]>();
    const { byIssue, trace } = pickRefusals();
    const pool = {
      workers,
      matched: (issue: number, ids: readonly string[]): void => {
        eligible.set(issue, ids);
      },
    };
    const picks = await ctx.use(
      chooseWhole(board, undefined, read.details, Number.MAX_SAFE_INTEGER, trace, pool),
    );
    const reasons = new Map(byIssue);
    const free: number[] = [];
    for (const line of picks) {
      const why = heldWhy(read, line, eligible.get(line.number) ?? []);
      if (why === undefined) free.push(line.number);
      else reasons.set(line.number, why);
    }
    const states = new Map(board.issues.map((issue) => [issue.number, stateOf(issue) ?? 'none']));
    const gaps = [...reasons].flatMap(([issue, reason]) => {
      const why = gapWhyOf(reason);
      return why === undefined ? [] : [{ issue, state: states.get(issue) ?? 'none', why }];
    });
    return {
      lines: board.issues.length,
      free,
      gaps,
      reasons: countsOf([...reasons.values()].map((reason) => plainReason(reason))),
      noLine: noLineOf(read.board),
    };
  });
}

function openPulls(board: Board): ReadonlyMap<number, string> {
  return new Map(board.pulls.map((pull) => [pull.number, pull.branch]));
}

function mergedSince(
  ports: CandidatePorts,
  before: ReadonlyMap<number, string> | undefined,
  now: ReadonlyMap<number, string>,
): Op<readonly number[]> {
  return op('merged-since')(async (ctx) => {
    const merged: number[] = [];
    for (const [number, branch] of before ?? []) {
      if (now.has(number)) continue;
      const ended = await ctx.use(settle(ports.tracker.endedPullOf(branch)));
      const found = ended.kind === 'ok' ? ended.value : undefined;
      if (found?.number === number && found.state === 'merged') merged.push(number);
    }
    return merged;
  });
}

function everyMsOf(ports: CandidatePorts): number {
  return (ports.prLines?.everyMinutes ?? 0) * MINUTE_MS;
}

export function notePrLines(ports: CandidatePorts, shared: Shared): Op<void> {
  return op('note-pr-lines')(async (ctx) => {
    const everyMs = everyMsOf(ports);
    const { prLines } = ports.memory;
    if (everyMs === 0 || (prLines.at !== undefined && shared.now - prLines.at < everyMs)) return;
    const { board, details, now } = shared;
    const pulls = openPulls(board);
    const merged = await ctx.use(mergedSince(ports, prLines.pulls, pulls));
    prLines.at = now;
    prLines.pulls = pulls;
    const found = await ctx.use(prLinesOf({ ports, board, details, now }, teamOf(ports)));
    ports.log.event({
      event: 'pr-lines',
      detail: {
        openPrs: pulls.size,
        merged: merged.length,
        lines: found.lines,
        free: found.free.length,
        freeIssues: found.free.slice(0, PR_LINES_SHOWN),
        reasons: found.reasons,
        gaps: found.gaps.length,
        gapIssues: found.gaps
          .slice(0, PR_LINES_SHOWN)
          .map(({ issue, state, why }) => ({ issue, state, why })),
        noLine: found.noLine.length,
        noLinePrs: found.noLine.slice(0, PR_LINES_SHOWN),
      },
    });
  });
}

function unblocksPr(shared: Shared, issue: number): boolean {
  return withPull(shared.board).issues.some(
    (each) =>
      shared.details
        .knownBlockers?.(each.number)
        ?.some((blocker) => blocker.open && blocker.number === issue) === true,
  );
}

interface NewWork {
  readonly slot: SlotRecord;
  readonly claimed: Readonly<{ issue: number; state: string; pull: number | undefined }>;
  readonly lines: readonly Pick[];
  readonly byIssue: ReadonlyMap<number, string>;
  readonly progress?: ReadonlyMap<number, Progress>;
  readonly takes: (line: Pick) => boolean;
}

function startedFields(ports: CandidatePorts, shared: Shared, input: NewWork) {
  const { claimed, lines, byIssue, progress } = input;
  const own = progress?.get(claimed.issue);
  if (progress === undefined || own === undefined) return {};
  const pulls = pullsByIssue(shared.board.pulls);
  const at = lines.findIndex((line) => line.number === claimed.issue);
  const isStarted = (issue: number): boolean =>
    progress.get(issue) !== 'fresh' && progress.has(issue) && !pulls.has(issue);
  const left = lines
    .slice(at + 1)
    .filter((line) => own === 'fresh' && isStarted(line.number) && input.takes(line))
    .map((line) => line.number);
  const waiting = [...byIssue].filter(([issue]) => isStarted(issue));
  const urgent = URGENT_PRIORITIES.includes(lines[at]?.priority ?? '');
  return {
    progress: own,
    jumped: urgent || firstLinesOf(ports).includes(claimed.issue),
    startedLeft: left.length,
    startedLeftIssues: left.slice(0, PR_LINES_SHOWN),
    startedWaiting: waiting.length,
    startedReasons: countsOf(waiting.map(([, reason]) => reason)),
  };
}

export function noteNewWork(ports: CandidatePorts, shared: Shared, input: NewWork): void {
  const { slot, claimed, lines, byIssue } = input;
  if (everyMsOf(ports) === 0) return;
  if (claimed.pull !== undefined || !NEW_STATES.includes(claimed.state)) return;
  const at = lines.findIndex((line) => line.number === claimed.issue);
  const missed = lines
    .slice(at + 1)
    .filter((line) => line.pull !== undefined && input.takes(line))
    .map((line) => line.number);
  const board = withPull(shared.board);
  const refused = board.issues.flatMap((issue) => byIssue.get(issue.number) ?? []);
  ports.log.event({
    slot: slot.slot,
    event: 'new-work-started',
    detail: {
      issue: claimed.issue,
      state: claimed.state,
      prLines: board.issues.length,
      missed: missed.length,
      missedIssues: missed.slice(0, PR_LINES_SHOWN),
      unblocks: unblocksPr(shared, claimed.issue),
      reasons: countsOf(refused),
      ...startedFields(ports, shared, input),
    },
  });
}
