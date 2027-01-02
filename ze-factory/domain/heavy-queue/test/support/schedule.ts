import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { HeavyLanes, LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../../src/memory-lanes.ts';
import { heavyQueue } from '../../src/queue.ts';
import type { HeavyGroup, HeavyRequest } from '../../src/queue-state.ts';
import { checkIdle, checkTurn } from './schedule-idle.ts';
import {
  TICK,
  GROUPS,
  worldOf,
  note,
  broken,
  ask,
  openWindow,
  begin,
  hostRefuses,
  liveWindows,
} from './schedule-world.ts';
import type { Job, World } from './schedule-world.ts';

const POLL = 500;
const STEPS = 24;
const HIGH = 0.9;
const DRAIN = 120_000;

export interface ScheduleFacts {
  readonly fault: string | undefined;
  readonly started: number;
  readonly dropped: number;
  readonly refused: number;
  readonly mostPassed: number;
  readonly freshInWindow: number;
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
              await inside.use(taken.release());
            }),
        };
      }),
  };
  const take = (holder: LaneHolder): Op<LaneTaken | undefined, StateError> =>
    op<{ errors: StateError }>('asked-take')(async (ctx) => {
      const job = w.jobs[Number(holder.label)] ?? broken(w, `unknown job ${holder.label}`);
      checkTurn(w, job);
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

function rigOf(w: World, sharedLook: boolean) {
  const lanes = {
    long: lanesOf(w, 'long'),
    short: lanesOf(w, 'short'),
    prepare: lanesOf(w, 'prepare'),
  };
  const { rules, clock, sides } = w;
  const queue = heavyQueue(
    {
      clock,
      log: fakeLog(),
      lanes: lanes.long,
      shortLanes: lanes.short,
      prepareLanes: lanes.prepare,
      pid: 10,
      home: '/h',
      load: () => w.host.load,
    },
    {
      width: sides.long.width,
      shortWidth: sides.short.width,
      prepareWidth: sides.prepare.width,
      slowWaitMs: DRAIN * 10,
      pollMs: POLL,
      beatMs: DRAIN * 10,
      maxPassed: rules.maxPassed,
      loadLimit: rules.loadLimit,
      staggerMs: rules.staggerMs,
      followWindowMs: rules.windowMs,
      sharedLook,
    },
  );
  return { queue, lanes };
}

function drawJob(w: World): Job {
  const owner = w.next(3) === 0 ? liveWindows(w, 'long')[0]?.slot : undefined;
  const group = owner === undefined ? (GROUPS[w.next(GROUPS.length)] ?? 'long') : 'long';
  const slot = owner ?? `s${String(w.next(w.rules.slots))}`;
  const follows = w.next(3) === 0;
  return {
    at: w.jobs.length,
    slot,
    group,
    follows,
    freshInWindow: !follows && liveWindows(w, group).some((window) => window.slot === slot),
    phase: 'waiting',
    cancelled: false,
    began: false,
    passed: 0,
    passedByFresh: 0,
    passing: [],
    owedSince: w.clock.now(),
    askedAt: w.clock.now(),
  };
}

async function add(w: World, rig: ReturnType<typeof rigOf>): Promise<void> {
  const job = drawJob(w);
  w.jobs.push(job);
  const request: HeavyRequest = {
    kind: job.group === 'prepare' ? 'prepare' : 'gate',
    slot: job.slot,
    issue: 1,
    label: String(job.at),
    ...(job.group === 'long' ? { gate: 'preflight' } : {}),
    ...(job.follows ? { follows: true } : {}),
  };
  const lasts = TICK * (1 + w.next(w.rules.brisk ? 4 : 25));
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
  const group = GROUPS[w.next(GROUPS.length)] ?? 'long';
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

async function takeTurn(
  w: World,
  rig: ReturnType<typeof rigOf>,
  runs: Promise<void>[],
): Promise<void> {
  const dice = w.next(10);
  if (dice < 6) runs.push(add(w, rig));
  else if (dice === 6) cancelOne(w);
  else if (dice === 7) w.host.load = w.host.load === 0 ? HIGH : 0;
  else await foreignTurn(w, rig);
}

export async function searchSchedule(seed: number, sharedLook = false): Promise<ScheduleFacts> {
  const w = worldOf(seed);
  const rig = rigOf(w, sharedLook);
  const runs: Promise<void>[] = [];
  for (let step = 0; step < (w.rules.brisk ? 3 * STEPS : STEPS); step += 1) {
    await takeTurn(w, rig, runs);
    await pass(w, TICK * w.next(w.rules.brisk ? 5 : 10));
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
    freshInWindow: w.jobs.filter((job) => job.freshInWindow).length,
    mostPassed: Math.max(0, ...w.jobs.map((job) => job.passedByFresh)),
  };
}
