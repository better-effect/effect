import { fakeClock, op } from '@better-effect/kernel';
import type { FakeClock, Op } from '@better-effect/kernel';
import { frameStore } from '../../src/frame-store.ts';
import { opTally } from '../../src/op-tally.ts';
import type { OpTally } from '../../src/op-tally.ts';
import type { SpanSeed } from '../../src/span-sink.ts';
import { tracerOf } from '../../src/tracer.ts';
import type { Tracer, TracerParts } from '../../src/tracer.ts';

export const RUN = 'o/m/w1@20261224T100000Z';
export const SEED = '0123456789abcdef';

export interface TracerRig {
  readonly clock: FakeClock;
  readonly spans: SpanSeed[];
  readonly tally: OpTally;
  readonly tracer: Tracer;
  readonly spend: (name: string, ms: number) => Op<number>;
  readonly around: <A, E>(name: string, ms: number, inner: Op<A, E>) => Op<A, E>;
  readonly named: (name: string) => SpanSeed | undefined;
}

export function rig(over: Partial<TracerParts> = {}): TracerRig {
  const clock = fakeClock({ now: 1000, sleep: 'virtual' });
  const spans: SpanSeed[] = [];
  const tally = opTally();
  const tracer = tracerOf({
    frames: frameStore(),
    tally,
    sink: { add: (seed) => spans.push(seed), close: async () => Promise.resolve() },
    seed: SEED,
    sample: 1,
    minSpanMs: 20,
    now: () => clock.now(),
    tick: () => clock.now(),
    ...over,
  });
  const spend = (name: string, ms: number): Op<number> =>
    op(name)(async () => {
      await clock.advance(ms);
      return ms;
    });
  const around = <A, E>(name: string, ms: number, inner: Op<A, E>): Op<A, E> =>
    op<{ errors: E }>(name)(async (ctx) => {
      await clock.advance(ms);
      return ctx.use(inner);
    });
  const named = (name: string): SpanSeed | undefined => spans.find((span) => span.name === name);
  return { clock, spans, tally, tracer, spend, around, named };
}
