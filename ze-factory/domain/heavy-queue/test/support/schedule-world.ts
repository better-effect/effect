import { fakeClock, panic } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import type { LaneTaken } from '@better-effect/zf-ports';
import type { HeavyGroup } from '../../src/queue-state.ts';

export const TICK = 100;
const LIMIT = 0.75;
const WINDOW = 6000;
const MODULUS = 2_147_483_647;
export const GROUPS: readonly HeavyGroup[] = ['long', 'short', 'prepare'];

export interface Job {
  readonly at: number;
  readonly slot: string;
  readonly group: HeavyGroup;
  readonly follows: boolean;
  readonly freshInWindow: boolean;
  phase: 'waiting' | 'asking' | 'running' | 'over';
  cancelled: boolean;
  began: boolean;
  passed: number;
  passedByFresh: number;
  passing: readonly Job[];
  owedSince: number;
  askedAt: number;
}
interface Window {
  readonly slot: string;
  readonly until: number;
}
interface Side {
  readonly width: number;
  held: number;
  lastFreshStart: number;
  windows: readonly Window[];
  readonly foreign: LaneTaken[];
}

function generatorOf(seed: number) {
  let state = (seed * 48_271 + 11) % MODULUS;
  return (below: number): number => {
    state = (state * 48_271) % MODULUS;
    return Math.floor((state / MODULUS) * below);
  };
}

export interface World {
  readonly seed: number;
  readonly next: (below: number) => number;
  readonly clock: FakeClock;
  readonly sides: Record<HeavyGroup, Side>;
  readonly rules: {
    readonly slots: number;
    readonly maxPassed: number;
    readonly loadLimit: number;
    readonly staggerMs: number;
    readonly windowMs: number;
    readonly takeMs: number;
    readonly brisk: boolean;
  };
  readonly jobs: Job[];
  readonly faults: Error[];
  readonly host: { load: number; refused: number };
}

export function worldOf(seed: number): World {
  const next = generatorOf(seed);
  const clock = fakeClock();
  const sideOf = (): Side => ({
    width: 1 + next(3),
    held: 0,
    lastFreshStart: Number.NEGATIVE_INFINITY,
    windows: [],
    foreign: [],
  });
  const sides: Record<HeavyGroup, Side> = {
    long: sideOf(),
    short: sideOf(),
    prepare: sideOf(),
  };
  const rules = {
    slots: 2 + next(3),
    maxPassed: next(4),
    loadLimit: next(2) === 0 ? 0 : LIMIT,
    staggerMs: next(3) === 0 ? 1500 : 0,
    windowMs: next(2) === 0 ? 0 : WINDOW,
    takeMs: next(2) === 0 ? 0 : 3 * TICK,
    brisk: next(3) === 0,
  };
  const jobs: Job[] = [];
  const faults: Error[] = [];
  return { seed, next, clock, sides, rules, jobs, faults, host: { load: 0, refused: 0 } };
}

export function note(w: World, rule: string, job?: Job): Error {
  const who =
    job === undefined
      ? ''
      : ` by job ${String(job.at)} of ${job.slot} (${job.group}${job.follows ? ', follows' : ''})`;
  const fault = new Error(`seed ${String(w.seed)} at ${String(w.clock.now())} ms: ${rule}${who}`);
  w.faults.push(fault);
  return fault;
}

export function broken(w: World, rule: string, job?: Job): never {
  return panic(note(w, rule, job));
}

export function busyIn(w: World, group: HeavyGroup): readonly Job[] {
  return w.jobs.filter(
    (job) => job.group === group && (job.phase === 'asking' || job.phase === 'running'),
  );
}

export function slotIsBusy(w: World, job: Job): boolean {
  return busyIn(w, job.group).some((other) => other !== job && other.slot === job.slot);
}

export function openLanes(w: World, group: HeavyGroup): number {
  return Math.min(unusedLanes(w, group), w.sides[group].width - w.sides[group].held);
}

