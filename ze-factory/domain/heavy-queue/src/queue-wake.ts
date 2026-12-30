import { op, scope } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';

export interface TurnWake {
  readonly wake: () => void;
  readonly nap: (ms: number) => Op<undefined>;
}

export function turnWake(clock: Pick<Clock, 'sleep'>): TurnWake {
  let round = Promise.withResolvers<undefined>();
  return {
    wake: () => {
      const woken = round;
      round = Promise.withResolvers<undefined>();
      woken.resolve(undefined);
    },
    nap: (ms) => {
      const sleeping = op('heavy-nap')(async (ctx) => {
        await clock.sleep(ms, { signal: ctx.signal });
      });
      return scope<undefined, never, object>(async (tasks) => {
        const woken = round.promise;
        const nap = tasks.spawn(sleeping);
        await Promise.race([nap.done, woken]);
        nap.abort('a heavy job ended');
        await nap.done;
        return undefined;
      });
    },
  };
}
