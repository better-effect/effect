import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export type TimedSpan = readonly [name: string, offsetMs: number, ms: number];

export interface OpMeter {
  readonly add: (name: string, ms: number) => void;
  readonly timed: <A, E>(name: string, work: Op<A, E>) => Op<A, E>;
  readonly inside: <A, E>(name: string, work: Op<A, E>) => Op<A, E>;
  readonly steps: () => Readonly<Record<string, number>>;
  readonly spans: () => readonly TimedSpan[];
  readonly startedAt: number;
  readonly totalMs: () => number;
}

export interface OpTimes {
  readonly totalMs: number;
  readonly from: number;
  readonly steps: Readonly<Record<string, number>>;
  readonly spans: readonly TimedSpan[];
}

export const STEP_SPANS_MAX = 200;

export function opMeter(now: () => number): OpMeter {
  const startedAt = now();
  const spent = new Map<string, number>();
  const placed: TimedSpan[] = [];
  const place = (name: string, from: number, lasted: number): number => {
    const ms = Math.max(0, Math.round(lasted));
    if (placed.length < STEP_SPANS_MAX) placed.push([name, Math.round(from - startedAt), ms]);
    return ms;
  };
  const note = (name: string, from: number, lasted: number): void => {
    spent.set(name, (spent.get(name) ?? 0) + place(name, from, lasted));
  };
  const around = <A, E>(
    name: string,
    work: Op<A, E>,
    end: (name: string, from: number, lasted: number) => void,
  ): Op<A, E> =>
    op<{ errors: E }>(name)(async (ctx) => {
      const at = now();
      try {
        return await ctx.use(work);
      } finally {
        end(name, at, now() - at);
      }
    });
  return {
    startedAt,
    add: (name, ms) => {
      note(name, now() - Math.max(0, ms), ms);
    },
    timed: (name, work) => around(name, work, note),
    inside: (name, work) => around(name, work, place),
    steps: () => Object.fromEntries(spent),
    spans: () => [...placed],
    totalMs: () => Math.max(0, Math.round(now() - startedAt)),
  };
}

export function timedBy<A, E>(meter: OpMeter | undefined, name: string, work: Op<A, E>): Op<A, E> {
  return meter === undefined ? work : meter.timed(name, work);
}

export function insideBy<A, E>(meter: OpMeter | undefined, name: string, work: Op<A, E>): Op<A, E> {
  return meter === undefined ? work : meter.inside(name, work);
}

export function opTimesOf(meter: OpMeter): OpTimes {
  return {
    totalMs: meter.totalMs(),
    from: meter.startedAt,
    steps: meter.steps(),
    spans: meter.spans(),
  };
}
