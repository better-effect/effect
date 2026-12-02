/*
# Feature: fakeClock (packages/test, src/fake-clock.ts)

`fakeClock({ now?, sleep?: 'virtual' | 'real' })` is a controllable clock passed to a run as `run(op, deps, { clock })`.
It offers `now()`, `sleep(ms, options)`, `monotonic()`, `advance(ms)`, `set(time)` and `pending`.
- `advance` and `set` are async. In virtual mode they wake due sleepers in deadline order, stepping to each deadline and letting woken code reach its next await (one real macrotask) before continuing.
- `pending` lists absolute deadlines in milliseconds. Default start is DEFAULT_FAKE_CLOCK_START (epoch 0); default mode is virtual (D-s2-18).
- In real mode `now()` stays fixed unless moved, while `sleep` and `monotonic` are real.
- Methods are closures, so they work detached. Invalid moves (`advance`, `set`) throw RangeError; `sleep` with 0, a negative or NaN ms waits for the next host timer turn, like `setTimeout`, and is not a virtual timer (Q5b). No stall warnings.
Unless stated otherwise `start` is the clock's initial reading and sleeps are virtual.

@B-DateTime-coreother02-02 @upstream:DateTime.test.ts:269 @D-s2-18
Scenario: default start is the epoch
  Given `clock = fakeClock()`
  Then `new Date(clock.now()).toISOString()` is "1970-01-01T00:00:00.000Z"
  And `Intl.DateTimeFormat` in UTC renders Thursday 1 January 1970 00:00:00

@B-DateTime-coreother02-01 @upstream:DateTime.test.ts:722
Scenario: a chosen start instant
  Given `fakeClock({ now: Date.UTC(2023, 11, 31, 11) })` and an op reading `new Date(now())`
  When the op runs
  Then it sees 11:00:00, and still does after other work
  And after `await clock.advance(1000)` it sees 11:00:01

@B-TestClock-coreconc05-05 @upstream:TestClock.test.ts:127
Scenario: ten hour sleep, no real waiting
  Given an op that sleeps 10 hours and then sets a flag
  When started and the clock advances 9 hours
  Then it is still pending and the flag is unset
  When the clock advances 11 more hours
  Then it settled ok with the flag set, and no real time passed

@B-TestClock-coreconc05-07 @upstream:TestClock.test.ts:172
Scenario: sleepers wake in deadline order
  Given work A that sleeps 3 h then appends "World!" and work B that sleeps 1 h then appends "Hello, ", A started before B
  When the clock advances 1 h
  Then the text is "Hello, "
  When the clock advances 4 h
  Then the text is "Hello, World!"

@B-TestClock-coreconc05-08 @upstream:TestClock.test.ts:187
Scenario: deadlines are computed when each run starts
  Given the clock at start plus 5 s and an op that sleeps 1 s
  When the op is run twice in turn
  Then each run is pending after `advance(999)` and settled after one more `advance(1)`

@B-TestClock-coreconc05-09 @upstream:TestClock.test.ts:201
Scenario: set wakes sleepers
  Given 10 h work pending
  When `await clock.set(start + 11 h)` resolves
  Then the work has completed

@B-TestClock-coreconc05-10 @upstream:TestClock.test.ts:227
Scenario: detached methods work
  Given `const { advance } = clock`, a spread copy `{ ...clock }` and `Object.create(clock)`
  When each calls `advance(1000)`
  Then the one underlying clock reads start plus 3000

@B-TestClock-coreconc05-13 @upstream:TestClock.test.ts:287
Scenario: woken code sees the intermediate time
  Given a 1 s sleeper that records `now()` when it resumes
  When `advance(2000)` runs
  Then the recorded time is start plus 1000 and the clock reads start plus 2000 when advance resolves

@B-TestClock-coreconc05-14 @upstream:TestClock.test.ts:300
Scenario: sleeps registered during a move are honoured
  Given a loop of `sleep(1000); count++`
  When `advance(5000)` runs on one clock and `set(start + 5000)` on another
  Then both counts are exactly 5
  And the same holds when each step spawns and awaits a child op that sleeps

@B-TestClock-coreconc05-01 @upstream:TestClock.test.ts:29 @D-s2-18
Scenario: pending lists absolute deadlines
  Given sleeps of 2 minutes then 1 minute started at epoch 0
  Then `clock.pending` equals [60000, 120000]

@B-TestClock-coreconc05-03 @upstream:TestClock.test.ts:100
Scenario: an aborted sleep disappears
  Given a 1 minute sleep with `{ signal }` and an observer reading `now()` on each wake
  When the signal aborts
  Then the sleep rejects with the reason, `pending` no longer lists it, and after `advance(120000)` the observer never saw 60000

@B-TestClock-coreconc05-04 @upstream:TestClock.test.ts:99 @D-11
Scenario: a finished timeout clears its timer
  Given `timeout(op, 60000)` where op succeeds at once
  When it settles
  Then `pending` is empty and `advance(120000)` never stops at 60000

@B-TestClock-coreconc05-06 @upstream:TestClock.test.ts:150
Scenario: cleanup that sleeps after an abort
  Given a never ending run whose finally block logs "cleanup started", then sleeps 1000 with `{ signal: null }`, then logs "cleanup finished"
  When the run is aborted
  Then only "cleanup started" is logged and the run has not settled
  When `advance(1000)` runs
  Then "cleanup finished" is logged and the run rejects with the abort reason

@B-TestClock-coreconc05-11 @upstream:TestClock.test.ts:238
Scenario: monotonic reading versus wall time
  When `advance(1000)` runs
  Then `now()` and `monotonic()` both moved by 1000
  When `set` moves the wall time back from 2000 to 500
  Then `now()` changed and `monotonic()` did not
  When `set` moves it forward from 500 to 1000
  Then `monotonic()` advanced by 500

@B-TestClock-coreconc05-12 @upstream:TestClock.test.ts:256 @CF-18
Scenario: invalid movement is rejected
  When `advance(NaN)`, `advance(-1)`, `advance(Infinity)`, `set(NaN)` and `set(Infinity)` are called
  Then each throws RangeError and the clock reading is unchanged

@B-TestClock-coreconc05-15 @upstream:TestClock.test.ts:332
Scenario: a busy yielding task cannot stall advance
  Given a task woken at 1 s that loops forever yielding to the macrotask queue, and another sleeper due at 2 s
  When `advance(5000)` runs
  Then it resolves, and the 2 s sleeper has run by then

@B-TestClock-coreconc05-16 @upstream:TestClock.test.ts:361
Scenario: woken code finishes its awaits before advance resolves
  Given work that sleeps 1 s then continues through several awaits of already settled promises and sets `done`
  When `advance(1000)` resolves
  Then `done` is true

@B-TestClock-coreconc05-02 @upstream:TestClock.test.ts:56
Scenario: no stall warning
  Given a spy on `console.warn`
  When a test sleeps without advancing
  Then nothing was written (the runner's own timeout is the safety net)

@pr55 @B-fakeClock-misc02-02 @phase3 @CF-18
Scenario: fixed now with real sleep
  Given `fakeClock({ now: NOW, sleep: "real" })`
  When `sleep(50)` runs and takes at least 45 ms of real time
  Then `now()` is NOW before and after, and `monotonic()` advanced in real time
  And `sleep(ms, { signal })` with a signal that aborts rejects with the signal's reason and leaves no timer behind
  And `pending` stays empty
  And `advance(1000)` moves `now()` only

@s2-only @DL-25
Scenario: an already aborted signal
  Given a signal aborted with reason R
  When `sleep(100, { signal })` is called in virtual mode and in real mode
  Then each rejects at once with R and registers nothing

@phase3 @B-fakeClock-misc02-01 @B-TestClock-coreconc05-05 @CF-18 @DV-32
Scenario: a sleeping dep stays pending until advance
  Given an op that sleeps `sleep(100000)` through the run clock, and `clock = fakeClock()`
  When `run(op, deps, { clock })` is started
  Then the outcome promise is still pending after other work, no real time passed, and `clock.pending` is [100000]
  When `await clock.advance(100000)` resolves
  Then the run settles ok

@phase3 @B-fakeClock-misc02-03 @D-53
Scenario: a new clock starts at epoch 0 and clocks do not share state
  Given two tests each creating its own `fakeClock()`
  When the first advances 1000 and the second reads `now()` before and after its own advance of 1000
  Then the second reads 0 and then 1000, and the first clock reads 1000 only

@phase3 @B-fakeClock-misc02-02 @upstream:index.test.ts:271 @CF-18
Scenario: without a clock run option ops use real timers
  Given an op that sleeps 1 ms and no `clock` in the run context
  When it runs
  Then it settles ok by itself in real time and no advance is needed

@phase3 @CF-18 @new
Scenario: the removed tick name is not offered
  Then `clock.tick` does not exist on the type (type test) and `advance` and `set` do

@phase3 @new @C3 @DL-58 @PC-044 @PC-106
Scenario: time inputs are epoch milliseconds only
  Given `fakeClock({ now: Date.UTC(2023, 11, 31, 11) })` and a second clock at 0 that is moved with `set(Date.UTC(2023, 11, 31, 11))`
  Then both read 1_704_020_400_000, so a number is the one way to give a time

@phase3 @new @C3 @DL-58 @PC-044 @PC-106
Scenario: a Date is not a time input (type test)
  Then `fakeClock({ now: new Date() })` and `clock.set(new Date())` are compile errors

@phase3 @new @C3 @DL-58
Scenario: a Date that gets past the types is rejected like any non-finite time
  When a Date is passed to `fakeClock({ now })` or to `set` through a cast
  Then each throws RangeError and the clock reading is unchanged

@phase3 @new @C3 @DL-58
Scenario: a reading before the epoch is a valid time
  Given `fakeClock({ now: -5000 })`
  Then `now()` is -5000, and `set(-1)` moves it to -1

@phase3 @new @DL-25
Scenario: an aborted sleep removes its timer and rejects with the reason
  Given a pending `sleep(60000, { signal })` on a virtual clock
  When the signal aborts with reason R
  Then the sleep rejects with R, `pending` is empty, and `advance(60000)` runs nothing for it

@phase3 @new @CF-18
Scenario: a timer scheduled by a fired timer inside the window is fired
  Given a sleeper that after waking at 1000 starts another `sleep(500)` and then records
  When `advance(2000)` runs
  Then the second timer fired at 1500 and the record shows the time 1500, and the clock reads 2000 when advance resolves

@phase3 @new @CF-18
Scenario: advance(0) wakes no virtual timer that is not due; a 0 ms sleep resolves on the host timer
  Given a sleep of 0 ms and a sleep of 10 ms
  When `advance(0)` runs
  Then the 10 ms sleeper has not woken and `pending` is [10]
  And the 0 ms sleeper resolves without a move
  And `advance(10)` wakes the 10 ms sleeper

@new @DL-66
Scenario: a sleep of 0, a negative or NaN ms is never a virtual timer, also in real mode
  Given a virtual clock and a clock in real mode, and owner decision Q5b (#269)
  When `sleep(0)`, `sleep(-5)` and `sleep(NaN)` are called on each, and only a microtask checkpoint of 10 chained awaits runs
  Then none of the six has settled
  And `pending` of both clocks is empty
  When one host timer turn, a wait on a host `setTimeout` of 5 ms, follows without a move
  Then all six have resolved and none rejected

@phase3 @CF-18
Scenario: invalid advance values (new name of the rejected mover inputs)
  When `advance(-1)`, `advance(NaN)`, and `advance(Infinity)` are called
  Then each throws RangeError synchronously and the clock reading is unchanged
  And `set(NaN)` and `set(Infinity)` do the same

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { op, run, timeout } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { fakeClock } from '../src/index.ts';
import type { FakeClockOptions } from '../src/index.ts';
import { early, flush, flushAll, untilAborted, watch } from './support/async.ts';
import { RESOLVED, hostTimerTurn, microtasks, observe } from './support/clock-contract.ts';

const HOUR = 3_600_000;

function sleeping(ms: number, after: () => void = () => {}) {
  return op('sleeping')(async (ctx) => {
    await ctx.sleep(ms);
    after();
    return 'done';
  });
}

describe('test/fake-clock', () => {
  it('[B-DateTime-coreother02-02] default start is the epoch', () => {
    const clock = fakeClock();
    expect(new Date(clock.now()).toISOString()).toBe('1970-01-01T00:00:00.000Z');
    const text = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      dateStyle: 'full',
      timeStyle: 'medium',
    }).format(new Date(clock.now()));
    expect(text).toContain('Thursday, January 1, 1970');
    expect(text).toContain('12:00:00 AM');
  });

  it('[B-DateTime-coreother02-01] a chosen start instant', async () => {
    const clock = fakeClock({ now: Date.UTC(2023, 11, 31, 11) });
    const reading = op('reading')((ctx) => Promise.resolve(new Date(ctx.now()).toISOString()));
    const first = await run(reading, {}, { clock });
    expect(first).toEqual({ kind: 'ok', value: '2023-12-31T11:00:00.000Z' });
    await flush();
    expect(await run(reading, {}, { clock })).toEqual({
      kind: 'ok',
      value: '2023-12-31T11:00:00.000Z',
    });
    await clock.advance(1000);
    expect(await run(reading, {}, { clock })).toEqual({
      kind: 'ok',
      value: '2023-12-31T11:00:01.000Z',
    });
  });

  it('[B-TestClock-coreconc05-05] ten hour sleep, no real waiting', async () => {
    const clock = fakeClock();
    let flag = false;
    const began = Date.now();
    const pending = early(
      run(
        sleeping(10 * HOUR, () => {
          flag = true;
        }),
        {},
        { clock },
      ),
    );
    const watcher = watch(pending);
    await flush();
    await clock.advance(9 * HOUR);
    await flush();
    expect(watcher.isDone()).toBe(false);
    expect(flag).toBe(false);
    await clock.advance(11 * HOUR);
    expect(await pending).toEqual({ kind: 'ok', value: 'done' });
    expect(flag).toBe(true);
    expect(Date.now() - began).toBeLessThan(2000);
  });

  it('[B-TestClock-coreconc05-07] sleepers wake in deadline order', async () => {
    const clock = fakeClock();
    let text = '';
    const a = early(
      run(
        sleeping(3 * HOUR, () => {
          text += 'World!';
        }),
        {},
        { clock },
      ),
    );
    const b = early(
      run(
        sleeping(HOUR, () => {
          text += 'Hello, ';
        }),
        {},
        { clock },
      ),
    );
    await flush();
    await clock.advance(HOUR);
    expect(text).toBe('Hello, ');
    await clock.advance(4 * HOUR);
    expect(text).toBe('Hello, World!');
    await Promise.all([a, b]);
  });

  it('[B-TestClock-coreconc05-08] deadlines are computed when each run starts', async () => {
    const clock = fakeClock({ now: 5000 });
    const target = sleeping(1000);
    for (let round = 0; round < 2; round += 1) {
      const pending = early(run(target, {}, { clock }));
      const watcher = watch(pending);
      await flush();
      await clock.advance(999);
      await flush();
      expect(watcher.isDone()).toBe(false);
      await clock.advance(1);
      expect(watcher.isDone()).toBe(true);
      expect(await pending).toEqual({ kind: 'ok', value: 'done' });
    }
  });

  it('[B-TestClock-coreconc05-09] set wakes sleepers', async () => {
    const clock = fakeClock({ now: 1000 });
    let completed = false;
    const pending = early(
      run(
        sleeping(10 * HOUR, () => {
          completed = true;
        }),
        {},
        { clock },
      ),
    );
    await flush();
    await clock.set(1000 + 11 * HOUR);
    expect(completed).toBe(true);
    await pending;
  });

  it('[B-TestClock-coreconc05-10] detached methods work', async () => {
    const clock = fakeClock({ now: 7 });
    // eslint-disable-next-line @typescript-eslint/unbound-method -- the scenario is about detached use
    const { advance } = clock;
    const copy = { ...clock };
    const child: typeof clock = Object.create(clock) as typeof clock;
    await advance(1000);
    await copy.advance(1000);
    await child.advance(1000);
    expect(clock.now()).toBe(7 + 3000);
  });

  it('[B-TestClock-coreconc05-13] woken code sees the intermediate time', async () => {
    const clock = fakeClock({ now: 100 });
    let seen = -1;
    const pending = early(
      run(
        sleeping(1000, () => {
          seen = clock.now();
        }),
        {},
        { clock },
      ),
    );
    await flush();
    await clock.advance(2000);
    expect(seen).toBe(1100);
    expect(clock.now()).toBe(2100);
    await pending;
  });

  it('[B-TestClock-coreconc05-14] sleeps registered during a move are honoured', async () => {
    const loop = (counter: { n: number }) =>
      op('loop')(async (ctx) => {
        for (;;) {
          await ctx.sleep(1000);
          counter.n += 1;
        }
      });
    const first = fakeClock();
    const byAdvance = { n: 0 };
    void early(run(loop(byAdvance), {}, { clock: first }));
    await flush();
    await first.advance(5000);
    expect(byAdvance.n).toBe(5);

    const second = fakeClock();
    const bySet = { n: 0 };
    void early(run(loop(bySet), {}, { clock: second }));
    await flush();
    await second.set(5000);
    expect(bySet.n).toBe(5);

    const third = fakeClock();
    const nested = { n: 0 };
    const child = op('child')(async (ctx) => {
      await ctx.sleep(1000);
      nested.n += 1;
    });
    const parent = op('parent')(async (ctx) => {
      for (;;) {
        await ctx.use(child);
      }
    });
    void early(run(parent, {}, { clock: third }));
    await flush();
    await third.advance(5000);
    expect(nested.n).toBe(5);
  });

  it('[B-TestClock-coreconc05-01] pending lists absolute deadlines', () => {
    const clock = fakeClock();
    void early(clock.sleep(2 * 60_000));
    void early(clock.sleep(60_000));
    expect(clock.pending).toEqual([60_000, 120_000]);
  });

  it('[B-TestClock-coreconc05-03] an aborted sleep disappears', async () => {
    const clock = fakeClock();
    const controller = new AbortController();
    const reason = new Error('stop');
    const seen: number[] = [];
    const sleeper = early(clock.sleep(60_000, { signal: controller.signal }));
    const observer = early(
      clock.sleep(90_000).then(() => {
        seen.push(clock.now());
      }),
    );
    expect(clock.pending).toContain(60_000);
    controller.abort(reason);
    await expect(sleeper).rejects.toBe(reason);
    expect(clock.pending).not.toContain(60_000);
    await clock.advance(120_000);
    await observer;
    expect(seen).not.toContain(60_000);
  });

  it('[B-TestClock-coreconc05-04] a finished timeout clears its timer', async () => {
    const clock = fakeClock();
    const quick = op('quick')(() => Promise.resolve(5));
    expect(await run(timeout(quick, 60_000), {}, { clock })).toEqual({ kind: 'ok', value: 5 });
    expect(clock.pending).toEqual([]);
    const stops: number[] = [];
    const watcher = early(
      clock.sleep(100_000).then(() => {
        stops.push(clock.now());
      }),
    );
    await clock.advance(120_000);
    await watcher;
    expect(stops).toEqual([100_000]);
  });

  it('[B-TestClock-coreconc05-06] cleanup that sleeps after an abort', async () => {
    const clock = fakeClock();
    const log: string[] = [];
    const target = op('target')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } finally {
        log.push('cleanup started');
        await ctx.sleep(1000, { signal: null });
        log.push('cleanup finished');
      }
    });
    const controller = new AbortController();
    const reason = new Error('abort reason');
    const pending: Promise<Result<never, never>> = early(
      run(target, {}, { clock, signal: controller.signal }),
    );
    const watcher = watch(pending);
    await flush();
    controller.abort(reason);
    await flushAll();
    expect(log).toEqual(['cleanup started']);
    expect(watcher.isDone()).toBe(false);
    await clock.advance(1000);
    expect(log).toEqual(['cleanup started', 'cleanup finished']);
    expect(await pending).toEqual({ kind: 'aborted', reason });
  });

  it('[B-TestClock-coreconc05-11] monotonic reading versus wall time', async () => {
    const clock = fakeClock();
    const wall0 = clock.now();
    const mono0 = clock.monotonic();
    await clock.advance(1000);
    expect(clock.now() - wall0).toBe(1000);
    expect(clock.monotonic() - mono0).toBe(1000);
    await clock.set(500);
    expect(clock.now()).toBe(500);
    expect(clock.monotonic() - mono0).toBe(1000);
    await clock.set(1000);
    expect(clock.monotonic() - mono0).toBe(1500);
  });

  it('[B-TestClock-coreconc05-12] invalid movement is rejected', () => {
    const clock = fakeClock({ now: 42 });
    expect(() => clock.advance(Number.NaN)).toThrow(RangeError);
    expect(() => clock.advance(-1)).toThrow(RangeError);
    expect(() => clock.advance(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => clock.set(Number.NaN)).toThrow(RangeError);
    expect(() => clock.set(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(clock.now()).toBe(42);
  });

  it('[B-TestClock-coreconc05-15] a busy yielding task cannot stall advance', async () => {
    const clock = fakeClock();
    let stop = false;
    let secondRan = false;
    const busy = early(
      clock.sleep(1000).then(async () => {
        while (!stop) {
          await flush();
        }
      }),
    );
    const second = early(
      clock.sleep(2000).then(() => {
        secondRan = true;
      }),
    );
    try {
      await clock.advance(5000);
      expect(secondRan).toBe(true);
    } finally {
      stop = true;
      await Promise.all([busy, second]);
    }
  });

  it('[B-TestClock-coreconc05-16] woken code finishes its awaits before advance resolves', async () => {
    const clock = fakeClock();
    let done = false;
    const work = early(
      clock.sleep(1000).then(async () => {
        for (let i = 0; i < 6; i += 1) {
          await Promise.resolve();
        }
        done = true;
      }),
    );
    await clock.advance(1000);
    expect(done).toBe(true);
    await work;
  });

  it('[B-TestClock-coreconc05-02] no stall warning', async () => {
    const original = console.warn;
    const written: unknown[] = [];
    console.warn = (...args: unknown[]): void => {
      written.push(args);
    };
    try {
      const clock = fakeClock();
      void early(clock.sleep(1000));
      await flushAll(10);
      expect(written).toEqual([]);
    } finally {
      console.warn = original;
    }
  });

  it('[B-fakeClock-misc02-02] fixed now with real sleep', async () => {
    const NOW = Date.UTC(2024, 0, 1);
    const clock = fakeClock({ now: NOW, sleep: 'real' });
    const mono0 = clock.monotonic();
    const began = performance.now();
    await clock.sleep(50);
    expect(performance.now() - began).toBeGreaterThanOrEqual(45);
    expect(clock.now()).toBe(NOW);
    expect(clock.monotonic() - mono0).toBeGreaterThanOrEqual(45);
    const controller = new AbortController();
    const reason = new Error('stop');
    const aborted = early(clock.sleep(10_000, { signal: controller.signal }));
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);
    expect(clock.pending).toEqual([]);
    await clock.advance(1000);
    expect(clock.now()).toBe(NOW + 1000);
    expect(clock.pending).toEqual([]);
  });

  it('[DL-25] an already aborted signal', async () => {
    const reason = new Error('R');
    const signal = AbortSignal.abort(reason);
    for (const mode of ['virtual', 'real'] as const) {
      const clock = fakeClock({ sleep: mode });
      await expect(clock.sleep(100, { signal })).rejects.toBe(reason);
      expect(clock.pending).toEqual([]);
    }
  });

  it('[B-fakeClock-misc02-01] a sleeping dep stays pending until advance', async () => {
    const clock = fakeClock();
    const began = Date.now();
    const target = op('target')(async (ctx) => {
      await ctx.sleep(100_000);
      return 'woke';
    });
    const pending = early(run(target, {}, { clock }));
    const watcher = watch(pending);
    await flushAll();
    expect(watcher.isDone()).toBe(false);
    expect(Date.now() - began).toBeLessThan(2000);
    expect(clock.pending).toEqual([100_000]);
    await clock.advance(100_000);
    expect(await pending).toEqual({ kind: 'ok', value: 'woke' });
  });

  it('[B-fakeClock-misc02-03] a new clock starts at epoch 0 and clocks do not share state', async () => {
    const first = fakeClock();
    const second = fakeClock();
    await first.advance(1000);
    expect(second.now()).toBe(0);
    await second.advance(1000);
    expect(second.now()).toBe(1000);
    expect(first.now()).toBe(1000);
  });

  it('[B-fakeClock-misc02-02] without a clock run option ops use real timers', async () => {
    const untouched = fakeClock();
    const target = op('target')(async (ctx) => {
      await ctx.sleep(1);
      return 'real';
    });
    expect(await run(target, {})).toEqual({ kind: 'ok', value: 'real' });
    expect(untouched.now()).toBe(0);
  });

  it('[new] the removed tick name is not offered', async () => {
    const clock = fakeClock();
    // @ts-expect-error tick was dropped in favour of advance (CF-18)
    expect(clock.tick).toBeUndefined();
    expect(typeof clock.advance).toBe('function');
    expect(typeof clock.set).toBe('function');
    await clock.advance(0);
  });

  it('[new] time inputs are epoch milliseconds only', async () => {
    const a = fakeClock({ now: Date.UTC(2023, 11, 31, 11) });
    const b = fakeClock();
    await b.set(Date.UTC(2023, 11, 31, 11));
    expect(a.now()).toBe(1_704_020_400_000);
    expect(b.now()).toBe(a.now());
  });

  it('[new] a Date is not a time input', () => {
    // @ts-expect-error a Date is not epoch milliseconds (DL-58)
    const options: FakeClockOptions = { now: new Date(0) };
    expect(options).toBeDefined();
    const clock = fakeClock();
    // @ts-expect-error set takes epoch milliseconds only (DL-58)
    expect(() => clock.set(new Date(0))).toThrow(RangeError);
  });

  it('[new] a Date that gets past the types is rejected like any non-finite time', () => {
    const smuggled = new Date(0) as unknown as number;
    expect(() => fakeClock({ now: smuggled })).toThrow(RangeError);
    const clock = fakeClock({ now: 7 });
    expect(() => clock.set(smuggled)).toThrow(RangeError);
    expect(clock.now()).toBe(7);
  });

  it('[new] a reading before the epoch is a valid time', async () => {
    const clock = fakeClock({ now: -5000 });
    expect(clock.now()).toBe(-5000);
    await clock.set(-1);
    expect(clock.now()).toBe(-1);
  });

  it('[new] an aborted sleep removes its timer and rejects with the reason', async () => {
    const clock = fakeClock();
    const controller = new AbortController();
    const reason = new Error('R');
    let ran = false;
    const sleeper = early(
      clock.sleep(60_000, { signal: controller.signal }).then(() => {
        ran = true;
      }),
    );
    controller.abort(reason);
    await expect(sleeper).rejects.toBe(reason);
    expect(clock.pending).toEqual([]);
    await clock.advance(60_000);
    expect(ran).toBe(false);
  });

  it('[new] a timer scheduled by a fired timer inside the window is fired', async () => {
    const clock = fakeClock();
    const record: number[] = [];
    const chain = early(
      clock
        .sleep(1000)
        .then(() => clock.sleep(500))
        .then(() => {
          record.push(clock.now());
        }),
    );
    await clock.advance(2000);
    expect(record).toEqual([1500]);
    expect(clock.now()).toBe(2000);
    await chain;
  });

  it('[new] advance(0) wakes no virtual timer that is not due; a 0 ms sleep resolves on the host timer', async () => {
    const clock = fakeClock();
    const woke: string[] = [];
    const zero = early(
      clock.sleep(0).then(() => {
        woke.push('zero');
      }),
    );
    const ten = early(
      clock.sleep(10).then(() => {
        woke.push('ten');
      }),
    );
    await clock.advance(0);
    expect(woke).not.toContain('ten');
    expect(clock.pending).toEqual([10]);
    await zero;
    expect(woke).toContain('zero');
    await clock.advance(10);
    await ten;
    expect(woke).toContain('ten');
  });

  it('[new] a sleep of 0, a negative or NaN ms is never a virtual timer, also in real mode', async () => {
    const clocks = [fakeClock(), fakeClock({ sleep: 'real' })];
    const sleeps = clocks.flatMap((clock) =>
      [0, -5, Number.NaN].map((ms) => observe(clock.sleep(ms))),
    );
    await microtasks();
    expect(sleeps.map((sleeping) => sleeping.isDone())).toEqual(
      Array.from({ length: 6 }, () => false),
    );
    expect(clocks.map((clock) => clock.pending)).toEqual([[], []]);
    await hostTimerTurn();
    expect(sleeps.map((sleeping) => sleeping.isDone())).toEqual(
      Array.from({ length: 6 }, () => true),
    );
    const outcomes = await Promise.all(sleeps.map((sleeping) => sleeping.outcome));
    expect(outcomes).toEqual(Array.from({ length: 6 }, () => RESOLVED));
  });

  it('[CF-18] invalid advance values', () => {
    const clock = fakeClock({ now: 9 });
    expect(() => clock.advance(-1)).toThrow(RangeError);
    expect(() => clock.advance(Number.NaN)).toThrow(RangeError);
    expect(() => clock.advance(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => clock.set(Number.NaN)).toThrow(RangeError);
    expect(() => clock.set(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(clock.now()).toBe(9);
  });
});
