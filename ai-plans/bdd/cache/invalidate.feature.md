# Feature: memo handle (packages/cache, src/memo.ts)

The memoised function carries `invalidate(key)`, `clear()` and `peek(key)`.
- `invalidate(key)` drops an entry, ready or loading. A load that is already running keeps serving the callers it has but never writes back.
- `clear()` drops everything.
- `peek(key)` is synchronous and returns the stored Result of a live entry, or `undefined` when missing, expired, cleared, or still loading. It never starts a load. Expiry is judged with the clock of the run that stored the entry (D-s2-22).
Set, refresh and introspection are deferred (D-s2-11). Scenarios use a virtual fake clock.

Background:
  Given `m = memo((k) => loader(k), { key: (k) => k })` where the loader counts runs and returns the run count

@B-Cache-coreconc01-16 @upstream:Cache.test.ts:862
Scenario: invalidate forces a reload
  When "a" is called, invalidated, and called again
  Then the values are 1 and 2

@B-Cache-coreconc01-16 @upstream:Cache.test.ts:876
Scenario: invalidating an unknown key is harmless
  When `m.invalidate("never-seen")` is called
  Then it returns without throwing and loads stay 0

@B-Cache-coreconc01-16 @upstream:Cache.test.ts:889
Scenario: clear removes every entry
  Given keys "a" and "b" loaded
  When `m.clear()` is called
  Then `peek("a")` and `peek("b")` are undefined and the next calls load again

@B-Cache-coreconc01-10 @upstream:Cache.test.ts:409
Scenario: invalidating during a load
  Given a loader that takes 50 ms
  When "a" is called, at 25 ms invalidated, and called again
  Then the first caller still receives load 1's value
  And the second call starts load 2 and receives 2, with 2 loads in total

@B-Effect-coreconc01-94 @upstream:Effect.test.ts:5554
Scenario: a stale load never overwrites a newer one
  Given the situation of the previous scenario with load 2 finishing before load 1
  When load 1 completes after load 2 has stored 2
  Then a later call returns 2 and the load count stays 2

@B-Cache-coreconc01-13 @upstream:Cache.test.ts:631 @D-s2-22
Scenario: peek reports live entries only
  Given a ttl that stores failures for 1000 ms and successes for 60000 ms
  When "ok" loads successfully and "bad" fails
  Then `peek("ok")` is `{ kind: 'ok', value: 1 }` and `peek("bad")` is the stored failure Result
  And `peek` of a missing key, of an expired key (after ticking past ttl), of a cleared key, and of a key whose load is still pending are all undefined
  And no peek ever started a load

@B-Cache-coreconc01-17 @upstream:Cache.test.ts:907
Scenario: conditional invalidation recipe
  Given `const r = m.peek(k); if (r.kind === 'ok' && pred(r.value)) m.invalidate(k)` and a predicate spy
  When the stored value matches, does not match, the key is missing, or the entry is a cached failure
  Then only the matching live value is removed
  And the predicate is never called for a failure or a missing key

@s2-only
Scenario: abandoning the old load after invalidation
  Given three waiters on load 1 and then an invalidate
  And a new call that starts load 2
  When all three original waiters abort
  Then load 1's signal is aborted and load 2 is unaffected and resolves normally
