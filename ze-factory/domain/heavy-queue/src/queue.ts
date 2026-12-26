import { map, recover } from '@better-effect/core';
import { op, run, scope, settleSync } from '@better-effect/kernel';
import type { Clock, Op, Result } from '@better-effect/kernel';
import { valueOp } from '@better-effect/zf-model';
import type { CpuTargetConfig, CpuTimes, JSONValue, UpkeepLane } from '@better-effect/zf-model';
import type { HeavyKind, HeavyLanes, LaneHolder, LaneTaken, Log } from '@better-effect/zf-ports';
import {
  aheadOf,
  claim,
  claimsIn,
  droppedDetail,
  emptyQueue,
  end,
  endedDetail,
  enqueue,
  hasWaiting,
  latestOf,
  drop,
  mayStart,
  placed,
  queuedDetail,
  runningIn,
  slowIDs,
  slowLine,
  start,
  startableIDs,
  startedDetail,
  told,
  unclaim,
  waitingSinceOf,
  withAged,
} from './queue-state.ts';
import { turnLook } from './queue-look.ts';
import { turnWake } from './queue-wake.ts';
import { followWindow } from './queue-follow.ts';
import { DEFAULT_SEQUENCE_GAP_MS, sequences } from './queue-sequence.ts';
import { LOAD_RENEW_MS, shortWidthBy } from './queue-width.ts';
import type { ShortWidth } from './queue-width.ts';
import { widthNote } from './queue-width-note.ts';
import type { WidthView } from './queue-width-note.ts';
import { cpuLanes } from './cpu-lanes.ts';
import { placeBook, placesOf } from './queue-places.ts';
import type { QueuePlace } from './queue-places.ts';
import { GROUPS } from './group-share.ts';
import { expectedWaitOf, runTimes } from './expected-wait.ts';
import { NO_START, heldDetail, holdOf } from './queue-guard.ts';
import type { GuardRule } from './queue-guard.ts';
import type { HeavyGroup, HeavyJob, HeavyRequest, HeavyResult } from './queue-state.ts';

export const DEFAULT_POLL_MS = 500;
export const DEFAULT_BEAT_MS = 30_000;
const DEFAULT_SHORT_WIDTH = 1;
const DEFAULT_LONG_GATES: readonly string[] = Object.freeze(['preflight']);
export const NO_LANE = -1;
const LIFE_RADIX = 36;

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
  readonly sequenceGapMs?: number;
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
type Turn = { readonly kind: 'turn'; readonly taken: LaneTaken } | { readonly kind: 'dropped' };

interface Ask {
  readonly job: HeavyJob;
  readonly cancelled: () => boolean;
}

const DROPPED: { readonly kind: 'dropped' } = Object.freeze({ kind: 'dropped' });

function withoutLane(): LaneTaken {
  return { lane: NO_LANE, release: () => valueOp(undefined), refresh: () => valueOp(undefined) };
}

