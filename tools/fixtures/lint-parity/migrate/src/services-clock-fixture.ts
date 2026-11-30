import { Clock, Effect, Layer } from 'effect';

declare const Greeter: unknown;
declare const NOW_MS: number;

export const fixedClock = Layer.effect(
  Clock.Clock,
  Effect.map(Clock.Clock, (real) => ({
    currentTimeMillisUnsafe: () => NOW_MS,
    currentTimeMillis: Effect.succeed(NOW_MS),
    currentTimeNanosUnsafe: () => BigInt(NOW_MS) * 1_000_000n,
    currentTimeNanos: Effect.succeed(BigInt(NOW_MS) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: real.monotonicTimeNanos,
    sleep: (duration) => real.sleep(duration),
  })),
);

export const adapters = Layer.mergeAll(Layer.succeed(Greeter, { hi: 1 }), fixedClock);
