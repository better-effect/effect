import { expect, it } from '@rstest/core';
import { trackTimers } from './support/host-timers.ts';

it('[FCK-05] a virtual sleep(0) resolves without setImmediate and creates no host timer @DL-250', async () => {
  const realImmediate = globalThis.setImmediate;
  Reflect.set(globalThis, 'setImmediate', undefined);
  const timers = trackTimers();
  try {
    const { fakeClock } = await import('../src/fake-clock.ts');
    const clock = fakeClock();
    await clock.sleep(0);
    expect(timers.created()).toBe(0);
    expect(clock.pending()).toEqual([]);
    await clock.advance(0);
    expect(timers.created()).toBe(0);
  } finally {
    timers.restore();
    globalThis.setImmediate = realImmediate;
  }
});
