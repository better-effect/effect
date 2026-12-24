import type { CallPriority, TrackerBudget } from '@better-effect/zf-ports';
import type { GhRate } from './gh-answer.ts';
import { apiCallOf } from './gh-kind.ts';
import type { GhPurpose } from './gh-kind.ts';

export const PACE_MIN_SPAN_MS = 60_000;
const PERCENT = 100;
const CORE = 'core';
const GRAPHQL = 'graphql';
const REST_COMMANDS: ReadonlySet<string> = new Set(['run']);

export const DROP_FIRST: ReadonlySet<GhPurpose> = new Set(['look-ahead', 'sweep-log']);
export const DROP_NEVER: ReadonlySet<GhPurpose> = new Set(['beat', 'claim-walk', 'finish']);

export type PaceLevel = 'ok' | 'soft' | 'hard';

export interface PaceCall {
  readonly priority: CallPriority;
  readonly purpose: GhPurpose;
  readonly write: boolean;
}

interface Sample {
  readonly limit: number;
  readonly remaining: number;
  readonly resetAt: number;
  readonly at: number;
}

interface Span {
  readonly first: Sample;
  readonly last: Sample;
}

export interface GhPace {
  readonly observe: (rate: GhRate, now: number, args: readonly string[]) => void;
  readonly budget: (now: number) => TrackerBudget | undefined;
  readonly level: (args: readonly string[], now: number) => PaceLevel;
  readonly refuses: (call: PaceCall, args: readonly string[], now: number) => boolean;
}

export function restCall(args: readonly string[]): boolean {
  const call = apiCallOf(args);
  if (call !== undefined) return call.path !== 'graphql';
  return REST_COMMANDS.has(args[0] ?? '');
}

export function dropsAt(call: PaceCall, level: PaceLevel): boolean {
  if (call.write || call.priority !== 'may' || DROP_NEVER.has(call.purpose)) return false;
  if (level === 'ok') return false;
  return level === 'hard' || DROP_FIRST.has(call.purpose);
}

function spendShort(span: Span, now: number, reserve: number): boolean {
  const { first, last } = span;
  const length = last.at - first.at;
  const spent = first.remaining - last.remaining;
  if (length < PACE_MIN_SPAN_MS || spent <= 0) return false;
  const need = (spent / length) * (last.resetAt - now);
  return last.remaining - reserve < need;
}

function levelOf(span: Span | undefined, now: number, reservePercent: number): PaceLevel {
  if (span === undefined || now >= span.last.resetAt) return 'ok';
  const reserve = (span.last.limit * reservePercent) / PERCENT;
  if (span.last.remaining < reserve || spendShort(span, now, 0)) return 'hard';
  return spendShort(span, now, reserve) ? 'soft' : 'ok';
}

function bucketOfCall(args: readonly string[]): string {
  return restCall(args) ? CORE : GRAPHQL;
}

function bucketOf(rate: GhRate, args: readonly string[]): string {
  return rate.resource ?? bucketOfCall(args);
}

function remainingOf(sample: Sample, now: number): number {
  return now >= sample.resetAt ? sample.limit : sample.remaining;
}

function graphFact(
  graph: Span | undefined,
  now: number,
  reservePercent: number,
): { readonly graphqlRemaining?: number; readonly graphqlLow?: boolean } {
  if (graph === undefined) return {};
  const graphqlRemaining = remainingOf(graph.last, now);
  return levelOf(graph, now, reservePercent) === 'ok'
    ? { graphqlRemaining }
    : { graphqlRemaining, graphqlLow: true };
}

export function ghPace(reservePercent: number): GhPace {
  const spans = new Map<string, Span>();
  const budget = (now: number): TrackerBudget | undefined => {
    const core = spans.get(CORE);
    if (core === undefined) return undefined;
    const { limit, resetAt } = core.last;
    const extra = graphFact(spans.get(GRAPHQL), now, reservePercent);
    if (now >= resetAt) return { limit, remaining: limit, resetAt, low: false, ...extra };
    const low = levelOf(core, now, reservePercent) !== 'ok';
    return { limit, remaining: core.last.remaining, resetAt, low, ...extra };
  };
  const level: GhPace['level'] = (args, now) =>
    levelOf(spans.get(bucketOfCall(args)), now, reservePercent);
  return {
    observe: (rate, now, args) => {
      const bucket = bucketOf(rate, args);
      if (bucket !== CORE && bucket !== GRAPHQL) return;
      const sample = {
        limit: rate.limit,
        remaining: rate.remaining,
        resetAt: rate.resetAt,
        at: now,
      };
      const known = spans.get(bucket);
      const first = known?.first.resetAt === rate.resetAt ? known.first : sample;
      spans.set(bucket, { first, last: sample });
    },
    budget,
    level,
    refuses: (call, args, now) => dropsAt(call, level(args, now)),
  };
}