function attemptTake(lanes: HeavyLanes, holder: LaneHolder): Op<Take> {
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

function laneGroups(deps: HeavyQueueDeps, options: HeavyQueueOptions): LaneGroups {
  const { lanes, shortLanes, prepareLanes } = deps;
  const { width, shortWidth = DEFAULT_SHORT_WIDTH, prepareWidth = 0 } = options;
  return {
    prepareGroup: prepareLanes !== undefined && prepareWidth > 0 ? 'prepare' : 'short',
    lanes: { long: lanes, short: shortLanes, prepare: prepareLanes ?? shortLanes },
    widths: { long: width, short: shortWidth, prepare: prepareWidth },
  };
}

export function heavyQueue(deps: HeavyQueueDeps, options: HeavyQueueOptions): HeavyQueue {
  const { clock, log } = deps;
  const longGates = options.longGates ?? DEFAULT_LONG_GATES;
  const groups = laneGroups(deps, options);
  const groupOf = (request: Pick<HeavyRequest, 'gate' | 'kind' | 'background'>): HeavyGroup => {
    const { gate, kind, background } = request;
    if (gate !== undefined && longGates.includes(gate)) return 'long';
    const isApart = kind === 'upkeep' && options.upkeepLane === 'prepare' && background !== true;
    return kind === 'prepare' || isApart ? groups.prepareGroup : 'short';
  };
  const lanesOf = (group: HeavyGroup): HeavyLanes => groups.lanes[group];
  const poll = options.pollMs ?? DEFAULT_POLL_MS;
  const beat = options.beatMs ?? DEFAULT_BEAT_MS;
  const { backgroundAgeMs } = options;
  let state = emptyQueue(options.maxPassed, backgroundAgeMs !== undefined);
  const yieldUntil: Record<HeavyGroup, number> = { long: 0, short: 0, prepare: 0 };
  let warned = false;
  let lastLongStart: number | undefined;
  const held = new Set<number>();
  const stoodBack = new Map<number, number>();
  const turns = turnWake(clock);
  const windows = followWindow(options.followWindowMs ?? 0);
  const chains = sequences(options.sequenceGapMs ?? DEFAULT_SEQUENCE_GAP_MS);
  const book = placeBook(options.keepPlacesMs);
  const openedAt = clock.now();
  const life = `${openedAt.toString(LIFE_RADIX)}-${String(deps.pid)}`;
  const rule: GuardRule = {
    loadLimit: options.loadLimit ?? 0,
    staggerMs: options.staggerMs ?? 0,
    load: deps.load,
  };

  const times = runTimes();
  const startedAt = new Map<number, number>();
  const shortStarts = new Map<number, number>();
  const note = widthNote(options.shortByCores?.widthEverySeconds);
  const busyIn = (group: HeavyGroup): number =>
    runningIn(state, group) + claimsIn(state, group).length;

  const lastWidths = new Map<HeavyGroup, number>();
  const noted = (width: ShortWidth, view: WidthView, now: number): number => {
    const waiting = state.waiting.filter(({ group }) => group === 'short').length;
    const detail = note.told(width, view, { now, waiting });
    if (detail !== undefined) log.event({ event: 'heavy-width', detail });
    return width.lanes;
  };

  const shortByCores = (): number => {
    const floor = groups.widths.short;
    const { shortByCores: byCores } = options;
    const { cores, load, freeMemory } = deps;
    if (byCores === undefined || cores === undefined || load === undefined) return floor;
    const now = clock.now();
    const read = settleSync(() => ({ load: load(), freeMemory: freeMemory?.() ?? 1 }));
    const busy = {
      running: busyIn('short'),
      others: busyIn('long') + busyIn('prepare'),
    };
    if (read.kind !== 'ok') return noted({ lanes: floor, by: 'unread' }, busy, now);
    const started = [...shortStarts.values()].filter((at) => now - at < LOAD_RENEW_MS).length;
    const young = started + claimsIn(state, 'short').length;
    const view = { ...busy, young, ...read.value };
    return noted(shortWidthBy({ cores, floor, ...byCores }, view), view, now);
  };

  const byCpu = cpuLanes(deps, { ...options, widths: groups.widths });

  const widthOf = (group: HeavyGroup): number => {
    const fixed = (): number => (group === 'short' ? shortByCores() : groups.widths[group]);
    const width = byCpu === undefined ? fixed() : byCpu(group, state, clock.now());
    lastWidths.set(group, width);
    return width;
  };

  const loadIsLow = (): boolean => {
    const { load, loadLimit } = rule;
    if (loadLimit <= 0 || load === undefined) return true;
    const read = settleSync(load);
    return read.kind === 'ok' && read.value < loadLimit;
  };

  const emit = (job: HeavyJob, event: string, detail: Record<string, JSONValue>): void => {
    log.event({ slot: job.slot, event, detail });
  };

  const holderOf = (job: HeavyJob, now: number): LaneHolder => ({
    pid: deps.pid,
    home: deps.home,
    kind: job.kind,
    slot: job.slot,
    issue: job.issue,
    label: job.label,
    since: now,
    ...(job.follows === true ? { follows: true } : {}),
  });

  const sinceOf = (request: HeavyRequest, now: number): number | undefined => {
    const since = chains.enter(request.sequence, now);
    const { claimedAt } = request;
    return claimedAt !== undefined && claimedAt < openedAt ? claimedAt : since;
  };

  const admit = (request: HeavyRequest): HeavyJob => {
    const now = clock.now();
    const added = enqueue(state, request, now, groupOf(request), sinceOf(request, now), life);
    const found = book.take(request, now);
    const entered = found === undefined ? added : placed(added, found.rank, found.place);
    state = entered.state;
    emit(entered.job, 'heavy-queued', {
      ...queuedDetail(entered.job, aheadOf(state, entered.job.id)),
      ...(found === undefined ? {} : { waitedMs: found.place.leftAt - found.place.since }),
    });
    return entered.job;
  };

  const unusedOf = (group: HeavyGroup): number =>
    Math.max(0, widthOf(group) - runningIn(state, group));

  const reserve = (job: HeavyJob, now: number): void => {
    if (windows.count(job.group, now) >= unusedOf(job.group)) return;
    windows.open(job.group, job.slot, now);
  };

  const begin = (job: HeavyJob, taken: LaneTaken, now: number): Turn => {
    const latest = latestOf(state, job);
    state = start(state, job.id);
    windows.close(job.group, job.slot);
    const reruns = state.waiting.filter(
      (other) => other.group === job.group && other.follows === true,
    );
    const wanted = reruns.map((other) => other.slot);
    windows.keep(job.group, unusedOf(job.group), now, wanted);
    if (job.group === 'long' && job.follows !== true) lastLongStart = now;
    startedAt.set(job.id, now);
    if (job.group === 'short') shortStarts.set(job.id, now);
    const lanes =
      byCpu !== undefined || (job.group === 'short' && options.shortByCores !== undefined)
        ? { lanes: widthOf(job.group) }
        : {};
    emit(
      job,
      'heavy-started',
      startedDetail(latest, { waitMs: now - job.queuedAt, lane: taken.lane, ...lanes }),
    );
    return { kind: 'turn', taken };
  };

  const giveUp = (job: HeavyJob, now: number): Turn => {
    state = drop(state, job.id);
    emit(job, 'heavy-dropped', droppedDetail(job, now - job.queuedAt));
    return DROPPED;
  };

  const attempt = (job: HeavyJob, now: number): Op<Turn | undefined> =>
    op('heavy-take')(async (ctx) => {
      try {
        const found = await ctx.use(attemptTake(lanesOf(job.group), holderOf(job, now)));
        if (found.kind === 'taken') return begin(job, found.taken, now);
        if (found.kind === 'busy') return undefined;
        if (!warned) {
          warned = true;
          log.warn(
            `heavy-queue: lanes are not usable (${found.text}); ${job.label} runs without a lane`,
          );
        }
        return begin(job, withoutLane(), now);
      } finally {
        state = unclaim(state, job.id);
      }
    });

  const tellSlow = (job: HeavyJob, now: number): void => {
    const line = slowLine(state, job.id, now, options.slowWaitMs);
    if (line === undefined) return;
    state = told(state, job.id);
    log.line('contribute', line);
  };

  const holds = (job: HeavyJob, now: number): boolean => {
    const claims = claimsIn(state, job.group);
    const fresh = claims.filter((other) => other.job.follows !== true);
    const hold = holdOf(job, rule, {
      running: runningIn(state, job.group) + claims.length,
      lastStart: Math.max(lastLongStart ?? NO_START, ...fresh.map((other) => other.at)),
      now,
    });
    if (hold === undefined) {
      state = claim(state, job.id, now);
      return false;
    }
    if (!held.has(job.id)) {
      held.add(job.id);
      emit(job, 'heavy-held', heldDetail(job, hold));
    }
    return true;
  };

  const standsBack = (job: HeavyJob, now: number): boolean => {
    if (job.follows === true && windows.owns(job.group, job.slot, now)) return false;
    const until = stoodBack.get(job.id) ?? yieldUntil[job.group];
    stoodBack.set(job.id, until);
    return now < until;
  };

  const mayRun = (job: HeavyJob, now: number): boolean => {
    const reserved = windows.slots(job.group, now);
    if (mayStart(state, job.id, widthOf(job.group), reserved)) return !standsBack(job, now);
    stoodBack.delete(job.id);
    return false;
  };

  const decide = (ask: Ask): Op<Turn | undefined> | undefined => {
    const { job, cancelled } = ask;
    const now = clock.now();
    if (cancelled()) return valueOp(giveUp(job, now));
    if (backgroundAgeMs !== undefined) state = withAged(state, now, backgroundAgeMs);
    if (!mayRun(job, now)) return undefined;
    stoodBack.delete(job.id);
    return holds(job, now) ? undefined : attempt(job, now);
  };
  const asksOf = (asks: readonly Ask[]): readonly Ask[] => {
    const now = clock.now();
    const slow = new Set(slowIDs(state, now, options.slowWaitMs));
    for (const { job } of asks) if (slow.has(job.id)) tellSlow(job, now);
    if (backgroundAgeMs !== undefined) state = withAged(state, now, backgroundAgeMs);
    const dropped = new Set(asks.filter(({ cancelled }) => cancelled()));
    let rest = state;
    for (const { job } of dropped) rest = drop(rest, job.id);
    const startable = new Map(
      GROUPS.map((group) => [
        group,
        hasWaiting(rest, group)
          ? startableIDs(rest, group, widthOf(group), windows.slots(group, now))
          : [],
      ]),
    );
    const isOpen = ({ job }: Pick<Ask, 'job'>): boolean =>
      (startable.get(job.group) ?? []).length > 0;
    for (const { job } of asks) if (!isOpen({ job })) stoodBack.delete(job.id);
    const line = [...[...startable.values()].flat(), ...rest.waiting.map(({ id }) => id)];
    const turnOf = new Map([...new Set(line)].map((id, index) => [id, index]));
    const others = asks
      .filter((ask) => !dropped.has(ask) && isOpen(ask))
      .toSorted((a, b) => (turnOf.get(a.job.id) ?? 0) - (turnOf.get(b.job.id) ?? 0));
    return [...dropped, ...others];
  };
  const looks =
    options.sharedLook === true ? turnLook(clock, turns, poll, { asksOf, decide }) : undefined;

  const step = (ask: Ask): Op<Turn | undefined> =>
    op('heavy-step')(async (ctx) => {
      const decision = decide(ask);
      return decision === undefined ? undefined : ctx.use(decision);
    });
  const nextStep = (ask: Ask): Op<Turn | undefined> =>
    op('heavy-next-step')(async (ctx) => {
      if (looks !== undefined) return ctx.use(await ctx.use(looks.wait(ask)));
      await ctx.use(turns.nap(poll));
      return ctx.use(step(ask));
    });

  const waitTurn = (job: HeavyJob, cancelled: () => boolean): Op<Turn> =>
    op('heavy-wait-turn')(async (ctx) => {
      const ask = { job, cancelled };
      try {
        const joins = looks?.isInRound() === true;
        let turn = joins ? undefined : await ctx.use(step(ask));
        while (turn === undefined) {
          tellSlow(job, clock.now());
          turn = await ctx.use(nextStep(ask));
        }
        return turn;
      } finally {
        held.delete(job.id);
        stoodBack.delete(job.id);
        state = drop(unclaim(state, job.id), job.id);
      }
    });

  const beatLoop = (taken: LaneTaken): Op<never> =>
    op('heavy-beat')(async (ctx) => {
      for (;;) {
        await clock.sleep(beat, { signal: ctx.signal });
        await ctx.use(taken.refresh());
      }
    });

  const withBeat = <A, E>(taken: LaneTaken, work: Op<A, E>): Op<A, E> => {
    const beaten = scope<Result<A, E>, E>(async (s) => {
      s.spawn(beatLoop(taken));
      return s.spawn(work).done;
    });
    return async (given, ctx) => {
      const outer = await beaten(given, ctx);
      return outer.kind === 'ok' ? outer.value : outer;
    };
  };

  const finish = async (
    job: HeavyJob,
    taken: LaneTaken,
    from: number,
    result: HeavyResult,
  ): Promise<void> => {
    state = end(state, job.id);
    shortStarts.delete(job.id);
    startedAt.delete(job.id);
    const now = clock.now();
    times.note(job, now - from);
    emit(job, 'heavy-ended', endedDetail(job, from - job.queuedAt, now - from, result));
    await run(taken.release());
    chains.touch(job.sequence, clock.now());
    if (result === 'ok') reserve(job, clock.now());
    yieldUntil[job.group] = hasWaiting(state, job.group) ? clock.now() + poll : 0;
    if (looks === undefined) turns.wake();
    else looks.wake();
  };

  const depthOf = (group: HeavyGroup): GroupDepth => {
    const waiting = state.waiting.filter((job) => job.group === group);
    const now = clock.now();
    return {
      group,
      width: lastWidths.get(group) ?? groups.widths[group],
      running: runningIn(state, group),
      waiting: waiting.length,
      oldestMs: Math.max(0, ...waiting.map((job) => now - job.queuedAt)),
    };
  };

  return {
    depths: () => GROUPS.map(depthOf),
    waitingSince: (slot) => waitingSinceOf(state, slot),
    spare: (asked) => {
      const group = asked === 'prepare' ? groups.prepareGroup : asked;
      return (
        !hasWaiting(state, group) &&
        busyIn(group) + windows.count(group, clock.now()) < widthOf(group) &&
        loadIsLow()
      );
    },
    places: (isLost) => {
      const now = clock.now();
      return placesOf(state, now, isLost, book.left(now));
    },
    restore: (places) => book.restore(places, clock.now()),
    expectedWaitMs: (request) => {
      const group = groupOf(request);
      const width = widthOf(group);
      return expectedWaitOf(times, { state, group, width, startedAt, now: clock.now() });
    },
    run: <A, E>(
      request: HeavyRequest,
      cancelled: () => boolean,
      work: Op<A, E>,
    ): Op<Queued<A>, E> =>
      op<{ errors: E }>('heavy-queue-run')(async (ctx): Promise<Queued<A>> => {
        const job = admit(request);
        const turn = await ctx.use(waitTurn(job, cancelled));
        if (turn.kind === 'dropped') return DROPPED;
        const from = clock.now();
        let result: HeavyResult = 'failed';
        try {
          const value = await ctx.use(withBeat(turn.taken, work));
          result = 'ok';
          return {
            kind: 'ran',
            value,
            waitMs: from - job.queuedAt,
            runMs: clock.now() - from,
          };
        } finally {
          await finish(job, turn.taken, from, result);
        }
      }),
  };
}
