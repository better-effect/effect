import { DEFAULT_CLOCK, fakeClock, panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { every, tickerOn } from '../src/ticker.ts';

describe('the ticker: unit tests generated from this BDD description: Given a clock and a piece of work, When the time of the ticker passes, Then the work runs once for each period; When it is stopped, Then the work runs no more, also when it stops before the first period; When the work throws, Then the next period runs it again', () => {
  it('[TICK-01] the work runs once for each period until the stop (valid)', async () => {
    const clock = fakeClock({ now: 0, sleep: 'virtual' });
    let ran = 0;
    const stop = tickerOn(clock)(10, () => {
      ran += 1;
    });
    await clock.advance(9);
    expect(ran).toBe(0);
    await clock.advance(1);
    await clock.advance(10);
    expect(ran).toBe(2);
    stop();
    await clock.advance(50);
    expect(ran).toBe(2);
  });

  it('[TICK-02] a stop before the first period, and a second stop, run nothing (invalid)', async () => {
    let ran = 0;
    const stop = every(1, () => {
      ran += 1;
    });
    stop();
    stop();
    await DEFAULT_CLOCK.sleep(10);
    expect(ran).toBe(0);
  });

  it('[TICK-03] work that throws does not end the ticker (exceptional)', async () => {
    const clock = fakeClock({ now: 0, sleep: 'virtual' });
    let ran = 0;
    const stop = tickerOn(clock)(10, () => {
      ran += 1;
      panic(new Error('broken'));
    });
    await clock.advance(10);
    await clock.advance(10);
    expect(ran).toBe(2);
    stop();
  });
});
