import {
  askerVendor,
  DECIDE_STATE,
  mayDecide,
  SKIPPED_KINDS,
  stateOf,
  WAIT_LABEL,
} from '@better-effect/tools-pick';
import type { Issue, Worker } from '@better-effect/tools-pick';
import type { CandidatePorts } from './candidate-ports.ts';
import { workerOf } from './candidate-worker.ts';
import { topReasonOf, topUnstaffed } from './decide-top-gap.ts';
import type { GapBoard } from './decide-top-gap.ts';

export const DECIDE_CHANGE_MS = 300_000;
export const DECIDE_ISSUES_SHOWN = 20;
const MINUTE_MS = 60_000;

export type DecideGapReason =
  | 'asker vendor unknown'
  | 'asker vendor'
  | 'vendor already picked'
  | 'no slot lists decide';

export interface DecideGap {
  readonly open: number;
  readonly unstaffed: number;
  readonly issues: readonly number[];
  readonly vendors: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

export interface DecideSaid {
  readonly key: string;
  readonly at: number;
  readonly unstaffed: number;
}

export interface DecideGapMemory {
  last: DecideSaid | undefined;
}

function isOpenDecision(issue: Issue): boolean {
  return (
    stateOf(issue) === DECIDE_STATE &&
    !issue.labels.includes(WAIT_LABEL) &&
    !issue.labels.some((label) => SKIPPED_KINDS.includes(label))
  );
}

function takes(issue: Issue, worker: Worker): boolean {
  return worker.states.includes(DECIDE_STATE) && mayDecide(issue, worker);
}

function reasonOf(issue: Issue, worker: Worker): DecideGapReason {
  const asker = askerVendor(issue.body, worker.vendorRules ?? []);
  if (asker === undefined) return 'asker vendor unknown';
  if (asker === worker.vendor) return 'asker vendor';
  return mayDecide(issue, worker) ? 'no slot lists decide' : 'vendor already picked';
}

function reasonsOf(issues: readonly Issue[], worker: Worker): Readonly<Record<string, number>> {
  const counts = new Map<string, number>();
  for (const issue of issues) {
    const reason = reasonOf(issue, worker);
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

function countsOf(
  issues: readonly Issue[],
  workers: readonly Worker[],
): Readonly<Record<string, number>> {
  const counts = new Map<string, number>();
  for (const issue of issues) {
    const reason = topReasonOf(issue, workers);
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

function topVendors(left: readonly Issue[], workers: readonly Worker[]): DecideGap['vendors'] {
  const names = left.length === 0 ? [] : [...new Set(workers.map((worker) => worker.vendor))];
  return Object.fromEntries(
    names.map((vendor) => [
      vendor,
      countsOf(
        left,
        workers.filter((worker) => worker.vendor === vendor),
      ),
    ]),
  );
}

function topGapOf(board: GapBoard, workers: readonly Worker[]): DecideGap {
  const open = board.issues.filter(isOpenDecision);
  const left = topUnstaffed(board, open, workers);
  return {
    open: open.length,
    unstaffed: left.length,
    issues: left.map((issue) => issue.number).toSorted((a, b) => a - b),
    vendors: topVendors(left, workers),
  };
}

export function decideGapOf(board: GapBoard, workers: readonly Worker[]): DecideGap {
  if (workers.some((worker) => worker.topModels !== undefined)) return topGapOf(board, workers);
  const open = board.issues.filter(isOpenDecision);
  const left = open.filter((issue) => !workers.some((worker) => takes(issue, worker)));
  const byVendor = new Map(workers.map((worker) => [worker.vendor, worker]));
  return {
    open: open.length,
    unstaffed: left.length,
    issues: left.map((issue) => issue.number).toSorted((a, b) => a - b),
    vendors:
      left.length === 0
        ? {}
        : Object.fromEntries(
            [...byVendor].map(([vendor, worker]) => [vendor, reasonsOf(left, worker)]),
          ),
  };
}

function isDue(last: DecideSaid | undefined, next: DecideSaid, everyMs: number): boolean {
  if (last === undefined) return next.unstaffed > 0;
  if (next.unstaffed === 0 && last.unstaffed === 0) return false;
  return next.at - last.at >= (last.key === next.key ? everyMs : DECIDE_CHANGE_MS);
}

export function teamOf(ports: CandidatePorts): readonly Worker[] {
  return ports.state
    .get()
    .slots.filter((slot) => slot.role === 'worker')
    .map((slot) => workerOf(slot, ports.policy, ports.noDecision, ports.slotStates?.(slot.slot)))
    .map((worker) => ({
      ...worker,
      states: worker.states.filter((state) => ports.states?.includes(state) ?? true),
    }));
}

export function noteDecideGap(ports: CandidatePorts, board: GapBoard, now: number): void {
  const everyMs = (ports.unstaffedMinutes ?? 0) * MINUTE_MS;
  if (everyMs <= 0) return;
  const gap = decideGapOf(board, teamOf(ports));
  const next: DecideSaid = { key: JSON.stringify(gap), at: now, unstaffed: gap.unstaffed };
  const memory = ports.memory.decideGap;
  if (!isDue(memory.last, next, everyMs)) return;
  memory.last = next;
  ports.log.event({
    event: 'decide-unstaffed',
    detail: { ...gap, issues: gap.issues.slice(0, DECIDE_ISSUES_SHOWN) },
  });
}

export function askDecideGapAgain(memory: DecideGapMemory): void {
  if (memory.last === undefined) return;
  memory.last = { ...memory.last, key: '', at: Number.NEGATIVE_INFINITY };
}
