import { op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type { TurnWake } from './queue-wake.ts';

const TURN_MS = 1;

export interface LookRule<T, D> {
  readonly asksOf: (items: readonly T[]) => readonly T[];
  readonly decide: (item: T) => D | undefined;
}
export interface TurnLook<T, D> {
  readonly wake: () => void;
  readonly isInRound: () => boolean;
  readonly wait: (item: T) => Op<D>;
}

export function turnLook<T, D>(
  clock: Pick<Clock, 'sleep'>,
  turns: TurnWake,
  pollMs: number,
  rule: LookRule<T, D>,
): TurnLook<T, D> {
  const waiters = new Map<T, () => void>();
  const decided = new Map<T, D>();
  let round: Set<T> | undefined;
  let leader: T | undefined;
  let isNapping = false;
  let isMissed = false;

  const nap = (): Op<void> =>
    op('heavy-look')(async (ctx) => {
      if (isMissed) return;
      isNapping = true;
      try {
        await ctx.use(turns.nap(pollMs));
      } finally {
        isNapping = false;
      }
    });
  const nextWinner = (won: Set<T>): T | undefined => {
    for (const item of rule.asksOf([...waiters.keys()].filter((each) => !won.has(each)))) {
      const decision = rule.decide(item);
      if (decision === undefined) continue;
      won.add(item);
      decided.set(item, decision);
      return item;
    }
    return undefined;
  };
  const lead = (item: T): Op<void> =>
    op('heavy-round')(async (ctx) => {
      if (round === undefined) {
        await ctx.use(nap());
        isMissed = false;
      } else await clock.sleep(TURN_MS, { signal: ctx.signal });
      const won = round ?? new Set<T>();
      round = won;
      for (let winner = nextWinner(won); winner !== undefined; winner = nextWinner(won)) {
        if (winner === item) return;
        waiters.get(winner)?.();
        await clock.sleep(TURN_MS, { signal: ctx.signal });
      }
      round = undefined;
    });
  const leave = (item: T): void => {
    const isAborted = !decided.delete(item);
    waiters.delete(item);
    if (leader !== item) return;
    isMissed ||= isAborted;
    [leader] = waiters.keys();
    if (leader === undefined) round = undefined;
    else waiters.get(leader)?.();
  };

  return {
    isInRound: () => round !== undefined,
    wake: () => {
      if (isNapping) turns.wake();
      else isMissed = waiters.size > 0;
    },
    wait: (item) =>
      op('heavy-nap')(async (ctx) => {
        let told = Promise.withResolvers<undefined>();
        const go = (): void => {
          told.resolve(undefined);
        };
        waiters.set(item, go);
        leader ??= item;
        ctx.signal.addEventListener('abort', go, { once: true });
        try {
          for (;;) {
            const decision = decided.get(item);
            if (decision !== undefined) return decision;
            if (leader === item) await ctx.use(lead(item));
            else {
              await told.promise;
              told = Promise.withResolvers<undefined>();
            }
            ctx.signal.throwIfAborted();
          }
        } finally {
          ctx.signal.removeEventListener('abort', go);
          leave(item);
        }
      }),
  };
}
