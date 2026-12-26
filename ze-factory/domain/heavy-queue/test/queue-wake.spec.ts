import { describe, expect, it } from '@rstest/core';
import { fakeClock, run, scope } from '@better-effect/kernel';
import { turnWake } from '../src/queue-wake.ts';

describe('wake of the heavy queue: unit tests generated from this BDD description: Given waiters that nap between two looks at the line, When a job ends, Then each waiter looks at once (HQW-01); When no job ends, Then a waiter looks after its poll (HQW-02); When a wake came before the nap, Then it does not cut the nap (HQW-03); When the waiter is aborted, Then the nap ends as aborted (HQW-04)', () => {
  it('[HQW-01] a wake ends every nap at once and leaves no timer (valid)', async () => {
    const clock = fakeClock();
    const turns = turnWake(clock);
    const naps = [run(turns.nap(500)), run(turns.nap(500))];
    await clock.advance(100);
    turns.wake();
    expect((await Promise.all(naps)).map((each) => each.kind)).toStrictEqual(['ok', 'ok']);
    expect(clock.now()).toBe(100);
    expect(clock.pending).toStrictEqual([]);
  });

  it('[HQW-02] with no wake the nap takes the poll time (valid)', async () => {
    const clock = fakeClock();
    let ended = false;
    const observeNap = async (): Promise<void> => {
      await run(turnWake(clock).nap(500));
      ended = true;
    };
    const nap = observeNap();
    await clock.advance(499);
    expect(ended).toBe(false);
    await clock.advance(1);
    await nap;
    expect(ended).toBe(true);
  });

  it('[HQW-03] an old wake does not cut a new nap (invalid)', async () => {
    const clock = fakeClock();
    const turns = turnWake(clock);
    turns.wake();
    const nap = run(turns.nap(500));
    await clock.advance(0);
    expect(clock.pending).toStrictEqual([500]);
    await clock.advance(500);
    expect((await nap).kind).toBe('ok');
  });

  it('[HQW-04] an aborted waiter ends as aborted (exceptional)', async () => {
    const clock = fakeClock();
    const kinds: string[] = [];
    await run(
      scope<undefined, never, object>(async (tasks) => {
        const nap = tasks.spawn(turnWake(clock).nap(500));
        await clock.advance(10);
        nap.abort('stop');
        kinds.push((await nap.done).kind);
        return undefined;
      }),
    );
    expect(kinds).toStrictEqual(['aborted']);
    expect(clock.pending).toStrictEqual([]);
  });
});
