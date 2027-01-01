import {
  OWN_HINT,
  STAGE_ORDER,
  URGENT_PRIORITIES,
  baseState,
  claimRef,
  priorityOf,
  parkedP3,
  pullsByIssue,
} from '@better-effect/tools-pick';
import type { Board, Pick } from '@better-effect/tools-pick';
import { DEFAULT_FLOW, DEFAULT_READY_PLANS, skipOf } from '@better-effect/zf-model';
import type { FlowConfig, Skip } from '@better-effect/zf-model';
import { NOT_COUNTED } from './candidate-order.ts';

export interface FlowLoad {
  readonly openPrs: number;
  readonly redClaims: ReadonlySet<number>;
  readonly approvedPlans: number;
  readonly readyPlans: ReadonlyMap<string, number>;
  readonly unblockers: ReadonlySet<number>;
  readonly returnedPlans: ReadonlySet<number>;
}

export type FlowCheck =
  | { readonly kind: 'free' }
  | { readonly kind: 'later' }
  | { readonly kind: 'stop'; readonly skip: Skip };

const FREE: FlowCheck = Object.freeze({ kind: 'free' });
const LATER: FlowCheck = Object.freeze({ kind: 'later' });
const BEFORE_PR: readonly string[] = Object.freeze(['plan', 'plan-review', 'red']);

function readyPlansOf(board: Board): ReadonlyMap<string, number> {
  const ready = new Map<string, number>();
  for (const issue of board.issues) {
    const waits =
      !issue.labels.includes('stage:red') ||
      parkedP3(issue) ||
      issue.blockedBy > 0 ||
      board.claimRefs.has(claimRef('red', issue.number)) ||
      issue.labels.some((label) => NOT_COUNTED.includes(label));
    if (waits) continue;
    const priority = priorityOf(issue);
    ready.set(priority, (ready.get(priority) ?? 0) + 1);
  }
  return ready;
}

export function flowLoadOf(board: Board, returnedPlans: ReadonlySet<number> = new Set()): FlowLoad {
  const pulls = pullsByIssue(board.pulls);
  const red = board.issues.filter(
    (issue) => issue.labels.includes('stage:red') && !pulls.has(issue.number),
  );
  const claimed = red.filter((issue) => board.claimRefs.has(claimRef('red', issue.number)));
  return {
    openPrs: board.pulls.length,
    redClaims: new Set(claimed.map((issue) => issue.number)),
    approvedPlans: red.filter(
      (issue) =>
        !parkedP3(issue) &&
        !claimed.includes(issue) &&
        !issue.labels.some((label) => NOT_COUNTED.includes(label)),
    ).length,
    readyPlans: readyPlansOf(board),
    returnedPlans,
    unblockers: new Set(
      board.issues.filter((issue) => issue.blocking > 0).map((issue) => issue.number),
    ),
  };
}

export function prCountOf(load: FlowLoad, started: ReadonlySet<number>): number {
  return load.openPrs + new Set([...load.redClaims, ...started]).size;
}

export function atMaxPrs(
  load: FlowLoad,
  started: ReadonlySet<number>,
  flow: FlowConfig = DEFAULT_FLOW,
): boolean {
  return flow.maxOpenPrs > 0 && prCountOf(load, started) >= flow.maxOpenPrs;
}

function isNewWork(line: Pick): boolean {
  return (
    BEFORE_PR.includes(baseState(line.state)) &&
    line.pull === undefined &&
    line.hint !== OWN_HINT &&
    !URGENT_PRIORITIES.includes(line.priority)
  );
}

export function fullLevelOf(
  priority: string,
  load: FlowLoad,
  flow: FlowConfig = DEFAULT_FLOW,
): string | undefined {
  const cap = flow.readyPlansPerPriority ?? DEFAULT_READY_PLANS;
  const count = load.readyPlans.get(priority) ?? 0;
  if (cap === 0 || count < cap) return undefined;
  return `ready plans of ${priority}: ${String(count)}, the cap is ${String(cap)}`;
}

function isNewPlan(line: Pick, load: FlowLoad): boolean {
  return (
    baseState(line.state) === 'plan' &&
    line.pull === undefined &&
    line.hint !== OWN_HINT &&
    !load.returnedPlans.has(line.number)
  );
}

function newWorkCheck(
  line: Pick,
  load: FlowLoad,
  started: ReadonlySet<number>,
  flow: FlowConfig,
): FlowCheck {
  if (!isNewWork(line) || load.unblockers.has(line.number)) return FREE;
  const count = prCountOf(load, started);
  if (atMaxPrs(load, started, flow)) {
    const why = `open PRs ${String(count)}, the limit is ${String(flow.maxOpenPrs)}`;
    return { kind: 'stop', skip: skipOf('flow-limit', why) };
  }
  if (
    baseState(line.state) === 'plan' &&
    flow.planBuffer > 0 &&
    load.approvedPlans >= flow.planBuffer
  ) {
    const why = `approved plans ${String(load.approvedPlans)}, the limit is ${String(flow.planBuffer)}`;
    return { kind: 'stop', skip: skipOf('flow-limit', why) };
  }
  return flow.softOpenPrs > 0 && count >= flow.softOpenPrs ? LATER : FREE;
}

export function flowCheck(
  line: Pick,
  load: FlowLoad,
  started: ReadonlySet<number>,
  flow: FlowConfig = DEFAULT_FLOW,
): FlowCheck {
  const check = newWorkCheck(line, load, started, flow);
  if (check.kind === 'stop') return check;
  const why = isNewPlan(line, load) ? fullLevelOf(line.priority, load, flow) : undefined;
  return why === undefined ? check : { kind: 'stop', skip: skipOf('flow-limit', why) };
}

export function latestStageFirst(lines: readonly Pick[]): readonly Pick[] {
  const rank = (line: Pick): number =>
    line.hint === OWN_HINT ? -1 : STAGE_ORDER.indexOf(baseState(line.state));
  return lines.toSorted((left, right) => rank(left) - rank(right));
}

export interface FlowState {
  readonly load: FlowLoad;
  readonly started: Set<number>;
  readonly told: Set<string>;
  readonly config: FlowConfig;
}

export function flowStateOf(
  board: Board,
  config: FlowConfig = DEFAULT_FLOW,
  returnedPlans?: ReadonlySet<number>,
): FlowState {
  return { load: flowLoadOf(board, returnedPlans), started: new Set(), told: new Set(), config };
}

export function flowWalk(line: Pick, flow: FlowState): FlowCheck {
  return flowCheck(line, flow.load, flow.started, flow.config);
}

function returnedFirst(lines: readonly Pick[]): readonly Pick[] {
  const leads = (line: Pick): boolean => line.progress === 'returned' || line.hint === OWN_HINT;
  return [...lines.filter(leads), ...lines.filter((line) => !leads(line))];
}

export function latestFirst(lines: readonly Pick[], flow: FlowState): readonly Pick[] {
  if (atMaxPrs(flow.load, flow.started, flow.config)) return latestStageFirst(lines);
  const { latestFirst: byStage = false, startedFirst = false } = flow.config;
  if (!byStage && !startedFirst) return lines;
  const isOpen = (line: Pick): boolean => line.pull !== undefined || line.hint === OWN_HINT;
  const open = lines.filter(isOpen);
  const sorted = byStage ? latestStageFirst(open) : open;
  return [
    ...(startedFirst ? returnedFirst(sorted) : sorted),
    ...lines.filter((line) => !isOpen(line)),
  ];
}

export function startsPr(line: Pick): boolean {
  return baseState(line.state) === 'red' && line.pull === undefined;
}
