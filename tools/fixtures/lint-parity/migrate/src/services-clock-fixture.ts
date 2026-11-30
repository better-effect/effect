import { Clock, Effect, Layer } from 'effect';

declare const Greeter: unknown;
declare const NOW_MS: number;

export const fixedClock = (nowMs: number) =>
  Layer.effect(
    Clock.Clock,
    Effect.map(Clock.Clock, (real) => ({
      currentTimeMillisUnsafe: () => nowMs,
      currentTimeMillis: Effect.succeed(nowMs),
      currentTimeNanosUnsafe: () => BigInt(nowMs) * 1_000_000n,
      currentTimeNanos: Effect.succeed(BigInt(nowMs) * 1_000_000n),
      monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe(),
      monotonicTimeNanos: real.monotonicTimeNanos,
      sleep: (duration) => real.sleep(duration),
    })),
  );

export const adapters = Layer.mergeAll(
  Layer.succeed(Greeter, { greet: () => 'hi' }),
  fixedClock(NOW_MS),
);
