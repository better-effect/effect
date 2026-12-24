import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export const HOUR_MS = 3_600_000;
export const HOLD_BASE_MS = 60_000;
export const HOLD_MAX_MS = 900_000;
const DOUBLINGS_MAX = 8;

export interface LaneConfig {
  readonly gapMs: number;
  readonly createsPerHour: number;
}

export interface LaneCall {
  readonly creates: boolean;
  readonly maxWaitMs: number;
}

export type LaneTurn =
  | { readonly kind: 'go' }
  | { readonly kind: 'refused'; readonly waitMs: number };

export interface WriteLane {
  readonly enter: (call: LaneCall) => Op<LaneTurn>;
  readonly hold: (now: number, namedMs: number | undefined) => number;
  readonly passed: () => void;
}

interface Ticket {
  readonly creates: boolean;
}

interface Lane {
  readonly config: LaneConfig;
  readonly queue: Ticket[];
  created: number[];
  nextAt: number;
  heldUntil: number;
  holds: number;
}

function aheadOf(lane: Lane, ticket: Ticket): number {
  const same = lane.queue.filter((each) => each.creates === ticket.creates);
  return same.indexOf(ticket);
}

function budgetAt(lane: Lane, ahead: number, now: number): number {
  const { createsPerHour } = lane.config;
  if (createsPerHour <= 0) return now;
  lane.created = lane.created.filter((at) => now - at < HOUR_MS);
  const over = lane.created.length + ahead - createsPerHour;
  return over < 0 ? now : (lane.created[over] ?? now) + HOUR_MS;
}

function waitOf(lane: Lane, ticket: Ticket, now: number): number {
  const ahead = aheadOf(lane, ticket);
  const spaced = lane.nextAt + ahead * lane.config.gapMs;
  const budget = ticket.creates ? budgetAt(lane, ahead, now) : now;
  return Math.max(lane.heldUntil, spaced, budget) - now;
}

function taken(lane: Lane, ticket: Ticket, now: number): void {
  lane.nextAt = now + lane.config.gapMs;
  if (ticket.creates && lane.config.createsPerHour > 0) lane.created.push(now);
}

function left(lane: Lane, ticket: Ticket): void {
  const at = lane.queue.indexOf(ticket);
  if (at !== -1) lane.queue.splice(at, 1);
}

function enterOf(lane: Lane, call: LaneCall): Op<LaneTurn> {
  return op('write-lane-enter')(async (ctx) => {
    const ticket: Ticket = { creates: call.creates };
    const deadline = ctx.now() + call.maxWaitMs;
    lane.queue.push(ticket);
    try {
      for (;;) {
        const now = ctx.now();
        const waitMs = waitOf(lane, ticket, now);
        if (waitMs <= 0) {
          taken(lane, ticket, now);
          return { kind: 'go' };
        }
        if (now + waitMs > deadline) return { kind: 'refused', waitMs };
        await ctx.sleep(waitMs);
      }
    } finally {
      left(lane, ticket);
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

export function writeLane(config: LaneConfig): WriteLane {
  const lane: Lane = { config, queue: [], created: [], nextAt: 0, heldUntil: 0, holds: 0 };
  return {
    enter: (call) => enterOf(lane, call),
    hold: (now, namedMs) => holdOf(lane, now, namedMs),
    passed: () => {
      lane.holds = 0;
    },
  };
}
