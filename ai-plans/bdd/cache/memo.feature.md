# Feature: memo (packages/cache, src/memo.ts)

`memo(factory, { key, ttl, shareInFlight, capacity })` takes an op factory `(...args) => op` and returns the same shape.
- A factory with no arguments or one primitive argument needs no `key`; its key is the first argument, or `undefined` with no arguments. Keys are `MemoKey` values (strings, numbers, bigints, booleans, null, undefined).
- `ttl` is a number or a function `(result, key) => number`, evaluated once per completed load from its Result; a value of 0, a negative number or NaN means "deliver but do not store".
- Phase 3 (QG-15 / DL-26, Q-RP-03, CF-13): with no `ttl` the default is Infinity for EVERY completed result, so a typed failure is cached exactly like a value (Effect parity; ledger B-Cache-coreconc01-03). Old D-s2-08 (failures dropped by default) is superseded. Success-only caching is written by the caller: `ttl: (r) => r.kind === 'ok' ? ms : 0`.
- DEFAULT_MEMO_CAPACITY is 1000 with least-recently-used eviction; DEFAULT_SHARE_IN_FLIGHT is true (D-s2-09).
- Aborted runs and defects are never stored (a defect is never a cacheable Result). Expiry uses the clock of the run that stored the entry.
- A shared load uses its own signal, the deps and clock of the caller that started it, and is aborted only when every waiter has aborted (D-s2-10).
Time-related scenarios use a virtual fake clock. The handle methods (invalidate, clear, peek) are in invalidate.feature.md.

@B-Cache-coreconc01-01 @upstream:Cache.test.ts:304
Scenario: hit and miss per key
  Given a factory `(k) => op` counting loads and returning `"v-" + k`, with `key: (k) => k`
  When called with "a", "a", "b", then 1, 1
  Then loads happened for "a", "b" and 1 only (3 loads), and repeated calls return the same value
  And the string "1" and the number 1 are distinct keys when `key` returns them unchanged

@B-Cache-coreconc01-22 @upstream:Cache.test.ts:8 @D-s2-07
Scenario: identity is the derived key
  Given `key: ({ id, name }) => id + ":" + name`
  When called with two separately built argument objects `{ id: 1, name: "x" }`
  Then one load ran and both callers got the same value
  And an object with `{ id: 1, name: "y" }` loads separately

@B-Cache-coreconc01-02 @upstream:Cache.test.ts:332
Scenario: concurrent callers share one in-flight load
  Given a loader that sleeps 100 ms on the virtual clock then returns 5
  When three calls for one key start together and the clock ticks 100
  Then the loader ran once and all three got ok 5
  And when the loader fails with failure F, all three got that same failure object

@pr55
Scenario: ten concurrent secret lookups make one request
  Given `getSecret = memo((arn) => fetchSecret(arn), { key: (arn) => arn })` and a pending fake fetch
  When 10 calls for "arn:one" start while the fetch is pending, then the fetch resolves "s3cret"
  Then the fetch was called once and all 10 results are ok "s3cret"

@B-Request-coreother04-09 @upstream:Request.test.ts:452
Scenario: very many waiters do not slow down per waiter
  Given `capacity: 1` and a loader that resolves after one tick
  When 20000 calls for one key start together
  Then one load ran, all results are ok, and the time for 20000 calls is within 30 times the time for 2000 calls (linear growth is about 10 times, quadratic about 100 times)

@phase3 @DL-26 @Q-RP-03 @CF-13 @B-Cache-coreconc01-03 @upstream:Cache.test.ts:46
Scenario: default ttl keeps successes and typed failures alike (supersedes success-only default)
  Given no `ttl` option and a loader that fails with F1 on its first run and would succeed on later runs
  When called, called again, and then called after advancing the virtual clock 1000 hours
  Then all three calls return the failure F1 (the same object) and loads = 1
  And with a loader that succeeds with 5 the same three calls return 5 and loads = 1

@phase3 @DL-26 @Q-RP-03 @CF-13
Scenario: a fixed numeric ttl stores failures and successes for that long
  Given `ttl: 1000` and a loader that fails with F1 then succeeds with 7
  When called at 0 ms, at 999 ms, and at 1001 ms, then again at 1500 ms
  Then the first two return F1 with loads = 1, the third loads again and returns 7, and the fourth is a hit on 7 (loads = 2)

