import type { CallPriority, TrackerBudget } from '@better-effect/zf-ports';
import type { GhRate } from './gh-answer.ts';
import { apiCallOf } from './gh-kind.ts';

export const PACE_MIN_SPAN_MS = 60_000;
export const FIRST_PERCENT = 2;
const PERCENT = 100;
const CORE = 'core';
const GRAPHQL = 'graphql';
const REST_COMMANDS: ReadonlySet<string> = new Set(['run']);

interface Sample {
  readonly limit: number;
  readonly remaining: number;
  readonly resetAt: number;
  readonly at: number;
}

export interface GhPace {
  readonly observe: (rate: GhRate, now: number, args: readonly string[]) => void;
  readonly budget: (now: number) => TrackerBudget | undefined;
  readonly keptFor: (
    priority: CallPriority,
    args: readonly string[],
    now: number,
  ) => number | undefined;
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

export function callBucketOf(args: readonly string[]): string {
  return restCall(args) ? CORE : GRAPHQL;
}

export function bucketOf(rate: GhRate | undefined, args: readonly string[]): string {
  return rate?.resource ?? callBucketOf(args);
}

function firstOnlyMs(sample: Sample | undefined, now: number): number | undefined {
  if (sample === undefined || now >= sample.resetAt) return undefined;
  const kept = (sample.limit * FIRST_PERCENT) / PERCENT;
  return sample.remaining < kept ? sample.resetAt - now : undefined;
}

function remainingOf(sample: Sample, now: number): number {
  return now >= sample.resetAt ? sample.limit : sample.remaining;
}

function graphFact(
  graph: Sample | undefined,
  now: number,
): Pick<TrackerBudget, 'graphqlRemaining' | 'graphqlResetAt'> {
  return graph === undefined
    ? {}
    : { graphqlRemaining: remainingOf(graph, now), graphqlResetAt: graph.resetAt };
}

export function ghPace(reservePercent: number): GhPace {
  let first: Sample | undefined;
  let last: Sample | undefined;
  let graph: Sample | undefined;
  const budget = (now: number): TrackerBudget | undefined => {
    if (first === undefined || last === undefined) return undefined;
    const { limit, resetAt } = last;
    const extra = graphFact(graph, now);
    if (now >= resetAt) return { limit, remaining: limit, resetAt, low: false, ...extra };
    const reserve = (limit * reservePercent) / PERCENT;
    const low = last.remaining < reserve || spendShort(first, last, now, reserve);
    return { limit, remaining: last.remaining, resetAt, low, ...extra };
  };
  return {
    observe: (rate, now, args) => {
      const bucket = bucketOf(rate, args);
      const sample = {
        limit: rate.limit,
        remaining: rate.remaining,
        resetAt: rate.resetAt,
        at: now,
      };
      if (bucket === GRAPHQL) graph = sample;
      if (bucket !== CORE) return;
      if (first?.resetAt !== rate.resetAt) first = sample;
      last = sample;
    },
    budget,
    keptFor: (priority, args, now) =>
      priority === 'first' ? undefined : firstOnlyMs(restCall(args) ? last : graph, now),
    refuses: (priority, args, now) =>
      priority === 'may' && restCall(args) && budget(now)?.low === true,
  };
}
