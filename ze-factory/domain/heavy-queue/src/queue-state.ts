import type { JSONValue } from '@better-effect/zf-model';
import type { LaneGroup } from '@better-effect/zf-ports';

export type HeavyKind = 'gate' | 'prepare' | 'check';
export type HeavyGroup = Exclude<LaneGroup, 'check'>;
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
  readonly claimedAt?: number;
}
export interface HeavyJob extends HeavyRequest {
  readonly id: number;
  readonly ref: string;
  readonly since?: number;
  readonly group: HeavyGroup;
  readonly queuedAt: number;
  readonly told: boolean;
}
export interface QueueState {
  readonly waiting: readonly HeavyJob[];
  readonly running: readonly HeavyJob[];
  readonly nextID: number;
}
export interface Enqueued {
  readonly state: QueueState;
  readonly job: HeavyJob;
}

const MS_PER_MINUTE = 60_000;

function inOrder(state: QueueState): readonly HeavyJob[] {
  const going = state.waiting.filter((job) => job.follows === true);
  const fresh = state.waiting.filter((job) => job.follows !== true);
  const oldestFirst = (jobs: readonly HeavyJob[]): readonly HeavyJob[] =>
    jobs.toSorted((a, b) => (a.since ?? a.queuedAt) - (b.since ?? b.queuedAt));
  return [
    ...going,
    ...oldestFirst(fresh.filter((job) => job.background !== true)),
    ...oldestFirst(fresh.filter((job) => job.background === true)),
  ];
}

export function emptyQueue(): QueueState {
  return { waiting: [], running: [], nextID: 1 };
}

export function enqueue(
  state: QueueState,
  request: HeavyRequest,
  now: number,
  group: HeavyGroup = 'short',
  since?: number,
  life = '0',
): Enqueued {
  const job: HeavyJob = {
    ...request,
    id: state.nextID,
    ref: `${life}-${String(state.nextID)}`,
    group,
    queuedAt: now,
    told: false,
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
  const rank = startable(state, job.group).findIndex((candidate) => candidate.id === id);
  return rank >= 0 && rank < width - runningIn(state, job.group);
}

export function hasWaiting(state: QueueState, group: HeavyGroup): boolean {
  return state.waiting.some((job) => sameGroup(job, group));
}

export function start(state: QueueState, id: number): QueueState {
  const job = state.waiting.find((candidate) => candidate.id === id);
  if (job === undefined) return state;
  return {
    ...state,
    waiting: state.waiting.filter((candidate) => candidate.id !== id),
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

function jobDetail(job: HeavyJob): Record<string, JSONValue> {
  return { job: job.ref, label: job.label };
}

export function queuedDetail(job: HeavyJob, ahead: number): Record<string, JSONValue> {
  return { ...jobDetail(job), kind: job.kind, group: job.group, issue: job.issue, ahead };
}

export function startedDetail(
  job: HeavyJob,
  waitMs: number,
  lane: number,
): Record<string, JSONValue> {
  return { ...jobDetail(job), group: job.group, waitMs, lane };
}

export function endedDetail(
  job: HeavyJob,
  waitMs: number,
  runMs: number,
  result: HeavyResult,
): Record<string, JSONValue> {
  return { ...jobDetail(job), kind: job.kind, group: job.group, waitMs, runMs, result };
}

export function droppedDetail(job: HeavyJob, waitMs: number): Record<string, JSONValue> {
  return { ...jobDetail(job), waitMs };
}