@phase3 @DL-26 @new
Scenario: success-only caching is the caller's choice
  Given `ttl: (r) => r.kind === 'ok' ? 60000 : 0` and a loader that fails with F1 then succeeds with 7
  When called three times in sequence
  Then the first returns F1 and stores nothing, the second loads again and returns 7, the third is a hit (loads = 2)

@B-Cache-coreconc01-03 @B-Request-coreother04-10 @B-Cache-coreconc01-04 @upstream:Cache.test.ts:46
Scenario: result dependent ttl replays failures and expires successes
  Given `ttl: (r) => r.kind === 'ok' ? 3600000 : 1000`
  When a failing load completes, then a call within 1 s is replayed with no new load (count 1) and a call after 1 s loads again
  And a success is served at 30 minutes and at 59 minutes, and loaded again at 61 minutes
  And every entry expires by its own load's result
  And with a fixed `ttl: Infinity` an entry is still served after 10000 hours

@B-Cache-coreconc01-05 @B-Effect-coreconc01-93 @upstream:Cache.test.ts:133
Scenario: ttl is called once per completed load with the result and key
  Given a ttl spy returning 1000 for failures, 60000 for key "short", 3600000 otherwise
  When keys "short", "long" and a failing key load, then each is hit again
  Then the spy ran exactly 3 times, each time with the stored Result and that key, never on a hit
  And the entries expire independently after 1 s, 1 min and 1 h
  And a load that ends aborted does not call the spy (@upstream:Effect.test.ts:5438)

@B-Cache-coreconc01-06 @B-Cache-coreconc01-07 @upstream:Cache.test.ts:75
Scenario: a zero ttl delivers to waiters but stores nothing
  Given `ttl: () => 0` and a load with two waiters
  When it completes
  Then both waiters got the value, a later call loads again, and nothing counts toward capacity
  And with `capacity: 2` holding "a", a zero-ttl load of "x" then a load of "b" leave "a" and "b" both cached

@pr55 @phase3 @DL-26 @Q-RP-03
Scenario: secret cache stores only a non-empty success
  Given `memo((arn) => fetchSecret(arn), { key: (arn) => arn, capacity: 1, ttl: (r) => r.kind === 'ok' && r.value ? SECRET_CACHE_MS : 0 })`
  When a non-empty secret is fetched, then again before SECRET_CACHE_MS, then after it
  Then the second call is a hit and the third fetches again
  And an empty-string secret is not cached: the next call fetches again
  And a typed failure SecretUnavailable is not cached

@pr55 @D-s2-07 @phase3 @DL-26
Scenario: discovery cache with a zero argument factory
  Given `memo(() => queryActiveItems, { ttl: (r) => r.kind === 'ok' ? DISCOVERY_CACHE_MS : 0 })` and `capacity: 1`
  When it is called twice, then fails with DiscoveryFailed once
  Then the success is cached under the key `undefined`, DiscoveryFailed is not cached, and the next call loads again

@B-WorkloadIdentity-ai04-01 @upstream:WorkloadIdentity.test.ts:12
Scenario: ttl derived from the value with a safety margin
  Given `ttl: (r) => r.kind === 'ok' ? r.value.expiresInMs - 60000 : 0` and a token with expiresInMs 3600000
  When called at 0 s, at 3539 s and at 3541 s
  Then the first two return the same token and the third loads a new one

@B-Cache-coreconc01-12 @upstream:Cache.test.ts:462
Scenario: ttl counts from completion
  Given a loader taking 2 minutes and a ttl of 1 minute on a virtual clock
  When a second caller joins at 1 minute into the load
  Then the joiner gets the value at completion
  And a call 30 s after completion is a hit and a call 61 s after completion loads again

@B-Cache-coreconc01-09 @B-Request-coreother04-12 @B-Request-coreother04-15 @upstream:Cache.test.ts:290
Scenario: an aborted load is never stored
  Given a loader whose first run ends aborted and whose second run succeeds
  When the memoised call is made twice in sequence
  Then the loader ran twice and the second call is ok
  And given a loader implemented as core `race([fast, slow])`, the abandoned slow branch ends aborted yet nothing aborted is stored, and a second call is a hit

