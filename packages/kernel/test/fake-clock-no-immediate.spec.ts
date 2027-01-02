import { expect, it } from '@rstest/core';
import { trackTimers } from './support/host-timers.ts';

it('[FCK-05] a virtual sleep(0) resolves without setImmediate and creates no host timer @DL-250', async () => {
  const realImmediate = globalThis.setImmediate;
  Reflect.set(globalThis, 'setImmediate', undefined);
  const timers = trackTimers();
  try {
    const { fakeClock } = await import('../src/fake-clock.ts');
    const clock = fakeClock();
    let isDone = false;
    const markWake = async (): Promise<void> => {
      await clock.sleep(0);
      isDone = true;
    };
    const sleeping = markWake();
    for (let turn = 0; turn < 10; turn += 1) {
      await Promise.resolve();
    }
    expect(isDone).toBe(false);
    await sleeping;
    expect(timers.created()).toBe(0);
    expect(clock.pending()).toStrictEqual([]);
    await clock.advance(0);
    expect(timers.created()).toBe(0);
  } finally {
    timers.restore();
    globalThis.setImmediate = realImmediate;
  }
});
