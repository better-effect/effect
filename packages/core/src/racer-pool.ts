import { settle } from '@better-effect/kernel';
import { reportEnding } from '@better-effect/kernel/internal';
import type { EndingKind, ObservedEnding } from '@better-effect/kernel/internal';
import type {
  OpResult,
  Result,
  RunContext,
  RunnableOp,
  Scope,
  SpawnOptions,
  Task,
} from '@better-effect/kernel';

export type Racers = Scope<never, unknown>;
export type Racer = Task<Result<unknown, unknown>, never>;
export type Verdict = OpResult<unknown, unknown>;

export interface RacerPool {
  readonly live: Set<Racer>;
  readonly watchers: Promise<void>[];
  readonly spawn: (racers: Racers, target: RunnableOp) => Racer;
  readonly record: (kind: EndingKind, value: unknown, errors: readonly unknown[]) => void;
}

export function lostOf(ended: Result<unknown, unknown>): readonly unknown[] {
  return ended.kind === 'ok' ? [] : (ended.errors ?? []);
}

export function racerPool(
  ctx: RunContext | undefined,
  signal: AbortSignal | undefined,
  observed: ObservedEnding[],
): RacerPool {
  const live = new Set<Racer>();
  const options: SpawnOptions = signal === undefined ? {} : { signal };
  return {
    live,
    watchers: [],
    spawn(racers, target) {
      const racer = racers.spawn(settle(target), options);
      live.add(racer);
      return racer;
    },
    record(kind, value, errors) {
      if (errors.length > 0) {
        reportEnding(ctx, { kind, value, errors });
      }
      observed.push({ kind, value });
    },
  };
}
