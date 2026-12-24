import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export interface OpMeter {
  readonly add: (name: string, ms: number) => void;
  readonly timed: <A, E>(name: string, work: Op<A, E>) => Op<A, E>;
  readonly steps: () => Readonly<Record<string, number>>;
  readonly totalMs: () => number;
}

export function opMeter(now: () => number): OpMeter {
  const startedAt = now();
  const spent = new Map<string, number>();
  const add = (name: string, ms: number): void => {
    spent.set(name, (spent.get(name) ?? 0) + Math.max(0, Math.round(ms)));
  };
  return {
    add,
    timed: <A, E>(name: string, work: Op<A, E>): Op<A, E> =>
      op<{ errors: E }>('op-timed')(async (ctx) => {
        const at = now();
        try {
          return await ctx.use(work);
        } finally {
          add(name, now() - at);
        }
      }),
    steps: () => Object.fromEntries(spent),
    totalMs: () => Math.max(0, Math.round(now() - startedAt)),
  };
}

export function timedBy<A, E>(meter: OpMeter | undefined, name: string, work: Op<A, E>): Op<A, E> {
  return meter === undefined ? work : meter.timed(name, work);
}
