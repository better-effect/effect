import { Clock, Effect, Layer } from 'effect';

declare const NOW_MS: number;

export const pinnedClock = Layer.effect(
  Clock.Clock,
  Effect.map(Clock.Clock, (real) => ({
    currentTimeMillisUnsafe: () => NOW_MS,
    currentTimeMillis: Effect.succeed(NOW_MS),
    monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: real.monotonicTimeNanos,
    sleep: (duration) => real.sleep(duration),
  })),
);
