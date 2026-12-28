import type { JSONValue } from '@better-effect/zf-model';
import type { HeavyKind, LaneGroup } from '@better-effect/zf-ports';

export type { HeavyKind } from '@better-effect/zf-ports';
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
  readonly beside?: boolean;
  readonly endsWithRunner?: boolean;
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
  readonly passed: number;
  readonly aged?: boolean;
  readonly rank?: number;
}
export interface Claim {
  readonly job: HeavyJob;
  readonly at: number;
  readonly passes: readonly number[];
}
export interface QueueState {
  readonly waiting: readonly HeavyJob[];
  readonly claims: readonly Claim[];
  readonly running: readonly HeavyJob[];
  readonly nextID: number;
  readonly maxPassed: number;
  readonly agesBackground?: boolean;
}
export interface Enqueued {
  readonly state: QueueState;
  readonly job: HeavyJob;
}

export const DEFAULT_MAX_PASSED = 8;
const MS_PER_MINUTE = 60_000;

export function isOverdue(state: QueueState, job: HeavyJob): boolean {
  if (state.agesBackground === true && job.background === true) return job.aged === true;
  const pending = state.claims.filter((other) => other.passes.includes(job.id)).length;
  return job.passed + pending >= state.maxPassed;
}

export function rankOf(job: HeavyJob): number {
  return job.rank ?? job.id;
}

export function isBefore(a: HeavyJob, b: HeavyJob): boolean {
  const gap = rankOf(a) - rankOf(b);
  return gap === 0 ? a.id < b.id : gap < 0;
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

export function emptyQueue(
  maxPassed: number = DEFAULT_MAX_PASSED,
  agesBackground = false,
): QueueState {
  return {
    waiting: [],
    claims: [],
    running: [],
    nextID: 1,
    maxPassed,
    ...(agesBackground ? { agesBackground } : {}),
  };
}

export function withAged(state: QueueState, now: number, ageMs: number): QueueState {
  const isDue = (job: HeavyJob): boolean =>
    job.background === true && job.aged !== true && now - job.queuedAt >= ageMs;
  if (!state.waiting.some(isDue)) return state;
  return {
    ...state,
    waiting: state.waiting.map((job) => (isDue(job) ? { ...job, aged: true } : job)),
  };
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
    passed: 0,
    ...(since === undefined ? {} : { since }),
  };
  return { state: { ...state, waiting: [...state.waiting, job], nextID: state.nextID + 1 }, job };
}

export function placed(
  { state, job: old }: Enqueued,
  rank: number,
  place: { readonly since: number; readonly passed: number },
): Enqueued {
  const since = Math.min(old.since ?? old.queuedAt, place.since);
  const job: HeavyJob = { ...old, rank, since, passed: place.passed };
  const others = state.waiting.filter((other) => other.id !== old.id);
  const found = others.findIndex((other) => isBefore(job, other));
  const at = found === -1 ? others.length : found;
  return { state: { ...state, waiting: others.toSpliced(at, 0, job) }, job };
}

function sameGroup(job: HeavyJob, group: HeavyGroup): boolean {
  return job.group === group;
}

export function runningIn(state: QueueState, group: HeavyGroup): number {
  return state.running.filter((job) => sameGroup(job, group)).length;
}

export function claimsIn(state: QueueState, group: HeavyGroup): readonly Claim[] {
  return state.claims.filter((other) => sameGroup(other.job, group));
}

function busyIn(state: QueueState, group: HeavyGroup): readonly HeavyJob[] {
  return [
    ...state.running.filter((job) => sameGroup(job, group)),
    ...claimsIn(state, group).map((other) => other.job),
  ];
}

function slotIsFree(state: QueueState, job: HeavyJob): boolean {
  return !busyIn(state, job.group).some((busy) => busy.slot === job.slot && busy.id !== job.id);
}

function mustWait(state: QueueState, job: HeavyJob): boolean {
  if (isLongRerun(job)) return false;
  const overdue = isOverdue(state, job);
  return state.waiting.some(
    (other) =>
      sameGroup(other, job.group) &&
      isOverdue(state, other) &&
      (isBefore(other, job) || !overdue) &&
      slotIsFree(state, other),
  );
}

