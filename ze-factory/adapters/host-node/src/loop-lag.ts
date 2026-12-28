import { settleSync } from '@better-effect/kernel';
import type { LoopLag, LoopProbe, LoopProbeHooks, Ticker } from '@better-effect/zf-ports';
import { LAG_HOST } from './airlocks/lag-host.ts';

export interface LagHost {
  readonly now: () => number;
  readonly wall: () => number;
  readonly activeMs: () => number;
  readonly every: Ticker;
}

export const LAG_TICK_MS = 100;
export const BLOCKED_MS = 250;
export const TOLD_EVERY_MS = 1000;
const MEDIAN = 0.5;
const HIGH = 0.99;

function shareOf(sorted: readonly number[], share: number): number {
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0);
}

function lagOf(late: readonly number[], use: number): LoopLag {
  const sorted = late.toSorted((a, b) => a - b);
  return {
    p50: shareOf(sorted, MEDIAN),
    p99: shareOf(sorted, HIGH),
    max: Math.round(sorted.at(-1) ?? 0),
    use: Math.round(Math.min(1, Math.max(0, use)) * 1000) / 1000,
  };
}

function watched(host: LagHost, hooks: LoopProbeHooks): () => void {
  let last = { at: host.now(), active: host.activeMs() };
  let sampled = last;
  let toldAt = Number.NEGATIVE_INFINITY;
  let more = 0;
  let late: number[] = [];
  const blocked = (now: number, ms: number): void => {
    if (now - toldAt < TOLD_EVERY_MS) {
      more += 1;
      return;
    }
    hooks.onBlocked({ from: Math.round(host.wall() - ms), ms: Math.round(ms), more });
    toldAt = now;
    more = 0;
  };
  return () => {
    const now = host.now();
    const active = host.activeMs();
    const lag = Math.max(0, Math.min(now - last.at - LAG_TICK_MS, active - last.active));
    last = { at: now, active };
    late.push(lag);
    if (lag >= BLOCKED_MS) blocked(now, lag);
    const passed = now - sampled.at;
    if (passed < hooks.everyMs) return;
    const lags = late;
    late = [];
    const use = (active - sampled.active) / passed;
    sampled = last;
    hooks.onSample(lagOf(lags, use));
  };
}

export function loopProbe(host: LagHost = LAG_HOST): LoopProbe {
  return {
    start: (hooks) => {
      const look = watched(host, hooks);
      return host.every(LAG_TICK_MS, () => {
        settleSync(look);
      });
    },
  };
}
