import { map, recover } from '@better-effect/core';
import { op, scope, settleSync } from '@better-effect/kernel';
import type { Clock, Op, Result } from '@better-effect/kernel';
import type { CpuTargetConfig, CpuTimes, UpkeepLane } from '@better-effect/zf-model';
import type { HeavyKind, HeavyLanes, LaneHolder, LaneTaken, Log } from '@better-effect/zf-ports';
import type { QueuePlace } from './queue-places.ts';
import type { GuardRule } from './queue-guard.ts';
import type { HeavyGroup, HeavyJob, HeavyRequest } from './queue-state.ts';

export const DEFAULT_POLL_MS = 500;
export const DEFAULT_BEAT_MS = 30_000;
const DEFAULT_SHORT_WIDTH = 1;
export const DEFAULT_LONG_GATES: readonly string[] = Object.freeze(['preflight']);
export const LIFE_RADIX = 36;

export interface HeavyQueueDeps {
  readonly clock: Clock;
  readonly log: Log;
  readonly lanes: HeavyLanes;
  readonly shortLanes: HeavyLanes;
  readonly prepareLanes?: HeavyLanes;
  readonly pid: number;
  readonly home: string;
  readonly load?: () => number;
  readonly cores?: number;
  readonly freeMemory?: () => number;
  readonly cpuTimes?: () => CpuTimes;
}
export interface HeavyQueueOptions {
  readonly width: number;
  readonly shortWidth?: number;
  readonly prepareWidth?: number;
  readonly longGates?: readonly string[];
  readonly slowWaitMs: number;
  readonly pollMs?: number;
  readonly beatMs?: number;
  readonly loadLimit?: number;
  readonly staggerMs?: number;
  readonly followWindowMs?: number;
  readonly maxPassed?: number;
  readonly shortByCores?: {
    readonly loadPerCore: number;
    readonly minFreeMemoryPercent: number;
    readonly ownJobLanes?: number;
    readonly widthEverySeconds?: number;
  };
  readonly cpuTarget?: CpuTargetConfig;
  readonly backgroundAgeMs?: number;
  readonly sharedLook?: boolean;
  readonly upkeepLane?: UpkeepLane;
  readonly keepPlacesMs?: number;
}
export type Queued<A> =
  | { readonly kind: 'ran'; readonly value: A; readonly waitMs: number; readonly runMs: number }
  | { readonly kind: 'dropped' };
export interface GroupDepth {
  readonly group: HeavyGroup;
  readonly width: number;
  readonly running: number;
  readonly waiting: number;
  readonly oldestMs: number;
}
export interface HeavyQueue {
  readonly run: <A, E>(
    request: HeavyRequest,
    cancelled: () => boolean,
    work: Op<A, E>,
  ) => Op<Queued<A>, E>;
  readonly waitingSince: (slot: string) => number | undefined;
  readonly spare?: (group: HeavyGroup) => boolean;
  readonly depths?: () => readonly GroupDepth[];
  readonly places?: (isLost: (kind: HeavyKind) => boolean) => readonly QueuePlace[];
  readonly restore?: (places: readonly QueuePlace[]) => number;
  readonly expectedWaitMs?: (request: Pick<HeavyRequest, 'gate' | 'kind'>) => number;
}

type Take =
  | { readonly kind: 'taken'; readonly taken: LaneTaken }
  | { readonly kind: 'busy' }
  | { readonly kind: 'broken'; readonly text: string };
export type Turn =
  | { readonly kind: 'turn'; readonly taken: LaneTaken }
  | { readonly kind: 'dropped' };

export interface Ask {
  readonly job: HeavyJob;
  readonly cancelled: () => boolean;
}

export const DROPPED: { readonly kind: 'dropped' } = Object.freeze({ kind: 'dropped' });

export function attemptTake(lanes: HeavyLanes, holder: LaneHolder): Op<Take> {
  return recover(
    map(lanes.take(holder), (taken): Take =>
      taken === undefined ? { kind: 'busy' } : { kind: 'taken', taken },
    ),
    { StateError: (error): Take => ({ kind: 'broken', text: error.message }) },
  );
}

interface LaneGroups {
  readonly prepareGroup: HeavyGroup;
  readonly lanes: Readonly<Record<HeavyGroup, HeavyLanes>>;
  readonly widths: Readonly<Record<HeavyGroup, number>>;
}

export function laneGroups(deps: HeavyQueueDeps, options: HeavyQueueOptions): LaneGroups {
  const { lanes, shortLanes, prepareLanes } = deps;
  const { width, shortWidth = DEFAULT_SHORT_WIDTH, prepareWidth = 0 } = options;
  return {
    prepareGroup: prepareLanes !== undefined && prepareWidth > 0 ? 'prepare' : 'short',
    lanes: { long: lanes, short: shortLanes, prepare: prepareLanes ?? shortLanes },
    widths: { long: width, short: shortWidth, prepare: prepareWidth },
  };
}

export const loadIsLow = (rule: GuardRule): boolean => {
  const { load, loadLimit } = rule;
  if (loadLimit <= 0 || load === undefined) return true;
  const read = settleSync(load);
  return read.kind === 'ok' && read.value < loadLimit;
};

export const holderOf = (deps: HeavyQueueDeps, job: HeavyJob, now: number): LaneHolder => ({
  pid: deps.pid,
  home: deps.home,
  kind: job.kind,
  slot: job.slot,
  issue: job.issue,
  label: job.label,
  since: now,
  ...(job.follows === true ? { follows: true } : {}),
});

const beatLoop = (clock: Clock, beat: number, taken: LaneTaken): Op<never> =>
  op('heavy-beat')(async (ctx) => {
    for (;;) {
      await clock.sleep(beat, { signal: ctx.signal });
      await ctx.use(taken.refresh());
    }
  });

export const withBeat = <A, E>(
  clock: Clock,
  beat: number,
  taken: LaneTaken,
  work: Op<A, E>,
): Op<A, E> => {
  const beaten = scope<Result<A, E>, E>(async (group) => {
    group.spawn(beatLoop(clock, beat, taken));
    return group.spawn(work).done;
  });
  return async (given, ctx) => {
    const outer = await beaten(given, ctx);
    return outer.kind === 'ok' ? outer.value : outer;
  };
};
