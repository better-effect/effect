import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, panic, run, scope } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import { TICK_MS } from '@better-effect/zf-model';
import { fakeSignals } from '@better-effect/zf-testkit';
import { nextTick } from '../src/loop-run.ts';
import { WAKE_GAP_MS, newWake } from '../src/wake.ts';

function rig(withWake: boolean) {
  const clock = fakeClock({ now: 1000, sleep: 'virtual' });
  const signals = fakeSignals();
  const wake = newWake();
  const seen: { at: number | undefined } = { at: undefined };
  const sleeps: number[] = [];
  const spied: Clock = {
    now: () => clock.now(),
    sleep: async (ms, options) => {
      sleeps.push(ms);
      await clock.sleep(ms, options);
    },
  };
  const done = run(
    scope<undefined, never, object>(async (tasks) => {
      const nap = nextTick(
        tasks,
        { clock: spied, signals },
        withWake ? { wake, tickAt: 1000 } : {},
      );
      await run(nap);
      seen.at = clock.now() - 1000;
      return undefined;
    }),
  );
  return { clock, signals, wake, seen, done, sleeps };
}

describe('wake of the tick: unit tests generated from this BDD description: Given a loop that naps between two ticks, When something calls wake, Then the next tick starts at once, but at least one second after the last one (WKE-01, WKE-02); When wake was called before the nap, Then it is not lost (WKE-03); When nothing wakes the loop, Then the tick comes after 15 seconds (WKE-04); When the loop rests after failures, Then a wake does not cut the rest (WKE-05); When a signal comes, Then the nap ends at once (WKE-06); When a wake comes more than one second after the last tick, Then the loop asks the clock for no sleep of 0 ms, and a wake inside the second still sleeps for the rest of it (WKE-07, WKE-08)', () => {
  it('[WKE-01] a wake in the middle of the nap starts the tick at that moment (valid)', async () => {
    const { clock, wake, seen, done } = rig(true);
    await clock.advance(4000);
    expect(seen.at).toBeUndefined();
    wake.wake();
    await clock.advance(0);
    await done;
    expect(seen.at).toBe(4000);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[WKE-02] many wakes right after a tick give one tick, one second after the last (valid)', async () => {
    const { clock, wake, seen, done } = rig(true);
    await clock.advance(10);
    wake.wake();
    wake.wake();
    await clock.advance(WAKE_GAP_MS - 11);
    expect(seen.at).toBeUndefined();
    await clock.advance(1);
    await done;
    expect(seen.at).toBe(WAKE_GAP_MS);
    expect(wake.take()).toBe(false);
  });

  it('[WKE-03] a wake with no waiter is kept for the next one, and it is taken once (valid)', async () => {
    const wake = newWake();
    wake.wake();
    await wake.arrival();
    expect(wake.take()).toBe(true);
    expect(wake.take()).toBe(false);
  });

  it('[WKE-04] with no wake the tick comes after its 15 seconds (invalid)', async () => {
    const { clock, seen, done } = rig(true);
    await clock.advance(TICK_MS - 1);
    expect(seen.at).toBeUndefined();
    await clock.advance(1);
    await done;
    expect(seen.at).toBe(TICK_MS);
  });

  it('[WKE-05] a nap without the wake, as in a rest, is not cut (exceptional)', async () => {
    const { clock, wake, seen, done } = rig(false);
    wake.wake();
    await clock.advance(TICK_MS - 1);
    expect(seen.at).toBeUndefined();
    await clock.advance(1);
    await done;
    expect(seen.at).toBe(TICK_MS);
  });

  it('[WKE-06] a signal ends the nap at once, also inside the gap of a wake (exceptional)', async () => {
    const { clock, signals, wake, seen, done } = rig(true);
    await clock.advance(10);
    wake.wake();
    await clock.advance(10);
    signals.send('SIGINT');
    await clock.advance(0);
    await done;
    expect(seen.at).toBe(20);
    await run(op('settled')(async () => Promise.resolve()));
  });

  it('[WKE-07] a wake more than one second after the last tick asks the clock for no sleep of 0 ms (valid)', async () => {
    const { clock, wake, seen, done, sleeps } = rig(true);
    await clock.advance(4000);
    wake.wake();
    await clock.advance(0);
    await done;
    expect(seen.at).toBe(4000);
    expect(sleeps).toStrictEqual([TICK_MS]);
  });

  it('[WKE-08] a wake inside the second after the last tick still sleeps for the rest of that second (invalid)', async () => {
    const { clock, wake, done, sleeps } = rig(true);
    await clock.advance(400);
    wake.wake();
    await clock.advance(0);
    await clock.advance(WAKE_GAP_MS - 400);
    await done;
    expect(sleeps).toStrictEqual([TICK_MS, WAKE_GAP_MS - 400]);
  });

  it('[WKE-09] a clock that cannot tell the time keeps the full gap after a wake (exceptional)', async () => {
    const clock = fakeClock({ now: 1000, sleep: 'virtual' });
    const sleeps: number[] = [];
    const blind: Clock = {
      now: () => panic(new Error('no time')),
      sleep: async (ms, options) => {
        sleeps.push(ms);
        await clock.sleep(ms, options);
      },
    };
    const wake = newWake();
    const done = run(
      scope<undefined, never, object>(async (tasks) => {
        await run(
          nextTick(tasks, { clock: blind, signals: fakeSignals() }, { wake, tickAt: 1000 }),
        );
        return undefined;
      }),
    );
    wake.wake();
    await clock.advance(0);
    await clock.advance(WAKE_GAP_MS);
    await done;
    expect(sleeps).toStrictEqual([TICK_MS, WAKE_GAP_MS]);
  });
});
