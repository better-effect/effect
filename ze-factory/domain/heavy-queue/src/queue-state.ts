import type { JSONValue } from '@better-effect/zf-model';
import type { HeavyKind, LaneGroup } from '@better-effect/zf-ports';

export type { HeavyKind } from '@better-effect/zf-ports';
export type HeavyGroup = LaneGroup;
export type HeavyResult = 'ok' | 'failed';

export interface HeavyRequest {
  readonly kind: HeavyKind;
  readonly slot: string;
  readonly issue: number;
  readonly label: string;
  readonly gate?: string;
  readonly follows?: boolean;
  readonly background?: boolean;
  readonly sequence?: object;
}
export interface HeavyJob extends HeavyRequest {
  readonly id: number;
  readonly since?: number;
  readonly group: HeavyGroup;
  readonly queuedAt: number;
  readonly told: boolean;
  readonly passed: number;
}
export interface QueueState {
  readonly waiting: readonly HeavyJob[];
  readonly running: readonly HeavyJob[];
  readonly nextID: number;
  readonly maxPassed: number;
}
export interface Enqueued {
  readonly state: QueueState;
  readonly job: HeavyJob;
}

export const DEFAULT_MAX_PASSED = 8;
const MS_PER_MINUTE = 60_000;

export function isOverdue(state: QueueState, job: HeavyJob): boolean {
  return job.passed >= state.maxPassed;
}

function isLongRerun(job: HeavyJob): boolean {
  return job.group === 'long' && job.follows === true;
}

function inOrder(state: QueueState): readonly HeavyJob[] {
  const reruns = state.waiting.filter(isLongRerun);
  const others = state.waiting.filter((job) => !isLongRerun(job));
  const overdue = others.filter((job) => isOverdue(state, job));
  const early = others.filter((job) => !isOverdue(state, job));
  const going = early.filter((job) => job.follows === true);
  const fresh = early.filter((job) => job.follows !== true);
  const oldestFirst = (jobs: readonly HeavyJob[]): readonly HeavyJob[] =>
    jobs.toSorted((a, b) => (a.since ?? a.queuedAt) - (b.since ?? b.queuedAt));
  return [
    ...reruns,
    ...overdue,
    ...going,
    ...oldestFirst(fresh.filter((job) => job.background !== true)),
    ...oldestFirst(fresh.filter((job) => job.background === true)),
  ];
}

export function emptyQueue(maxPassed: number = DEFAULT_MAX_PASSED): QueueState {
  return { waiting: [], running: [], nextID: 1, maxPassed };
}

export function enqueue(
  state: QueueState,
  request: HeavyRequest,
  now: number,
  group: HeavyGroup = 'short',
  since?: number,
): Enqueued {
  const job: HeavyJob = {
    ...request,
    id: state.nextID,
    group,
    queuedAt: now,
    told: false,
    passed: 0,
    ...(since === undefined ? {} : { since }),
  };
  return { state: { ...state, waiting: [...state.waiting, job], nextID: state.nextID + 1 }, job };
}

function sameGroup(job: HeavyJob, group: HeavyGroup): boolean {
  return job.group === group;
}

export function runningIn(state: QueueState, group: HeavyGroup): number {
  return state.running.filter((job) => sameGroup(job, group)).length;
}

function startable(state: QueueState, group: HeavyGroup): readonly HeavyJob[] {
  const slots = new Set(
    state.running.filter((job) => sameGroup(job, group)).map((job) => job.slot),
  );
  const chosen: HeavyJob[] = [];
  for (const job of inOrder(state)) {
    if (!sameGroup(job, group) || slots.has(job.slot)) continue;
    slots.add(job.slot);
    chosen.push(job);
  }
  return chosen;
}

export function mayStart(state: QueueState, id: number, width: number): boolean {
  const job = state.waiting.find((candidate) => candidate.id === id);
  if (job === undefined) return false;
  const ready = startable(state, job.group);
  const overdueWaits = ready.some((candidate) => isOverdue(state, candidate));
  if (overdueWaits && !isOverdue(state, job) && !isLongRerun(job)) return false;
  const rank = ready.findIndex((candidate) => candidate.id === id);
  return rank >= 0 && rank < width - runningIn(state, job.group);
}

export function hasWaiting(state: QueueState, group: HeavyGroup): boolean {
  return state.waiting.some((job) => sameGroup(job, group));
}

function afterPass(state: QueueState, starting: HeavyJob): readonly HeavyJob[] {
  const busy = new Set(
    state.running.filter((job) => sameGroup(job, starting.group)).map((job) => job.slot),
  );
  return state.waiting
    .filter((job) => job.id !== starting.id)
    .map((job) =>
      job.id < starting.id && sameGroup(job, starting.group) && !busy.has(job.slot)
        ? { ...job, passed: job.passed + 1 }
        : job,
    );
}

export function start(state: QueueState, id: number): QueueState {
  const job = state.waiting.find((candidate) => candidate.id === id);
  if (job === undefined) return state;
  return {
    ...state,
    waiting: afterPass(state, job),
    running: [...state.running, job],
  };
}

export function end(state: QueueState, id: number): QueueState {
  return { ...state, running: state.running.filter((job) => job.id !== id) };
}

export function drop(state: QueueState, id: number): QueueState {
  return { ...state, waiting: state.waiting.filter((job) => job.id !== id) };
}

export function waitingSinceOf(state: QueueState, slot: string): number | undefined {
  return state.waiting.find((job) => job.slot === slot)?.queuedAt;
}

export function aheadOf(state: QueueState, id: number): number {
  const job = state.waiting.find((candidate) => candidate.id === id);
  if (job === undefined) return 0;
  const ordered = inOrder(state);
  const before = ordered
    .slice(0, ordered.indexOf(job))
    .filter((candidate) => sameGroup(candidate, job.group));
  return runningIn(state, job.group) + before.length;
}

export function told(state: QueueState, id: number): QueueState {
  return {
    ...state,
    waiting: state.waiting.map((job) => (job.id === id ? { ...job, told: true } : job)),
  };
}

export function slowLine(
  state: QueueState,
  id: number,
  now: number,
  thresholdMs: number,
): string | undefined {
  const job = state.waiting.find((candidate) => candidate.id === id);
  if (job === undefined || job.told || now - job.queuedAt < thresholdMs) return undefined;
  const minutes = Math.floor((now - job.queuedAt) / MS_PER_MINUTE);
  const sameKind = state.running.filter((other) => sameGroup(other, job.group));
  const running =
    sameKind.length === 0 ? 'another runner' : sameKind.map((other) => other.label).join(', ');
  return `${job.slot}: ${job.label} waits ${String(minutes)} min for the heavy queue; running: ${running}`;
}

export function queuedDetail(job: HeavyJob, ahead: number): Record<string, JSONValue> {
  return { kind: job.kind, label: job.label, issue: job.issue, ahead };
}

export function latestOf(state: QueueState, job: HeavyJob): HeavyJob {
  return state.waiting.find((candidate) => candidate.id === job.id) ?? job;
}

export function startedDetail(
  job: HeavyJob,
  started: { readonly waitMs: number; readonly lane: number },
): Record<string, JSONValue> {
  return { ...started, kind: job.kind, label: job.label, passed: job.passed };
}

export function endedDetail(
  waitMs: number,
  runMs: number,
  result: HeavyResult,
  kind: string,
): Record<string, JSONValue> {
  return { waitMs, runMs, result, kind };
}

export function droppedDetail(waitMs: number): Record<string, JSONValue> {
  return { waitMs };
}