@B-Cache-coreconc01-25 @upstream:Cache.test.ts:1871 @phase3 @DL-27 @DL-26
Scenario: a defect reaches every waiter and is not stored
  Given a loader that throws "kaboom" and three waiters
  When the load runs
  Then all three settle as a defect outcome carrying the same thrown value (a run never rejects, DL-27)
  And the next call runs the loader again

@B-Cache-coreconc01-11 @B-Effect-coreconc01-92 @upstream:Cache.test.ts:436 @D-s2-10
Scenario: one waiter aborting versus all waiters aborting
  Given three waiters on one load, each with its own signal
  When one signal aborts
  Then only that call settles as aborted with its own reason and the other two get the value
  And when all three abort, the load's signal aborts, the entry is dropped at once, and a new call made while the old load is cleaning up starts a fresh load

@B-Effect-coreconc01-05 @upstream:Effect.test.ts:228
Scenario: aborting the only caller never leaves a stuck entry
  Given one caller and a loader
  When the caller aborts before the loader starts, during the load, and right after it completes
  Then in each case a later caller settles normally with a value

@B-Effect-coreconc01-91 @upstream:Effect.test.ts:5331 @D-s2-07 @DL-26
Scenario: memoising a single op as a zero argument factory
  Given `const m = memo(() => sub)` where sub counts runs and returns 1
  When three callers run it concurrently
  Then sub ran once and all got ok 1
  And a caller started synchronously from inside sub joins the same run and gets 42
  And with a ttl storing failures, a failing sub is replayed: run count stays 1

@B-Cache-coreconc01-21 @upstream:Cache.test.ts:1479
Scenario: least recently used eviction on capacity
  Given `capacity: 3` and keys a, b, c, d loaded in turn
  Then "a" was evicted
  And if "a" is read just before "d" is loaded, "b" is evicted instead
  And `capacity: 1` keeps only the latest key and `capacity: 10000` keeps 100 loaded entries

@B-Request-coreother04-13 @upstream:Request.test.ts:563
Scenario: eviction racing an abort
  Given `capacity: 1`, caller A waiting on key 1
  When the load of key 2 completes and evicts key 1's pending slot, caller B calls key 1 and starts a new load, A aborts, and caller C joins B's load
  Then B and C both get key 1's value, and the loader ran for key 2 once and key 1 twice in total

@B-Cache-coreconc01-23 @upstream:Cache.test.ts:88
Scenario: the loader sees the deps of the starting caller
  Given a loader op reading `deps.config.value`
  When the first caller passes `{ config: { value: 42 } }` and a second caller passes `{ config: { value: 7 } }` while the load is shared
  Then both receive 42 and the loader ran once

@B-Request-coreother04-11 @upstream:Request.test.ts:524
Scenario: nested memoisation
  Given `inner = memo(f, { key })` and `outer = memo((k) => inner(k), { key })`
  When inner and outer are called for the same key together
  Then f ran once, and a later outer call is a hit

@s2-only @D-s2-09 @phase3
Scenario: invalid options
  When memo is constructed with `capacity: 0`, `capacity: -1`, or `capacity: 2.5`
  Then each throws RangeError
  And a factory taking two arguments, or one non-primitive argument, without `key` does not compile (type test)
  And a `ttl` returning NaN or a negative number is treated as 0: delivered, not stored
  And a `ttl` function that throws makes that load settle as a defect and stores nothing

@s2-only @D-s2-09
Scenario: sharing can be turned off
  Given `shareInFlight: false` and a loader with an increasing counter
  When two calls for one key start together
  Then two loads ran and the later completion is the value that stays stored

@phase3 @QS-20 @B-Effect-coreconc01-92 @DL-26
Scenario: memo never serves a half-finished result
  Given a loader that sets a shared field to "half" at its start and to "done" only on completion, and a caller who joins while it is pending
  When the clock advances 50 ms of a 100 ms load, and then to 100 ms
  Then the joiner receives nothing before completion and then the finished value only, and a call after an aborted load never sees any value of that load

@phase3 @DV-29 @new
Scenario: memo and batch are separate features
  Given a memoised factory called for keys "a" and "b" together
  Then two loads ran (no batching window); grouping loads is the job of `batch` (DV-29, wave B)

@phase3 @new
Scenario: a failure stored under the default ttl is a Result replay, not a rerun of cleanup
  Given a loader whose attempt registers cleanup and fails with F1
  When called twice
  Then cleanup ran once, both calls got F1, and the loader ran once
