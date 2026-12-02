/*
# Feature: clock contract (packages/test)

@test @EA-06 @PC-010
As an author of ops and tests
I want the default clock and `fakeClock` to pass one list of cases
So that a test on `fakeClock` proves what the op does on the real clock.

Background:
  Every scenario runs once per implementation:
  - "default clock": the clock an op sees in a run that passes no `clock`;
  - "fakeClock": `fakeClock({ now: 1_000 })` passed to the run as `{ clock }`, a new one for each scenario.
  To "pass" some ms is to wait that long in real time on the default clock, and to call `advance(ms)` on `fakeClock`.
  To "idle" is to wait 20 ms of real time on the default clock, and one host macrotask without a move on `fakeClock`.
  A "microtask checkpoint" is 10 chained awaits of a resolved promise: no timer and no `setImmediate`, so no macrotask runs.
  A "host timer turn" is a wait on a host `setTimeout` of 5 ms. It never moves a fake clock.

@EA-06 @PC-053
Scenario: now() grows by the time that passed
  When `now()` is read, 50 ms pass, and `now()` is read again
  Then the first reading is a finite number
  And the second is at least 45 greater, with 5 ms of slack for a real timer that fires early against the wall clock

@EA-06 @PC-029
Scenario: sleep(ms) resolves only once ms have passed
  Given a `sleep(100)`
  When 40 ms pass
  Then it has not settled
  When 80 more ms pass and the clock idles
  Then it has resolved

@EA-06 @PC-010 @DL-66
Scenario: a sleep of 100 ms or 0 ms with an aborted signal rejects at once with its reason
  Given a signal already aborted with reason R
  When `sleep(100, { signal })` and `sleep(0, { signal })` are called and only a microtask checkpoint runs
  Then both have settled
  And both rejected with exactly R, so neither resolved
  And this follows owner decision Q5b (#269): the abort is checked before the duration

@EA-06 @PC-010 @PC-029
Scenario: a sleep aborted while waiting rejects with the reason
  Given a `sleep(100, { signal })`
  When 20 ms pass, the signal aborts with reason R, and 100 more ms pass
  Then the sleep rejects with exactly R and does not resolve

@EA-06 @PC-053 @DL-66
Scenario: sleep of 0, a negative or NaN ms resolves on the next host timer turn while the clock stands still
  Given `sleep(0)`, `sleep(-5)` and `sleep(NaN)`, which owner decision Q5b (#269) treats as 0, like `setTimeout`
  When only a microtask checkpoint runs
  Then none of the three has settled
  When one host timer turn follows and no time passes on the clock
  Then all three have resolved and none rejected

@EA-06 @PC-010 @DL-66
Scenario: a zero sleep aborted before its timer turn rejects with the reason
  Given a `sleep(0, { signal })` on a signal that is not aborted, a wait that owner decision Q5b (#269) puts on a timer
  When the signal aborts with reason R before any macrotask runs
  Then the one host timer that the sleep started has been cleared
  When one host timer turn follows
  Then the sleep rejects with exactly R and does not resolve

@EA-06 @PC-053
Scenario: a sleep that rejects with the text 'resolved' is not seen as resolved
  Given the observer the suite puts on each sleep, judged on its own, so this scenario runs once and with no implementation
  When it observes one sleep that resolves and one that rejects with the text `resolved`
  Then it reports different outcomes for the two

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { fakeClock } from '../src/fake-clock.ts';
import type { FakeClock } from '../src/fake-clock.ts';
import { flush } from './support/async.ts';
import { clockContract, observe } from './support/clock-contract.ts';

function realWait(ms: number): Promise<void> {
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
  idle: () => realWait(20),
});

clockContract({
  name: 'fakeClock',
  context: () => {
    current = fakeClock({ now: 1_000 });
    return { clock: current };
  },
  pass: (ms) => current.advance(ms),
  idle: flush,
});

describe('clock contract observer', () => {
  it("[clock-contract:observer] a sleep that rejects with the text 'resolved' is not seen as resolved", async () => {
    const resolving = observe(Promise.resolve());
    const rejecting = observe(fakeClock().sleep(1, { signal: AbortSignal.abort('resolved') }));
    expect(await rejecting.outcome).not.toEqual(await resolving.outcome);
  });
});
