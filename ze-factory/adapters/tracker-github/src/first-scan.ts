import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';

type Outcome = TrackerError | undefined;

export function oneFirst<A>(input: {
  readonly known: (key: number) => boolean;
  readonly read: (key: number) => Op<A, TrackerError>;
}): (key: number) => Op<A, TrackerError> {
  const flights = new Map<number, Promise<Outcome>>();
  return (key) =>
    op<{ errors: TrackerError }>('one-first')(async (ctx) => {
      for (
        let flight = flights.get(key);
        flight !== undefined && !input.known(key);
        flight = flights.get(key)
      ) {
        const failed = await flight;
        if (failed !== undefined) return ctx.fail(failed);
      }
      if (input.known(key)) return ctx.use(input.read(key));
      const { promise, resolve } = Promise.withResolvers<Outcome>();
      flights.set(key, promise);
      let failed: Outcome;
      try {
        const done = await ctx.use(settle(input.read(key)));
        if (done.kind === 'ok') return done.value;
        if (done.kind !== 'failure') return panic(causeOf(done));
        failed = done.error;
        return ctx.fail(done.error);
      } finally {
        flights.delete(key);
        resolve(failed);
      }
    });
}
