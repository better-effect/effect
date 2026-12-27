import { DEFAULT_CLOCK, op, run, settleSync } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';

export type Ticker = (ms: number, work: () => void) => () => void;

export function tickerOn(clock: Clock): Ticker {
  return (ms, work) => {
    const end = cancellation();
    const loop = op('ticker')(async (ctx) => {
      while (!end.signal.aborted) {
        await clock.sleep(ms, { signal: ctx.signal });
        settleSync(work);
      }
    });
    settleSync(async () => run(loop, {}, { signal: end.signal }));
    return () => {
      end.abort();
    };
  };
}

export const every: Ticker = Object.freeze(tickerOn(DEFAULT_CLOCK));
