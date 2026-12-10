# Feature: wire/build (packages/wire, src/wire.ts)

`wire(factories, options?)` returns a handle `{ deps, [Symbol.asyncDispose]() }`. `deps` is an op (`Op<D, never>` when every factory returns a plain value or promise) that yields the plain deps object. Phase 3 rules (DL-32, DV-18, matches Effect Layer + ManagedRuntime; supersedes the eager sequential `await wire(map)` of old T-220/T-223, ledger pre-propagation):
- Lazy by default: `wire(...)` builds nothing; the first run of `deps` builds. There is no eager API (Q-P3-24): a server that wants to fail fast runs `deps` once at start.
- Each entry is built once and shared by every dependent and every later run of `deps`.
- Independent entries are built in parallel. Dependencies are discovered at run time: a factory that reads a key that is not built yet is parked until that key is built, then restarted from its beginning; code before its first read of an unbuilt key may therefore run twice (Q-RP-05, documented limit).
- Disposal closes each built entry once in reverse build order, skipping plain values, using the native `AsyncDisposableStack` and `SuppressedError` (D-s2-13). Disposing a handle that never built does nothing.
- A failed build is not cached; the next run of `deps` builds again (B-05). The factory signature is `(deps, { signal }) => value | Promise<value> | Op`; typed build failures are in wire/typed-failures.feature.md.
- Outcomes follow DL-27: a run never rejects. A throwing factory is a defect outcome of the run of `deps`.
Time-related scenarios use a virtual fake clock with `advance`.

@DL-32 @DV-18 @B-ManagedRuntime-coreconc02-01 @upstream:ManagedRuntime.test.ts:6 @Q-RP-02
Scenario: defining a handle builds nothing, the first run builds once, later runs reuse
  Given `app = wire({ name: () => 'test', probe: countingFactory })`
  When the handle is only defined
  Then the probe counter is 0
  When two ops run in turn with `run(use(app.deps), {})` reading `deps.name`
  Then the probe counter is 1, both outcomes are ok 'test', and the deps object is the identical object both times

@B-Layer-coreconc02-04 @upstream:Layer.test.ts:86 @DL-32
Scenario: defining a map builds nothing, each handle has its own instances
  Given a map whose factories increment a counter, and two handles `a = wire(map)` and `b = wire(map)`
  When neither has run, then `a.deps` runs, then `b.deps` runs
  Then the counter is 0, then 1 per factory, then 2 per factory, and `a`'s instances are not the instances of `b`

@B-wire-misc02-01 @DL-32 @phase3
Scenario: the same factory map per suite, re-stated lazily (was `await wire(map)`)
  Given one factory map and three handles made from it, with a factory that hands out ids 1, 2, 3 from a shared counter and a factory that seeds a 'migrated' flag before dependents see it
  When each handle's `deps` runs (also when two of them run at the same time)
  Then the ids are 1, 2 and 3 (one per handle), a list created by a factory is empty in each handle, every dependent sees 'migrated' set, and disposing each handle disposes only its own entries (two builds, two disposals)

@B-Layer-coreconc02-02 @DL-32 @DV-18 @upstream:Layer.test.ts:75
Scenario: independent factories build in parallel
  Given a virtual fake clock and factories `a` and `b` that each sleep 50 ms before returning, and `c` that reads both and returns at once
  When `deps` runs and the clock advances 50 ms
  Then `a` and `b` have both started at time 0, both finish at 50, and the run is ok after 50 ms total (not 100)
  And `c` started after both were built and `c` saw both values

@B-Layer-coreconc02-01 @B-Layer-coreconc02-03 @upstream:Layer.test.ts:15 @upstream:Layer.test.ts:35
Scenario: a shared dependency is built once and every dependent sees the same instance
  Given factories config, db `({ config }) => openDb(config.url)` and repo `({ db }) => makeRepo(db)` plus a second dependent `jobs` reading db
  When `deps` runs
  Then config, db, repo are built in that dependency order, db is built exactly once, `deps.repo.db === deps.db` and `deps.jobs.db === deps.db`
  And `{ ...map, ...map }` builds the same shape as `map`

@Q-RP-05 @new
Scenario: reading an unbuilt key parks the factory until that key is built
  Given factory `a` that logs 'a start' and then reads `deps.b`, and `b` that sleeps 50 ms then returns 'B' (virtual clock)
  When `deps` runs and the clock advances 50 ms
  Then `a` ran from its beginning twice (log: 'a start', 'a start': once before and once after `b` was built), it returned using 'B', and `b` was built exactly once
  And a factory that reads no other key started exactly once

@new @Q-RP-05
Scenario: a dependency cycle is a defect
  Given factory `a` that reads `deps.b` and factory `b` that reads `deps.a`
  When `deps` runs
  Then the outcome is a defect whose message names `a` and `b`, and nothing was left built

