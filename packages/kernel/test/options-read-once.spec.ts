import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { fakeClock } from '../src/fake-clock.ts';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { scope } from '../src/scope.ts';

describe('kernel options are read once at the call (PC-019)', () => {
  it('[PC-019:5] [regression] scope keeps the onExit it was called with', async () => {
    const seen = { finished: false };
    const options: { onExit: 'abort' | 'join' } = { onExit: 'join' };
    const target = scope(async (racers) => {
      racers.spawn(
        op('child')(async (ctx) => {
          await ctx.sleep(5);
          seen.finished = true;
          return 1;
        }),
      );
      return await Promise.resolve('body');
    }, options);
    Reflect.set(options, 'onExit', 'abort');
    expect(await run(target)).toStrictEqual({ kind: 'ok', value: 'body' });
    expect(seen.finished).toBe(true);
  });

  it('[PC-019:5] [regression] airlock keeps the classify it was called with', async () => {
    const options = { classify: () => new RangeError('first'), retryOnError: false as const };
    const wrapped = airlock(options);
    Reflect.set(options, 'classify', () => new RangeError('second'));
    const outcome = await run(wrapped(async () => await Promise.reject(new Error('boom'))));
    expect(outcome).toStrictEqual({ kind: 'failure', error: new RangeError('first') });
  });

  it('[PC-019:5] [regression] fakeClock keeps the now it was called with', () => {
    const options = { now: 5 };
    const clock = fakeClock(options);
    Reflect.set(options, 'now', 100);
    expect(clock.now()).toBe(5);
  });
});
