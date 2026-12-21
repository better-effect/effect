import type { JSONValue } from '@better-effect/zf-model';

export type HeavyKind = 'gate' | 'prepare';
export type HeavyResult = 'ok' | 'failed';

export interface HeavyRequest {
  readonly kind: HeavyKind;
  readonly slot: string;
  readonly issue: number;
  readonly label: string;
}
export interface HeavyJob extends HeavyRequest {
  readonly id: number;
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

export function emptyQueue(): QueueState {
  return { waiting: [], running: [], nextID: 1 };
}

export function enqueue(state: QueueState, request: HeavyRequest, now: number): Enqueued {
  const job: HeavyJob = { ...request, id: state.nextID, queuedAt: now, told: false };
  return { state: { ...state, waiting: [...state.waiting, job], nextID: state.nextID + 1 }, job };
}

function startable(state: QueueState): readonly HeavyJob[] {
  const slots = new Set(state.running.map((job) => job.slot));
  const chosen: HeavyJob[] = [];
  for (const job of state.waiting) {
    if (slots.has(job.slot)) continue;
    slots.add(job.slot);
    chosen.push(job);
  }
  return chosen;
}

export function mayStart(state: QueueState, id: number, width: number): boolean {
  const rank = startable(state).findIndex((job) => job.id === id);
  return rank >= 0 && rank < width - state.running.length;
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
  const at = state.waiting.findIndex((job) => job.id === id);
  return state.running.length + (at < 0 ? 0 : at);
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
  const running =
    state.running.length === 0
      ? 'another runner'
      : state.running.map((other) => other.label).join(', ');
  return `${job.slot}: ${job.label} waits ${String(minutes)} min for the heavy queue; running: ${running}`;
}

export function queuedDetail(job: HeavyJob, ahead: number): Record<string, JSONValue> {
  return { kind: job.kind, label: job.label, issue: job.issue, ahead };
}

export function startedDetail(waitMs: number, lane: number): Record<string, JSONValue> {
  return { waitMs, lane };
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
