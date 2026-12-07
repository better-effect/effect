import { op, run, timeout } from '@better-effect/core';
import { deferred, untilAborted } from './async.ts';
import { virtualClock } from './clock.ts';

const ABORT_AFTER_MS = 1;

export interface AbortSource {
  readonly signal: AbortSignal;
  readonly abort: () => Promise<void>;
}

export async function abortSource(): Promise<AbortSource> {
  const clock = virtualClock();
  const issued = deferred<AbortSignal>();
  const owner = op('abortSource')(async (ctx) => {
    issued.resolve(ctx.signal);
    return untilAborted(ctx.signal);
  });
  const owned = run(timeout(owner, ABORT_AFTER_MS), {}, { clock });
  const signal = await issued.promise;
  return {
    signal,
    abort: async (): Promise<void> => {
      await clock.advance(ABORT_AFTER_MS);
      await owned;
    },
  };
}
