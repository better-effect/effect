import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { WriteLaneReport } from '@better-effect/zf-ports';

export const HOUR_MS = 3_600_000;
export const HOLD_BASE_MS = 60_000;
export const HOLD_MAX_MS = 900_000;
const DOUBLINGS_MAX = 8;
const TURN_MIN_MS = 1;

export interface LaneConfig {
  readonly gapMs: number;
  readonly createsPerHour: number;
}

export interface LaneCall<S> {
  readonly creates: boolean;
  readonly createsAfter?: number;
  readonly maxWaitMs: number;
  readonly stops: (now: number) => S | undefined;
}

export type LaneTurn<S> =
  | { readonly kind: 'go'; readonly notSent: () => void }
  | { readonly kind: 'refused'; readonly waitMs: number }
  | { readonly kind: 'stopped'; readonly by: S };

export interface WriteLane {
  readonly enter: <S>(call: LaneCall<S>) => Op<LaneTurn<S>>;
  readonly hold: (now: number, namedMs: number | undefined) => number;
  readonly passed: (now: number) => void;
  readonly report: (now: number) => WriteLaneReport;
}

interface Ticket {
  readonly creates: boolean;
  readonly slots: number;
}

interface Stamp {
  readonly at: number;
}

interface Counts {
  writes: number;
  waited: number;
  waitedMs: number;
  longestMs: number;
  refused: number;
}

interface Lane {
  readonly config: LaneConfig;
  readonly queue: Ticket[];
  created: Stamp[];
  counts: Counts;
  nextAt: number;
  heldUntil: number;
  holds: number;
}

function noCounts(): Counts {
  return { writes: 0, waited: 0, waitedMs: 0, longestMs: 0, refused: 0 };
}

function slotsOf(lane: Lane, creates: boolean, createsAfter: number): number {
  return Math.min((creates ? 1 : 0) + createsAfter, lane.config.createsPerHour);
}

function budgetAt(lane: Lane, slots: number, now: number): number {
  const { createsPerHour } = lane.config;
  if (createsPerHour <= 0) return now;
  lane.created = lane.created.filter((stamp) => now - stamp.at < HOUR_MS);
  const over = lane.created.length + slots - 1 - createsPerHour;
  return over < 0 ? now : (lane.created[over]?.at ?? now) + HOUR_MS;
}

function waitOf(lane: Lane, ticket: Ticket, now: number): number {
  const ahead = lane.queue.slice(0, lane.queue.indexOf(ticket));
  let need = 0;
  const before = ahead.filter((each) => {
    need += each.slots;
    return ticket.slots > 0 || each.slots === 0 || budgetAt(lane, need, now) <= now;
  });
  const from = Math.max(lane.nextAt, lane.heldUntil, now);
  const spaced = from + before.length * Math.max(lane.config.gapMs, TURN_MIN_MS);
  const slots = ahead.reduce((sum, each) => sum + each.slots, ticket.slots);
  const budget = ticket.slots > 0 ? budgetAt(lane, slots, now) : now;
  return Math.max(spaced, budget) - now;
}

function taken(lane: Lane, ticket: Ticket, now: number): () => void {
  lane.nextAt = now + lane.config.gapMs;
  lane.counts.writes += 1;
  if (!ticket.creates || lane.config.createsPerHour <= 0) return () => undefined;
  const stamp: Stamp = { at: now };
  lane.created.push(stamp);
  return () => {
    lane.created = lane.created.filter((each) => each !== stamp);
  };
}

function left(lane: Lane, ticket: Ticket, waitedMs: number): void {
  const at = lane.queue.indexOf(ticket);
  if (at !== -1) lane.queue.splice(at, 1);
  if (waitedMs <= 0) return;
  lane.counts.waited += 1;
  lane.counts.waitedMs += waitedMs;
  lane.counts.longestMs = Math.max(lane.counts.longestMs, waitedMs);
}

function enterOf<S>(lane: Lane, call: LaneCall<S>): Op<LaneTurn<S>> {
  return op('write-lane-enter')(async (ctx) => {
    const { creates, createsAfter = 0 } = call;
    const ticket: Ticket = { creates, slots: slotsOf(lane, creates, createsAfter) };
    const start = ctx.now();
    lane.queue.push(ticket);
    try {
      for (;;) {
        const now = ctx.now();
        const by = call.stops(now);
        if (by !== undefined) return { kind: 'stopped', by };
        const waitMs = waitOf(lane, ticket, now);
        if (waitMs <= 0) return { kind: 'go', notSent: taken(lane, ticket, now) };
        if (now + waitMs > start + call.maxWaitMs) {
          lane.counts.refused += 1;
          return { kind: 'refused', waitMs };
        }
        await ctx.sleep(waitMs);
      }
    } finally {
      left(lane, ticket, ctx.now() - start);
    }
  });
}

function holdOf(lane: Lane, now: number, namedMs: number | undefined): number {
  if (now >= lane.heldUntil) lane.holds += 1;
  const doubled = HOLD_BASE_MS * 2 ** Math.min(Math.max(lane.holds - 1, 0), DOUBLINGS_MAX);
  const waitMs = namedMs ?? Math.min(doubled, HOLD_MAX_MS);
  lane.heldUntil = Math.max(lane.heldUntil, now + waitMs);
  return lane.heldUntil - now;
}

function reportOf(lane: Lane, now: number): WriteLaneReport {
  const { counts } = lane;
  lane.counts = noCounts();
  return {
    ...counts,
    createsInHour: lane.created.filter((each) => now - each.at < HOUR_MS).length,
  };
}

export function writeLane(config: LaneConfig): WriteLane {
  const lane: Lane = {
    config,
    queue: [],
    created: [],
    counts: noCounts(),
    nextAt: 0,
    heldUntil: 0,
    holds: 0,
  };
  return {
    enter: (call) => enterOf(lane, call),
    hold: (now, namedMs) => holdOf(lane, now, namedMs),
    passed: (now) => {
      if (now >= lane.heldUntil) lane.holds = 0;
    },
    report: (now) => reportOf(lane, now),
  };
}
