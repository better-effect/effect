import { fakeClock, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { HeavyLanes, LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../../src/memory-lanes.ts';
import { heavyQueue } from '../../src/queue.ts';
import type { HeavyGroup, HeavyRequest } from '../../src/queue-state.ts';

export const POLL = 500;
const TICK = 100;
const STEPS = 24;
const HIGH = 0.9;
const LIMIT = 0.75;
const WINDOW = 6000;
const IDLE_LIMIT = 4 * POLL;
const DRAIN = 120_000;
const MODULUS = 2_147_483_647;
const GROUPS: readonly HeavyGroup[] = ['long', 'short'];

interface Job {
  readonly at: number;
  readonly slot: string;
  readonly group: HeavyGroup;
  readonly follows: boolean;
  phase: 'waiting' | 'asking' | 'running' | 'over';
  cancelled: boolean;
  began: boolean;
  passed: number;
  passedByFresh: number;
  passing: readonly Job[];
}
interface Window {
  readonly slot: string;
  readonly until: number;
}
interface Side {
  readonly width: number;
  held: number;
  idleSince: number;
  lastFreshStart: number;
  windows: readonly Window[];
  readonly foreign: LaneTaken[];
}

export interface ScheduleFacts {
  readonly fault: string | undefined;
  readonly started: number;
  readonly dropped: number;
  readonly refused: number;
  readonly mostPassed: number;
}

function generatorOf(seed: number) {
  let state = (seed * 48_271 + 11) % MODULUS;
  return (below: number): number => {
    state = (state * 48_271) % MODULUS;
    return Math.floor((state / MODULUS) * below);
  };
}

function worldOf(seed: number) {
  const next = generatorOf(seed);
  const clock = fakeClock();
  const sideOf = (): Side => ({
    width: 1 + next(3),
    held: 0,
    idleSince: 0,
    lastFreshStart: Number.NEGATIVE_INFINITY,
    windows: [],
    foreign: [],
  });
  const sides: Record<HeavyGroup, Side> = { long: sideOf(), short: sideOf() };
  const rules = {
    slots: 2 + next(3),
    maxPassed: next(4),
    loadLimit: next(2) === 0 ? 0 : LIMIT,
    staggerMs: next(3) === 0 ? 1500 : 0,
    windowMs: next(2) === 0 ? 0 : WINDOW,
    takeMs: next(2) === 0 ? 0 : 3 * TICK,
  };
  const jobs: Job[] = [];
  const faults: Error[] = [];
  return { seed, next, clock, sides, rules, jobs, faults, host: { load: 0, refused: 0 } };
}
type World = ReturnType<typeof worldOf>;

function note(w: World, rule: string, job?: Job): Error {
  const who =
    job === undefined
      ? ''
      : ` by job ${String(job.at)} of ${job.slot} (${job.group}${job.follows ? ', follows' : ''})`;
  const fault = new Error(`seed ${String(w.seed)} at ${String(w.clock.now())} ms: ${rule}${who}`);
  w.faults.push(fault);
  return fault;
}

function broken(w: World, rule: string, job?: Job): never {
  return panic(note(w, rule, job));
}

function busyIn(w: World, group: HeavyGroup): readonly Job[] {
  return w.jobs.filter(
    (job) => job.group === group && (job.phase === 'asking' || job.phase === 'running'),
  );
}

function slotIsBusy(w: World, job: Job): boolean {
  return busyIn(w, job.group).some((other) => other !== job && other.slot === job.slot);
}

function openLanes(w: World, group: HeavyGroup): number {
  return w.sides[group].width - Math.max(w.sides[group].held, busyIn(w, group).length);
}

function ask(w: World, job: Job): void {
  if (slotIsBusy(w, job)) broken(w, 'a second job of one slot asks for a lane', job);
  if (openLocal(w, job.group) <= 0) broken(w, 'more jobs than lanes', job);
  job.passing = w.jobs.filter(
    (other) =>
      other.at < job.at &&
      other.group === job.group &&
      (other.phase === 'waiting' || other.phase === 'asking') &&
      !slotIsBusy(w, other),
  );
  job.phase = 'asking';
}

function openLocal(w: World, group: HeavyGroup): number {
  return w.sides[group].width - busyIn(w, group).length;
}

function isRerun(job: Job): boolean {
  return job.group === 'long' && job.follows;
}

function liveWindows(w: World, group: HeavyGroup): readonly Window[] {
  return w.sides[group].windows.filter((window) => window.until > w.clock.now());
}

function unusedLanes(w: World, group: HeavyGroup): number {
  const running = w.jobs.filter((job) => job.group === group && job.phase === 'running');
  return Math.max(0, w.sides[group].width - running.length);
}

function openWindow(w: World, job: Job): void {
  const live = liveWindows(w, 'long');
  if (job.group !== 'long' || w.rules.windowMs === 0) return;
  if (live.length >= unusedLanes(w, 'long')) return;
  const others = live.filter((window) => window.slot !== job.slot);
  w.sides.long.windows = [...others, { slot: job.slot, until: w.clock.now() + w.rules.windowMs }];
}

function begin(w: World, job: Job): void {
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
  side.windows = left.slice(Math.max(0, left.length - unusedLanes(w, job.group)));
  if (!job.follows) side.lastFreshStart = w.clock.now();
  side.idleSince = w.clock.now();
}

function hostRefuses(w: World, group: HeavyGroup, follows: boolean): boolean {
  if (group !== 'long' || follows || w.rules.loadLimit === 0) return false;
  return w.host.load >= w.rules.loadLimit && w.sides.long.held > 0;
}

function lanesOf(w: World, group: HeavyGroup): HeavyLanes & { readonly raw: HeavyLanes } {
  const side = w.sides[group];
  const inner = memoryLanes(side.width);
  const raw: HeavyLanes = {
    take: (holder) =>
      op<{ errors: StateError }>('raw-take')(async (ctx) => {
        const taken = await ctx.use(inner.take(holder));
        if (taken === undefined) return undefined;
        side.held += 1;
        return {
          ...taken,
          release: () =>
            op('raw-release')(async (inside) => {
              side.held -= 1;
              side.idleSince = w.clock.now();
              await inside.use(taken.release());
            }),
        };
      }),
  };
  const take = (holder: LaneHolder): Op<LaneTaken | undefined, StateError> =>
    op<{ errors: StateError }>('asked-take')(async (ctx) => {
      const job = w.jobs[Number(holder.label)] ?? broken(w, `unknown job ${holder.label}`);
      ask(w, job);
      if (w.rules.takeMs > 0) await w.clock.sleep(w.rules.takeMs);
      const refused = hostRefuses(w, group, job.follows);
      if (refused) w.host.refused += 1;
      const taken = refused ? undefined : await ctx.use(raw.take(holder));
      if (taken === undefined) job.phase = 'waiting';
      else begin(w, job);
      return taken;
    });
  return { raw, take };
}

function guardIsOpen(w: World, job: Job): boolean {
  if (job.group === 'short' || job.follows) return true;
  if (hostRefuses(w, job.group, job.follows)) return false;
  const { loadLimit, staggerMs } = w.rules;
  if (busyIn(w, 'long').length === 0) return true;
  if (w.clock.now() - w.sides.long.lastFreshStart < staggerMs) return false;
  return loadLimit === 0 || w.host.load < loadLimit;
}

function lanesKeptFrom(w: World, job: Job): number {
  if (job.passed >= w.rules.maxPassed) return 0;
  const busy = new Set(busyIn(w, job.group).map((other) => other.slot));
  return liveWindows(w, job.group).filter(
    (window) => window.slot !== job.slot && !busy.has(window.slot),
  ).length;
}

function askingIn(w: World, group: HeavyGroup): number {
  return busyIn(w, group).filter((job) => job.phase === 'asking').length;
}

function couldStart(w: World, job: Job): boolean {
  return (
    (job.phase === 'waiting' || job.phase === 'asking') &&
    !job.cancelled &&
    !slotIsBusy(w, job) &&
    guardIsOpen(w, job) &&
    openLanes(w, job.group) + askingIn(w, job.group) > lanesKeptFrom(w, job)
  );
}

function checkIdle(w: World): void {
  for (const group of GROUPS) {
    const side = w.sides[group];
    const able = w.jobs.find((job) => job.group === group && couldStart(w, job));
    if (able === undefined) side.idleSince = w.clock.now();
    if (w.clock.now() - side.idleSince > IDLE_LIMIT) note(w, 'a lane stays idle', able);
  }
}

function rigOf(w: World) {
  const lanes = { long: lanesOf(w, 'long'), short: lanesOf(w, 'short') };
  const { rules, clock, sides } = w;
  const queue = heavyQueue(
    {
      clock,
      log: fakeLog(),
      lanes: lanes.long,
      shortLanes: lanes.short,
      pid: 10,
      home: '/h',
      load: () => w.host.load,
    },
    {
      width: sides.long.width,
      shortWidth: sides.short.width,
      slowWaitMs: DRAIN * 10,
      pollMs: POLL,
      beatMs: DRAIN * 10,
      maxPassed: rules.maxPassed,
      loadLimit: rules.loadLimit,
      staggerMs: rules.staggerMs,
      followWindowMs: rules.windowMs,
    },
  );
  return { queue, lanes };
}

async function add(w: World, rig: ReturnType<typeof rigOf>): Promise<void> {
  const group = GROUPS[w.next(2)] ?? 'long';
  const job: Job = {
    at: w.jobs.length,
    slot: `s${String(w.next(w.rules.slots))}`,
    group,
    follows: w.next(3) === 0,
    phase: 'waiting',
    cancelled: false,
    began: false,
    passed: 0,
    passedByFresh: 0,
    passing: [],
  };
  w.jobs.push(job);
  const request: HeavyRequest = {
    kind: 'gate',
    slot: job.slot,
    issue: 1,
    label: String(job.at),
    ...(group === 'long' ? { gate: 'preflight' } : {}),
    ...(job.follows ? { follows: true } : {}),
  };
  const lasts = TICK * (1 + w.next(25));
  const work = op('work')(async () => {
    await w.clock.sleep(lasts);
    job.phase = 'over';
    openWindow(w, job);
  });
  const done = await run(rig.queue.run(request, () => job.cancelled, work));
  if (done.kind !== 'ok') note(w, `the queue ended as ${done.kind}`, job);
  else if (done.value.kind === 'dropped' && !job.cancelled) note(w, 'a job is dropped', job);
  job.phase = 'over';
}

async function foreignTurn(w: World, rig: ReturnType<typeof rigOf>): Promise<void> {
  const group = GROUPS[w.next(2)] ?? 'long';
  const { foreign } = w.sides[group];
  const last = w.next(2) === 0 ? foreign.pop() : undefined;
  if (last !== undefined) {
    await run(last.release());
    return;
  }
  const holder: LaneHolder = {
    pid: 20,
    home: '/other',
    kind: 'gate',
    slot: 'other',
    issue: 2,
    label: 'other',
    since: 0,
  };
  const taken = await run(rig.lanes[group].raw.take(holder));
  if (taken.kind === 'ok' && taken.value !== undefined) foreign.push(taken.value);
}

async function pass(w: World, ms: number): Promise<void> {
  for (let gone = 0; gone < ms; gone += TICK) {
    await w.clock.advance(TICK);
    await w.clock.advance(0);
    checkIdle(w);
  }
}

function cancelOne(w: World): void {
  const waiting = w.jobs.filter((job) => job.phase === 'waiting');
  const job = waiting[w.next(waiting.length)];
  if (job !== undefined) job.cancelled = true;
}

async function drain(w: World): Promise<void> {
  w.host.load = 0;
  for (const group of GROUPS) {
    for (const lane of w.sides[group].foreign) await run(lane.release());
  }
  for (let gone = 0; gone < DRAIN; gone += POLL) {
    if (w.faults.length > 0 || w.jobs.every((job) => job.phase === 'over')) return;
    await pass(w, POLL);
  }
  note(
    w,
    'a job never ends',
    w.jobs.find((job) => job.phase !== 'over'),
  );
}

export async function searchSchedule(seed: number): Promise<ScheduleFacts> {
  const w = worldOf(seed);
  const rig = rigOf(w);
  const runs: Promise<void>[] = [];
  for (let step = 0; step < STEPS; step += 1) {
    const dice = w.next(10);
    if (dice < 6) {
      runs.push(add(w, rig));
    } else if (dice === 6) cancelOne(w);
    else if (dice === 7) w.host.load = w.host.load === 0 ? HIGH : 0;
    else await foreignTurn(w, rig);
    await pass(w, TICK * w.next(10));
    if (w.faults.length > 0) break;
  }
  await drain(w);
  const [fault] = w.faults;
  if (fault === undefined) await Promise.all(runs);
  return {
    fault: fault?.message,
    started: w.jobs.filter((job) => job.began).length,
    dropped: w.jobs.filter((job) => job.phase === 'over' && !job.began).length,
    refused: w.host.refused,
    mostPassed: Math.max(0, ...w.jobs.map((job) => job.passedByFresh)),
  };
}