@B-Layer-coreconc02-08 @upstream:Layer.test.ts:231
Scenario: the same factory function under two keys builds two instances
  Given one factory function used for keys 'a' and 'b' that logs acquire and release
  When `deps` runs and the handle is disposed
  Then there were two acquires and two releases, and the release order is the reverse of the order in which the entries finished building

@B-Layer-coreconc02-05 @DV-21 @upstream:Layer.test.ts:116
Scenario: disposal in reverse build order, skipping plain values
  Given s1, s2 (reads s1), s3 (reads s2), each with a disposer logging, plus a key holding a plain number
  When `deps` runs and the handle is disposed
  Then the log is acquire1, acquire2, acquire3, release3, release2, release1
  And a value that only implements `Symbol.dispose` is also disposed and the plain number is skipped

@B-ManagedRuntime-coreconc02-02 @upstream:ManagedRuntime.test.ts:50 @D-s2-13
Scenario: scoped block ownership
  Given `{ await using app = wire({ log: () => countingDisposable() }); await run(use(app.deps), {}) }`
  When code runs inside the block
  Then the dispose count is 0 inside and exactly 1 after the block ends

@new @DL-32
Scenario: disposing a handle that never built, and disposing twice
  Given a handle that has not run, and a built handle
  When each is disposed twice in sequence
  Then the first disposes nothing and no factory ran, and the second disposes each entry exactly once

@B-Layer-coreconc02-06 @DV-21 @upstream:Layer.test.ts:231
Scenario: a build that fails after an earlier success disposes that success in reverse order
  Given s1 with a logging disposer and s2 (reads s1) with a logging disposer, and s3 (reads s2) that throws Error 'failed!'
  When `deps` runs
  Then the log is acquire1, acquire2, release2, release1, the outcome is a defect carrying the identical Error, and no partial deps were returned

@B-Layer-coreconc02-07 @DV-21 @upstream:Layer.test.ts:129
Scenario: cleanup errors are kept SuppressedError-style
  Given s1 whose disposer throws 'cleanup bad' and a later factory throwing 'build bad'
  When `deps` runs
  Then the outcome is a defect whose value is a SuppressedError with `error` 'cleanup bad' and `suppressed` 'build bad'
  And when three built entries have disposers throwing 'd3', 'd2', 'd1', disposing the handle runs all three, in that order, and rejects with a SuppressedError chain containing all three

@B-Layer-coreconc02-09 @DV-21 @upstream:Layer.test.ts:389
Scenario: launch pattern
  Given `async function main(signal) { await using app = wire({ s1 }); await run(use(app.deps), {}, { signal }); await untilAborted(signal) }`
  When main is started
  Then the log is acquire1 while it waits and after the signal aborts the log is acquire1, release1

@B-ManagedRuntime-coreconc02-05 @DV-21 @D-s2-13 @upstream:ManagedRuntime.test.ts:233
Scenario: concurrent disposals wait for the first
  Given a disposer that awaits a deferred and logs 'resource released'
  When dispose is called twice at the same time and the deferred then resolves
  Then both promises resolve only after the disposer finished, the disposer ran once, and the log is 'resource released', 'second dispose done'

@B-ManagedRuntime-coreconc02-06 @DV-21 @upstream:ManagedRuntime.test.ts:330
Scenario: disposal cannot be cancelled by the caller
  Given disposers logging 'flush logs' (slow) and 'close database'
  When the caller stops waiting because its own signal aborted
  Then disposal still completes in reverse order: 'flush logs' is the later-built one and runs first, then 'close database'
  And a later dispose call runs nothing

@B-05 @new @DL-32 @B-LayerRef-coreconc02-01 @upstream:Layer.test.ts:489
Scenario: a failed build is not cached; the next run builds again
  Given `a` with a logging disposer and `b` that throws 'transient' the first time and returns a live resource the second time
  When `deps` runs twice in sequence
  Then the first outcome is a defect carrying 'transient', the log shows acquire a, release a, and nothing is cached
  And the second run builds both again (acquire a, acquire b) and is ok
  And after disposal b's resource is no longer live

@B-wire-misc02-03 @new
Scenario: a late or failed build never leaks acquired entries
  Given a build that is aborted by the run signal while factory `slow` is still pending, `fast` is already built, and `slow` later resolves a disposable value
  When the run is aborted and the gate of `slow` then opens
  Then `fast` is disposed once, the late value of `slow` is disposed once, and disposal of the handle finishes before the next handle starts
  And a factory build that fails after acquiring some entries disposes them all before the outcome is returned (also when the suite hook has already timed out)

@B-wire-misc02-02 @new
Scenario: test resource released before the deps entries
  Given a handle with entries x then y, and a test resource acquired from `deps` after build
  When the test releases its resource and the handle is disposed
  Then the order is acquire x, acquire y, acquire test, release test, release y, release x, all before the next test starts

