import type { BudgetLevel, CallPriority, TrackerBudget } from '@better-effect/zf-ports';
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

interface Window {
  readonly first: Sample;
  readonly last: Sample;
}

type Windows = Map<number, Window>;

function keepSample(windows: Windows, sample: Sample): void {
  for (const resetAt of windows.keys()) {
    if (sample.at >= resetAt) windows.delete(resetAt);
  }
  const first = windows.get(sample.resetAt)?.first ?? sample;
  windows.set(sample.resetAt, { first, last: sample });
}

function lowest(windows: Windows, now: number): Sample | undefined {
  const open = [...windows.values()].map(({ last }) => last).filter((s) => now < s.resetAt);
  return open.toSorted((a, b) => a.remaining - b.remaining)[0];
}

function newest(windows: Windows): Sample | undefined {
  return [...windows.values()].map(({ last }) => last).toSorted((a, b) => b.at - a.at)[0];
}

function part(sample: Sample, percent: number): number {
  return (sample.limit * percent) / PERCENT;
}

function anyShort(windows: Windows, now: number, percent: number): boolean {
  return [...windows.values()].some(
    ({ first, last }) => now < last.resetAt && spendShort(first, last, now, part(last, percent)),
  );
}

function graphFact(
  windows: Windows,
  now: number,
): Pick<TrackerBudget, 'graphqlRemaining' | 'graphqlResetAt'> {
  const open = lowest(windows, now);
  if (open !== undefined) return { graphqlRemaining: open.remaining, graphqlResetAt: open.resetAt };
  const past = newest(windows);
  return past === undefined ? {} : { graphqlRemaining: past.limit, graphqlResetAt: past.resetAt };
}

export interface PaceSteps {
  readonly claimPercent?: number;
  readonly firstPercent?: number;
}

export function ghPace(reservePercent: number, steps: PaceSteps = {}): GhPace {
  const { claimPercent = 0, firstPercent = FIRST_PERCENT } = steps;
  const core: Windows = new Map();
  const graph: Windows = new Map();
  const under = (windows: Windows, now: number, percent: number): Sample | undefined => {
    const open = lowest(windows, now);
    return open !== undefined && open.remaining < part(open, percent) ? open : undefined;
  };
  const levelOf = (now: number): BudgetLevel => {
    const is = (percent: number): boolean =>
      under(core, now, percent) !== undefined || under(graph, now, percent) !== undefined;
    if (is(firstPercent)) return 'first-only';
    if (is(claimPercent)) return 'no-claims';
    return is(reservePercent) || anyShort(core, now, reservePercent) ? 'slow' : 'ok';
  };
  const coreLow = (now: number): boolean =>
    under(core, now, reservePercent) !== undefined || anyShort(core, now, reservePercent);
  const budget = (now: number): TrackerBudget | undefined => {
    const open = lowest(core, now);
    const found = open ?? newest(core);
    if (found === undefined) return undefined;
    const { limit, resetAt } = found;
    return {
      limit,
      remaining: open?.remaining ?? limit,
      resetAt,
      low: coreLow(now),
      level: levelOf(now),
      ...graphFact(graph, now),
    };
  };
  return {
    observe: (rate, now, args) => {
      const bucket = bucketOf(rate, args);
      const { limit, remaining, resetAt } = rate;
      const sample = { limit, remaining, resetAt, at: now };
      if (bucket === GRAPHQL) keepSample(graph, sample);
      if (bucket === CORE) keepSample(core, sample);
    },
    budget,
    keptFor: (priority, args, now) => {
      if (priority === 'first') return undefined;
      const found = under(restCall(args) ? core : graph, now, firstPercent);
      return found === undefined ? undefined : found.resetAt - now;
    },
    refuses: (priority, args, now) =>
      priority === 'may' &&
      (restCall(args) ? coreLow(now) : under(graph, now, reservePercent) !== undefined),
  };
}
