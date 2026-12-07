# T-1394: migrate-cache drops an Effect runner that only yields the cache

Task T-1394 (GAP, found by T-1386). The scenarios are also in the header of `packages/lint/test/rules/migrate-cache-effect-runner.spec.ts`.

Why: `Cache.make` / `Cache.makeWith` only allocates an empty cache. It never fails, never suspends and does not call the lookup until a read, so running it with `Effect.runSync` or an awaited `Effect.runPromise` yields the cache and nothing else. `memo(...)` is that cache, so the runner can go, the same way the rule drops `await use(...)`. The rule wrote the memo inside the runner instead, and migrate-run (which waits until its operand is migrated) then handed the memo to core `run`. Runners that yield an `Exit`, a promise that is not awaited, or a fiber, and runners with options, make the code read something other than the cache: no rewrite is known to be right, so they report the existing fallback `fallbackCacheShape`.

```gherkin
Feature: migrate-cache drops an Effect runner around a construction, or reports a fallback

  Background:
    Given a file that imports `Cache`, `Duration`, `Effect` and `Exit` from 'effect'

  # valid
  Scenario: a runner that only yields the cache is dropped
    Given `Effect.runSync(Cache.make(...))`, or `await Effect.runPromise(Cache.make(...))` in a plain async function,
      or `Effect.runSync(Cache.makeWith(...))`
    When the rule runs with --fix
    Then it reports `autoMemo` and writes `memo(...)` in place of the whole runner call (and of its `await`)

  # valid
  Scenario: a runner in an op body is dropped in place, not hoisted
    Given `const cache = await Effect.runPromise(Cache.make(...))` in an op body
    When the rule runs with --fix
    Then it reports `autoMemo` and the op body holds `const cache = memo(...)`, so every call still builds its own cache

  # valid
  Scenario: every spelling of the Effect runner is recognised
    Given the runner as `E.runSync` with `Effect` imported as `E`, as `runSync` imported from 'effect/Effect', as a
      member of a namespace import of 'effect/Effect', or as the only step of `Cache.make(...).pipe(Effect.runSync)`
      or of an awaited `Cache.make(...).pipe(Effect.runPromise)`
    When the rule runs with --fix
    Then it reports `autoMemo` and writes `memo(...)` in place of the runner

  # valid
  Scenario: a read of the dropped runner's result becomes a memo call
    Given `const cache = Effect.runSync(Cache.make(...))` and `Cache.get(cache, 'a')`
    When the rule runs with --fix
    Then the construction becomes `memo(...)` and the read becomes `cache('a')`

  # invalid
  Scenario: a runner whose result is not the cache is a fallback
    Given `Effect.runSyncExit(Cache.make(...))`, an awaited `Effect.runPromiseExit(Cache.make(...))`,
      `Effect.runPromise(Cache.make(...))` that is not awaited, returned or chained with `.then`,
      `Effect.runFork(Cache.make(...))`, `Effect.runCallback(Cache.make(...))`, or `Cache.make(...).pipe(Effect.runSyncExit)`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # invalid
  Scenario: a runner with options or a destructured result is a fallback
    Given `await Effect.runPromise(Cache.make(...), { signal })`, or `const { size } = Effect.runSync(Cache.make(...))`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # exceptional
  Scenario: a construction that cannot become memo keeps its own fallback inside a runner
    Given `Effect.runSync(Cache.make(...))` or `Effect.runSyncExit(Cache.make(...))` whose time to live cannot be read,
      or `Effect.runSync(Cache.make(...))` whose lookup is a call
    When the rule runs with --fix
    Then it reports only `fallbackTtl` on the value, or only `fallbackCacheShape`, once, and changes nothing
```
