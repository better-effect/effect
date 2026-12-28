import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { WriteLaneReport } from '@better-effect/zf-ports';

export const HOUR_MS = 3_600_000;
export const HOLD_BASE_MS = 60_000;
export const HOLD_MAX_MS = 900_000;
export const QUEUE_WAIT_MAX_MS = 10_000;
const DOUBLINGS_MAX = 8;

export interface LaneConfig {
  readonly gapMs: number;
  readonly createsPerHour: number;
}

export interface LaneCall<S> {
  readonly creates: boolean;
  readonly createsAfter?: number;
  readonly stops: (now: number) => S | undefined;
}

export type LaneTurn<S> =
  | { readonly kind: 'go'; readonly notSent: () => void }
  | { readonly kind: 'refused'; readonly waitMs: number }
  | { readonly kind: 'stopped'; readonly by: S };

export interface WriteLane {
  readonly enter: <S>(call: LaneCall<S>) => Op<LaneTurn<S>>;
  readonly room: (creates: number, now: number) => number;
  readonly shut: (creates: number, now: number) => number;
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

function budgetAt(lane: Lane, slots: number, now: number): number {
  const { createsPerHour } = lane.config;
  if (createsPerHour <= 0 || slots === 0) return now;
  lane.created = lane.created.filter((stamp) => now - stamp.at < HOUR_MS);
  const over = lane.created.length + slots - 1 - createsPerHour;
  return over < 0 ? now : (lane.created[over]?.at ?? now) + HOUR_MS;
}

function waitOf(lane: Lane, ticket: Ticket, now: number): number {
  return Math.max(lane.nextAt - now, 0) + lane.queue.indexOf(ticket) * lane.config.gapMs;
}

function shutFor(lane: Lane, ticket: Ticket, now: number): number {
  return Math.max(lane.heldUntil, budgetAt(lane, ticket.slots, now)) - now;
}

function taken(lane: Lane, ticket: Ticket, now: number): () => void {
  const { counts, nextAt: before } = lane;
  const own = now + lane.config.gapMs;
  lane.nextAt = own;
  counts.writes += 1;
  const stamp: Stamp = { at: now };
  if (ticket.creates && lane.config.createsPerHour > 0) lane.created.push(stamp);
  return () => {
    counts.writes -= 1;
    if (lane.nextAt === own) lane.nextAt = before;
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
    const ticket: Ticket = { creates, slots: (creates ? 1 : 0) + createsAfter };
    const start = ctx.now();
    const longest = Math.max(QUEUE_WAIT_MAX_MS, lane.config.gapMs);
    lane.queue.push(ticket);
    try {
      for (;;) {
        const now = ctx.now();
        const by = call.stops(now);
        if (by !== undefined) return { kind: 'stopped', by };
        const shutMs = shutFor(lane, ticket, now);
        const waitMs = waitOf(lane, ticket, now);
        if (shutMs > 0 || now + waitMs > start + longest) {
          lane.counts.refused += 1;
          return { kind: 'refused', waitMs: Math.max(shutMs, waitMs) };
        }
        if (waitMs === 0) return { kind: 'go', notSent: taken(lane, ticket, now) };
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

function closedFor(lane: Lane, creates: number, now: number): number {
  return Math.max(lane.heldUntil - now, budgetAt(lane, creates, now) - now, 0);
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
    room: (creates, now) => {
      const waitMs = closedFor(lane, creates, now);
      if (waitMs > 0) lane.counts.refused += 1;
      return waitMs;
    },
    shut: (creates, now) => closedFor(lane, creates, now),
    hold: (now, namedMs) => holdOf(lane, now, namedMs),
    passed: (now) => {
      if (now >= lane.heldUntil) lane.holds = 0;
    },
    report: (now) => reportOf(lane, now),
  };
}