function startable(
  state: QueueState,
  group: HeavyGroup,
  width: number,
  reserved: readonly string[],
): readonly HeavyJob[] {
  const busy = busyIn(state, group);
  const taken = new Set(busy.map((job) => job.slot));
  const chosen: HeavyJob[] = [];
  const used = new Set(busy.filter((job) => job.follows === true).map((job) => job.slot));
  const lanesFor = (job: HeavyJob): number => {
    const own = job.follows === true ? job.slot : undefined;
    const kept = reserved.filter((slot) => slot !== own && !used.has(slot)).length;
    return width - busy.length - chosen.length - (isOverdue(state, job) ? 0 : kept);
  };
  const choose = (job: HeavyJob): void => {
    if (lanesFor(job) <= 0 || mustWait(state, job)) return;
    taken.add(job.slot);
    if (job.follows === true) used.add(job.slot);
    chosen.push(job);
  };
  const ordered = inOrder(state).filter((job) => sameGroup(job, group));
  for (const job of ordered) if (!taken.has(job.slot)) choose(job);
  for (const job of ordered) {
    const asks = busy.some((other) => other.id === job.id);
    if (job.beside === true && !asks && !chosen.includes(job)) choose(job);
  }
  return chosen;
}

export function mayStart(
  state: QueueState,
  id: number,
  width: number,
  reserved: readonly string[] = [],
): boolean {
  const job = state.waiting.find((candidate) => candidate.id === id);
  return job !== undefined && startable(state, job.group, width, reserved).includes(job);
}

export function startableIDs(
  state: QueueState,
  group: HeavyGroup,
  width: number,
  reserved: readonly string[] = [],
): readonly number[] {
  return startable(state, group, width, reserved).map((job) => job.id);
}

export function slowIDs(state: QueueState, now: number, thresholdMs: number): readonly number[] {
  return state.waiting
    .filter((job) => !job.told && now - job.queuedAt >= thresholdMs)
    .map((job) => job.id);
}

export function hasWaiting(state: QueueState, group: HeavyGroup): boolean {
  return state.waiting.some((job) => sameGroup(job, group));
}

function passedBy(state: QueueState, starting: HeavyJob): readonly number[] {
  return state.waiting
    .filter(
      (job) => isBefore(job, starting) && sameGroup(job, starting.group) && slotIsFree(state, job),
    )
    .map((job) => job.id);
}

export function claim(state: QueueState, id: number, at: number): QueueState {
  const job = state.waiting.find((candidate) => candidate.id === id);
  if (job === undefined) return state;
  return { ...state, claims: [...state.claims, { job, at, passes: passedBy(state, job) }] };
}

export function unclaim(state: QueueState, id: number): QueueState {
  return { ...state, claims: state.claims.filter((other) => other.job.id !== id) };
}

export function start(state: QueueState, id: number): QueueState {
  const job = state.waiting.find((candidate) => candidate.id === id);
  if (job === undefined) return state;
  const own = state.claims.find((other) => other.job.id === id);
  const passes = own?.passes ?? passedBy(state, job);
  return {
    ...unclaim(state, id),
    waiting: state.waiting
      .filter((other) => other.id !== id)
      .map((other) => (passes.includes(other.id) ? { ...other, passed: other.passed + 1 } : other)),
    running: [...state.running, job],
  };
}

export function end(state: QueueState, id: number): QueueState {
  return { ...state, running: state.running.filter((job) => job.id !== id) };
}

export function drop(state: QueueState, id: number): QueueState {
  return { ...unclaim(state, id), waiting: state.waiting.filter((job) => job.id !== id) };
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

export function latestOf(state: QueueState, job: HeavyJob): HeavyJob {
  return state.waiting.find((candidate) => candidate.id === job.id) ?? job;
}

export function queuedDetail(job: HeavyJob, ahead: number): Record<string, JSONValue> {
  return { ...jobDetail(job), kind: job.kind, group: job.group, issue: job.issue, ahead };
}

export function startedDetail(
  job: HeavyJob,
  started: { readonly waitMs: number; readonly lane: number; readonly lanes?: number },
): Record<string, JSONValue> {
  return {
    ...jobDetail(job),
    kind: job.kind,
    group: job.group,
    ...started,
    passed: job.passed,
  };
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
