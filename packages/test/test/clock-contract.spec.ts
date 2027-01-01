import { describe, expect, it } from '@rstest/core';
import { hostWait } from '../../kernel/test/support/host-timers.ts';
import { fakeClock } from '../src/fake-clock.ts';
import type { FakeClock } from '../src/fake-clock.ts';
import { flush } from './support/async.ts';
import { clockContract, observe } from './support/clock-contract.ts';

let current: FakeClock = fakeClock();

clockContract({
  name: 'default clock',
  zeroSleepHostTimers: 1,
  context: () => ({}),
  pass: hostWait,
  idle: async () => hostWait(20),
});

clockContract({
  name: 'fakeClock',
  zeroSleepHostTimers: 0,
  context: () => {
    current = fakeClock({ now: 1_000 });
    return { clock: current };
  },
  pass: async (ms) => current.advance(ms),
  idle: flush,
});

describe('clock contract observer', () => {
  it("[clock-contract:observer] a sleep that rejects with the text 'resolved' is not seen as resolved", async () => {
    const resolving = observe(Promise.resolve());
    const rejecting = observe(fakeClock().sleep(1, { signal: AbortSignal.abort('resolved') }));
    const rejectedOutcome = await rejecting.outcome;
    const resolvedOutcome = await resolving.outcome;
    expect(rejectedOutcome).not.toStrictEqual(resolvedOutcome);
    expect([rejectedOutcome.rejected, resolvedOutcome.rejected]).toStrictEqual([true, false]);
  });
});
