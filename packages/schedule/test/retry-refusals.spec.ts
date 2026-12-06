import { op, run } from '@better-effect/core';
import type { OpContext } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import { failWith, flush, scripted } from './support/ops.ts';

const TIMES_MESSAGE = 'retry needs times of 0 or more, as a whole number';
const DELAY_MESSAGE = 'retry needs a delay of 0 or more whole milliseconds';
const RETRY_DELAY_MS = 500;

interface Trouble {
  readonly name: 'Trouble';
}
const TROUBLE: Trouble = { name: 'Trouble' };

const flaky = op<{ errors: Trouble }>('flaky')((
  ctx: OpContext<Trouble, object>,
): Promise<string> => {
  if (ctx.attempt < 2) return ctx.fail(TROUBLE);
  return Promise.resolve('done');
});

describe('schedule/retry-refusals', () => {
  it('[s2-only] [regression] a times that is not a whole number of 0 or more is refused with its own message', () => {
    const s = scripted(() => failWith(TROUBLE));
    expect(() => retry(s.op, { times: -1 })).toThrow(new RangeError(TIMES_MESSAGE));
    expect(() => retry(s.op, { times: 1.5 })).toThrow(new RangeError(TIMES_MESSAGE));
    expect(s.runs()).toBe(0);
  });

  it('[s2-only] [regression] a delay that is not a whole number of milliseconds of 0 or more is refused with its own message', () => {
    const s = scripted(() => failWith(TROUBLE));
    expect(() => retry(s.op, { times: 1, delay: 1.5 })).toThrow(new RangeError(DELAY_MESSAGE));
    expect(() => retry(s.op, { times: 1, delay: -1 })).toThrow(new RangeError(DELAY_MESSAGE));
    expect(s.runs()).toBe(0);
  });

  it('[s2-only] [regression] when both are bad the times message wins', () => {
    const s = scripted(() => failWith(TROUBLE));
    expect(() => retry(s.op, { times: Number.NaN, delay: -1 })).toThrow(
      new RangeError(TIMES_MESSAGE),
    );
  });

  it('[s2-only] [regression] two runs of one retry on two fake clocks each wait on their own clock', async () => {
    const retried = retry(flaky, { times: 1, delay: RETRY_DELAY_MS });
    const first = fakeClock();
    const second = fakeClock();
    const firstRun = run(retried, {}, { clock: first });
    const secondRun = run(retried, {}, { clock: second });
    await flush();
    expect(first.pending).toStrictEqual([RETRY_DELAY_MS]);
    expect(second.pending).toStrictEqual([RETRY_DELAY_MS]);
    await first.advance(RETRY_DELAY_MS);
    expect(await firstRun).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(second.pending).toStrictEqual([RETRY_DELAY_MS]);
    await second.advance(RETRY_DELAY_MS);
    expect(await secondRun).toStrictEqual({ kind: 'ok', value: 'done' });
  });
});