@new @DL-32 @B-RcRef-coreconc03-03 @upstream:RcRef.test.ts:98
Scenario: no use after disposal
  Given a handle that built and was disposed
  When `deps` runs again
  Then the outcome is aborted (or a defect naming 'disposed') and nothing is rebuilt, the factories ran once in total

@new @DL-32 @B-RcRef-coreconc03-04 @upstream:RcRef.test.ts:116
Scenario: disposing during the first build
  Given a gated factory, one starting run and a second waiting run
  When the handle is disposed while the build is pending, then the gate opens
  Then the build's signal aborts, the late value is disposed exactly once, and both runs end aborted

@new @DL-32 @B-RcRef-coreconc03-05 @upstream:RcRef.test.ts:161
Scenario: partial build then failure
  Given `a` with a logging disposer and `b` that throws 'boom'
  When `deps` runs
  Then the outcome is a defect with 'boom', `a` was cleaned up exactly once, the failure is not cached, and disposing the handle neither throws nor repeats that cleanup

@new @DL-32 @B-RcRef-coreconc03-06 @upstream:RcRef.test.ts:185
Scenario: runs during a pending build share it
  Given a factory gated on a deferred
  When two runs of `deps` start before the gate opens
  Then both are ok with the identical deps object, the factory ran once, and disposing the handle disposes the value once without error

@new @DL-32 @B-LayerRef-coreconc02-02 @upstream:Layer.test.ts:557
Scenario: concurrent first runs share one build and a caller abort cancels only its own wait
  Given two runs sharing a pending build, run 1 with a signal
  When run 1's signal aborts mid-build
  Then run 1 ends aborted with its reason, the build continues, and run 2 and later runs get the deps, so nobody hangs, and the factories ran once

@new @DL-32
Scenario: a run with an already aborted signal starts nothing
  Given a signal aborted with reason R
  When `deps` runs with it before any build
  Then the outcome is aborted with R and no factory ran

@B-LayerRef-coreconc02-04 @upstream:Layer.test.ts:638 @DL-32
Scenario: a handle replaces the old lazy recipe for a warm container
  Given a module-level `app = wire({ r: loggedResource })` and no run yet
  Then the build has not run
  When two callers from two places run `deps`
  Then the log shows acquire1 once and 'release1' appears only after the handle is disposed

@B-Context-coreother02-04 @upstream:Context.test.ts:345
Scenario: a deferred default dependency inside deps
  Given `lazyDefault` is a function that builds an expensive object on its first call, and `wire({ clock: () => lazyDefault })`
  When the deps are built, copied by spreading, and `deps.clock()` is called in many ops
  Then the expensive object was built exactly once, at the first call; building and copying the deps did not trigger it

@B-Logger-coreother03-01 @upstream:Logger.test.ts:30
Scenario: a wired log port is local to the deps object
  Given an op calling `deps.log.info('x', { k: 1 })`
  When it runs with `app.deps` of `wire({ log: () => recorder })`
  Then the recorder received exactly one record
  And running the same op with the original deps sends to the original logger only

@B-DateTime-coreother02-03 @upstream:DateTime.test.ts:35 @D-s2-20
Scenario: a time zone dep gives the same answer wired or provided
  Given an op formatting `now()` with `Intl.DateTimeFormat` in `deps.timeZone`, at epoch 0
  When run with the deps of `wire({ timeZone: () => 'Pacific/Auckland' })` and with `provide(op, { timeZone: 'Pacific/Auckland' })`
  Then both produce 12:00 on 1 January 1970

@pr55 @Q-RP-02
Scenario: router composition root and whole-graph override for tests
  Given `app = wire(routerFactories(adapters, delivery))` with factories config, secrets, targets, delivery, and a handler op that does `use(app.deps)`
  When invocation 1 and invocation 2 run with the handler op
  Then the factories ran once in total and a memo inside the deps kept its cache across both invocations
  And `wire({ ...routerFactories, secrets: () => fakeSecrets })` runs every production factory except the replaced one and `targets` sees the fake secrets

@new @Q-P3-24
Scenario: no eager option; a server fails fast by running deps at start
  Given a handle whose `config` factory throws 'bad env'
  Then `wire` has no option that builds at definition time (type test: `{ eager: true }` does not compile)
  When the server runs `app.deps` at start
  Then the outcome is a defect with 'bad env'

@new @DL-32 @D-s2-13
Scenario: invalid input
  When `wire` is given a non-function factory (a plain value) or `null`
  Then it throws TypeError when the handle is defined
  And a factory map whose factory declares an input the map does not provide compiles at the call, but its wiring cannot be used (checked by wire-inputs); and `Factories<D>` still requires a factory for every key of D with a matching value type (type test)
