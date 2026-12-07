import { describe, expect, it } from '@rstest/core';
import { fakeClock } from '../src/fake-clock.ts';
import type { FakeClock } from '../src/fake-clock.ts';
import { flush } from './support/async.ts';
import { clockContract, observe } from './support/clock-contract.ts';

async function realWait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** The fake of the running case: `context` makes a new one, `pass` moves it. */
let current: FakeClock = fakeClock();

clockContract({
  name: 'default clock',
  context: () => ({}),
  pass: realWait,
  idle: async () => realWait(20),
});

clockContract({
  name: 'fakeClock',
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
    expect(await rejecting.outcome).not.toEqual(await resolving.outcome);
  });
});
