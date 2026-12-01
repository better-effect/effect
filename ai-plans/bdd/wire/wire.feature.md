> Superseded for phase 3 by build.feature.md (T-706): this old eager/sequential text is kept only until T-220/T-223 are removed.

# Feature: wire (packages/wire, src/wire.ts)

`wire<D>(factories, { signal? })` builds a plain deps object from a map of factories `(deps, { signal }) => value | Promise<value>`.
- Factories run one after another in key order and receive the entries built so far; reading a key not built yet throws an Error naming it (D-s2-12).
- The result has one property per key and `[Symbol.asyncDispose]`, which disposes every built value that has `Symbol.asyncDispose` or `Symbol.dispose` in reverse build order, once, not abortable (D-s2-13).
- A failed or aborted build disposes what it built, then rejects.
- Failures are thrown (not typed results). Overrides are spreads: `wire({ ...production, db: () => fake })`.
- Concurrent sibling builds are not supported (the ledger row for them is out of scope).

@B-Layer-coreconc02-04 @upstream:Layer.test.ts:86
Scenario: defining a map builds nothing, building runs each factory once
  Given a map whose factories increment a counter
  When the map is only defined
  Then the counter is 0
  And after the first `wire(map)` it is 1 per factory and after a second `wire(map)` it is 2, and the two results share no instance

@B-Layer-coreconc02-03 @upstream:Layer.test.ts:35
Scenario: order of construction and instance sharing
  Given factories config, db `({ config }) => openDb(config.url)` and repo `({ db }) => makeRepo(db)`
  When wired
  Then the build order is config, db, repo
  And `deps.repo.db === deps.db`
  And the factory for the first key ran once
  And `{ ...map, ...map }` builds the same shape as `map`

@s2-only @D-s2-12
Scenario: reading a key that is built later fails clearly
  Given a map where factory "a" reads `deps.b` and "b" comes after "a", and an earlier key "z" with a disposer
  When wired
  Then wire rejects with an Error whose message names "b" and "a", and "z" was disposed

@B-Layer-coreconc02-08 @upstream:Layer.test.ts:231
Scenario: the same factory under two keys builds two instances
  Given one factory function used for keys "a" and "b" that logs acquire and release
  When wired and then disposed
  Then there were two acquires and two releases, and release order is the reverse of acquire order

@B-Layer-coreconc02-05 @upstream:Layer.test.ts:116
Scenario: disposal in reverse order, skipping plain values
  Given s1, s2 (reads s1), s3 (reads s2), each with a disposer logging, plus a key holding a plain number
  When wired and disposed
  Then the log is acquire1, acquire2, acquire3, release3, release2, release1
  And a value that only implements `Symbol.dispose` is also disposed, and the plain number is skipped

@B-ManagedRuntime-coreconc02-02 @upstream:ManagedRuntime.test.ts:50
Scenario: scoped block ownership
  Given `{ await using deps = await wire({ log: () => countingDisposable() }) ... }`
  When code runs inside the block
  Then the dispose count is 0 inside and exactly 1 after the block ends

@B-ManagedRuntime-coreconc02-05 @upstream:ManagedRuntime.test.ts:233 @D-s2-13
Scenario: concurrent disposal waits for the first
  Given a disposer that awaits a deferred and logs "resource released"
  When dispose is called twice at the same time and the deferred is then resolved
  Then both promises resolve only after the disposer finished, the disposer ran once, and the log is "resource released", "second dispose done"

@B-ManagedRuntime-coreconc02-06 @upstream:ManagedRuntime.test.ts:330
Scenario: disposal cannot be cancelled by the caller
  Given disposers logging "flush logs" (slow) and "close database"
  When the caller stops waiting because its own signal aborted
  Then disposal still completes in reverse order: "flush logs", then "close database"
  And a later dispose call runs nothing

@B-Layer-coreconc02-06 @upstream:Layer.test.ts:129
Scenario: a failing factory unwinds what was built
  Given s1 with a logging disposer and a following factory that throws Error "failed!"
  When wired
  Then s1 was disposed before wire rejected, the log is acquire1, release1, the rejection is the identical thrown Error, and no partial deps were returned
  And a thrown non-Error value (the string "plain") is rethrown unchanged

@s2-only @D-s2-13
Scenario: a failing build whose cleanup also fails
  Given s1 whose disposer throws "cleanup bad" and a later factory throwing "build bad"
  When wired
  Then wire rejects with a SuppressedError whose `error` is "cleanup bad" and whose `suppressed` is "build bad"

@s2-only @D-s2-13
Scenario: several disposers fail
  Given three built values whose disposers throw "d3", "d2", "d1" in reverse order
  When disposed
  Then all three disposers ran and the rejection is a native SuppressedError chain containing all three errors

@B-Layer-coreconc02-07 @upstream:Layer.test.ts:129
Scenario: fallback inside a factory
  Given a factory that tries `await using inner = await wire({ s1 })` then a primary, and on a recognised build error returns a fallback value instead
  When the primary fails
  Then the log is acquire1, release1, acquire2 and later release2 after disposal
  And dependents see the fallback and the error handler ran once
  And an unrecognised error is rethrown

@B-Layer-coreconc02-01 @upstream:Layer.test.ts:15 @D-s2-14
Scenario: aborting a build
  Given factory "b" built and factory "a" pending forever, and a signal passed to `wire`
  When the signal aborts
  Then wire rejects promptly with `signal.reason` without waiting for "a", "b" is disposed once, and "a"'s own signal is aborted
  And if "a" later resolves a disposable value it is disposed too
  And with an already aborted signal no factory runs at all

@B-Layer-coreconc02-09 @upstream:Layer.test.ts:389
Scenario: launch pattern
  Given `async function main(signal) { await using deps = await wire({ s1 }); await untilAborted(signal) }`
  When main is started
  Then the log is acquire1 while it waits
  And after the signal aborts the log is acquire1, release1

@B-Logger-coreother03-01 @upstream:Logger.test.ts:30
Scenario: a wired log port is local to a run
  Given an op calling `deps.log.info("x", { k: 1 })`
  When it runs with `wire({ log: () => recorder })` deps
  Then the recorder received exactly one record
  And running the same op with the original deps sends to the original logger only

@B-DateTime-coreother02-03 @upstream:DateTime.test.ts:35 @D-s2-20
Scenario: a time zone dep gives the same answer wired or provided
  Given an op formatting `now()` with `Intl.DateTimeFormat` in `deps.timeZone`, at epoch 0
  When run with `wire({ timeZone: () => "Pacific/Auckland" })` and with `provide(op, { timeZone: "Pacific/Auckland" })`
  Then both produce 12:00 on 1 January 1970

@pr55
Scenario: whole graph override for tests
  Given production factories in the order config, secrets, targets, delivery
  When `wire<RouterDeps>({ ...productionFactories, secrets: () => fakeSecrets })` is built
  Then every production factory ran except the replaced one, the key order is unchanged, and targets sees the fake secrets

@s2-only @D-s2-12
Scenario: typing of wire
  Then `wire<D>(map)` requires a factory for every key of D with a matching value type (missing or wrong-typed factories do not compile)
  And without a type argument D is inferred for factories that do not read deps
