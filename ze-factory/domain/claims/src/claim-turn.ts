import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export interface Walked {
  readonly kind: string;
}

export interface ClaimTurns {
  readonly take: <W extends Walked, E>(
    work: Op<W, E>,
    input: { readonly refuses: () => W | undefined; readonly shuts: (walked: W) => boolean },
  ) => Op<W, E>;
  readonly shut: () => boolean;
}

export function claimTurns(width: number): ClaimTurns {
  const waiting: (() => void)[] = [];
  let held = 0;
  let isShut = false;
  const enter = async (): Promise<void> => {
    if (held < width) {
      held += 1;
      return;
    }
    const turn = Promise.withResolvers<undefined>();
    waiting.push(() => {
      turn.resolve(undefined);
    });
    await turn.promise;
  };
  const leave = (): void => {
    const next = waiting.shift();
    if (next === undefined) held -= 1;
    else next();
  };
  return {
    shut: () => isShut,
    take: <W extends Walked, E>(
      work: Op<W, E>,
      input: { readonly refuses: () => W | undefined; readonly shuts: (walked: W) => boolean },
    ): Op<W, E> =>
      op<{ errors: E }>('claim-turn')(async (ctx) => {
        if (width <= 0) return ctx.use(work);
        await enter();
        try {
          const refused = input.refuses();
          if (refused !== undefined) return refused;
          const walked = await ctx.use(work);
          if (input.shuts(walked)) isShut = true;
          return walked;
        } finally {
          leave();
        }
      }),
  };
}
