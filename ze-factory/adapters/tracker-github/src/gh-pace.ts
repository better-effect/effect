import type { CallPriority, TrackerBudget } from '@better-effect/zf-ports';
import type { GhRate } from './gh-answer.ts';
import { apiCallOf } from './gh-kind.ts';

export const PACE_MIN_SPAN_MS = 60_000;
const PERCENT = 100;
const CORE = 'core';
const REST_COMMANDS: ReadonlySet<string> = new Set(['run']);

interface Sample {
  readonly limit: number;
  readonly remaining: number;
  readonly resetAt: number;
  readonly at: number;
}

export interface GhPace {
  readonly observe: (rate: GhRate, now: number) => void;
  readonly budget: (now: number) => TrackerBudget | undefined;
  readonly refuses: (priority: CallPriority, args: readonly string[], now: number) => boolean;
}

export function restCall(args: readonly string[]): boolean {
  const call = apiCallOf(args);
  if (call !== undefined) return call.path !== 'graphql';
  return REST_COMMANDS.has(args[0] ?? '');
}

function spendShort(first: Sample, last: Sample, now: number, reserve: number): boolean {
  const span = last.at - first.at;
  const spent = first.remaining - last.remaining;
  if (span < PACE_MIN_SPAN_MS || spent <= 0) return false;
  const need = (spent / span) * (last.resetAt - now);
  return last.remaining - reserve < need;
}

export function ghPace(reservePercent: number): GhPace {
  let first: Sample | undefined;
  let last: Sample | undefined;
  const budget = (now: number): TrackerBudget | undefined => {
    if (first === undefined || last === undefined) return undefined;
    const { limit, resetAt } = last;
    if (now >= resetAt) return { limit, remaining: limit, resetAt, low: false };
    const reserve = (limit * reservePercent) / PERCENT;
    const low = last.remaining < reserve || spendShort(first, last, now, reserve);
    return { limit, remaining: last.remaining, resetAt, low };
  };
  return {
    observe: (rate, now) => {
      if (rate.resource !== CORE) return;
      const sample = {
        limit: rate.limit,
        remaining: rate.remaining,
        resetAt: rate.resetAt,
        at: now,
      };
      if (first?.resetAt !== rate.resetAt) first = sample;
      last = sample;
    },
    budget,
    refuses: (priority, args, now) =>
      priority === 'may' && restCall(args) && budget(now)?.low === true,
  };
}
