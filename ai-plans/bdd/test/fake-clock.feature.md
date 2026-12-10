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