export function ask(w: World, job: Job): void {
  if (slotIsBusy(w, job)) broken(w, 'a second job of one slot asks for a lane', job);
  if (openLocal(w, job.group) <= 0) broken(w, 'more jobs than lanes', job);
  if (openLocal(w, job.group) <= lanesKeptFrom(w, job)) {
    broken(w, 'a job asks for a reserved lane', job);
  }
  job.passing = w.jobs.filter(
    (other) =>
      other.at < job.at &&
      !other.cancelled &&
      other.group === job.group &&
      (other.phase === 'waiting' || other.phase === 'asking') &&
      !slotIsBusy(w, other),
  );
  job.phase = 'asking';
  job.askedAt = w.clock.now();
}

export function openLocal(w: World, group: HeavyGroup): number {
  return w.sides[group].width - busyIn(w, group).length;
}

export function isRerun(job: Job): boolean {
  return job.group === 'long' && job.follows;
}

export function liveWindows(w: World, group: HeavyGroup): readonly Window[] {
  return w.sides[group].windows.filter((window) => window.until > w.clock.now());
}

function unusedLanes(w: World, group: HeavyGroup): number {
  const running = w.jobs.filter((job) => job.group === group && job.phase === 'running');
  return Math.max(0, w.sides[group].width - running.length);
}

export function isOverdue(w: World, job: Job): boolean {
  const pending = w.jobs.filter((other) => other.phase === 'asking' && other.passing.includes(job));
  return job.passed + pending.length >= w.rules.maxPassed;
}

export function lanesKeptFrom(w: World, job: Job, owed: readonly string[] = []): number {
  if (isOverdue(w, job)) return 0;
  const reruns = busyIn(w, job.group).filter((other) => other.follows);
  const used = new Set([...owed, ...reruns.map((other) => other.slot)]);
  return liveWindows(w, job.group).filter(
    (window) => !(job.follows && window.slot === job.slot) && !used.has(window.slot),
  ).length;
}

export function openWindow(w: World, job: Job): void {
  const live = liveWindows(w, 'long');
  if (job.group !== 'long' || w.rules.windowMs === 0) return;
  if (live.length >= unusedLanes(w, 'long')) return;
  const others = live.filter((window) => window.slot !== job.slot);
  w.sides.long.windows = [...others, { slot: job.slot, until: w.clock.now() + w.rules.windowMs }];
}

function hasRerun(w: World, group: HeavyGroup, slot: string): boolean {
  return w.jobs.some(
    (job) =>
      job.group === group &&
      job.slot === slot &&
      job.follows &&
      (job.phase === 'waiting' || job.phase === 'asking'),
  );
}

export function begin(w: World, job: Job): void {
  job.phase = 'running';
  job.began = true;
  for (const other of job.passing) {
    if (other.phase !== 'waiting' && other.phase !== 'asking') continue;
    other.passed += 1;
    if (!isRerun(job)) other.passedByFresh += 1;
    if (!isRerun(other) && other.passedByFresh > w.rules.maxPassed) {
      broken(w, 'a job is passed too often', other);
    }
  }
  const side = w.sides[job.group];
  const left = liveWindows(w, job.group).filter((window) => window.slot !== job.slot);
  const unused = left.filter((window) => !hasRerun(w, job.group, window.slot));
  const byNeed = [...unused, ...left.filter((window) => !unused.includes(window))];
  const dropped = byNeed.slice(0, Math.max(0, left.length - unusedLanes(w, job.group)));
  side.windows = left.filter((window) => !dropped.includes(window));
  if (!job.follows) side.lastFreshStart = job.askedAt;
}

export function hostRefuses(w: World, group: HeavyGroup, follows: boolean): boolean {
  if (group !== 'long' || follows || w.rules.loadLimit === 0) return false;
  return w.host.load >= w.rules.loadLimit && w.sides.long.held > 0;
}
