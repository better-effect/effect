import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run, scope } from '@better-effect/kernel';
import { TICK_MS } from '@better-effect/zf-model';
import { fakeSignals } from '@better-effect/zf-testkit';
import { nextTick } from '../src/loop-run.ts';
import { WAKE_GAP_MS, newWake } from '../src/wake.ts';

function rig(withWake: boolean) {
  const clock = fakeClock({ now: 1000, sleep: 'virtual' });
  const signals = fakeSignals();
  const wake = newWake();
  const seen: { at: number | undefined } = { at: undefined };
  const done = run(
    scope<undefined, never, object>(async (tasks) => {
      const nap = nextTick(tasks, { clock, signals }, withWake ? { wake, tickAt: 1000 } : {});
      await run(nap);
      seen.at = clock.now() - 1000;
      return undefined;
    }),
  );
  return { clock, signals, wake, seen, done };
}

describe('wake of the tick: unit tests generated from this BDD description: Given a loop that naps between two ticks, When something calls wake, Then the next tick starts at once, but at least one second after the last one (WKE-01, WKE-02); When wake was called before the nap, Then it is not lost (WKE-03); When nothing wakes the loop, Then the tick comes after 15 seconds (WKE-04); When the loop rests after failures, Then a wake does not cut the rest (WKE-05); When a signal comes, Then the nap ends at once (WKE-06)', () => {
  it('[WKE-01] a wake in the middle of the nap starts the tick at that moment (valid)', async () => {
    const { clock, wake, seen, done } = rig(true);
    await clock.advance(4000);
    expect(seen.at).toBeUndefined();
    wake.wake();
    await clock.advance(0);
    await done;
    expect(seen.at).toBe(4000);
    expect(clock.pending).toStrictEqual([]);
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
});
